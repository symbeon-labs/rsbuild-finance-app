-- Harden B2B collaboration access until a curated client portal exists.
-- The current project/task RLS exposes complete rows through PostgREST; therefore
-- granting a client organization access would also expose internal commercial fields.

DELETE FROM public.project_organization_access poa
USING public.projects p, public.organizations managing_org
WHERE poa.project_id = p.id
  AND p.managing_organization_id = managing_org.id
  AND managing_org.slug = 'rsbuild'
  AND p.engagement_type IN ('client', 'collaboration');

-- Access logs are internal governance data: only RSBUILD owners/admins may read.
DROP POLICY IF EXISTS "Project members can read access logs"
  ON public.collaboration_access_logs;
DROP POLICY IF EXISTS "Internal members can read access logs"
  ON public.collaboration_access_logs;

CREATE POLICY "RSBUILD owners and admins read collaboration access logs"
  ON public.collaboration_access_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.projects p
      JOIN public.organization_memberships om
        ON om.organization_id = p.managing_organization_id
      JOIN public.organizations o
        ON o.id = om.organization_id
      WHERE p.id = collaboration_access_logs.project_id
        AND o.slug = 'rsbuild'
        AND om.user_id = (SELECT auth.uid())
        AND om.role IN ('owner', 'admin')
    )
  );

GRANT SELECT ON public.collaboration_access_logs TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.collaboration_access_logs FROM authenticated;
