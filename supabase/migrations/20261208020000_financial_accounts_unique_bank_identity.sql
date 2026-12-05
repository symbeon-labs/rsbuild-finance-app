-- Enforce one canonical bank account identity per organization.
-- The preflight guard prevents an unsafe migration if duplicate rows appear before rollout.
do $$
begin
  if exists (
    select 1
    from public.financial_accounts
    where bank_code is not null
      and external_reference is not null
    group by organization_id, bank_code, branch_id, external_reference
    having count(*) > 1
  ) then
    raise exception 'Duplicate financial account identities exist; reconcile them before applying this migration.';
  end if;
end
$$;

create unique index if not exists financial_accounts_org_bank_identity_unique_idx
  on public.financial_accounts (organization_id, bank_code, branch_id, external_reference)
  nulls not distinct
  where bank_code is not null and external_reference is not null;

comment on index public.financial_accounts_org_bank_identity_unique_idx is
  'Prevents duplicate bank account identities within an organization, including null branch identifiers.';
