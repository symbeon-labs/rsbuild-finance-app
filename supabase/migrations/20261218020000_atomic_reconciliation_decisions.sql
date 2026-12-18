-- Reconciliation decisions and financial status must commit as one trusted transaction.
-- The API authenticates the human actor; this RPC revalidates tenant membership,
-- locks the affected records, persists the decisions, updates status and audits atomically.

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
  v_count integer;
  v_record_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'trusted backend role required' using errcode = '42501';
  end if;
  if p_actor_id is null or p_organization_id is null then
    raise exception 'actor and organization are required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_decisions) is distinct from 'array'
     or jsonb_array_length(p_decisions) < 1
     or jsonb_array_length(p_decisions) > 500 then
    raise exception 'decisions must be an array with 1 to 500 items' using errcode = '22023';
  end if;

  if not exists (
    select 1
      from public.organization_memberships m
     where m.organization_id = p_organization_id
       and m.user_id = p_actor_id
       and m.role in ('owner', 'admin', 'operator')
  ) then
    raise exception 'organization access denied' using errcode = '42501';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_decisions) d(value)
     where jsonb_typeof(d.value) <> 'object'
        or coalesce(d.value->>'decisionType', '') not in ('manual_match', 'unmatch', 'erp_match')
        or (
          nullif(d.value->>'financialRecordId', '') is not null
          and d.value->>'financialRecordId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        )
        or length(coalesce(d.value->>'counterpartLabel', '')) > 200
        or length(coalesce(d.value->>'justification', '')) > 2000
  ) then
    raise exception 'invalid reconciliation decision payload' using errcode = '22023';
  end if;

  -- Lock every affected record in a stable order to prevent cross-tenant writes
  -- and reduce deadlock risk when concurrent batches overlap.
  for v_record_id in
    select distinct (d.value->>'financialRecordId')::uuid
      from jsonb_array_elements(p_decisions) d(value)
     where nullif(d.value->>'financialRecordId', '') is not null
     order by 1
  loop
    perform 1
      from public.financial_records fr
     where fr.id = v_record_id
       and fr.organization_id = p_organization_id
     for update;
    if not found then
      raise exception 'financial record not found in organization' using errcode = 'P0002';
    end if;
  end loop;

  insert into public.reconciliation_decisions (
    organization_id, financial_record_id, decision_type,
    counterpart_label, justification, actor_id
  )
  select
    p_organization_id,
    nullif(d.value->>'financialRecordId', '')::uuid,
    d.value->>'decisionType',
    nullif(left(coalesce(d.value->>'counterpartLabel', ''), 200), ''),
    nullif(left(coalesce(d.value->>'justification', ''), 2000), ''),
    p_actor_id
  from jsonb_array_elements(p_decisions) d(value);

  get diagnostics v_count = row_count;

  -- When a batch contains more than one decision for the same record, the
  -- last submitted decision determines the current status.
  update public.financial_records fr
     set status = case when latest.decision_type = 'unmatch' then 'pendente' else 'conciliado' end,
         updated_at = now()
    from (
      select distinct on ((d.value->>'financialRecordId')::uuid)
             (d.value->>'financialRecordId')::uuid as financial_record_id,
             d.value->>'decisionType' as decision_type
        from jsonb_array_elements(p_decisions) with ordinality as d(value, ordinal)
       where nullif(d.value->>'financialRecordId', '') is not null
       order by (d.value->>'financialRecordId')::uuid, d.ordinal desc
    ) latest
   where fr.id = latest.financial_record_id
     and fr.organization_id = p_organization_id;

  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, metadata
  ) values (
    p_organization_id,
    p_actor_id,
    'reconciliation.decision',
    'reconciliation_decision',
    jsonb_build_object(
      'insertedCount', v_count,
      'decisionTypes', (
        select jsonb_agg(distinct d.value->>'decisionType')
          from jsonb_array_elements(p_decisions) d(value)
      )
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
  'Atomically persists tenant-validated reconciliation decisions, updates financial record status, and writes the audit event. Callable only by the trusted backend.';
