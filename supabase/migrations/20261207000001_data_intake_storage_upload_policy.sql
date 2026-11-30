-- Data Intake V1: the browser uploads file bytes directly to private Storage
-- via uploadToSignedUrl (see app/components/finance/data-intake-panel.tsx).
-- The signed upload token authorizes the path, but storage.objects RLS still
-- requires an INSERT policy for the authenticated role — without it every
-- upload fails with 403 AccessDenied. Mirrors the rsbuild-source-artifacts
-- convention: first path folder must be the organization UUID and the caller
-- must be owner/admin/operator.

drop policy if exists "tenant operators upload intake documents" on storage.objects;
create policy "tenant operators upload intake documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'rsbuild-data-intake'
    and exists (
      select 1 from public.organization_memberships m
      where m.user_id = (select auth.uid())
        and m.organization_id::text = (storage.foldername(name))[1]
        and m.role in ('owner','admin','operator')
    )
  );
