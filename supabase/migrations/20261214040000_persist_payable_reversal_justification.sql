-- Preserve the required justification on payable allocation reversals.
-- Receivable reversals already persist it in settlements.observation; payables
-- must retain the same audit evidence on payable_payment_allocations.observation.
-- Trusted boundary + correções de reversão (review PR #229).
-- 1) reverse_bank_title_allocation migra para private.* security definer
--    executável só por service_role (mesmo padrão do import trusted):
--    elimina chamada direta via PostgREST e enforce owner/admin no banco.
-- 2) paid_amount_minor NÃO é derivado apenas de alocações (títulos podem
--    chegar pagos via importação), então a reversão subtrai com guardas:
--    paid nunca fica negativo e paid+balance=amount é preservado.
-- 3) Títulos cancelados não reabrem: status terminal é preservado.
-- 4) settlement_date zera na reversão (só tem significado quando quitado).

drop function if exists public.reverse_bank_title_allocation(uuid, text, uuid, text);

create or replace function private.reverse_bank_title_allocation(
  p_actor_id uuid,
  p_organization_id uuid,
  p_direction text,
  p_settlement_id uuid,
  p_justification text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_record record;
  v_amount bigint;
  v_paid bigint;
  v_new_paid bigint;
  v_new_balance bigint;
  v_status text;
  v_title_id uuid;
  v_financial_record_id uuid;
  v_active_minor bigint;
begin
  if auth.role() <> 'service_role' then
    raise exception 'trusted backend role required' using errcode = '42501';
  end if;
  if p_actor_id is null then
    raise exception 'verified actor is required' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', p_actor_id::text, true);

  -- Estorno é destrutivo sobre saldo: alçada owner/admin no banco.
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
  if p_settlement_id is null then
    raise exception 'settlement_id_required' using errcode = '22023';
  end if;
  if p_justification is null or length(trim(p_justification)) < 10 then
    raise exception 'justification_required' using errcode = '22023';
  end if;

  if p_direction = 'payable' then
    select a.id, a.payable_title_id as title_id, a.financial_record_id,
           a.amount_minor, a.status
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

    update public.payable_payment_allocations
       set status = 'reversed', reversed_at = now(), reversed_by = p_actor_id,
           observation = left(coalesce(nullif(observation, '') || ' | ', '') || 'ESTORNO: ' || p_justification, 1000)
     where organization_id = p_organization_id and id = p_settlement_id;
  else
    select s.id, s.receivable_title_id as title_id, s.financial_record_id,
           s.amount_minor, s.status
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
       set status = 'estornada', reversed_at = now(), reversed_by = p_actor_id,
           observation = left(coalesce(observation || ' | ', '') || 'ESTORNO: ' || p_justification, 2000)
     where organization_id = p_organization_id and id = p_settlement_id;
  end if;

  v_title_id := v_record.title_id;
  v_financial_record_id := v_record.financial_record_id;

  -- Alocações legadas sem título vinculado: reverte só o registro.
  if v_title_id is not null then
    if p_direction = 'payable' then
      select amount_minor, paid_amount_minor, status
        into v_amount, v_paid, v_status
        from public.payable_titles
       where organization_id = p_organization_id and id = v_title_id
       for update;
    else
      select amount_minor, paid_amount_minor, status
        into v_amount, v_paid, v_status
        from public.receivable_titles
       where organization_id = p_organization_id and id = v_title_id
       for update;
    end if;

    if v_amount is null then
      raise exception 'title_not_found' using errcode = 'P0002';
    end if;

    -- Subtrai com guarda: paid nunca fica negativo. Se a baixa nunca foi
    -- refletida no título (dado legado inconsistente), falha em vez de
    -- corromper o saldo.
    v_new_paid := coalesce(v_paid, 0) - v_record.amount_minor;
    if v_new_paid < 0 then
      raise exception 'settlement_not_reflected_in_title' using errcode = '23514';
    end if;
    v_new_balance := v_amount - v_new_paid;

    if p_direction = 'payable' then
      update public.payable_titles
         set paid_amount_minor = v_new_paid,
             balance_minor = v_new_balance,
             status = case
               when v_status in ('cancelled') then v_status
               when v_new_balance >= v_amount then 'open'
               when v_new_balance = 0 then 'paid'
               else 'partially_paid'
             end,
             settlement_date = null,
             updated_at = now()
       where organization_id = p_organization_id and id = v_title_id;
    else
      update public.receivable_titles
         set paid_amount_minor = v_new_paid,
             balance_minor = v_new_balance,
             status = case
               when v_status in ('cancelado', 'cancelled') then v_status
               when v_new_balance >= v_amount then 'pendente'
               when v_new_balance = 0 then 'baixado'
               else 'parcial'
             end,
             settlement_date = null,
             updated_at = now()
       where organization_id = p_organization_id and id = v_title_id;
    end if;
  end if;

  -- Rebaixa o movimento bancário se ele deixou de estar totalmente coberto
  -- por alocações ativas. Baixas manuais (financial_record_id NULL) e
  -- alocações legadas sem título não afetam nenhum movimento.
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

revoke all on function private.reverse_bank_title_allocation(uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function private.reverse_bank_title_allocation(uuid, uuid, text, uuid, text) to service_role;

-- Wrapper público invoker: só service_role executa.
create or replace function public.reverse_bank_title_allocation(
  p_actor_id uuid,
  p_organization_id uuid,
  p_direction text,
  p_settlement_id uuid,
  p_justification text
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, private
as $$
  select private.reverse_bank_title_allocation(
    p_actor_id, p_organization_id, p_direction, p_settlement_id, p_justification
  );
$$;

revoke all on function public.reverse_bank_title_allocation(uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.reverse_bank_title_allocation(uuid, uuid, text, uuid, text) to service_role;
