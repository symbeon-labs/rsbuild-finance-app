-- Jev (TypeSafe) como decisor: credencial própria por organização
-- (agent_slug 'rubi-jev'), cadastrada no painel RSBUILD, nunca em chat.
-- Só alarga o check de provedor; nenhuma linha existente muda.
begin;

alter table public.organization_agent_api_credentials
  drop constraint if exists organization_agent_api_credentials_provider_check;

alter table public.organization_agent_api_credentials
  add constraint organization_agent_api_credentials_provider_check
  check (provider in ('groq', 'gemini', 'openrouter', 'jev'));

commit;
