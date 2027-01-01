-- Projetos & Sprints: leitura e operação só com Platform Admin ou concessão.
--
-- Decisão de JX em 2026-12-30: apertar a regra para "só Platform Admin +
-- concessão". A versão estrita em app_private ainda liberava owner/admin do
-- workspace RSBUILD sem concessão, então um admin lia no banco projetos que
-- a tela não mostra (ex.: Nutrir+ e seu orçamento). A escrita tinha o mesmo
-- ramo owner/admin, e duas policies laterais anulariam o aperto: admin
-- podia atualizar qualquer linha de projects e inserir concessão para si
-- mesmo em project_memberships.
--
-- Nova regra:
--   leitura  = Platform Admin OU concessão viewer/contributor
--              OU concessão à organização cliente;
--   operação = Platform Admin OU concessão contributor (viewer não escreve);
--   gerir concessões (project_memberships) = só Platform Admin;
--   atualizar linha do projeto segue a regra de operação.
-- Criar projeto (owner/admin) e arquivar/excluir (owner) não mudam: não são
-- leitura nem operação de projeto existente. Idempotente.

create or replace function app_private.can_read_rsbuild_project(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select
    exists (
      select 1
      from public.platform_administrators pa
      where pa.user_id = (select auth.uid())
        and pa.revoked_at is null
    )
    or exists (
      select 1 from public.project_memberships pm
      where pm.project_id = target_project_id and pm.user_id = (select auth.uid())
        and pm.access_level in ('viewer', 'contributor')
    )
    or exists (
      select 1 from public.project_organization_access pa
      join public.organization_memberships cm on cm.organization_id = pa.client_organization_id
      where pa.project_id = target_project_id and cm.user_id = (select auth.uid())
    );
$function$;

create or replace function app_private.can_operate_rsbuild_project(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select
    exists (
      select 1
      from public.platform_administrators pa
      where pa.user_id = (select auth.uid())
        and pa.revoked_at is null
    )
    or exists (
      select 1 from public.project_memberships pm
      where pm.project_id = target_project_id and pm.user_id = (select auth.uid())
        and pm.access_level = 'contributor'
    );
$function$;

comment on function public.can_read_rsbuild_project(uuid) is
  'Leitura de projeto RSBUILD: Platform Admin, concessão viewer/contributor ou concessão à organização cliente. Owner/admin do workspace sem concessão não lê. Delega para app_private.';

comment on function public.can_operate_rsbuild_project(uuid) is
  'Operação de projeto RSBUILD: Platform Admin ou concessão contributor. Viewer não escreve; owner/admin do workspace sem concessão não opera. Delega para app_private.';

-- Atualizar a linha do projeto segue a regra de operação.
drop policy if exists "RSBUILD managers update projects" on public.projects;
create policy "Platform admin or contributors update projects"
  on public.projects
  for update
  to authenticated
  using (public.can_operate_rsbuild_project(id))
  with check (public.can_operate_rsbuild_project(id));

-- Gerir concessões é governança: só Platform Admin concede e revoga.
drop policy if exists "RSBUILD managers grant project access" on public.project_memberships;
create policy "Platform administrators grant project access"
  on public.project_memberships
  for insert
  to authenticated
  with check (public.is_platform_administrator());

drop policy if exists "RSBUILD managers revoke project access" on public.project_memberships;
create policy "Platform administrators revoke project access"
  on public.project_memberships
  for delete
  to authenticated
  using (public.is_platform_administrator());

drop policy if exists "users read own project grants and RSBUILD managers read grants" on public.project_memberships;
create policy "users read own project grants and platform administrators read grants"
  on public.project_memberships
  for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_platform_administrator());

-- Concessões à organização cliente: visíveis a quem já lê o projeto.
drop policy if exists "RSBUILD members read project grants" on public.project_organization_access;
create policy "project readers read organization grants"
  on public.project_organization_access
  for select
  to authenticated
  using (public.can_read_rsbuild_project(project_id));
