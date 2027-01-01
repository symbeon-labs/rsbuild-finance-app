-- Projetos & Sprints: o wrapper público de operação volta a delegar.
--
-- A regra aprovada (JX, 2026-12-30) é leitura = Platform Admin ou
-- concessão, operação = Platform Admin ou concessão contributor.
-- 20270116000000 fez public.can_read_rsbuild_project delegar para
-- app_private e 20270117000000 apertou as duas funções em app_private,
-- mas public.can_operate_rsbuild_project nunca foi redelegado: a última
-- definição pública era a de 20261214030000 (owner/admin do workspace
-- RSBUILD ou contributor), que sobrescreveu o wrapper de 20261128000000.
-- Resultado: owner/admin sem concessão e sem Platform Admin ainda operava
-- projeto pelas policies que chamam a função pública (projects update,
-- sprints, tarefas, dependências, entregáveis), contra a regra aprovada
-- e contra o próprio comentário gravado em 20270117000000.
--
-- Correção: delegar, espelhando can_read. Idempotente.

create or replace function public.can_operate_rsbuild_project(target_project_id uuid)
returns boolean
language sql
stable
set search_path to ''
as $function$
  select app_private.can_operate_rsbuild_project(target_project_id);
$function$;

revoke all on function public.can_operate_rsbuild_project(uuid) from public, anon;
grant execute on function public.can_operate_rsbuild_project(uuid) to authenticated;

comment on function public.can_operate_rsbuild_project(uuid) is
  'Operação de projeto RSBUILD: Platform Admin ou concessão contributor. Viewer não escreve; owner/admin do workspace sem concessão não opera. Delega para app_private.';
