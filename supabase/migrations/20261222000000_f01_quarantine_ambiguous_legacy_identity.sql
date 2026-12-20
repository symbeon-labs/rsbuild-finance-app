-- F01 follow-up: legacy compatibility must not abort a batch before quarantine.
-- Unknown historical account scope is classified for review by the native-ID trigger.
create or replace function private.preserve_legacy_ofx_deduplication()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $function$
declare
  v_legacy_key text;
  v_existing_account_id uuid;
  v_incoming_account_id uuid;
  v_existing_bank_code text;
  v_incoming_bank_code text;
  v_existing_branch text;
  v_incoming_branch text;
  v_existing_account_number text;
  v_incoming_account_number text;
  v_existing_date date;
  v_existing_amount bigint;
  v_existing_direction text;
  v_bank_same boolean;
  v_account_same boolean;
  v_branch_same boolean;
  v_transaction_same boolean;
begin
  if new.source_record_id is null
     or coalesce(new.raw_payload->'import_origin'->>'source_type', '') <> 'ofx' then
    return new;
  end if;

  v_legacy_key := encode(extensions.digest('ofx:' || btrim(new.source_record_id), 'sha256'), 'hex');

  perform pg_advisory_xact_lock(hashtextextended(
    new.organization_id::text || ':legacy-ofx:' || v_legacy_key, 0
  ));

  select fr.account_id,
    coalesce(nullif(ltrim(fa.bank_code, '0'), ''), nullif(ltrim(fr.raw_payload->'bank_identity'->>'institutionCode', '0'), '')),
    coalesce(fa.branch_id, nullif(fr.raw_payload->'bank_identity'->>'branchId', '')),
    coalesce(fa.external_reference, nullif(fr.raw_payload->'bank_identity'->>'accountNumber', '')),
    fr.transaction_date,
    fr.amount_minor,
    fr.direction
  into v_existing_account_id, v_existing_bank_code, v_existing_branch,
       v_existing_account_number, v_existing_date, v_existing_amount, v_existing_direction
  from public.financial_records fr
  left join public.financial_accounts fa
    on fa.id = fr.account_id and fa.organization_id = fr.organization_id
  where fr.organization_id = new.organization_id
    and fr.deduplication_key = v_legacy_key
  limit 1;

  if not found then return new; end if;

  v_incoming_account_id := nullif(new.raw_payload->>'selected_account_id', '')::uuid;
  if v_incoming_account_id is not null then
    select nullif(ltrim(a.bank_code, '0'), ''), a.branch_id, a.external_reference
      into v_incoming_bank_code, v_incoming_branch, v_incoming_account_number
    from public.financial_accounts a
    where a.id = v_incoming_account_id and a.organization_id = new.organization_id;
    if not found then
      raise exception 'selected account does not belong to organization' using errcode = '42501';
    end if;
  else
    v_incoming_bank_code := nullif(ltrim(new.raw_payload->'bank_identity'->>'institutionCode', '0'), '');
    v_incoming_branch := nullif(new.raw_payload->'bank_identity'->>'branchId', '');
    v_incoming_account_number := nullif(new.raw_payload->'bank_identity'->>'accountNumber', '');
  end if;

  v_transaction_same :=
    v_existing_date is not distinct from new.transaction_date
    and v_existing_amount is not distinct from new.amount_minor
    and v_existing_direction::text is not distinct from new.direction::text;

  -- Explicit account UUIDs are authoritative when both are available.
  if v_existing_account_id is not null and v_incoming_account_id is not null then
    if v_existing_account_id <> v_incoming_account_id then return new; end if;
    if v_transaction_same then new.deduplication_key := v_legacy_key; end if;
    return new;
  end if;

  -- Compare canonical bank/account identity. A known mismatch means a distinct
  -- account; missing identity components are not treated as a mismatch.
  if v_existing_bank_code is not null and v_incoming_bank_code is not null then
    v_bank_same := coalesce(nullif(ltrim(v_existing_bank_code, '0'), ''), '0')
      = coalesce(nullif(ltrim(v_incoming_bank_code, '0'), ''), '0');
    if not v_bank_same then return new; end if;
  elsif v_existing_bank_code is distinct from v_incoming_bank_code then
    return new;
  end if;

  if v_existing_account_number is not null and v_incoming_account_number is not null then
    v_account_same := upper(regexp_replace(v_existing_account_number, '[^[:alnum:]]', '', 'g'))
      = upper(regexp_replace(v_incoming_account_number, '[^[:alnum:]]', '', 'g'));
    if not v_account_same then return new; end if;
  elsif v_existing_account_number is distinct from v_incoming_account_number then
    return new;
  end if;

  if v_existing_branch is not null and v_incoming_branch is not null then
    v_branch_same := upper(regexp_replace(v_existing_branch, '[^[:alnum:]]', '', 'g'))
      = upper(regexp_replace(v_incoming_branch, '[^[:alnum:]]', '', 'g'));
    if not v_branch_same then return new; end if;
  elsif v_existing_branch is distinct from v_incoming_branch then
    return new;
  end if;

  -- With no account identity on either side, only an exact transaction replay
  -- is safe to absorb. A different transaction cannot be attributed safely.
  if v_existing_bank_code is null and v_incoming_bank_code is null
     and v_existing_account_number is null and v_incoming_account_number is null
     and v_existing_account_id is null and v_incoming_account_id is null then
    if v_transaction_same then
      new.deduplication_key := v_legacy_key;
      return new;
    end if;
    return new;
  end if;

  if v_transaction_same then
    new.deduplication_key := v_legacy_key;
  end if;
  return new;
end;
$function$;

create or replace function private.classify_ofx_native_identity_occurrence()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $function$
declare
  v_candidate record;
  v_incoming_account_id uuid;
  v_incoming_bank_code text;
  v_incoming_branch text;
  v_incoming_account_number text;
  v_existing_bank_code text;
  v_existing_branch text;
  v_existing_account_number text;
  v_same_scope boolean;
  v_scope jsonb;
  v_fingerprint jsonb;
  v_occurrence_key text;
begin
  if new.source_record_id is null
     or btrim(new.source_record_id) = ''
     or coalesce(new.raw_payload->'import_origin'->>'source_type', '') <> 'ofx' then
    return new;
  end if;

  v_incoming_account_id := nullif(new.raw_payload->>'selected_account_id', '')::uuid;
  v_incoming_bank_code := nullif(ltrim(new.raw_payload->'bank_identity'->>'institutionCode', '0'), '');
  v_incoming_branch := nullif(new.raw_payload->'bank_identity'->>'branchId', '');
  v_incoming_account_number := nullif(new.raw_payload->'bank_identity'->>'accountNumber', '');

  perform pg_advisory_xact_lock(hashtextextended(
    new.organization_id::text || ':native-ofx:' || btrim(new.source_record_id), 0
  ));

  for v_candidate in
    select fr.id, fr.account_id, fr.transaction_date, fr.amount_minor,
           fr.direction, fr.deduplication_key, fr.raw_payload,
           fa.bank_code as account_bank_code,
           fa.branch_id as account_branch,
           fa.external_reference as account_number
    from public.financial_records fr
    left join public.financial_accounts fa
      on fa.id = fr.account_id and fa.organization_id = fr.organization_id
    where fr.organization_id = new.organization_id
      and fr.source_record_id = new.source_record_id
      and coalesce(fr.raw_payload->'import_origin'->>'source_type', '') = 'ofx'
    order by
      case when fr.transaction_date is not distinct from new.transaction_date
                  and fr.amount_minor is not distinct from new.amount_minor
                  and fr.direction::text is not distinct from new.direction::text
           then 0 else 1 end,
      fr.created_at, fr.id
  loop
    v_existing_bank_code := coalesce(
      nullif(ltrim(v_candidate.account_bank_code, '0'), ''),
      nullif(ltrim(v_candidate.raw_payload->'bank_identity'->>'institutionCode', '0'), '')
    );
    v_existing_branch := coalesce(
      v_candidate.account_branch,
      nullif(v_candidate.raw_payload->'bank_identity'->>'branchId', '')
    );
    v_existing_account_number := coalesce(
      v_candidate.account_number,
      nullif(v_candidate.raw_payload->'bank_identity'->>'accountNumber', '')
    );

    if v_candidate.account_id is not null and v_incoming_account_id is not null then
      v_same_scope := v_candidate.account_id = v_incoming_account_id;
    elsif v_existing_bank_code is not null and v_incoming_bank_code is not null
       and v_existing_account_number is not null and v_incoming_account_number is not null
       and v_existing_branch is not null and v_incoming_branch is not null then
      v_same_scope :=
        coalesce(nullif(ltrim(v_existing_bank_code, '0'), ''), '0')
          = coalesce(nullif(ltrim(v_incoming_bank_code, '0'), ''), '0')
        and upper(regexp_replace(v_existing_branch, '[^[:alnum:]]', '', 'g'))
          = upper(regexp_replace(v_incoming_branch, '[^[:alnum:]]', '', 'g'))
        and upper(regexp_replace(v_existing_account_number, '[^[:alnum:]]', '', 'g'))
          = upper(regexp_replace(v_incoming_account_number, '[^[:alnum:]]', '', 'g'));
    else
      -- Unknown scope is quarantined, never treated as a different account.
      v_same_scope := null;
    end if;

    if v_same_scope = false then
      continue;
    end if;

    v_fingerprint := jsonb_build_object(
      'date', new.transaction_date,
      'amount_minor', new.amount_minor,
      'direction', new.direction::text
    );

    if v_same_scope is true
       and v_candidate.transaction_date is not distinct from new.transaction_date
       and v_candidate.amount_minor is not distinct from new.amount_minor
       and v_candidate.direction::text is not distinct from new.direction::text then
      -- Prefer exact replay before classifying any divergent candidate.
      new.deduplication_key := v_candidate.deduplication_key;
      new.identity_review_required := false;
      new.raw_payload := jsonb_set(
        coalesce(new.raw_payload, '{}'::jsonb),
        '{transaction_identity}',
        coalesce(new.raw_payload->'transaction_identity', '{}'::jsonb),
        true
      );
      new.raw_payload := jsonb_set(
        new.raw_payload,
        '{transaction_identity,classification}',
        '"exact_replay"'::jsonb,
        true
      );
      return new;
    end if;

    v_scope := jsonb_build_object(
      'account_id', coalesce(v_incoming_account_id, v_candidate.account_id),
      'institution_code', coalesce(v_incoming_bank_code, v_existing_bank_code),
      'branch_id', coalesce(v_incoming_branch, v_existing_branch),
      'account_number', coalesce(v_incoming_account_number, v_existing_account_number)
    );

    v_occurrence_key := encode(extensions.digest(
      jsonb_build_array(
        'native-id-occurrence-review:v1',
        new.organization_id::text,
        new.source_record_id,
        v_scope,
        v_fingerprint
      )::text,
      'sha256'
    ), 'hex');

    new.deduplication_key := v_occurrence_key;
    new.status := 'ignorado';
    new.identity_review_required := true;
    new.raw_payload := jsonb_set(
      coalesce(new.raw_payload, '{}'::jsonb),
      '{transaction_identity}',
      coalesce(new.raw_payload->'transaction_identity', '{}'::jsonb),
      true
    );
    new.raw_payload := jsonb_set(
      jsonb_set(
        new.raw_payload,
        '{transaction_identity,classification}',
        '"native_id_reuse_or_correction"'::jsonb,
        true
      ),
      '{transaction_identity,review}',
      jsonb_build_object(
        'required', true,
        'reason', case when v_same_scope is null then 'native_id_account_scope_incomplete' else 'native_id_fingerprint_changed' end,
        'candidate_record_id', v_candidate.id,
        'candidate_fingerprint', jsonb_build_object(
          'date', v_candidate.transaction_date,
          'amount_minor', v_candidate.amount_minor,
          'direction', v_candidate.direction::text
        ),
        'incoming_fingerprint', v_fingerprint
      ),
      true
    );
    return new;
  end loop;

  return new;
end;
$function$;
