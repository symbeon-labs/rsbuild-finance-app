-- Data Intake review lifecycle: atomic transitions and append-only event history.
create or replace function public.transition_organization_document(
  p_organization_id uuid,
  p_document_id uuid,
  p_actor_id uuid,
  p_next_status text,
  p_note text default null
)
returns table(document_id uuid, previous_status text, current_status text, occurred_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous text;
  v_now timestamptz := pg_catalog.now();
begin
  if p_next_status not in ('under_review', 'accepted', 'rejected') then
    raise exception 'invalid_document_status' using errcode = '22023';
  end if;

  select d.status into v_previous
  from public.organization_documents d
  where d.id = p_document_id
    and d.organization_id = p_organization_id
  for update;

  if not found then
    raise exception 'document_not_found' using errcode = 'P0002';
  end if;

  if not (
    (v_previous = 'received' and p_next_status = 'under_review')
    or (v_previous = 'under_review' and p_next_status in ('accepted', 'rejected'))
  ) then
    raise exception 'invalid_document_transition' using errcode = '22023';
  end if;

  update public.organization_documents
  set status = p_next_status
  where id = p_document_id
    and organization_id = p_organization_id;

  insert into public.organization_document_events (
    document_id, organization_id, actor_id, event_type, metadata, occurred_at
  ) values (
    p_document_id,
    p_organization_id,
    p_actor_id,
    case p_next_status
      when 'under_review' then 'review_started'
      when 'accepted' then 'accepted'
      else 'rejected'
    end,
    pg_catalog.jsonb_build_object(
      'previous_status', v_previous,
      'next_status', p_next_status,
      'note', nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_note, '')), 1000), '')
    ),
    v_now
  );

  return query select p_document_id, v_previous, p_next_status, v_now;
end;
$$;

revoke all on function public.transition_organization_document(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.transition_organization_document(uuid, uuid, uuid, text, text) to service_role;

create or replace function public.prevent_organization_document_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'organization_document_events_are_append_only' using errcode = '55000';
end;
$$;

drop trigger if exists organization_document_events_append_only on public.organization_document_events;
create trigger organization_document_events_append_only
before update or delete on public.organization_document_events
for each row execute function public.prevent_organization_document_event_mutation();

-- TRUNCATE bypasses row-level DELETE triggers, so protect it separately.
create or replace function public.prevent_organization_document_event_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'organization_document_events_are_append_only' using errcode = '55000';
end;
$$;

drop trigger if exists organization_document_events_no_truncate on public.organization_document_events;
create trigger organization_document_events_no_truncate
before truncate on public.organization_document_events
for each statement execute function public.prevent_organization_document_event_truncate();

revoke all on function public.prevent_organization_document_event_mutation() from public, anon, authenticated;
revoke all on function public.prevent_organization_document_event_truncate() from public, anon, authenticated;
