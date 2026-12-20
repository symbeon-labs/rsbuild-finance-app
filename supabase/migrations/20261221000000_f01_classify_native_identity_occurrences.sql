-- F01: preserve changed native-ID occurrences without aborting the whole import batch.
-- Exact replay reuses the persisted key. A changed fingerprint is quarantined as
-- status=ignorado and receives a deterministic occurrence key plus review evidence.
-- The trigger runs after the legacy compatibility trigger so it can refine its result.

alter table public.financial_records
  add column if not exists identity_review_required boolean not null default false;

create index if not exists financial_records_identity_review_idx
  on public.financial_records (organization_id, created_at desc)
  where identity_review_required = true;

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
       and v_existing_account_number is not null and v_incoming_account_number is not null then
      v_same_scope :=
        coalesce(nullif(ltrim(v_existing_bank_code, '0'), ''), '0')
          = coalesce(nullif(ltrim(v_incoming_bank_code, '0'), ''), '0')
        and upper(regexp_replace(coalesce(v_existing_branch, ''), '[^[:alnum:]]', '', 'g'))
          = upper(regexp_replace(coalesce(v_incoming_branch, ''), '[^[:alnum:]]', '', 'g'))
        and upper(regexp_replace(v_existing_account_number, '[^[:alnum:]]', '', 'g'))
          = upper(regexp_replace(v_incoming_account_number, '[^[:alnum:]]', '', 'g'));
    else
      -- Missing scope is not proof of equality; retain the incoming identity.
      continue;
    end if;

    if not v_same_scope then
      continue;
    end if;

    v_fingerprint := jsonb_build_object(
      'date', new.transaction_date,
      'amount_minor', new.amount_minor,
      'direction', new.direction::text
    );

    if v_candidate.transaction_date is not distinct from new.transaction_date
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
        'reason', 'native_id_fingerprint_changed',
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

drop trigger if exists financial_records_z_classify_ofx_identity
  on public.financial_records;

create trigger financial_records_z_classify_ofx_identity
before insert on public.financial_records
for each row
execute function private.classify_ofx_native_identity_occurrence();

revoke all on function private.classify_ofx_native_identity_occurrence()
  from public, anon, authenticated;
grant execute on function private.classify_ofx_native_identity_occurrence()
  to service_role;

comment on column public.financial_records.identity_review_required is
  'True when an OFX native identifier is reused with a changed financial fingerprint; quarantined from normal pending reconciliation until reviewed.';

comment on function private.classify_ofx_native_identity_occurrence() is
  'Classifies exact OFX replays versus changed native-ID occurrences. Changed occurrences are persisted in quarantine without aborting the import batch.';
