-- F01: fail-closed native transaction identity conflict handling.
-- The trusted RPC remains the single transaction boundary. This BEFORE INSERT
-- guard runs inside that transaction, before the existing ON CONFLICT DO NOTHING.
create or replace function private.detect_financial_import_identity_conflict()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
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

  -- Serialize the same tenant + native ID even when two uploads race.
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
    order by fr.created_at, fr.id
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
      -- Incomplete scope is not evidence that two reused FITIDs are the same.
      continue;
    end if;

    if not v_same_scope then
      continue;
    end if;

    if v_candidate.transaction_date is distinct from new.transaction_date
       or v_candidate.amount_minor is distinct from new.amount_minor
       or v_candidate.direction is distinct from new.direction then
      raise exception 'financial_import_identity_conflict'
        using errcode = '23514',
              detail = jsonb_build_object(
                'organization_id', new.organization_id,
                'source_record_id', new.source_record_id,
                'existing_record_id', v_candidate.id,
                'conflict_fields', jsonb_build_array('transaction_date','amount_minor','direction')
              )::text;
    end if;

    -- Exact replay: reuse the persisted key so the existing unique constraint
    -- classifies it as a duplicate instead of inserting a second movement.
    new.deduplication_key := v_candidate.deduplication_key;
    return new;
  end loop;

  return new;
end;
$function$;

drop trigger if exists financial_records_00_detect_identity_conflict
  on public.financial_records;

create trigger financial_records_00_detect_identity_conflict
before insert on public.financial_records
for each row
execute function private.detect_financial_import_identity_conflict();

revoke all on function private.detect_financial_import_identity_conflict()
  from public, anon, authenticated;
grant execute on function private.detect_financial_import_identity_conflict()
  to service_role;

comment on function private.detect_financial_import_identity_conflict() is
  'Rejects changed financial fingerprints for an existing tenant/account-scoped OFX native ID; exact replay is routed to the existing unique deduplication key.';
