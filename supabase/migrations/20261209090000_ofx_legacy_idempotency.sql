-- Preserve OFX idempotency when moving from the historical organization-wide FITID key
-- to the new account-scoped identity. The check runs inside the financial_records
-- insert transaction, is serialized per tenant + FITID, and never merges distinct
-- accounts merely because a bank reused a FITID.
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
  v_selected_bank_code text;
  v_selected_branch text;
  v_selected_account_number text;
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
    coalesce(fa.external_reference, nullif(fr.raw_payload->'bank_identity'->>'accountNumber', ''))
  into v_existing_account_id, v_existing_bank_code, v_existing_branch, v_existing_account_number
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
      into v_selected_bank_code, v_selected_branch, v_selected_account_number
    from public.financial_accounts a
    where a.id = v_incoming_account_id and a.organization_id = new.organization_id;
    if not found then
      raise exception 'selected account does not belong to organization' using errcode = '42501';
    end if;
    v_incoming_bank_code := v_selected_bank_code;
    v_incoming_branch := v_selected_branch;
    v_incoming_account_number := v_selected_account_number;
  else
    v_incoming_bank_code := nullif(ltrim(new.raw_payload->'bank_identity'->>'institutionCode', '0'), '');
    v_incoming_branch := nullif(new.raw_payload->'bank_identity'->>'branchId', '');
    v_incoming_account_number := nullif(new.raw_payload->'bank_identity'->>'accountNumber', '');
  end if;

  if v_existing_account_id is not null and v_incoming_account_id is not null then
    if v_existing_account_id = v_incoming_account_id then
      new.deduplication_key := v_legacy_key;
    end if;
    return new;
  end if;

  if v_existing_bank_code is not null and v_incoming_bank_code is not null
     and v_existing_account_number is not null and v_incoming_account_number is not null then
    if coalesce(nullif(ltrim(v_existing_bank_code, '0'), ''), '0')
         = coalesce(nullif(ltrim(v_incoming_bank_code, '0'), ''), '0')
       and regexp_replace(coalesce(v_existing_branch, ''), '[^[:alnum:]]', '', 'g')
         = regexp_replace(coalesce(v_incoming_branch, ''), '[^[:alnum:]]', '', 'g')
       and upper(regexp_replace(v_existing_account_number, '[^[:alnum:]]', '', 'g'))
         = upper(regexp_replace(v_incoming_account_number, '[^[:alnum:]]', '', 'g')) then
      new.deduplication_key := v_legacy_key;
    end if;
    return new;
  end if;

  if v_existing_account_id is null and v_incoming_account_id is null
     and v_existing_bank_code is null and v_incoming_bank_code is null
     and v_existing_account_number is null and v_incoming_account_number is null then
    new.deduplication_key := v_legacy_key;
    return new;
  end if;

  raise exception 'legacy_ofx_identity_ambiguous' using errcode = '23514';
end;
$function$;

drop trigger if exists financial_records_preserve_legacy_ofx_deduplication
  on public.financial_records;

create trigger financial_records_preserve_legacy_ofx_deduplication
before insert on public.financial_records
for each row
execute function private.preserve_legacy_ofx_deduplication();

revoke all on function private.preserve_legacy_ofx_deduplication() from public, anon, authenticated;
grant execute on function private.preserve_legacy_ofx_deduplication() to service_role;

comment on function private.preserve_legacy_ofx_deduplication() is
  'Preserves legacy OFX FITID idempotency per tenant while distinguishing known bank accounts under concurrency.';
