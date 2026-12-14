-- Harden legacy FITID compatibility without suppressing legitimate reused FITIDs.
-- Same account + same transaction identity is a replay; same account + changed
-- date/amount/direction is a distinct movement and keeps its account-scoped key.
-- Incomplete identity that cannot safely distinguish either case fails closed.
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
    raise exception 'legacy_ofx_identity_ambiguous' using errcode = '23514';
  end if;

  if v_existing_account_number is not null and v_incoming_account_number is not null then
    v_account_same := upper(regexp_replace(v_existing_account_number, '[^[:alnum:]]', '', 'g'))
      = upper(regexp_replace(v_incoming_account_number, '[^[:alnum:]]', '', 'g'));
    if not v_account_same then return new; end if;
  elsif v_existing_account_number is distinct from v_incoming_account_number then
    raise exception 'legacy_ofx_identity_ambiguous' using errcode = '23514';
  end if;

  if v_existing_branch is not null and v_incoming_branch is not null then
    v_branch_same := upper(regexp_replace(v_existing_branch, '[^[:alnum:]]', '', 'g'))
      = upper(regexp_replace(v_incoming_branch, '[^[:alnum:]]', '', 'g'));
    if not v_branch_same then return new; end if;
  elsif v_existing_branch is distinct from v_incoming_branch then
    raise exception 'legacy_ofx_identity_ambiguous' using errcode = '23514';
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
    raise exception 'legacy_ofx_identity_ambiguous' using errcode = '23514';
  end if;

  if v_transaction_same then
    new.deduplication_key := v_legacy_key;
  end if;
  return new;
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
  'Preserves legacy OFX replay idempotency while allowing reused FITIDs for distinct movements and failing closed on incomplete account identity.';
