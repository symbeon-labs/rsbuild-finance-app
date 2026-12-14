-- Repositório de links de engenharia: fontes de dados, documentação e interfaces
-- Tabela multi-tenant, escopada por projeto, gerenciada por membros do projeto.

create table public.engineering_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  managing_organization_id uuid not null,
  url text not null,
  link_type text not null
    check (link_type in ('github', 'drive', 'notion', 'figma', 'confluence', 'jira', 'linear', 'miro', 'docs', 'other')),
  title text not null,
  description text default '',
  tags text[] default '{}',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, url)
);

create index engineering_links_project_idx on public.engineering_links(project_id, updated_at desc);
create index engineering_links_type_idx on public.engineering_links(link_type);
-- Index on tags array (no gin_trgm_ops for simplicity)
create index engineering_links_tags_idx on public.engineering_links using gin (tags);

-- RLS: leitura para membros do projeto (viewer ou contributor)
alter table public.engineering_links enable row level security;

create policy "Project members can read links"
  on public.engineering_links for select
  to authenticated
  using (
    exists (
      select 1
      from public.project_memberships pm
      where pm.project_id = engineering_links.project_id
        and pm.user_id = auth.uid()
        and pm.access_level in ('viewer', 'contributor')
    )
  );

-- Escrita: contributors podem adicionar/editar links de projetos onde são membros
create policy "Project contributors can insert links"
  on public.engineering_links for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.project_memberships pm
      where pm.project_id = engineering_links.project_id
        and pm.user_id = auth.uid()
        and pm.access_level = 'contributor'
    )
  );

create policy "Project contributors can update links"
  on public.engineering_links for update
  to authenticated
  using (
    exists (
      select 1
      from public.project_memberships pm
      where pm.project_id = engineering_links.project_id
        and pm.user_id = auth.uid()
        and pm.access_level = 'contributor'
    )
  );

-- Delete: contributors podem deletar, e owners/admins da org gerenciadora também
create policy "Project contributors can delete links"
  on public.engineering_links for delete
  to authenticated
  using (
    exists (
      select 1
      from public.project_memberships pm
      where pm.project_id = engineering_links.project_id
        and pm.user_id = auth.uid()
        and pm.access_level = 'contributor'
    )
    or exists (
      select 1
      from public.organization_memberships om
      where om.organization_id = engineering_links.managing_organization_id
        and om.user_id = auth.uid()
        and om.role in ('owner', 'admin')
    )
  );

comment on table public.engineering_links is 'Repositório de links de engenharia (GitHub, Drive, Notion, etc.) por projeto, gerenciado por membros do projeto.';
comment on column public.engineering_links.link_type is 'Tipo de link: github, drive, notion, figma, confluence, jira, linear, miro, docs, other.';
comment on column public.engineering_links.tags is 'Tags para classificação e filtros.';
