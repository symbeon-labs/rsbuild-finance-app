-- Extensão do módulo projects para colaboração B2B
-- Adiciona campos de billing/engagement e auditoria de acesso

-- Campos de colaboração em projects
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS engagement_type text DEFAULT 'internal'
    CHECK (engagement_type IN ('internal', 'client', 'collaboration')),
  ADD COLUMN IF NOT EXISTS budget_minor bigint,
  ADD COLUMN IF NOT EXISTS currency char(3) DEFAULT 'BRL',
  ADD COLUMN IF NOT EXISTS contract_start_date date,
  ADD COLUMN IF NOT EXISTS contract_end_date date,
  ADD COLUMN IF NOT EXISTS billing_model text
    CHECK (billing_model IN ('fixed', 'hourly', 'milestone')),
  ADD COLUMN IF NOT EXISTS hourly_rate_minor bigint;

-- Campos de demanda/billing em project_tasks
ALTER TABLE public.project_tasks
  ADD COLUMN IF NOT EXISTS demand_source text DEFAULT 'internal'
    CHECK (demand_source IN ('client', 'internal', 'dev')),
  ADD COLUMN IF NOT EXISTS estimated_hours decimal(5,2),
  ADD COLUMN IF NOT EXISTS actual_hours decimal(5,2),
  ADD COLUMN IF NOT EXISTS billing_rate_minor bigint,
  ADD COLUMN IF NOT EXISTS sla_deadline date,
  ADD COLUMN IF NOT EXISTS billed_amount_minor bigint;

-- Tabela de auditoria de acesso a projetos/recursos
CREATE TABLE IF NOT EXISTS public.collaboration_access_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resource_type text NOT NULL CHECK (resource_type IN ('project', 'task', 'sprint', 'deliverable')),
  resource_id uuid,
  action text NOT NULL CHECK (action IN ('view', 'edit', 'comment', 'export')),
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS collaboration_access_logs_project_idx
  ON public.collaboration_access_logs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS collaboration_access_logs_user_idx
  ON public.collaboration_access_logs(user_id, created_at DESC);

-- RLS: apenas membros do projeto podem ver logs de acesso
ALTER TABLE public.collaboration_access_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Project members can read access logs"
  ON public.collaboration_access_logs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.project_memberships pm
      WHERE pm.project_id = collaboration_access_logs.project_id
        AND pm.user_id = (SELECT auth.uid())
    )
    OR
    EXISTS (
      SELECT 1 FROM public.projects p
      JOIN public.organization_memberships om ON om.organization_id = p.managing_organization_id
      WHERE p.id = collaboration_access_logs.project_id
        AND om.user_id = (SELECT auth.uid())
        AND om.role IN ('owner', 'admin')
    )
    OR
    EXISTS (
      SELECT 1 FROM public.projects p
      JOIN public.project_organization_access poa ON poa.project_id = p.id
      JOIN public.organization_memberships om ON om.organization_id = poa.client_organization_id
      WHERE p.id = collaboration_access_logs.project_id
        AND om.user_id = (SELECT auth.uid())
    )
  );

-- Comentários
COMMENT ON COLUMN public.projects.engagement_type IS 'Tipo de engajamento: internal (interno RSBUILD), client (projeto para cliente), collaboration (colaboração B2B)';
COMMENT ON COLUMN public.projects.budget_minor IS 'Orçamento total do projeto em centavos';
COMMENT ON COLUMN public.projects.billing_model IS 'Modelo de cobrança: fixed (valor fixo), hourly (por hora), milestone (por entrega)';
COMMENT ON COLUMN public.project_tasks.demand_source IS 'Origem da demanda: client (criada pelo cliente), internal (criada pela equipe dev), dev (criada pelo dev)';
COMMENT ON COLUMN public.project_tasks.estimated_hours IS 'Horas estimadas para a tarefa';
COMMENT ON COLUMN public.project_tasks.actual_hours IS 'Horas reais trabalhadas';
COMMENT ON COLUMN public.project_tasks.billing_rate_minor IS 'Taxa de cobrança por hora em centavos';
COMMENT ON COLUMN public.project_tasks.sla_deadline IS 'Prazo SLA para conclusão';
COMMENT ON TABLE public.collaboration_access_logs IS 'Auditoria de acesso a projetos e recursos (quem acessou o quê e quando)';
