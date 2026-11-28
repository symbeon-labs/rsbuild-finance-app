-- RSBUILD PET NOTIFICATIONS
-- System for RSBUILD team to send notifications to users via AI pet

-- Table for pet notifications
create table if not exists public.pet_notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  message text not null check (length(message) between 1 and 500),
  type text not null check (type in ('info', 'update', 'feature', 'announcement', 'warning')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  icon text not null default '🔔',
  color text not null default '#B5583C',
  action_url text,
  action_label text,
  is_read boolean not null default false,
  read_at timestamptz,
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pet_notifications_org_user_idx
  on public.pet_notifications (organization_id, user_id, is_read, created_at desc);
create index if not exists pet_notifications_priority_idx
  on public.pet_notifications (priority, created_at desc);
create index if not exists pet_notifications_expires_idx
  on public.pet_notifications (expires_at) where expires_at is not null;

-- RLS policies
alter table public.pet_notifications enable row level security;

-- Users can read their own notifications
create policy "Users can read their own notifications"
  on public.pet_notifications for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = pet_notifications.organization_id
        and m.user_id = (select auth.uid())
    )
  );

-- Users can mark their own notifications as read
create policy "Users can update their own notifications"
  on public.pet_notifications for update to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = pet_notifications.organization_id
        and m.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = pet_notifications.organization_id
        and m.user_id = (select auth.uid())
    )
  );

-- RSBUILD admins can create notifications
create policy "RSBUILD admins can create notifications"
  on public.pet_notifications for insert to authenticated
  with check (
    exists (
      select 1 from public.platform_administrators pa
      where pa.user_id = (select auth.uid())
    )
  );

-- RSBUILD admins can view all notifications
create policy "RSBUILD admins can view all notifications"
  on public.pet_notifications for select to authenticated
  using (
    exists (
      select 1 from public.platform_administrators pa
      where pa.user_id = (select auth.uid())
    )
  );

-- Function to get unread notification count
create or replace function public.get_unread_pet_notifications_count(
  p_organization_id uuid,
  p_user_id uuid
)
returns integer as $$
declare
  count integer;
begin
  select count(*) into count
  from public.pet_notifications
  where organization_id = p_organization_id
    and user_id = p_user_id
    and is_read = false
    and (expires_at is null or expires_at > now());
  
  return count;
end;
$$ language plpgsql security definer;

-- View for pet notification summary
create or replace view public.pet_notification_summary as
select
  organization_id,
  user_id,
  count(*) filter (where is_read = false) as unread_count,
  count(*) as total_count,
  max(created_at) as latest_notification_at
from public.pet_notifications
where expires_at is null or expires_at > now()
group by organization_id, user_id;

comment on table public.pet_notifications is
  'Notifications sent to users via AI pet. Can be info, updates, features, announcements, or warnings.';
