-- Provisionamento manual em standby para a Rubi nos ambientes de QA e produção.
-- Mantido fora de supabase/migrations para preservar a regra de 0 grants automáticos nas migrations.
-- Todos os registros nascem em status = 'suspended' (execução desligada por padrão).
-- Para ativar em qualquer ambiente depois de configurar GEMINI_API_KEY, altere status = 'active'.

with target_orgs(slug, access_mode, entitled_environments) as (
  values
    ('mundo_sabor_qa', 'internal', array['qa']::text[]),
    ('hub_acai_qa', 'internal', array['qa']::text[]),
    ('mundo_sabor', 'contractual', array['production']::text[]),
    ('hub_acai', 'contractual', array['production']::text[])
)
insert into public.agent_organization_grants (
  agent_id,
  organization_id,
  capabilities,
  status,
  access_mode,
  entitled_environments,
  daily_token_budget
)
select
  a.id,
  o.id,
  '["generate_executive_memo","listar_lancamentos_sem_classificacao","sugerir_classificacao_lancamentos","checar_importacao_ofx","reconcile_bank_statement","build_batch_settlement","evaluate_protest_risk","gerar_lista_cobranca_documentos","parse_whatsapp_order","compute_fleet_cubage","audit_sefaz_nfe_key","ler_acessos_auditoria","omie_mcp_read"]'::jsonb,
  'suspended',
  t.access_mode,
  t.entitled_environments,
  20000
from target_orgs t
join public.organizations o on o.slug = t.slug
join public.agents a on a.slug = 'rubi'
on conflict (agent_id, organization_id) do nothing;
