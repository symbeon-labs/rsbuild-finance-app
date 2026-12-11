-- Endurece a leitura de collaboration_access_logs: logs de acesso são
-- auditoria interna. Remove o acesso via project_organization_access que
-- permitia qualquer membro (incl. viewer) da organização cliente ler.

DROP POLICY IF EXISTS "Project members can read access logs"
  ON public.collaboration_access_logs;

CREATE POLICY "Internal members can read access logs"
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
    )
  );
