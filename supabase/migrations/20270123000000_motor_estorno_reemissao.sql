-- Motor de conciliação: lote estorno/reemissão (auditoria P0, 2027-01-01).
--
-- Defeitos verificados no código e no banco antes de corrigir:
-- 1. Reemissão pós-estorno: a marca já-exportado é por id da baixa
--    (settlement:<id>/allocation:<id>); exportar -> estornar ->
--    re-baixar gera id/chave novos e a geração seguinte emitia linha
--    nova do mesmo fato para o Omie. A geração nunca marcava a baixa
--    como 'exportada' e o estorno a pagar nem lia a marca. Correção
--    sem beco sem saída: a re-baixa (vinculada, manual ou conjunto
--    DDA) de título com baixa anterior exportada+estornada herda a
--    marca (prévia mostra fora do lote; só regerar explícito escopado
--    reemite, com o aviso de duplicidade) e a reivindicação da
--    geração recusa a reemissão como rede de segurança.
-- 2. Estorno não desfazia componentes: juros/multa/desconto somados ao
--    título na baixa com composição ficavam após estornar. Agora cada
--    linha guarda sua parte (rateada entre movimentos, resto na
--    última) e o estorno subtrai exatamente ela. Linhas anteriores a
--    esta migration nascem com componente 0 (não inventado): estornar
--    baixa antiga com composição não desfaz o componente legado.
-- 3. Conferência/match sem trava de status do movimento: movimento
--    conciliado ou ignorado aceitava decisão nova. Agora match exige
--    movimento pendente (unmatch continua sobre o conciliado).
-- 4. Baixa manual sem trava de conferência: ganha a mesma
--    title_already_conferenced da baixa vinculada.
-- 5. Conjunto unitário liquidado sem caminho: DDA de um boleto só,
--    título liquidado exato, caía entre aggregate_movement_requires_set
--    (conferência unitária) e dda_set_all_settled_use_conference.
--    Conjunto de 1 título passa a ser conjunto válido na conferência.
--
-- Idempotente: colunas com if not exists, funções create or replace.

alter table public.payable_payment_allocations
  add column if not exists interest_minor bigint not null default 0
    check (interest_minor >= 0),
  add column if not exists fine_minor bigint not null default 0
    check (fine_minor >= 0),
  add column if not exists discount_minor bigint not null default 0
    check (discount_minor >= 0);

alter table public.settlements
  add column if not exists interest_minor bigint not null default 0
    check (interest_minor >= 0),
  add column if not exists fine_minor bigint not null default 0
    check (fine_minor >= 0),
  add column if not exists discount_minor bigint not null default 0
    check (discount_minor >= 0);

comment on column public.payable_payment_allocations.interest_minor is
  'Parte de juros desta linha da baixa com composição; o estorno subtrai exatamente ela do título.';
comment on column public.settlements.interest_minor is
  'Parte de juros desta linha da baixa com composição; o estorno subtrai exatamente ela do título.';

-- Herança da marca já-exportado na re-baixa pós-estorno.
create or replace function private.inherit_exported_mark(
  p_organization_id uuid,
  p_side text,
  p_title_id uuid,
  p_decision_key text,
  p_actor_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_fingerprint text;
begin
  if p_side = 'payable' then
    select e.generation_fingerprint into v_fingerprint
      from public.organization_exported_decisions e
      join public.payable_payment_allocations a
        on e.decision_key = 'allocation:' || a.id::text
     where e.organization_id = p_organization_id
       and a.organization_id = p_organization_id
       and a.payable_title_id = p_title_id
       and a.status = 'reversed'
     order by e.created_at desc
     limit 1;
  elsif p_side = 'receivable' then
    select e.generation_fingerprint into v_fingerprint
      from public.organization_exported_decisions e
      join public.settlements s
        on e.decision_key = 'settlement:' || s.id::text
     where e.organization_id = p_organization_id
       and s.organization_id = p_organization_id
       and s.receivable_title_id = p_title_id
       and s.status = 'estornada'
     order by e.created_at desc
     limit 1;
  else
    return false;
  end if;
  if v_fingerprint is null then
    return false;
  end if;
  insert into public.organization_exported_decisions
    (organization_id, decision_key, side, generation_fingerprint, created_by)
  values
    (p_organization_id, p_decision_key, p_side, v_fingerprint, p_actor_id)
  on conflict (organization_id, decision_key) do nothing;
  return true;
end $$;

revoke all on function private.inherit_exported_mark(uuid, text, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function private.inherit_exported_mark(uuid, text, uuid, text, uuid)
  to service_role;

comment on function private.inherit_exported_mark(uuid, text, uuid, text, uuid) is
  'Re-baixa de título com baixa anterior exportada e estornada herda a marca já-exportado: reemissão só pelo regerar explícito escopado.';

create or replace function public.apply_reconciliation_decisions_trusted(
  p_actor_id uuid,
  p_organization_id uuid,
  p_decisions jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_count integer := 0;
  v_item jsonb;
  v_record_id uuid;
  v_erp_id uuid;
  v_evidence_id uuid;
  v_evidence_type text;
  v_payable_id uuid;
  v_receivable_id uuid;
  v_decision_type text;
  v_role public.rsbuild_member_role;
  v_record public.financial_records%rowtype;
  v_erp public.erp_movements%rowtype;
  v_payable public.payable_titles%rowtype;
  v_receivable public.receivable_titles%rowtype;
  v_difference bigint;
  v_justification text;
  v_title_ids uuid[];
  v_title_id uuid;
  v_set_total bigint;
  v_comparison bigint;
  v_is_aggregate boolean;
begin
  if auth.role() <> 'service_role' then
    raise exception 'trusted backend role required' using errcode = '42501';
  end if;

  if p_actor_id is null or p_organization_id is null
     or jsonb_typeof(p_decisions) is distinct from 'array'
     or jsonb_array_length(p_decisions) < 1
     or jsonb_array_length(p_decisions) > 500 then
    raise exception 'invalid decision batch' using errcode = '22023';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_decisions) d(value)
     group by d.value->>'financialRecordId'
    having count(*) > 1
  ) then
    raise exception 'a batch cannot contain multiple decisions for the same bank movement' using errcode = '22023';
  end if;

  -- Mesmo título não entra em duas conferências do mesmo lote (o
  -- conjunto DDA repete o primeiro título como evidência principal:
  -- deduplica por movimento antes de contar).
  if exists (
    with batch_titles as (
      select distinct d.value->>'financialRecordId' as record_id,
             d.value->>'erpEvidenceId' as title_id
        from jsonb_array_elements(p_decisions) d(value)
       where coalesce(d.value->>'erpEvidenceType', 'movement')
             in ('payable_title', 'receivable_title')
         and coalesce(d.value->>'decisionType', '') <> 'unmatch'
      union
      select distinct d.value->>'financialRecordId',
             jsonb_array_elements_text(d.value->'evidenceTitleIds')
        from jsonb_array_elements(p_decisions) d(value)
       where jsonb_typeof(d.value->'evidenceTitleIds') = 'array'
         and coalesce(d.value->>'decisionType', '') <> 'unmatch'
    )
    select 1 from batch_titles
     where title_id is not null
     group by title_id
    having count(distinct record_id) > 1
  ) then
    raise exception 'title_already_conferenced: same title in two decisions of the batch'
      using errcode = '23505';
  end if;

  select m.role into v_role
    from public.organization_memberships m
   where m.organization_id = p_organization_id
     and m.user_id = p_actor_id;
  if not found or v_role not in ('owner', 'admin', 'operator') then
    raise exception 'organization access denied' using errcode = '42501';
  end if;

  for v_item in
    select value
      from jsonb_array_elements(p_decisions)
     order by value->>'financialRecordId', value->>'erpMovementId'
  loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'decisionType', '') not in ('manual_match', 'unmatch', 'erp_match')
       or coalesce(v_item->>'financialRecordId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
       or (coalesce(v_item->>'decisionType', '') <> 'unmatch'
           and coalesce(v_item->>'erpEvidenceType', 'movement') not in ('movement', 'payable_title', 'receivable_title'))
       or (coalesce(v_item->>'decisionType', '') <> 'unmatch'
           and coalesce(v_item->>'erpEvidenceId', v_item->>'erpMovementId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
       or (coalesce(v_item->>'decisionType', '') = 'unmatch'
           and coalesce(nullif(v_item->>'erpEvidenceId', ''), nullif(v_item->>'erpMovementId', '')) is not null)
       or length(coalesce(v_item->>'counterpartLabel', '')) > 200
       or length(coalesce(v_item->>'justification', '')) > 2000 then
      raise exception 'invalid reconciliation decision payload' using errcode = '22023';
    end if;

    v_record_id := (v_item->>'financialRecordId')::uuid;
    v_decision_type := v_item->>'decisionType';
    v_evidence_type := coalesce(v_item->>'erpEvidenceType', 'movement');
    v_evidence_id := nullif(coalesce(v_item->>'erpEvidenceId', v_item->>'erpMovementId'), '')::uuid;
    v_erp_id := case when v_evidence_type = 'movement' then v_evidence_id else null end;
    v_payable_id := case when v_evidence_type = 'payable_title' then v_evidence_id else null end;
    v_receivable_id := case when v_evidence_type = 'receivable_title' then v_evidence_id else null end;
    v_justification := nullif(btrim(v_item->>'justification'), '');
    v_title_ids := case
      when jsonb_typeof(v_item->'evidenceTitleIds') = 'array'
      then array(select (jsonb_array_elements_text(v_item->'evidenceTitleIds'))::uuid)
      else null end;
    -- Conjunto unitário é conjunto: movimento agregado (ex.: DDA de um
    -- boleto só) conferido contra 1 título liquidado exato tem caminho
    -- aqui; sem isto ele caía entre aggregate_movement_requires_set e
    -- dda_set_all_settled_use_conference, sem saída.
    if v_title_ids is not null and (
         coalesce(cardinality(v_title_ids), 0) < 1
         or cardinality(v_title_ids) <> (select count(distinct x) from unnest(v_title_ids) x)
         or v_evidence_type not in ('payable_title', 'receivable_title')
         or not (v_evidence_id = any(v_title_ids))) then
      raise exception 'invalid conference title set' using errcode = '22023';
    end if;

    select * into v_record
      from public.financial_records fr
     where fr.id = v_record_id
       and fr.organization_id = p_organization_id
     for update;
    if not found then
      raise exception 'financial record not found in organization' using errcode = 'P0002';
    end if;

    if v_decision_type = 'unmatch' then
      if not exists (
        select 1
          from public.reconciliation_decisions active_match
         where active_match.organization_id = p_organization_id
           and active_match.financial_record_id = v_record_id
           and active_match.decision_type in ('manual_match', 'erp_match')
           and not exists (
             select 1 from public.reconciliation_decisions later
              where later.organization_id = active_match.organization_id
                and later.financial_record_id = active_match.financial_record_id
                and later.decision_sequence > active_match.decision_sequence
           )
      ) then
        raise exception 'no active reconciliation decision to undo' using errcode = '23505';
      end if;

      if exists (
        select 1 from public.payable_payment_allocations a
         where a.organization_id = p_organization_id
           and a.financial_record_id = v_record_id
           and a.status = 'confirmed'
      ) or exists (
        select 1 from public.settlements s
         where s.organization_id = p_organization_id
           and s.financial_record_id = v_record_id
           and s.status in ('confirmada', 'exportada')
      ) then
        raise exception 'active allocation or settlement requires reversal before unmatch' using errcode = '23505';
      end if;
    else
      -- Match/conferência só sobre movimento pendente: conciliado já tem
      -- baixa/decisão que o cobre e ignorado foi retirado da mesa;
      -- decidir por cima duplicaria a conciliação e travaria o título
      -- numa conferência invisível (status nem mudava).
      if v_record.status <> 'pendente' then
        raise exception 'movement_not_pending:%', v_record.id using errcode = '23514';
      end if;
      v_is_aggregate := private.is_aggregate_bank_description(v_record.description);
      if v_is_aggregate and v_title_ids is null then
        raise exception 'aggregate_movement_requires_set: aggregate movement never matches title by title'
          using errcode = '22023';
      end if;
      if v_evidence_type = 'movement' then
        select * into v_erp from public.erp_movements em
         where em.id = v_evidence_id and em.organization_id = p_organization_id
         for update;
        if not found then raise exception 'ERP movement not found in organization' using errcode = 'P0002'; end if;
        if v_record.direction <> v_erp.direction then raise exception 'bank and ERP movement directions differ' using errcode = '22023'; end if;
        v_difference := abs(v_record.amount_minor - v_erp.amount_minor);
        if v_difference > 0 then
          if v_role not in ('owner', 'admin') then
            raise exception 'divergent match requires owner or admin approval' using errcode = '42501';
          end if;
          if v_justification is null then
            raise exception 'divergent match requires justification' using errcode = '22023';
          end if;
        end if;
      else
        -- Conferência (evidência título): só título já liquidado, valor
        -- exato ao centavo (composição principal+juros+multa-desconto
        -- quando registrada), título sem conferência ativa e sem baixa
        -- ativa. Aberto/parcial se resolve baixando, nunca conferindo;
        -- divergente vai para revisão humana, nunca vira conferência.
        if (v_evidence_type = 'payable_title' and v_record.direction <> 'saída')
           or (v_evidence_type = 'receivable_title' and v_record.direction <> 'entrada') then
          raise exception 'title evidence direction differs from bank movement' using errcode = '22023';
        end if;
        v_set_total := 0;
        foreach v_title_id in array (
          select array_agg(x order by x)
            from unnest(coalesce(v_title_ids, array[v_evidence_id])) x)
        loop
          perform pg_advisory_xact_lock(hashtextextended(
            p_organization_id::text || ':conference-title:' || v_title_id::text, 0));
          if v_evidence_type = 'payable_title' then
            select * into v_payable from public.payable_titles p
             where p.id = v_title_id and p.organization_id = p_organization_id
             for update;
            if not found then raise exception 'payable title not found in organization' using errcode = 'P0002'; end if;
            if v_payable.status <> 'paid'
               or coalesce(v_payable.balance_minor,
                    v_payable.amount_minor - coalesce(v_payable.paid_amount_minor, 0)) > 0 then
              raise exception 'conference_requires_settled_title: payable title is not settled'
                using errcode = '22023';
            end if;
            v_comparison := case
              when coalesce(v_payable.settlement_interest_minor, 0)
                 + coalesce(v_payable.settlement_fine_minor, 0)
                 + coalesce(v_payable.settlement_discount_minor, 0) > 0
              then v_payable.amount_minor
                 + coalesce(v_payable.settlement_interest_minor, 0)
                 + coalesce(v_payable.settlement_fine_minor, 0)
                 - coalesce(v_payable.settlement_discount_minor, 0)
              else coalesce(nullif(v_payable.paid_amount_minor, 0), v_payable.amount_minor)
            end;
            if exists (
              select 1 from public.payable_payment_allocations a
               where a.organization_id = p_organization_id
                 and a.payable_title_id = v_title_id
                 and a.status = 'confirmed' and a.reversed_at is null
            ) then
              raise exception 'title_has_active_settlement: title already has an active local settlement'
                using errcode = '23505';
            end if;
          else
            select * into v_receivable from public.receivable_titles r
             where r.id = v_title_id and r.organization_id = p_organization_id
             for update;
            if not found then raise exception 'receivable title not found in organization' using errcode = 'P0002'; end if;
            if v_receivable.status <> 'baixado'
               or coalesce(v_receivable.balance_minor,
                    v_receivable.amount_minor - coalesce(v_receivable.paid_amount_minor, 0)) > 0 then
              raise exception 'conference_requires_settled_title: receivable title is not settled'
                using errcode = '22023';
            end if;
            v_comparison := case
              when coalesce(v_receivable.settlement_interest_minor, 0)
                 + coalesce(v_receivable.settlement_fine_minor, 0)
                 + coalesce(v_receivable.settlement_discount_minor, 0) > 0
              then v_receivable.amount_minor
                 + coalesce(v_receivable.settlement_interest_minor, 0)
                 + coalesce(v_receivable.settlement_fine_minor, 0)
                 - coalesce(v_receivable.settlement_discount_minor, 0)
              else coalesce(nullif(v_receivable.paid_amount_minor, 0), v_receivable.amount_minor)
            end;
            if exists (
              select 1 from public.settlements s
               where s.organization_id = p_organization_id
                 and s.receivable_title_id = v_title_id
                 and s.status in ('confirmada', 'exportada') and s.reversed_at is null
            ) then
              raise exception 'title_has_active_settlement: title already has an active local settlement'
                using errcode = '23505';
            end if;
          end if;
          -- Unicidade ativa por título: conferência vigente (última
          -- decisão do movimento é match) bloqueia reuso em outro
          -- movimento, inclusive dentro de conjunto DDA.
          if exists (
            select 1
              from public.reconciliation_decisions prior_title_match
             where prior_title_match.organization_id = p_organization_id
               and prior_title_match.financial_record_id <> v_record_id
               and prior_title_match.decision_type in ('manual_match', 'erp_match')
               and (prior_title_match.payable_title_id = v_title_id
                    or prior_title_match.receivable_title_id = v_title_id
                    or prior_title_match.evidence_title_ids @> jsonb_build_array(v_title_id::text))
               and not exists (
                 select 1 from public.reconciliation_decisions later
                  where later.organization_id = prior_title_match.organization_id
                    and later.financial_record_id = prior_title_match.financial_record_id
                    and later.decision_sequence > prior_title_match.decision_sequence
               )
          ) then
            raise exception 'title_already_conferenced: title already has an active conference'
              using errcode = '23505';
          end if;
          v_set_total := v_set_total + v_comparison;
        end loop;
        if v_set_total <> v_record.amount_minor then
          raise exception 'conference_requires_exact_amount: conference amount differs from bank movement'
            using errcode = '22023';
        end if;
        v_difference := 0;
      end if;

      if exists (
        select 1
          from public.reconciliation_decisions prior_bank_match
         where prior_bank_match.organization_id = p_organization_id
           and prior_bank_match.financial_record_id = v_record_id
           and prior_bank_match.decision_type in ('manual_match', 'erp_match')
           and not exists (
             select 1 from public.reconciliation_decisions later
              where later.organization_id = prior_bank_match.organization_id
                and later.financial_record_id = prior_bank_match.financial_record_id
                and later.decision_sequence > prior_bank_match.decision_sequence
           )
      ) then
        raise exception 'bank movement already has an active ERP association' using errcode = '23505';
      end if;

      if v_evidence_type = 'movement' and exists (
        select 1 from public.reconciliation_decisions prior_erp_match
         where prior_erp_match.organization_id = p_organization_id
           and prior_erp_match.erp_movement_id = v_erp_id
           and prior_erp_match.decision_type in ('manual_match', 'erp_match')
           and not exists (
             select 1 from public.reconciliation_decisions later
              where later.organization_id = prior_erp_match.organization_id
                and later.financial_record_id = prior_erp_match.financial_record_id
                and later.decision_sequence > prior_erp_match.decision_sequence
           )
      ) then
        raise exception 'ERP movement is already associated with an active decision' using errcode = '23505';
      end if;
    end if;

    insert into public.reconciliation_decisions (
      organization_id, financial_record_id, erp_movement_id,
      payable_title_id, receivable_title_id, evidence_title_ids,
      decision_type, counterpart_label, justification, actor_id
    ) values (
      p_organization_id, v_record_id, v_erp_id,
      case when v_decision_type = 'unmatch' then null else v_payable_id end,
      case when v_decision_type = 'unmatch' then null else v_receivable_id end,
      case when v_decision_type = 'unmatch' or v_title_ids is null then null
           else to_jsonb(v_title_ids) end,
      v_decision_type,
      nullif(left(coalesce(v_item->>'counterpartLabel', ''), 200), ''),
      v_justification,
      p_actor_id
    );
    -- Status do movimento reflete a decisão registrada: match concilia,
    -- unmatch (reversão) volta a pendente. Histórico append-only intacto.
    update public.financial_records fr
       set status = case when v_decision_type = 'unmatch' then 'pendente' else 'conciliado' end,
           updated_at = now()
     where fr.id = v_record_id
       and fr.organization_id = p_organization_id
       and fr.status in ('pendente', 'conciliado');

    v_count := v_count + 1;
  end loop;

  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, metadata
  ) values (
    p_organization_id, p_actor_id, 'reconciliation.decision',
    'reconciliation_decision',
    jsonb_build_object(
      'insertedCount', v_count,
      'decisionTypes', (
        select jsonb_agg(distinct value->>'decisionType')
          from jsonb_array_elements(p_decisions)
      ),
      'financialLedgerMutated', true
    )
  );

  return v_count;
end;
$function$;

revoke all on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  to service_role;

create or replace function private.confirm_bank_title_allocation(
  p_actor_id uuid,
  p_organization_id uuid,
  p_title_id uuid,
  p_direction text,
  p_movement_ids uuid[],
  p_idempotency_key text,
  p_observation text default null,
  p_interest_minor bigint default 0,
  p_fine_minor bigint default 0,
  p_discount_minor bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_amount bigint; v_paid bigint; v_balance bigint; v_status text;
  v_name text; v_doc text; v_move record; v_used bigint;
  v_available bigint; v_total bigint := 0; v_created int := 0;
  v_key text; v_existing int; v_date date;
  v_existing_total bigint; v_existing_match boolean;
  v_new_id uuid; v_new_ids uuid[] := '{}';
  v_row_amount bigint; v_idx integer;
  v_dist_interest bigint; v_dist_fine bigint; v_dist_discount bigint;
  v_share_interest bigint; v_share_fine bigint; v_share_discount bigint;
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

  -- Idempotência SÓ sobre alocação ativa e escopada (mesmo título e
  -- mesmo conjunto de movimentos). Alocação estornada não conta:
  -- re-baixa pós-reversão executa de verdade. Chave reusada para outro
  -- título/movimento é conflito nomeado, nunca ok sem executar.
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':bank-allocation:' || p_idempotency_key, 0));
  if p_direction = 'payable' then
    select count(*), coalesce(sum(amount_minor), 0),
           coalesce(bool_and(payable_title_id = p_title_id
                     and financial_record_id = any(p_movement_ids)), false)
             and count(*) = cardinality(p_movement_ids)
      into v_existing, v_existing_total, v_existing_match
      from public.payable_payment_allocations
     where organization_id = p_organization_id
       and status = 'confirmed' and reversed_at is null
       and idempotency_key like p_idempotency_key || ':%';
  else
    select count(*), coalesce(sum(amount_minor), 0),
           coalesce(bool_and(receivable_title_id = p_title_id
                     and financial_record_id = any(p_movement_ids)), false)
             and count(*) = cardinality(p_movement_ids)
      into v_existing, v_existing_total, v_existing_match
      from public.settlements
     where organization_id = p_organization_id
       and status in ('confirmada', 'exportada') and reversed_at is null
       and idempotency_key like p_idempotency_key || ':%';
  end if;
  if v_existing > 0 then
    if v_existing_match then
      return jsonb_build_object('ok', true, 'idempotent', true, 'created', 0,
        'allocatedMinor', v_existing_total);
    end if;
    raise exception 'idempotency_key_conflict' using errcode = '23505';
  end if;

  if v_balance <= 0 or v_status in ('paid', 'baixado', 'cancelled', 'cancelado') then
    raise exception 'title_not_open' using errcode = '23514';
  end if;

  -- Título com conferência ativa já foi conciliado contra outro
  -- movimento sem baixa: baixar agora duplicaria a conciliação.
  if exists (
    select 1
      from public.reconciliation_decisions conf
     where conf.organization_id = p_organization_id
       and conf.decision_type in ('manual_match', 'erp_match')
       and (conf.payable_title_id = p_title_id
            or conf.receivable_title_id = p_title_id
            or conf.evidence_title_ids @> jsonb_build_array(p_title_id::text))
       and not exists (
         select 1 from public.reconciliation_decisions later
          where later.organization_id = conf.organization_id
            and later.financial_record_id = conf.financial_record_id
            and later.decision_sequence > conf.decision_sequence
       )
  ) then
    raise exception 'title_already_conferenced' using errcode = '23505';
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
    v_key := p_idempotency_key || ':' || v_move.id::text;

    if p_direction = 'payable' then
      insert into public.payable_payment_allocations(
        organization_id, payable_title_id, financial_record_id, payment_date,
        amount_minor, payment_reference, observation, idempotency_key,
        status, created_by
      ) values (
        p_organization_id, p_title_id, v_move.id, v_move.transaction_date,
        v_available, v_doc, left(p_observation, 1000), v_key,
        'confirmed', p_actor_id
      ) returning id into v_new_id;
    else
      insert into public.settlements(
        organization_id, receivable_title_id, document_number, customer_name,
        amount_minor, settlement_date, source_record_id, financial_record_id,
        observation, idempotency_key, status, created_by
      ) values (
        p_organization_id, p_title_id, v_doc, v_name,
        v_available, v_move.transaction_date, v_move.id::text, v_move.id,
        left(p_observation, 1000), v_key, 'confirmada', p_actor_id
      ) returning id into v_new_id;
    end if;

    v_new_ids := v_new_ids || v_new_id;
    v_total := v_total + v_available;
    v_created := v_created + 1;
    v_date := greatest(coalesce(v_date, v_move.transaction_date), v_move.transaction_date);
  end loop;

  if v_created <> cardinality(p_movement_ids) then
    raise exception 'one_or_more_movements_not_found' using errcode = 'P0002';
  end if;
  if coalesce(p_interest_minor,0) < 0 or coalesce(p_fine_minor,0) < 0 or coalesce(p_discount_minor,0) < 0 then
    raise exception 'invalid_settlement_composition' using errcode = '22023';
  end if;
  if coalesce(p_interest_minor,0) + coalesce(p_fine_minor,0) + coalesce(p_discount_minor,0) > 0 then
    -- Composição fecha ao centavo ou não baixa: resto não explicado é
    -- divergência, nunca juros inventado.
    if v_total <> v_balance + p_interest_minor + p_fine_minor - p_discount_minor then
      raise exception 'settlement_composition_mismatch' using errcode = '23514';
    end if;
  elsif v_total > v_balance then
    raise exception 'allocation_exceeds_title_balance' using errcode = '23514';
  end if;

  -- Componentes (juros/multa/desconto) gravados por linha, rateados
  -- pelo valor de cada movimento com o resto na última: o estorno de
  -- uma linha desfaz exatamente a parte dela no título, e o retorno
  -- lê o componente da linha, nunca o total do título repetido.
  if coalesce(p_interest_minor,0) + coalesce(p_fine_minor,0)
       + coalesce(p_discount_minor,0) > 0 then
    v_dist_interest := 0; v_dist_fine := 0; v_dist_discount := 0; v_idx := 0;
    foreach v_new_id in array v_new_ids loop
      v_idx := v_idx + 1;
      if p_direction = 'payable' then
        select amount_minor into v_row_amount
          from public.payable_payment_allocations
         where organization_id = p_organization_id and id = v_new_id;
      else
        select amount_minor into v_row_amount
          from public.settlements
         where organization_id = p_organization_id and id = v_new_id;
      end if;
      if p_direction = 'payable' then
        update public.payable_payment_allocations
           set interest_minor = case when v_idx = cardinality(v_new_ids)
                 then coalesce(p_interest_minor,0) - v_dist_interest
                 else (coalesce(p_interest_minor,0) * v_row_amount) / v_total end,
               fine_minor = case when v_idx = cardinality(v_new_ids)
                 then coalesce(p_fine_minor,0) - v_dist_fine
                 else (coalesce(p_fine_minor,0) * v_row_amount) / v_total end,
               discount_minor = case when v_idx = cardinality(v_new_ids)
                 then coalesce(p_discount_minor,0) - v_dist_discount
                 else (coalesce(p_discount_minor,0) * v_row_amount) / v_total end
         where organization_id = p_organization_id and id = v_new_id
        returning interest_minor, fine_minor, discount_minor
             into v_share_interest, v_share_fine, v_share_discount;
        v_dist_interest := v_dist_interest + v_share_interest;
        v_dist_fine := v_dist_fine + v_share_fine;
        v_dist_discount := v_dist_discount + v_share_discount;
      else
        update public.settlements
           set interest_minor = case when v_idx = cardinality(v_new_ids)
                 then coalesce(p_interest_minor,0) - v_dist_interest
                 else (coalesce(p_interest_minor,0) * v_row_amount) / v_total end,
               fine_minor = case when v_idx = cardinality(v_new_ids)
                 then coalesce(p_fine_minor,0) - v_dist_fine
                 else (coalesce(p_fine_minor,0) * v_row_amount) / v_total end,
               discount_minor = case when v_idx = cardinality(v_new_ids)
                 then coalesce(p_discount_minor,0) - v_dist_discount
                 else (coalesce(p_discount_minor,0) * v_row_amount) / v_total end
         where organization_id = p_organization_id and id = v_new_id
        returning interest_minor, fine_minor, discount_minor
             into v_share_interest, v_share_fine, v_share_discount;
        v_dist_interest := v_dist_interest + v_share_interest;
        v_dist_fine := v_dist_fine + v_share_fine;
        v_dist_discount := v_dist_discount + v_share_discount;
      end if;
    end loop;
  end if;

  -- Re-baixa de título cuja baixa anterior já foi exportada e depois
  -- estornada herda a marca já-exportado: a prévia do retorno a mostra
  -- fora do lote e só regerar explícito (escopado) a reemite. Sem
  -- isto, id novo = chave nova = linha duplicada no Omie.
  foreach v_new_id in array v_new_ids loop
    perform private.inherit_exported_mark(
      p_organization_id, p_direction, p_title_id,
      case when p_direction = 'payable' then 'allocation:' else 'settlement:' end
        || v_new_id::text,
      p_actor_id);
  end loop;

  if p_direction = 'payable' then
    update public.payable_titles
       set paid_amount_minor = v_paid + v_total,
           balance_minor = case when coalesce(p_interest_minor,0)+coalesce(p_fine_minor,0)+coalesce(p_discount_minor,0) > 0 then 0 else v_balance - v_total end,
           status = case when v_balance - v_total = 0 or coalesce(p_interest_minor,0)+coalesce(p_fine_minor,0)+coalesce(p_discount_minor,0) > 0 then 'paid' else 'partially_paid' end,
           settlement_date = case when v_balance - v_total = 0 or coalesce(p_interest_minor,0)+coalesce(p_fine_minor,0)+coalesce(p_discount_minor,0) > 0 then v_date else settlement_date end,
           settlement_interest_minor = coalesce(settlement_interest_minor,0) + coalesce(p_interest_minor,0),
           settlement_fine_minor = coalesce(settlement_fine_minor,0) + coalesce(p_fine_minor,0),
           settlement_discount_minor = coalesce(settlement_discount_minor,0) + coalesce(p_discount_minor,0),
           updated_at = now()
     where organization_id = p_organization_id and id = p_title_id;
  else
    update public.receivable_titles
       set paid_amount_minor = v_paid + v_total,
           balance_minor = case when coalesce(p_interest_minor,0)+coalesce(p_fine_minor,0)+coalesce(p_discount_minor,0) > 0 then 0 else v_balance - v_total end,
           status = case when v_balance - v_total = 0 or coalesce(p_interest_minor,0)+coalesce(p_fine_minor,0)+coalesce(p_discount_minor,0) > 0 then 'baixado' else 'parcial' end,
           settlement_date = case when v_balance - v_total = 0 or coalesce(p_interest_minor,0)+coalesce(p_fine_minor,0)+coalesce(p_discount_minor,0) > 0 then v_date else settlement_date end,
           settlement_interest_minor = coalesce(settlement_interest_minor,0) + coalesce(p_interest_minor,0),
           settlement_fine_minor = coalesce(settlement_fine_minor,0) + coalesce(p_fine_minor,0),
           settlement_discount_minor = coalesce(settlement_discount_minor,0) + coalesce(p_discount_minor,0),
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
    'allocatedMinor', v_total, 'interestMinor', coalesce(p_interest_minor,0), 'remainingTitleMinor', case when coalesce(p_interest_minor,0)+coalesce(p_fine_minor,0)+coalesce(p_discount_minor,0) > 0 then 0 else v_balance - v_total end
  );
end $$;

revoke all on function private.confirm_bank_title_allocation(uuid, uuid, uuid, text, uuid[], text, text, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function private.confirm_bank_title_allocation(uuid, uuid, uuid, text, uuid[], text, text, bigint, bigint, bigint) to service_role;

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
         and a.status = 'confirmed' and a.reversed_at is null
      union all
      select s.id
        from public.settlements s
       where s.organization_id = p_organization_id and s.idempotency_key = p_idempotency_key
         and s.status in ('confirmada', 'exportada') and s.reversed_at is null
    ) x;

  select x.id, x.title_id, x.amount_minor, x.direction
    into v_existing
    from (
      select a.id, a.payable_title_id as title_id, a.amount_minor, 'payable'::text as direction
        from public.payable_payment_allocations a
       where a.organization_id = p_organization_id and a.idempotency_key = p_idempotency_key
         and a.status = 'confirmed' and a.reversed_at is null
      union all
      select s.id, s.receivable_title_id as title_id, s.amount_minor, 'receivable'::text as direction
        from public.settlements s
       where s.organization_id = p_organization_id and s.idempotency_key = p_idempotency_key
         and s.status in ('confirmada', 'exportada') and s.reversed_at is null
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

  -- Mesma trava da baixa vinculada: título com conferência ativa já foi
  -- conciliado contra um movimento sem baixa; baixar manual agora
  -- duplicaria a conciliação (ex.: título reaberto por sincronização
  -- depois de conferido).
  if exists (
    select 1
      from public.reconciliation_decisions conf
     where conf.organization_id = p_organization_id
       and conf.decision_type in ('manual_match', 'erp_match')
       and (conf.payable_title_id = p_title_id
            or conf.receivable_title_id = p_title_id
            or conf.evidence_title_ids @> jsonb_build_array(p_title_id::text))
       and not exists (
         select 1 from public.reconciliation_decisions later
          where later.organization_id = conf.organization_id
            and later.financial_record_id = conf.financial_record_id
            and later.decision_sequence > conf.decision_sequence
       )
  ) then
    raise exception 'title_already_conferenced' using errcode = '23505';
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

  perform private.inherit_exported_mark(
    p_organization_id, p_direction, p_title_id,
    case when p_direction = 'payable' then 'allocation:' else 'settlement:' end
      || v_settlement_id::text,
    p_actor_id);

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
  v_new_id uuid;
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
    ) returning id into v_new_id;
    perform private.inherit_exported_mark(
      p_organization_id, 'payable', v_title_id,
      'allocation:' || v_new_id::text, p_actor_id);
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
           a.amount_minor, a.status,
           coalesce(a.interest_minor, 0) as interest_minor,
           coalesce(a.fine_minor, 0) as fine_minor,
           coalesce(a.discount_minor, 0) as discount_minor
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
           s.amount_minor, s.status,
           coalesce(s.interest_minor, 0) as interest_minor,
           coalesce(s.fine_minor, 0) as fine_minor,
           coalesce(s.discount_minor, 0) as discount_minor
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
             -- Componentes da linha estornada saem do título junto:
             -- juros/multa/desconto que ficam contaminam a próxima
             -- baixa, a conferência exata e a coluna do retorno.
             settlement_interest_minor = greatest(0,
               coalesce(settlement_interest_minor, 0) - v_record.interest_minor),
             settlement_fine_minor = greatest(0,
               coalesce(settlement_fine_minor, 0) - v_record.fine_minor),
             settlement_discount_minor = greatest(0,
               coalesce(settlement_discount_minor, 0) - v_record.discount_minor),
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
             settlement_interest_minor = greatest(0,
               coalesce(settlement_interest_minor, 0) - v_record.interest_minor),
             settlement_fine_minor = greatest(0,
               coalesce(settlement_fine_minor, 0) - v_record.fine_minor),
             settlement_discount_minor = greatest(0,
               coalesce(settlement_discount_minor, 0) - v_record.discount_minor),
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

create or replace function public.claim_omie_return_generation(
  p_actor_id uuid,
  p_organization_id uuid,
  p_side text,
  p_template_key text,
  p_fingerprint text,
  p_decision_keys text[],
  p_allow_regenerate boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_claimed integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'trusted backend role required' using errcode = '42501';
  end if;
  if p_actor_id is null or p_organization_id is null
     or p_side not in ('payable', 'receivable')
     or coalesce(cardinality(p_decision_keys), 0) = 0
     or cardinality(p_decision_keys) <> (select count(distinct x) from unnest(p_decision_keys) x)
     or char_length(coalesce(p_fingerprint, '')) <> 64 then
    raise exception 'invalid return generation claim' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
     where m.organization_id = p_organization_id
       and m.user_id = p_actor_id
       and m.role in ('owner', 'admin', 'operator')
  ) then
    raise exception 'organization access denied' using errcode = '42501';
  end if;

  -- Rede de segurança da reemissão pós-estorno: chave nova de título
  -- cuja baixa anterior foi exportada e estornada não entra sem o
  -- regerar explícito escopado, mesmo que a herança da marca na
  -- re-baixa tenha sido pulada (linha anterior a esta migration).
  if not coalesce(p_allow_regenerate, false) and exists (
    select 1
      from unnest(p_decision_keys) k(key)
      join public.settlements s
        on p_side = 'receivable'
       and k.key = 'settlement:' || s.id::text
       and s.organization_id = p_organization_id
      join public.settlements old
        on old.organization_id = p_organization_id
       and old.receivable_title_id = s.receivable_title_id
       and old.id <> s.id and old.status = 'estornada'
      join public.organization_exported_decisions e
        on e.organization_id = p_organization_id
       and e.decision_key = 'settlement:' || old.id::text
    union all
    select 1
      from unnest(p_decision_keys) k(key)
      join public.payable_payment_allocations a
        on p_side = 'payable'
       and k.key = 'allocation:' || a.id::text
       and a.organization_id = p_organization_id
      join public.payable_payment_allocations old
        on old.organization_id = p_organization_id
       and old.payable_title_id = a.payable_title_id
       and old.id <> a.id and old.status = 'reversed'
      join public.organization_exported_decisions e
        on e.organization_id = p_organization_id
       and e.decision_key = 'allocation:' || old.id::text
  ) then
    raise exception 'export_reemission_after_reversal: title was exported, reversed and re-settled'
      using errcode = '23505';
  end if;

  -- Reivindica cada decisão; qualquer uma já exportada (sem confirmação
  -- explícita de regerar) derruba a transação inteira: nenhum arquivo
  -- sai com baixa repetida e nenhuma marca parcial fica.
  insert into public.organization_exported_decisions
    (organization_id, decision_key, side, generation_fingerprint, created_by)
  select p_organization_id, key, p_side, p_fingerprint, p_actor_id
    from unnest(p_decision_keys) as key
  on conflict (organization_id, decision_key) do nothing;
  get diagnostics v_claimed = row_count;
  if v_claimed < cardinality(p_decision_keys) and not coalesce(p_allow_regenerate, false) then
    raise exception 'export_already_generated: decision already exported'
      using errcode = '23505';
  end if;

  insert into public.organization_export_generations
    (organization_id, side, template_key, fingerprint, decision_keys, rows, created_by)
  values
    (p_organization_id, p_side, p_template_key, p_fingerprint,
     to_jsonb(p_decision_keys), cardinality(p_decision_keys), p_actor_id)
  on conflict (organization_id, fingerprint) do update
    set decision_keys = excluded.decision_keys,
        rows = excluded.rows,
        created_by = excluded.created_by,
        created_at = now();

  return jsonb_build_object(
    'ok', true,
    'claimed', v_claimed,
    'alreadyExported', cardinality(p_decision_keys) - v_claimed,
    'rows', cardinality(p_decision_keys));
end;
$$;

revoke all on function public.claim_omie_return_generation(uuid, uuid, text, text, text, text[], boolean)
  from public, anon, authenticated;
grant execute on function public.claim_omie_return_generation(uuid, uuid, text, text, text, text[], boolean)
  to service_role;

