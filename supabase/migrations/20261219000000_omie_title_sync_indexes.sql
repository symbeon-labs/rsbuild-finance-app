-- Sincronização Omie -> títulos internos: upsert idempotente por
-- (organization_id, deduplication_key). Índices parciais não servem de
-- alvo de ON CONFLICT via PostgREST; NULLs continuam distintos.
drop index if exists public.payable_titles_org_dedup_uidx;
drop index if exists public.payable_titles_org_dedup_key_uidx;
create unique index if not exists payable_titles_org_dedup_key_uidx
  on public.payable_titles (organization_id, deduplication_key);

drop index if exists public.receivable_titles_org_dedup_key_uidx;
create unique index if not exists receivable_titles_org_dedup_key_uidx
  on public.receivable_titles (organization_id, deduplication_key);

-- A chave natural (documento, vencimento, valor) colide entre títulos
-- Omie distintos (parcelas iguais); a identidade passa a ser a chave Omie.
drop index if exists public.receivable_titles_natural_key;
create index if not exists receivable_titles_natural_idx
  on public.receivable_titles (organization_id, document_number, due_date, amount_minor);
