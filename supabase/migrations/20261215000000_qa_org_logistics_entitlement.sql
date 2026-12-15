-- Corrige drift de entitlement: organizações QA perderam o ambiente 'qa'
-- para a capability logistics (estavam apenas 'sandbox'), enquanto as
-- organizações de produção mantêm ['qa','sandbox'].
--
-- A migration 20261202000000 concedeu ['qa','sandbox'] para todas as
-- capabilities das orgs QA; esta restaura o escopo pretendido apenas para
-- logistics, sem tocar em demais capabilities ou tenants.

UPDATE public.organization_capability_licenses l
SET entitled_environments = array['qa', 'sandbox']::text[],
    updated_at = now()
FROM public.organizations o
WHERE l.organization_id = o.id
  AND o.slug IN ('mundo_sabor_qa', 'hub_acai_qa')
  AND l.capability_key = 'logistics'
  AND NOT (l.entitled_environments @> array['qa']::text[]);
