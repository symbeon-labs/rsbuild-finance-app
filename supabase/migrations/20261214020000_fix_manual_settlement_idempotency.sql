-- Trusted boundary para baixa manual (correção pós-review da PR #228).
-- As funções anteriores eram security invoker concedidas a authenticated:
-- callable diretamente via PostgREST, contornando o gate owner/admin da API,
-- e falhavam em payable_titles/payable_payment_allocations (sem grants de
-- escrita para authenticated). Segue o padrão commit_financial_import_trusted:
-- private.* security definer só executável por service_role; wrapper público
-- idem; a rota Next.js valida identidade/membership e invoca via admin client.

drop function if exists public.confirm_manual_settlement(uuid, uuid, text, bigint, date, text, text);

create or replace function private.confirm_manual_settlement(
  p_actor_id uuid,
  p_organization_id uuid,
  p_title_id uuid,
  p_direction text,
  p_amount_minor bigint,
  p_date date,
  p_justification text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_amount bigint;
  v_paid bigint;
  v_balance bigint;
  v_status text;
  v_name text;
  v_doc text;
  v_settlement_id uuid;
  v_existing record;
  v_existing_count integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'trusted backend role required' using errcode = '42501';
  end if;
  if p_actor_id is null then
    raise exception 'verified actor is required' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', p_actor_id::text, true);

  -- Baixa manual não tem lastro de extrato: alçada owner/admin no banco.
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = p_actor_id
      and m.role in ('owner', 'admin')
  ) then
    raise exception 'organization access denied' using errcode = '42501';
  end if;

  if p_direction is null or p_direction not in ('payable', 'receivable') then
    raise exception 'invalid_direction' using errcode = '22023';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if p_date is null then
    raise exception 'settlement_date_required' using errcode = '22023';
  end if;
  if p_justification is null or length(trim(p_justification)) < 10 then
    raise exception 'justification_required' using errcode = '22023';
  end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 12 then
    raise exception 'idempotency_key_required' using errcode = '22023';
  end if;

  if p_direction = 'payable' then
    select amount_minor, paid_amount_minor,
           coalesce(balance_minor, amount_minor - paid_amount_minor),
           status, supplier_name, document_number
      into v_amount, v_paid, v_balance, v_status, v_name, v_doc
      from public.payable_titles
     where organization_id = p_organization_id and id = p_title_id
     for update;
  else
    select amount_minor, paid_amount_minor,
           coalesce(balance_minor, amount_minor - paid_amount_minor),
           status, customer_name, document_number
      into v_amount, v_paid, v_balance, v_status, v_name, v_doc
      from public.receivable_titles
     where organization_id = p_organization_id and id = p_title_id
       and legacy_migrated_at is null and coalesce(category, '') <> 'payable'
     for update;
  end if;

  if v_amount is null then
    raise exception 'title_not_found' using errcode = 'P0002';
  end if;

  -- Idempotency is organization-wide across both settlement directions.
  -- Serialize the key before checking either table to prevent cross-title races.
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':manual-settlement:' || p_idempotency_key, 0
  ));

  select count(*) into v_existing_count
    from (
      select a.id
        from public.payable_payment_allocations a
       where a.organization_id = p_organization_id and a.idempotency_key = p_idempotency_key
      union all
      select s.id
        from public.settlements s
       where s.organization_id = p_organization_id and s.idempotency_key = p_idempotency_key
    ) x;

  select x.id, x.title_id, x.amount_minor, x.direction
    into v_existing
    from (
      select a.id, a.payable_title_id as title_id, a.amount_minor, 'payable'::text as direction
        from public.payable_payment_allocations a
       where a.organization_id = p_organization_id and a.idempotency_key = p_idempotency_key
      union all
      select s.id, s.receivable_title_id as title_id, s.amount_minor, 'receivable'::text as direction
        from public.settlements s
       where s.organization_id = p_organization_id and s.idempotency_key = p_idempotency_key
    ) x
   limit 1;

  if coalesce(v_existing_count, 0) > 1 then
    raise exception 'idempotency_key_conflict' using errcode = '23505';
  end if;

  if v_existing.id is not null then
    if v_existing.title_id = p_title_id
       and v_existing.amount_minor = p_amount_minor
       and v_existing.direction = p_direction then
      return jsonb_build_object('ok', true, 'idempotent', true, 'created', 0);
    end if;
    raise exception 'idempotency_key_conflict' using errcode = '23505';
  end if;

  if v_balance <= 0 or v_status in ('paid', 'baixado', 'cancelled', 'cancelado') then
    raise exception 'title_not_open' using errcode = '23514';
  end if;
  if p_amount_minor > v_balance then
    raise exception 'settlement_exceeds_title_balance' using errcode = '23514';
  end if;

  if p_direction = 'payable' then
    insert into public.payable_payment_allocations(
      organization_id, payable_title_id, financial_record_id, payment_date,
      amount_minor, payment_reference, observation, idempotency_key,
      settlement_origin, status, created_by
    ) values (
      p_organization_id, p_title_id, null, p_date,
      p_amount_minor, null, left(p_justification, 1000), p_idempotency_key,
      'manual', 'confirmed', p_actor_id
    )
    returning id into v_settlement_id;

    update public.payable_titles
       set paid_amount_minor = v_paid + p_amount_minor,
           balance_minor = v_balance - p_amount_minor,
           status = case when v_balance - p_amount_minor = 0 then 'paid' else 'partially_paid' end,
           settlement_date = case when v_balance - p_amount_minor = 0 then p_date else settlement_date end,
           updated_at = now()
     where organization_id = p_organization_id and id = p_title_id;
  else
    insert into public.settlements(
      organization_id, receivable_title_id, document_number, customer_name,
      amount_minor, settlement_date, source_record_id, financial_record_id,
      observation, idempotency_key, settlement_origin, status, created_by
    ) values (
      p_organization_id, p_title_id, v_doc, v_name,
      p_amount_minor, p_date, null, null,
      left(p_justification, 2000), p_idempotency_key, 'manual', 'confirmada', p_actor_id
    )
    returning id into v_settlement_id;

    update public.receivable_titles
       set paid_amount_minor = v_paid + p_amount_minor,
           balance_minor = v_balance - p_amount_minor,
           status = case when v_balance - p_amount_minor = 0 then 'baixado' else 'parcial' end,
           settlement_date = case when v_balance - p_amount_minor = 0 then p_date else settlement_date end,
           updated_at = now()
     where organization_id = p_organization_id and id = p_title_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'created', 1,
    'allocationId', v_settlement_id,
    'allocatedMinor', p_amount_minor,
    'remainingTitleMinor', v_balance - p_amount_minor
  );
end $$;

revoke all on function private.confirm_manual_settlement(uuid, uuid, uuid, text, bigint, date, text, text) from public, anon, authenticated;
grant execute on function private.confirm_manual_settlement(uuid, uuid, uuid, text, bigint, date, text, text) to service_role;

-- Wrapper público invoker: só service_role executa; browsers não alcançam.
create or replace function public.confirm_manual_settlement(
  p_actor_id uuid,
  p_organization_id uuid,
  p_title_id uuid,
  p_direction text,
  p_amount_minor bigint,
  p_date date,
  p_justification text,
  p_idempotency_key text
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, private
as $$
  select private.confirm_manual_settlement(
    p_actor_id, p_organization_id, p_title_id, p_direction,
    p_amount_minor, p_date, p_justification, p_idempotency_key
  );
$$;

revoke all on function public.confirm_manual_settlement(uuid, uuid, uuid, text, bigint, date, text, text) from public, anon, authenticated;
grant execute on function public.confirm_manual_settlement(uuid, uuid, uuid, text, bigint, date, text, text) to service_role;
