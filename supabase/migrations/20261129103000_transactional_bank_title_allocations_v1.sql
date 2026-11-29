-- Add explicit bank movement references and idempotency to receivable settlements.
alter table public.settlements add column if not exists financial_record_id uuid, add column if not exists idempotency_key text;
do $$ begin if not exists(select 1 from pg_constraint where conname='settlements_organization_financial_record_fkey') then alter table public.settlements add constraint settlements_organization_financial_record_fkey foreign key(organization_id,financial_record_id) references public.financial_records(organization_id,id); end if; end $$;
create index if not exists settlements_org_record_idx on public.settlements(organization_id,financial_record_id) where financial_record_id is not null;
create unique index if not exists settlements_org_idempotency_uidx on public.settlements(organization_id,idempotency_key) where idempotency_key is not null;
create or replace function public.confirm_bank_title_allocation(p_organization_id uuid,p_title_id uuid,p_direction text,p_movement_ids uuid[],p_idempotency_key text,p_observation text default null)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_amount bigint; v_paid bigint; v_balance bigint; v_status text; v_name text; v_doc text; v_move record; v_used bigint; v_available bigint; v_total bigint:=0; v_created int:=0; v_key text; v_existing int; v_date date;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_direction not in('payable','receivable') or coalesce(cardinality(p_movement_ids),0)=0 or cardinality(p_movement_ids)<>(select count(distinct x) from unnest(p_movement_ids) x) then raise exception 'invalid_allocation_payload' using errcode='22023'; end if;
 if p_idempotency_key is null or length(trim(p_idempotency_key))<12 then raise exception 'idempotency_key_required' using errcode='22023'; end if;
 if p_direction='payable' then select amount_minor,paid_amount_minor,coalesce(balance_minor,amount_minor-paid_amount_minor),status,supplier_name,document_number into v_amount,v_paid,v_balance,v_status,v_name,v_doc from payable_titles where organization_id=p_organization_id and id=p_title_id for update;
 else select amount_minor,paid_amount_minor,coalesce(balance_minor,amount_minor-paid_amount_minor),status,customer_name,document_number into v_amount,v_paid,v_balance,v_status,v_name,v_doc from receivable_titles where organization_id=p_organization_id and id=p_title_id and legacy_migrated_at is null and coalesce(category,'')<>'payable' for update; end if;
 if v_amount is null then raise exception 'title_not_found' using errcode='P0002'; end if;
 if v_balance<=0 or v_status in('paid','baixado','cancelled','cancelado') then raise exception 'title_not_open' using errcode='23514'; end if;
 if p_direction='payable' then select count(*) into v_existing from payable_payment_allocations where organization_id=p_organization_id and idempotency_key like p_idempotency_key||':%'; else select count(*) into v_existing from settlements where organization_id=p_organization_id and idempotency_key like p_idempotency_key||':%'; end if;
 if v_existing>0 then return jsonb_build_object('ok',true,'idempotent',true,'created',0); end if;
 for v_move in select id,transaction_date,amount_minor,direction,status from financial_records where organization_id=p_organization_id and id=any(p_movement_ids) order by id for update loop
  if v_move.status<>'pendente' then raise exception 'movement_not_pending:%',v_move.id using errcode='23514'; end if;
  if (p_direction='payable' and v_move.direction::text<>'saída') or (p_direction='receivable' and v_move.direction::text<>'entrada') then raise exception 'movement_direction_mismatch:%',v_move.id using errcode='23514'; end if;
  if p_direction='payable' then select coalesce(sum(amount_minor),0) into v_used from payable_payment_allocations where organization_id=p_organization_id and financial_record_id=v_move.id and status='confirmed';
  else select coalesce(sum(amount_minor),0) into v_used from settlements where organization_id=p_organization_id and financial_record_id=v_move.id and status in('confirmada','exportada'); end if;
  v_available:=v_move.amount_minor-v_used; if v_available<=0 then raise exception 'movement_fully_allocated:%',v_move.id using errcode='23514'; end if;
  v_key:=p_idempotency_key||':'||v_move.id::text;
  if p_direction='payable' then insert into payable_payment_allocations(organization_id,payable_title_id,financial_record_id,payment_date,amount_minor,payment_reference,observation,idempotency_key,status,created_by) values(p_organization_id,p_title_id,v_move.id,v_move.transaction_date,v_available,v_doc,left(p_observation,1000),v_key,'confirmed',auth.uid());
  else insert into settlements(organization_id,receivable_title_id,document_number,customer_name,amount_minor,settlement_date,source_record_id,financial_record_id,observation,idempotency_key,status,created_by) values(p_organization_id,p_title_id,v_doc,v_name,v_available,v_move.transaction_date,v_move.id::text,v_move.id,left(p_observation,1000),v_key,'confirmada',auth.uid()); end if;
  v_total:=v_total+v_available;v_created:=v_created+1;v_date:=greatest(coalesce(v_date,v_move.transaction_date),v_move.transaction_date);
 end loop;
 if v_created<>cardinality(p_movement_ids) then raise exception 'one_or_more_movements_not_found' using errcode='P0002'; end if;
 if v_total>v_balance then raise exception 'allocation_exceeds_title_balance' using errcode='23514'; end if;
 if p_direction='payable' then update payable_titles set paid_amount_minor=v_paid+v_total,balance_minor=v_balance-v_total,status=case when v_balance-v_total=0 then 'paid' else 'partially_paid' end,settlement_date=case when v_balance-v_total=0 then v_date else settlement_date end,updated_at=now() where organization_id=p_organization_id and id=p_title_id;
 else update receivable_titles set paid_amount_minor=v_paid+v_total,balance_minor=v_balance-v_total,status=case when v_balance-v_total=0 then 'baixado' else 'parcial' end,settlement_date=case when v_balance-v_total=0 then v_date else settlement_date end,updated_at=now() where organization_id=p_organization_id and id=p_title_id; end if;
 update financial_records fr set status='conciliado',updated_at=now() where fr.organization_id=p_organization_id and fr.id=any(p_movement_ids) and fr.amount_minor<=(select coalesce(sum(z.amount_minor),0) from(select a.amount_minor from payable_payment_allocations a where a.organization_id=p_organization_id and a.financial_record_id=fr.id and a.status='confirmed' union all select s.amount_minor from settlements s where s.organization_id=p_organization_id and s.financial_record_id=fr.id and s.status in('confirmada','exportada')) z);
 return jsonb_build_object('ok',true,'idempotent',false,'created',v_created,'allocatedMinor',v_total,'remainingTitleMinor',v_balance-v_total);
end $$;
revoke all on function public.confirm_bank_title_allocation(uuid,uuid,text,uuid[],text,text) from public,anon;
grant execute on function public.confirm_bank_title_allocation(uuid,uuid,text,uuid[],text,text) to authenticated;
