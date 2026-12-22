-- Baixa com valor editável (Frente 5): confirm_bank_title_allocation ganha
-- p_amount_minor opcional. Sem ele, aloca o disponível do movimento como
-- antes. Com ele, o operador baixa parcial editado: a RPC valida na
-- transação 0 < valor <= disponível do movimento e <= saldo do título,
-- grava só esse valor na alocação e o restante do movimento permanece
-- pendente (o update de status abaixo já só concilia movimento coberto).
-- A justificativa (memória automática no exato, manual na exceção) chega
-- em p_observation pela rota e persiste na alocação.
--
-- Assinatura nova substitui a anterior: drop das duas versões de 7 args
-- para não deixar overload ambíguo no PostgREST.

drop function if exists public.confirm_bank_title_allocation(uuid, uuid, uuid, text, uuid[], text, text);
drop function if exists private.confirm_bank_title_allocation(uuid, uuid, uuid, text, uuid[], text, text);

create or replace function private.confirm_bank_title_allocation(
  p_actor_id uuid,
  p_organization_id uuid,
  p_title_id uuid,
  p_direction text,
  p_movement_ids uuid[],
  p_idempotency_key text,
  p_observation text default null,
  p_amount_minor bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_amount bigint; v_paid bigint; v_balance bigint; v_status text;
  v_name text; v_doc text; v_move record; v_used bigint;
  v_available bigint; v_alloc bigint; v_total bigint := 0; v_created int := 0;
  v_remaining_movement bigint;
  v_key text; v_existing int; v_date date;
begin
  if auth.role() <> 'service_role' then
    raise exception 'trusted backend role required' using errcode = '42501';
  end if;
  if p_actor_id is null then
    raise exception 'verified actor is required' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', p_actor_id::text, true);

  -- Alocação com lastro de extrato: owner/admin/operator podem confirmar.
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = p_actor_id
      and m.role in ('owner', 'admin', 'operator')
  ) then
    raise exception 'organization access denied' using errcode = '42501';
  end if;

  if p_direction not in ('payable', 'receivable')
     or coalesce(cardinality(p_movement_ids), 0) = 0
     or cardinality(p_movement_ids) <> (select count(distinct x) from unnest(p_movement_ids) x) then
    raise exception 'invalid_allocation_payload' using errcode = '22023';
  end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 12 then
    raise exception 'idempotency_key_required' using errcode = '22023';
  end if;
  -- Valor editável: operador baixa parcial editado dentro do saldo e do
  -- disponível do movimento; o restante do movimento segue pendente.
  if p_amount_minor is not null then
    if p_amount_minor <= 0 then
      raise exception 'invalid_allocation_amount' using errcode = '22023';
    end if;
    if cardinality(p_movement_ids) <> 1 then
      raise exception 'editable_amount_requires_single_movement' using errcode = '22023';
    end if;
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
  if v_balance <= 0 or v_status in ('paid', 'baixado', 'cancelled', 'cancelado') then
    raise exception 'title_not_open' using errcode = '23514';
  end if;

  if p_direction = 'payable' then
    select count(*) into v_existing
      from public.payable_payment_allocations
     where organization_id = p_organization_id
       and idempotency_key like p_idempotency_key || ':%';
  else
    select count(*) into v_existing
      from public.settlements
     where organization_id = p_organization_id
       and idempotency_key like p_idempotency_key || ':%';
  end if;
  if v_existing > 0 then
    return jsonb_build_object('ok', true, 'idempotent', true, 'created', 0);
  end if;

  for v_move in
    select id, transaction_date, amount_minor, direction, status
      from public.financial_records
     where organization_id = p_organization_id and id = any(p_movement_ids)
     order by id
     for update
  loop
    if v_move.status <> 'pendente' then
      raise exception 'movement_not_pending:%', v_move.id using errcode = '23514';
    end if;
    if (p_direction = 'payable' and v_move.direction::text <> 'saída')
       or (p_direction = 'receivable' and v_move.direction::text <> 'entrada') then
      raise exception 'movement_direction_mismatch:%', v_move.id using errcode = '23514';
    end if;

    if p_direction = 'payable' then
      select coalesce(sum(amount_minor), 0) into v_used
        from public.payable_payment_allocations
       where organization_id = p_organization_id
         and financial_record_id = v_move.id and status = 'confirmed';
    else
      select coalesce(sum(amount_minor), 0) into v_used
        from public.settlements
       where organization_id = p_organization_id
         and financial_record_id = v_move.id and status in ('confirmada', 'exportada');
    end if;

    v_available := v_move.amount_minor - v_used;
    if v_available <= 0 then
      raise exception 'movement_fully_allocated:%', v_move.id using errcode = '23514';
    end if;
    v_alloc := coalesce(p_amount_minor, v_available);
    if v_alloc > v_available then
      raise exception 'allocation_exceeds_movement_available' using errcode = '23514';
    end if;
    if v_alloc > v_balance then
      raise exception 'allocation_exceeds_title_balance' using errcode = '23514';
    end if;
    v_remaining_movement := v_available - v_alloc;
    v_key := p_idempotency_key || ':' || v_move.id::text;

    if p_direction = 'payable' then
      insert into public.payable_payment_allocations(
        organization_id, payable_title_id, financial_record_id, payment_date,
        amount_minor, payment_reference, observation, idempotency_key,
        status, created_by
      ) values (
        p_organization_id, p_title_id, v_move.id, v_move.transaction_date,
        v_alloc, v_doc, left(p_observation, 1000), v_key,
        'confirmed', p_actor_id
      );
    else
      insert into public.settlements(
        organization_id, receivable_title_id, document_number, customer_name,
        amount_minor, settlement_date, source_record_id, financial_record_id,
        observation, idempotency_key, status, created_by
      ) values (
        p_organization_id, p_title_id, v_doc, v_name,
        v_alloc, v_move.transaction_date, v_move.id::text, v_move.id,
        left(p_observation, 1000), v_key, 'confirmada', p_actor_id
      );
    end if;

    v_total := v_total + v_alloc;
    v_created := v_created + 1;
    v_date := greatest(coalesce(v_date, v_move.transaction_date), v_move.transaction_date);
  end loop;

  if v_created <> cardinality(p_movement_ids) then
    raise exception 'one_or_more_movements_not_found' using errcode = 'P0002';
  end if;
  if v_total > v_balance then
    raise exception 'allocation_exceeds_title_balance' using errcode = '23514';
  end if;

  if p_direction = 'payable' then
    update public.payable_titles
       set paid_amount_minor = v_paid + v_total,
           balance_minor = v_balance - v_total,
           status = case when v_balance - v_total = 0 then 'paid' else 'partially_paid' end,
           settlement_date = case when v_balance - v_total = 0 then v_date else settlement_date end,
           updated_at = now()
     where organization_id = p_organization_id and id = p_title_id;
  else
    update public.receivable_titles
       set paid_amount_minor = v_paid + v_total,
           balance_minor = v_balance - v_total,
           status = case when v_balance - v_total = 0 then 'baixado' else 'parcial' end,
           settlement_date = case when v_balance - v_total = 0 then v_date else settlement_date end,
           updated_at = now()
     where organization_id = p_organization_id and id = p_title_id;
  end if;

  update public.financial_records fr
     set status = 'conciliado', updated_at = now()
   where fr.organization_id = p_organization_id
     and fr.id = any(p_movement_ids)
     and fr.amount_minor <= (
       select coalesce(sum(z.amount_minor), 0) from (
         select a.amount_minor from public.payable_payment_allocations a
          where a.organization_id = p_organization_id and a.financial_record_id = fr.id and a.status = 'confirmed'
         union all
         select s.amount_minor from public.settlements s
          where s.organization_id = p_organization_id and s.financial_record_id = fr.id and s.status in ('confirmada', 'exportada')
       ) z
     );

  return jsonb_build_object(
    'ok', true, 'idempotent', false, 'created', v_created,
    'allocatedMinor', v_total, 'remainingTitleMinor', v_balance - v_total,
    'remainingMovementMinor', v_remaining_movement,
    'editedAmount', p_amount_minor is not null
  );
end $$;

revoke all on function private.confirm_bank_title_allocation(uuid, uuid, uuid, text, uuid[], text, text, bigint) from public, anon, authenticated;
grant execute on function private.confirm_bank_title_allocation(uuid, uuid, uuid, text, uuid[], text, text, bigint) to service_role;

create or replace function public.confirm_bank_title_allocation(
  p_actor_id uuid,
  p_organization_id uuid,
  p_title_id uuid,
  p_direction text,
  p_movement_ids uuid[],
  p_idempotency_key text,
  p_observation text default null,
  p_amount_minor bigint default null
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, private
as $$
  select private.confirm_bank_title_allocation(
    p_actor_id, p_organization_id, p_title_id, p_direction,
    p_movement_ids, p_idempotency_key, p_observation, p_amount_minor
  );
$$;

revoke all on function public.confirm_bank_title_allocation(uuid, uuid, uuid, text, uuid[], text, text, bigint) from public, anon, authenticated;
grant execute on function public.confirm_bank_title_allocation(uuid, uuid, uuid, text, uuid[], text, text, bigint) to service_role;
