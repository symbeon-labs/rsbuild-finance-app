-- Allow reconciliation decisions to reference persisted Omie titles without
-- copying titles into erp_movements. A decision remains evidence only: no settlement,
-- title status, balance, or allocation is mutated.

alter table public.reconciliation_decisions
  add column if not exists payable_title_id uuid,
  add column if not exists receivable_title_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.reconciliation_decisions'::regclass
       and conname = 'reconciliation_decisions_payable_title_fkey'
  ) then
    alter table public.reconciliation_decisions
      add constraint reconciliation_decisions_payable_title_fkey
      foreign key (payable_title_id) references public.payable_titles(id);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.reconciliation_decisions'::regclass
       and conname = 'reconciliation_decisions_receivable_title_fkey'
  ) then
    alter table public.reconciliation_decisions
      add constraint reconciliation_decisions_receivable_title_fkey
      foreign key (receivable_title_id) references public.receivable_titles(id);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.reconciliation_decisions'::regclass
       and conname = 'reconciliation_decisions_single_erp_evidence_check'
  ) then
    alter table public.reconciliation_decisions
      add constraint reconciliation_decisions_single_erp_evidence_check
      check (num_nonnulls(erp_movement_id, payable_title_id, receivable_title_id) <= 1)
      not valid;
  end if;
end;
$$;

create index if not exists reconciliation_decisions_payable_title_idx
  on public.reconciliation_decisions (organization_id, payable_title_id)
  where payable_title_id is not null;

create index if not exists reconciliation_decisions_receivable_title_idx
  on public.reconciliation_decisions (organization_id, receivable_title_id)
  where receivable_title_id is not null;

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
      if v_evidence_type = 'movement' then
        select * into v_erp
          from public.erp_movements em
         where em.id = v_evidence_id
           and em.organization_id = p_organization_id
         for update;
        if not found then
          raise exception 'ERP movement not found in organization' using errcode = 'P0002';
        end if;
        if v_record.direction <> v_erp.direction then
          raise exception 'bank and ERP movement directions differ' using errcode = '22023';
        end if;
        v_difference := abs(v_record.amount_minor - v_erp.amount_minor);
      elsif v_evidence_type = 'payable_title' then
        select * into v_payable
          from public.payable_titles p
         where p.id = v_payable_id
           and p.organization_id = p_organization_id
         for update;
        if not found then
          raise exception 'payable title not found in organization' using errcode = 'P0002';
        end if;
        if v_record.direction <> 'saída' then
          raise exception 'payable title requires an outgoing bank movement' using errcode = '22023';
        end if;
        v_difference := abs(v_record.amount_minor - coalesce(nullif(v_payable.paid_amount_minor, 0), v_payable.amount_minor));
      else
        select * into v_receivable
          from public.receivable_titles r
         where r.id = v_receivable_id
           and r.organization_id = p_organization_id
         for update;
        if not found then
          raise exception 'receivable title not found in organization' using errcode = 'P0002';
        end if;
        if v_record.direction <> 'entrada' then
          raise exception 'receivable title requires an incoming bank movement' using errcode = '22023';
        end if;
        v_difference := abs(v_record.amount_minor - coalesce(nullif(v_receivable.paid_amount_minor, 0), v_receivable.amount_minor));
      end if;

      if v_difference > 0 then
        if v_role not in ('owner', 'admin') then
          raise exception 'divergent match requires owner or admin approval' using errcode = '42501';
        end if;
        if v_justification is null then
          raise exception 'divergent match requires justification' using errcode = '22023';
        end if;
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
        select 1
          from public.reconciliation_decisions prior_erp_match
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
      payable_title_id, receivable_title_id,
      decision_type, counterpart_label, justification, actor_id
    ) values (
      p_organization_id, v_record_id, v_erp_id,
      case when v_decision_type = 'unmatch' then null else v_payable_id end,
      case when v_decision_type = 'unmatch' then null else v_receivable_id end,
      v_decision_type,
      nullif(left(coalesce(v_item->>'counterpartLabel', ''), 200), ''),
      v_justification,
      p_actor_id
    );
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
      'financialLedgerMutated', false
    )
  );

  return v_count;
end;
$function$;

revoke all on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  to service_role;

comment on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb) is
  'Atomically appends tenant-scoped ERP-backed reconciliation decisions with server-side divergence approval and audit. Never settles or mutates financial ledger state.';
)
       or (coalesce(v_item->>'decisionType', '') = 'unmatch'
           and coalesce(nullif(v_item->>'erpEvidenceId', ''), nullif(v_item->>'erpMovementId', '')) is not null)
       or length(coalesce(v_item->>'counterpartLabel', '')) > 200
       or length(coalesce(v_item->>'justification', '')) > 2000 then
      raise exception 'invalid reconciliation decision payload' using errcode = '22023';
    end if;

    v_record_id := (v_item->>'financialRecordId')::uuid;
    v_decision_type := v_item->>'decisionType';
    v_erp_id := nullif(v_item->>'erpMovementId', '')::uuid;
    v_justification := nullif(btrim(v_item->>'justification'), '');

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
      select * into v_erp
        from public.erp_movements em
       where em.id = v_erp_id
         and em.organization_id = p_organization_id
       for update;
      if not found then
        raise exception 'ERP movement not found in organization' using errcode = 'P0002';
      end if;

      if v_record.direction <> v_erp.direction then
        raise exception 'bank and ERP movement directions differ' using errcode = '22023';
      end if;

      v_difference := abs(v_record.amount_minor - v_erp.amount_minor);
      if v_difference > 0 then
        if v_role not in ('owner', 'admin') then
          raise exception 'divergent match requires owner or admin approval' using errcode = '42501';
        end if;
        if v_justification is null then
          raise exception 'divergent match requires justification' using errcode = '22023';
        end if;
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

      if exists (
        select 1
          from public.reconciliation_decisions prior_erp_match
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
      decision_type, counterpart_label, justification, actor_id
    ) values (
      p_organization_id, v_record_id, v_erp_id,
      v_decision_type,
      nullif(left(coalesce(v_item->>'counterpartLabel', ''), 200), ''),
      v_justification,
      p_actor_id
    );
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
      'financialLedgerMutated', false
    )
  );

  return v_count;
end;
$function$;

revoke all on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  to service_role;

comment on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb) is
  'Atomically appends tenant-scoped ERP-backed reconciliation decisions with server-side divergence approval and audit. Never settles or mutates financial ledger state.';
)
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
      if v_evidence_type = 'movement' then
        select * into v_erp
          from public.erp_movements em
         where em.id = v_evidence_id
           and em.organization_id = p_organization_id
         for update;
        if not found then
          raise exception 'ERP movement not found in organization' using errcode = 'P0002';
        end if;
        if v_record.direction <> v_erp.direction then
          raise exception 'bank and ERP movement directions differ' using errcode = '22023';
        end if;
        v_difference := abs(v_record.amount_minor - v_erp.amount_minor);
      elsif v_evidence_type = 'payable_title' then
        select * into v_payable
          from public.payable_titles p
         where p.id = v_payable_id
           and p.organization_id = p_organization_id
         for update;
        if not found then
          raise exception 'payable title not found in organization' using errcode = 'P0002';
        end if;
        if v_record.direction <> 'saída' then
          raise exception 'payable title requires an outgoing bank movement' using errcode = '22023';
        end if;
        v_difference := abs(v_record.amount_minor - coalesce(nullif(v_payable.paid_amount_minor, 0), v_payable.amount_minor));
      else
        select * into v_receivable
          from public.receivable_titles r
         where r.id = v_receivable_id
           and r.organization_id = p_organization_id
         for update;
        if not found then
          raise exception 'receivable title not found in organization' using errcode = 'P0002';
        end if;
        if v_record.direction <> 'entrada' then
          raise exception 'receivable title requires an incoming bank movement' using errcode = '22023';
        end if;
        v_difference := abs(v_record.amount_minor - coalesce(nullif(v_receivable.paid_amount_minor, 0), v_receivable.amount_minor));
      end if;

      if v_difference > 0 then
        if v_role not in ('owner', 'admin') then
          raise exception 'divergent match requires owner or admin approval' using errcode = '42501';
        end if;
        if v_justification is null then
          raise exception 'divergent match requires justification' using errcode = '22023';
        end if;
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
        select 1
          from public.reconciliation_decisions prior_erp_match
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
      payable_title_id, receivable_title_id,
      decision_type, counterpart_label, justification, actor_id
    ) values (
      p_organization_id, v_record_id, v_erp_id,
      case when v_decision_type = 'unmatch' then null else v_payable_id end,
      case when v_decision_type = 'unmatch' then null else v_receivable_id end,
      v_decision_type,
      nullif(left(coalesce(v_item->>'counterpartLabel', ''), 200), ''),
      v_justification,
      p_actor_id
    );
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
      'financialLedgerMutated', false
    )
  );

  return v_count;
end;
$function$;

revoke all on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  to service_role;

comment on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb) is
  'Atomically appends tenant-scoped ERP-backed reconciliation decisions with server-side divergence approval and audit. Never settles or mutates financial ledger state.';
)
       or (coalesce(v_item->>'decisionType', '') = 'unmatch'
           and coalesce(nullif(v_item->>'erpEvidenceId', ''), nullif(v_item->>'erpMovementId', '')) is not null)
       or length(coalesce(v_item->>'counterpartLabel', '')) > 200
       or length(coalesce(v_item->>'justification', '')) > 2000 then
      raise exception 'invalid reconciliation decision payload' using errcode = '22023';
    end if;

    v_record_id := (v_item->>'financialRecordId')::uuid;
    v_decision_type := v_item->>'decisionType';
    v_erp_id := nullif(v_item->>'erpMovementId', '')::uuid;
    v_justification := nullif(btrim(v_item->>'justification'), '');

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
      select * into v_erp
        from public.erp_movements em
       where em.id = v_erp_id
         and em.organization_id = p_organization_id
       for update;
      if not found then
        raise exception 'ERP movement not found in organization' using errcode = 'P0002';
      end if;

      if v_record.direction <> v_erp.direction then
        raise exception 'bank and ERP movement directions differ' using errcode = '22023';
      end if;

      v_difference := abs(v_record.amount_minor - v_erp.amount_minor);
      if v_difference > 0 then
        if v_role not in ('owner', 'admin') then
          raise exception 'divergent match requires owner or admin approval' using errcode = '42501';
        end if;
        if v_justification is null then
          raise exception 'divergent match requires justification' using errcode = '22023';
        end if;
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

      if exists (
        select 1
          from public.reconciliation_decisions prior_erp_match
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
      decision_type, counterpart_label, justification, actor_id
    ) values (
      p_organization_id, v_record_id, v_erp_id,
      v_decision_type,
      nullif(left(coalesce(v_item->>'counterpartLabel', ''), 200), ''),
      v_justification,
      p_actor_id
    );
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
      'financialLedgerMutated', false
    )
  );

  return v_count;
end;
$function$;

revoke all on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb)
  to service_role;

comment on function public.apply_reconciliation_decisions_trusted(uuid, uuid, jsonb) is
  'Atomically appends tenant-scoped ERP-backed reconciliation decisions with server-side divergence approval and audit. Never settles or mutates financial ledger state.';
