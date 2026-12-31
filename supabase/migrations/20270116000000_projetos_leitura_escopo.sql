-- Projetos & Sprints: leitura no banco segue o mesmo escopo da tela.
--
-- A função pública de leitura liberava qualquer projeto para qualquer
-- membro do workspace RSBUILD, em qualquer papel, sem concessão. A tela
-- mostra só projetos com concessão (Platform Admin vê todos), mas a
-- chamada direta ao PostgREST enxergava o portfólio inteiro, inclusive
-- orçamento. A versão estrita já existia em app_private (owner/admin
-- RSBUILD, concessão viewer/contributor ou concessão à organização
-- cliente) e a função de escrita já delegava para ela; a de leitura, não.
--
-- Correção: delegar, espelhando can_operate_rsbuild_project. Idempotente.

create or replace function public.can_read_rsbuild_project(target_project_id uuid)
returns boolean
language sql
stable
set search_path to ''
as $function$
  select app_private.can_read_rsbuild_project(target_project_id);
$function$;

comment on function public.can_read_rsbuild_project(uuid) is
  'Leitura de projeto RSBUILD com escopo: owner/admin do workspace, concessão viewer/contributor ou concessão à organização cliente. Delega para app_private.';
