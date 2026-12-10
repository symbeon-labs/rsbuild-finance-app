-- Estorno transacional de alocações/baixas (PR-R2 da spec de reconciliação).
-- 1) settlements ganha reversed_at/reversed_by + integridade, espelhando
--    payable_payment_allocations.
-- 2) RPC reverse_bank_title_allocation reverte alocação inteira
--    (receber→settlements, pagar→payable_payment_allocations), recalcula
--    saldo/status do título e rebaixa o movimento bancário se ficar
--    sub-alocado. Cobre também baixas manuais (financial_record_id NULL).

alter table public.settlements
  add column if not exists reversed_at timestamptz,
  add column if not exists reversed_by uuid references auth.users(id);

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'settlements_reversal_integrity'
  ) then
    alter table public.settlements
      add constraint settlements_reversal_integrity check (
        (status <> 'estornada' and reversed_at is null and reversed_by is null)
        or (status = 'estornada' and reversed_at is not null and reversed_by is not null)
      );
  end if;
end $$;

comment on column public.settlements.reversed_at is 'Data/hora do estorno da baixa';
comment on column public.settlements.reversed_by is 'Usuário que estornou a baixa';

create or replace function public.reverse_bank_title_allocation(
  p_organization_id uuid,
  p_direction text,
  p_settlement_id uuid,
  p_justification text
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_record record;
  v_amount bigint;
  v_paid bigint;
  v_balance bigint;
  v_status text;
  v_title_id uuid;
  v_financial_record_id uuid;
  v_active_minor bigint;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if p_direction not in ('payable', 'receivable') then
    raise exception 'invalid_direction' using errcode = '22023';
  end if;
  if p_settlement_id is null then
    raise exception 'settlement_id_required' using errcode = '22023';
  end if;
  if p_justification is null or length(trim(p_justification)) < 10 then
    raise exception 'justification_required' using errcode = '22023';
  end if;

  if p_direction = 'payable' then
    select a.id, a.payable_title_id as title_id, a.financial_record_id,
           a.amount_minor, a.status, a.payment_date
      into v_record
      from public.payable_payment_allocations a
     where a.organization_id = p_organization_id and a.id = p_settlement_id
     for update;

    if v_record.id is null then
      raise exception 'allocation_not_found' using errcode = 'P0002';
    end if;
    if v_record.status = 'reversed' then
      return jsonb_build_object('ok', true, 'idempotent', true, 'reversed', false);
    end if;

    -- Baixas já exportadas ao ERP não podem ser estornadas localmente.
    -- (payable allocations não têm status exportada; proteção equivalente
    --  fica a cargo do fluxo de exportação.)

    update public.payable_payment_allocations
       set status = 'reversed', reversed_at = now(), reversed_by = auth.uid()
     where organization_id = p_organization_id and id = p_settlement_id;

    select amount_minor, paid_amount_minor,
           coalesce(balance_minor, amount_minor - paid_amount_minor), status
      into v_amount, v_paid, v_balance, v_status
      from public.payable_titles
     where organization_id = p_organization_id and id = v_record.title_id
     for update;

    v_balance := v_balance + v_record.amount_minor;
    v_paid := v_paid - v_record.amount_minor;

    update public.payable_titles
       set paid_amount_minor = v_paid,
           balance_minor = v_balance,
           status = case
             when v_balance >= v_amount then 'open'
             when v_balance = 0 then 'paid'
             else 'partially_paid'
           end,
           settlement_date = case when v_balance >= v_amount then null else settlement_date end,
           updated_at = now()
     where organization_id = p_organization_id and id = v_record.title_id;

    v_financial_record_id := v_record.financial_record_id;
    v_title_id := v_record.title_id;
  else
    select s.id, s.receivable_title_id as title_id, s.financial_record_id,
           s.amount_minor, s.status, s.settlement_date
      into v_record
      from public.settlements s
     where s.organization_id = p_organization_id and s.id = p_settlement_id
     for update;

    if v_record.id is null then
      raise exception 'settlement_not_found' using errcode = 'P0002';
    end if;
    if v_record.status = 'estornada' then
      return jsonb_build_object('ok', true, 'idempotent', true, 'reversed', false);
    end if;
    if v_record.status = 'exportada' then
      raise exception 'settlement_exported' using errcode = '23514';
    end if;

    update public.settlements
       set status = 'estornada', reversed_at = now(), reversed_by = auth.uid(),
           observation = left(coalesce(observation || ' | ', '') || 'ESTORNO: ' || p_justification, 2000)
     where organization_id = p_organization_id and id = p_settlement_id;

    select amount_minor, paid_amount_minor,
           coalesce(balance_minor, amount_minor - paid_amount_minor), status
      into v_amount, v_paid, v_balance, v_status
      from public.receivable_titles
     where organization_id = p_organization_id and id = v_record.title_id
     for update;

    v_balance := v_balance + v_record.amount_minor;
    v_paid := v_paid - v_record.amount_minor;

    update public.receivable_titles
       set paid_amount_minor = v_paid,
           balance_minor = v_balance,
           status = case
             when v_balance >= v_amount then 'pendente'
             when v_balance = 0 then 'baixado'
             else 'parcial'
           end,
           settlement_date = case when v_balance >= v_amount then null else settlement_date end,
           updated_at = now()
     where organization_id = p_organization_id and id = v_record.title_id;

    v_financial_record_id := v_record.financial_record_id;
    v_title_id := v_record.title_id;
  end if;

  -- Rebaixa o movimento bancário se ele deixou de estar totalmente coberto
  -- por alocações ativas. Baixas manuais (financial_record_id NULL) não
  -- afetam nenhum movimento.
  if v_financial_record_id is not null then
    if p_direction = 'payable' then
      select coalesce(sum(a.amount_minor), 0) into v_active_minor
        from public.payable_payment_allocations a
       where a.organization_id = p_organization_id
         and a.financial_record_id = v_financial_record_id
         and a.status = 'confirmed';
    else
      select coalesce(sum(s.amount_minor), 0) into v_active_minor
        from public.settlements s
       where s.organization_id = p_organization_id
         and s.financial_record_id = v_financial_record_id
         and s.status in ('confirmada', 'exportada');
    end if;

    update public.financial_records fr
       set status = 'pendente', updated_at = now()
     where fr.organization_id = p_organization_id
       and fr.id = v_financial_record_id
       and fr.status = 'conciliado'
       and fr.amount_minor > v_active_minor;
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'reversed', true,
    'settlementId', p_settlement_id,
    'titleId', v_title_id,
    'reversedMinor', v_record.amount_minor
  );
end $$;

revoke all on function public.reverse_bank_title_allocation(uuid, text, uuid, text) from public, anon;
grant execute on function public.reverse_bank_title_allocation(uuid, text, uuid, text) to authenticated;
