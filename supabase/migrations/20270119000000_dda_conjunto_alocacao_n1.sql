-- DDA N:1 com título aberto — alocação transacional do conjunto.
--
-- Fecha o buraco nomeado no #449: conjunto candidato que soma o
-- movimento DDA ao centavo mas contém título aberto não baixava (a
-- alocação era 1 movimento -> 1 título e agregado era bloqueado).
--
-- Regras, todas no banco, numa transação só:
-- 1. Um movimento DDA de saída, pendente, sem decisão nem alocação
--    ativa, casa com 1..8 títulos a pagar da mesma organização.
-- 2. Título já liquidado entra como conferência do conjunto (sem nova
--    baixa, sem linha no retorno Omie); título aberto baixa pelo saldo
--    integral (alocação executada, essa sim entra no retorno).
--    Conjunto só de liquidados NÃO passa aqui: continua na conferência
--    separada (apply_reconciliation_decisions_trusted).
-- 3. Soma exata ao centavo: comparação dos liquidados (principal +
--    juros + multa - desconto, ou pago registrado) + saldo dos abertos
--    = valor do movimento. Divergência não baixa nada.
-- 4. Anti dupla baixa/reuso: título com conferência ativa em outro
--    movimento, liquidado com baixa local ativa, movimento já decidido
--    ou já alocado bloqueiam com erro nomeado. A decisão do conjunto
--    (evidence_title_ids) trava o reuso posterior de qualquer título.
-- 5. Idempotente: mesma chave + mesmo movimento + mesmos títulos
--    abertos devolve o resultado sem duplicar; chave reusada em outro
--    conjunto é conflito nomeado. Alocação estornada não conta como
--    idempotência (re-baixa pós-reversão exige desfazer a decisão).
-- 6. Auditoria com ator nomeado (nome/papel/e-mail resolvidos no
--    servidor) e decisão append-only do conjunto inteiro.

create or replace function private.confirm_dda_set_allocation(
  p_actor_id uuid,
  p_organization_id uuid,
  p_financial_record_id uuid,
  p_title_ids uuid[],
  p_idempotency_key text,
  p_observation text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_role public.rsbuild_member_role;
  v_record public.financial_records%rowtype;
  v_title public.payable_titles%rowtype;
  v_title_id uuid;
  v_balance bigint;
  v_comparison bigint;
  v_set_total bigint := 0;
  v_open_total bigint := 0;
  v_settled_total bigint := 0;
  v_open_ids uuid[] := '{}';
  v_settled_ids uuid[] := '{}';
  v_existing int;
  v_existing_total bigint;
  v_existing_match boolean;
  v_created int := 0;
  v_decision_id uuid;
  v_actor_name text;
  v_actor_email text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'trusted backend role required' using errcode = '42501';
  end if;
  if p_actor_id is null or p_organization_id is null
     or p_financial_record_id is null then
    raise exception 'verified actor, organization and movement are required'
      using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', p_actor_id::text, true);

  select m.role into v_role
    from public.organization_memberships m
   where m.organization_id = p_organization_id
     and m.user_id = p_actor_id;
  if not found or v_role not in ('owner', 'admin', 'operator') then
    raise exception 'organization access denied' using errcode = '42501';
  end if;

  if coalesce(cardinality(p_title_ids), 0) < 1
     or cardinality(p_title_ids) > 8
     or cardinality(p_title_ids) <> (select count(distinct x) from unnest(p_title_ids) x) then
    raise exception 'invalid_dda_set_payload' using errcode = '22023';
  end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 12 then
    raise exception 'idempotency_key_required' using errcode = '22023';
  end if;

  -- Idempotência só sobre alocação ativa e escopada (mesmo movimento e
  -- títulos abertos contidos no conjunto pedido), antes das travas de
  -- estado: replay pós-sucesso devolve o resultado, nunca baixa de novo.
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':dda-set-allocation:' || p_idempotency_key, 0));
  select count(*), coalesce(sum(amount_minor), 0),
         coalesce(bool_and(financial_record_id = p_financial_record_id
                   and payable_title_id = any(p_title_ids)), false)
    into v_existing, v_existing_total, v_existing_match
    from public.payable_payment_allocations
   where organization_id = p_organization_id
     and status = 'confirmed' and reversed_at is null
     and idempotency_key like p_idempotency_key || ':%';
  if v_existing > 0 then
    if v_existing_match then
      return jsonb_build_object('ok', true, 'idempotent', true, 'created', 0,
        'allocatedMinor', v_existing_total);
    end if;
    raise exception 'idempotency_key_conflict' using errcode = '23505';
  end if;

  select * into v_record
    from public.financial_records fr
   where fr.id = p_financial_record_id
     and fr.organization_id = p_organization_id
   for update;
  if not found then
    raise exception 'financial record not found in organization' using errcode = 'P0002';
  end if;
  if v_record.direction <> 'saída' then
    raise exception 'dda_set_direction_mismatch: DDA set settles payable titles from an outflow'
      using errcode = '22023';
  end if;
  if not private.is_aggregate_bank_description(v_record.description)
     or regexp_replace(
          translate(upper(coalesce(v_record.description, '')),
            'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'AAAAAEEEEIIIIOOOOOUUUUCN'),
          '\s+', ' ', 'g') !~ '\yDDA\y' then
    raise exception 'dda_set_requires_dda_movement: movement is not a DDA aggregate'
      using errcode = '22023';
  end if;
  if v_record.status <> 'pendente' then
    raise exception 'movement_not_pending:%', v_record.id using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reconciliation_decisions prior
     where prior.organization_id = p_organization_id
       and prior.financial_record_id = p_financial_record_id
       and prior.decision_type in ('manual_match', 'erp_match')
       and not exists (
         select 1 from public.reconciliation_decisions later
          where later.organization_id = prior.organization_id
            and later.financial_record_id = prior.financial_record_id
            and later.decision_sequence > prior.decision_sequence
       )
  ) then
    raise exception 'movement_already_decided: bank movement already has an active decision'
      using errcode = '23505';
  end if;
  if exists (
    select 1 from public.payable_payment_allocations a
     where a.organization_id = p_organization_id
       and a.financial_record_id = p_financial_record_id
       and a.status = 'confirmed' and a.reversed_at is null
  ) or exists (
    select 1 from public.settlements s
     where s.organization_id = p_organization_id
       and s.financial_record_id = p_financial_record_id
       and s.status in ('confirmada', 'exportada') and s.reversed_at is null
  ) then
    raise exception 'movement_already_allocated: bank movement already has an active allocation'
      using errcode = '23505';
  end if;

  -- Valida o conjunto inteiro antes de gravar qualquer linha: um título
  -- inválido derruba a transação e nada baixa pela metade.
  foreach v_title_id in array (
    select array_agg(x order by x) from unnest(p_title_ids) x)
  loop
    perform pg_advisory_xact_lock(hashtextextended(
      p_organization_id::text || ':conference-title:' || v_title_id::text, 0));
    select * into v_title
      from public.payable_titles p
     where p.id = v_title_id and p.organization_id = p_organization_id
     for update;
    if not found then
      raise exception 'payable title not found in organization' using errcode = 'P0002';
    end if;
    if v_title.status = 'cancelled' then
      raise exception 'dda_set_title_cancelled:%', v_title_id using errcode = '23514';
    end if;

    if exists (
      select 1
        from public.reconciliation_decisions conf
       where conf.organization_id = p_organization_id
         and conf.financial_record_id <> p_financial_record_id
         and conf.decision_type in ('manual_match', 'erp_match')
         and (conf.payable_title_id = v_title_id
              or conf.evidence_title_ids @> jsonb_build_array(v_title_id::text))
         and not exists (
           select 1 from public.reconciliation_decisions later
            where later.organization_id = conf.organization_id
              and later.financial_record_id = conf.financial_record_id
              and later.decision_sequence > conf.decision_sequence
         )
    ) then
      raise exception 'title_already_conferenced:%', v_title_id using errcode = '23505';
    end if;

    v_balance := coalesce(v_title.balance_minor,
      v_title.amount_minor - coalesce(v_title.paid_amount_minor, 0));
    if v_title.status = 'paid' or v_balance <= 0 then
      if v_title.status <> 'paid' or v_balance > 0 then
        raise exception 'dda_set_title_inconsistent:%', v_title_id using errcode = '23514';
      end if;
      if exists (
        select 1 from public.payable_payment_allocations a
         where a.organization_id = p_organization_id
           and a.payable_title_id = v_title_id
           and a.status = 'confirmed' and a.reversed_at is null
      ) then
        raise exception 'title_has_active_settlement:%', v_title_id using errcode = '23505';
      end if;
      v_comparison := case
        when coalesce(v_title.settlement_interest_minor, 0)
           + coalesce(v_title.settlement_fine_minor, 0)
           + coalesce(v_title.settlement_discount_minor, 0) > 0
        then v_title.amount_minor
           + coalesce(v_title.settlement_interest_minor, 0)
           + coalesce(v_title.settlement_fine_minor, 0)
           - coalesce(v_title.settlement_discount_minor, 0)
        else coalesce(nullif(v_title.paid_amount_minor, 0), v_title.amount_minor)
      end;
      if v_comparison <= 0 then
        raise exception 'dda_set_title_inconsistent:%', v_title_id using errcode = '23514';
      end if;
      v_settled_ids := v_settled_ids || v_title_id;
      v_settled_total := v_settled_total + v_comparison;
      v_set_total := v_set_total + v_comparison;
    else
      if v_title.status not in ('open', 'partially_paid') then
        raise exception 'title_not_open:%', v_title_id using errcode = '23514';
      end if;
      v_open_ids := v_open_ids || v_title_id;
      v_open_total := v_open_total + v_balance;
      v_set_total := v_set_total + v_balance;
    end if;
  end loop;

  if coalesce(cardinality(v_open_ids), 0) = 0 then
    raise exception 'dda_set_all_settled_use_conference: settled-only set confirms as conference, without settlement'
      using errcode = '22023';
  end if;
  if v_set_total <> v_record.amount_minor then
    raise exception 'dda_set_amount_mismatch: set total % differs from bank movement %',
      v_set_total, v_record.amount_minor using errcode = '23514';
  end if;

  -- Baixa executada só dos abertos, pelo saldo integral de cada um.
  foreach v_title_id in array v_open_ids
  loop
    select * into v_title
      from public.payable_titles p
     where p.id = v_title_id and p.organization_id = p_organization_id;
    v_balance := coalesce(v_title.balance_minor,
      v_title.amount_minor - coalesce(v_title.paid_amount_minor, 0));
    insert into public.payable_payment_allocations(
      organization_id, payable_title_id, financial_record_id, payment_date,
      amount_minor, payment_reference, observation, idempotency_key,
      status, created_by
    ) values (
      p_organization_id, v_title_id, p_financial_record_id,
      v_record.transaction_date, v_balance, v_title.document_number,
      left(p_observation, 1000),
      p_idempotency_key || ':' || v_title_id::text,
      'confirmed', p_actor_id
    );
    update public.payable_titles
       set paid_amount_minor = coalesce(paid_amount_minor, 0) + v_balance,
           balance_minor = 0,
           status = 'paid',
           settlement_date = v_record.transaction_date,
           updated_at = now()
     where organization_id = p_organization_id and id = v_title_id;
    v_created := v_created + 1;
  end loop;

  -- Decisão do conjunto inteiro (abertos baixados + liquidados
  -- conferidos): trava reuso de qualquer título e concilia o movimento.
  -- O retorno Omie lê as alocações executadas e ignora esta decisão
  -- porque o movimento já tem baixa; liquidado nunca vira linha.
  insert into public.reconciliation_decisions (
    organization_id, financial_record_id, payable_title_id,
    evidence_title_ids, decision_type, counterpart_label,
    justification, actor_id
  ) values (
    p_organization_id, p_financial_record_id, p_title_ids[1],
    to_jsonb(p_title_ids), 'manual_match',
    left(format('Conjunto DDA · %s título(s) Omie · %s baixa(s) executada(s), %s conferência(s) de liquidado',
      cardinality(p_title_ids), cardinality(v_open_ids),
      coalesce(cardinality(v_settled_ids), 0)), 200),
    left(p_observation, 2000),
    p_actor_id
  ) returning id into v_decision_id;

  update public.financial_records
     set status = 'conciliado', updated_at = now()
   where id = p_financial_record_id
     and organization_id = p_organization_id
     and status = 'pendente';

  select coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
         u.email
    into v_actor_name, v_actor_email
    from auth.users u
   where u.id = p_actor_id;

  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata
  ) values (
    p_organization_id, p_actor_id, 'dda_set_allocation.confirmed',
    'financial_record', p_financial_record_id::text,
    jsonb_build_object(
      'actorName', v_actor_name,
      'actorEmail', v_actor_email,
      'actorRole', v_role,
      'decisionId', v_decision_id,
      'titleIds', to_jsonb(p_title_ids),
      'settledTitleIds', to_jsonb(v_settled_ids),
      'openTitleIds', to_jsonb(v_open_ids),
      'movementAmountMinor', v_record.amount_minor,
      'allocatedMinor', v_open_total,
      'conferencedMinor', v_settled_total,
      'idempotencyKey', p_idempotency_key,
      'financialLedgerMutated', true
    )
  );

  return jsonb_build_object(
    'ok', true, 'idempotent', false, 'created', v_created,
    'decisionId', v_decision_id,
    'allocatedMinor', v_open_total,
    'conferencedMinor', v_settled_total,
    'settledCount', coalesce(cardinality(v_settled_ids), 0),
    'openCount', cardinality(v_open_ids)
  );
end $$;

revoke all on function private.confirm_dda_set_allocation(uuid, uuid, uuid, uuid[], text, text)
  from public, anon, authenticated;
grant execute on function private.confirm_dda_set_allocation(uuid, uuid, uuid, uuid[], text, text)
  to service_role;

create or replace function public.confirm_dda_set_allocation(
  p_actor_id uuid,
  p_organization_id uuid,
  p_financial_record_id uuid,
  p_title_ids uuid[],
  p_idempotency_key text,
  p_observation text default null
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, private
as $$
  select private.confirm_dda_set_allocation(
    p_actor_id, p_organization_id, p_financial_record_id, p_title_ids,
    p_idempotency_key, p_observation
  );
$$;

revoke all on function public.confirm_dda_set_allocation(uuid, uuid, uuid, uuid[], text, text)
  from public, anon, authenticated;
grant execute on function public.confirm_dda_set_allocation(uuid, uuid, uuid, uuid[], text, text)
  to service_role;

comment on function public.confirm_dda_set_allocation(uuid, uuid, uuid, uuid[], text, text) is
  'Alocação transacional N:1 de conjunto DDA: 1 movimento -> N títulos a pagar somando exato ao centavo; aberto baixa pelo saldo, liquidado só confere no conjunto, decisão e auditoria com ator nomeado na mesma transação. Conjunto só de liquidados usa a conferência separada.';
