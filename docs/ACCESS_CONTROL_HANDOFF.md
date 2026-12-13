# RSBUILD OS — Access Control Handoff

**Status:** implementation handoff; decisions consolidated from merged code, migrations and PR history.  
**Updated:** 2026-12-13  
**Repository:** [symbeon-labs/rsbuild-finance-app](https://github.com/symbeon-labs/rsbuild-finance-app)  
**Scope:** identity, organization membership, platform authority, project grants, sprint/task contribution and UI enforcement.

## 1. Executive decision

Authorization is layered and scope-bound. Do not collapse identity, organization role, platform authority, project grant, capability/license or environment entitlement into one role.

The governing rule is:

> Being a developer does not make someone an RSBUILD administrator. Membership in RSBUILD does not automatically grant access to every project. Access to a project does not grant access to a client's operational workspace or financial data.

Default-deny applies. UI visibility is a usability layer; server authorization and database RLS are the enforcement boundary.

## 2. Authorization layers

| Layer | Source of truth | Purpose |
|---|---|---|
| Authenticated identity | Supabase Auth user | Who is acting |
| Organization membership | `organization_memberships` | Access to a tenant/workspace and tenant-scoped role |
| Platform authority | `is_platform_administrator()` / platform administrator registry | Platform-wide administrative authority |
| Project grant | `project_memberships` | Individual access to a project |
| Organization project grant | `project_organization_access` | Reserved B2B access model; do not issue grants to client organizations until a curated portal safely projects non-commercial fields |
| Capability/license | `organization_capability_licenses` | Which product capability is usable by an organization and environment |
| Environment grant | QA / production / sandbox entitlement | Where a capability may be used |

These layers are not interchangeable. In particular, `role_title`, onboarding profile choice, preferred module, email address, browser storage and client-side simulated roles are not authorization grants.

## 3. Organization roles

The implemented tenant RBAC vocabulary in `lib/permissions.ts` is:

| Role | Meaning | Boundary |
|---|---|---|
| `owner` | Organization owner | Manages the organization within allowed tenant scope; not automatically a platform administrator |
| `admin` | Organization administration | Manages permitted organization operations and approvals |
| `operator` | Operational execution | Executes enabled operations; does not administer members or grant capabilities |
| `viewer` | Read-only | Reads information explicitly authorized for the organization |

The role hierarchy is not a universal numeric permission ladder. Each protected action must use its own authorization rule.

## 4. Platform authority

Platform-wide authority is separate from tenant RBAC and is resolved server-side through `is_platform_administrator()`. Never infer it from an `owner` role, a job title, an email substring, a domain suffix or a UI state.

The master-identity restriction used for particular internal surfaces (for example, the advanced Rubi channel) is a product-specific gate. It must not become a general-purpose substitute for RBAC or project grants.

## 5. Project access levels

Project collaboration is scoped through:

- `project_memberships`: direct user-to-project grant. This is the supported path for internal RSBUILD developers.
- `project_organization_access`: reserved organization-to-project model for a future curated client portal. It must not be granted to client organizations while project APIs/RLS expose full project and commercial rows.
- `access_level`: `viewer` or `contributor` on direct user grants. The organization-level table is not an alternate path to developer contribution.

| Project level | Read project | Create/update sprints, tasks, deliverables and dependencies |
|---|---:|---:|
| `viewer` | Yes | No |
| `contributor` | Yes | Yes |

A direct user grant is restricted to the project. It does not create an organization membership, elevate the user's tenant role, grant access to another project, or grant client production access. The B2B organization-grant path must not be used for client/collaboration projects until a safe client-facing projection exists. The current administrative API still accepts organization targets, so disabling that mutation path is a separate hardening follow-up; this PR does not create or broaden such grants.

RSBUILD `owner`/`admin` retain project-management authority within the existing RLS boundary. A verified platform administrator does not automatically inherit a project grant merely by holding platform authority. An RSBUILD `operator` must have an explicit direct `project_memberships` contributor grant to receive contribution controls for that project.

## 6. Enforcement contract

1. Authenticate with Supabase Auth on every protected request.
2. Resolve the real organization membership server-side.
3. Resolve platform authority through the server-side platform-admin RPC.
4. Resolve the direct user-to-project grant for the project being accessed. Do not use client-organization grants as a substitute for internal developer collaboration.
5. Enforce read/write access in database RLS and any service-role API path.
6. Return project-specific effective capabilities to the UI; never pass one organization-wide boolean as a substitute for per-project grants.
7. Record access changes and relevant collaboration actions in the audit trail.
8. Revocation must take effect on the next authorization check; cached UI state is not authority.

The sprint/task/deliverable/dependency routes use the authenticated Supabase client and rely on RLS. The project portfolio endpoint requires RSBUILD membership; RLS remains the project-row filter. Non-platform users are additionally narrowed to explicit project grants by the endpoint.

## 7. Historical decisions and implementation lineage

| Date | PR / migration | Decision or effect | Current interpretation |
|---|---|---|---|
| 2026-11-06 | [PR #15](https://github.com/symbeon-labs/rsbuild-finance-app/pull/15) — closed without merge | Proposed a server-rendered observability console gated by exact `RSBUILD_DEV_EMAIL` allowlist | Historical restricted-console proposal. Do not treat the closed PR as merged; #27 is the later developer-zone hardening |
| 2026-11-04 | [PR #12](https://github.com/symbeon-labs/rsbuild-finance-app/pull/12) — closed without merge | D02 proposal for SSR Supabase Auth, tenant provisioning, persistence, RLS and private Storage | Historical architecture package, not a merged authorization artifact. Verify current behavior against main and migrations |
| 2026-11-10 | [PR #27](https://github.com/symbeon-labs/rsbuild-finance-app/pull/27) | Removed email-fragment developer heuristics, static browser PIN and sessionStorage authorization; introduced server-computed developer allowlist; enforced Owner/Admin for settlement actions | Merged developer-zone hardening. Does not define project-scoped collaboration |
| 2026-11-11 | `20261111220000_project_portfolio_and_sprints.sql` | Created project portfolio, project memberships, organization project access, sprints, tasks, dependencies and deliverables with RLS | Foundation of project-scoped access |
| 2026-11-17 | `20261117000100_project_scoped_collaboration.sql` | Added `can_read_rsbuild_project` and `can_operate_rsbuild_project`; separated read and contribution checks | Initial database enforcement for direct project grants |
| 2026-11-18 | [PR #89](https://github.com/symbeon-labs/rsbuild-finance-app/pull/89) — closed without merge | Proposed invitation lifecycle: membership only after verified invitation acceptance, with expiry, revocation and audit events | The PR itself did not merge. Current invitation controls are represented by later migrations and PRs #217/#220; verify those artifacts, not the old branch |
| 2026-11-18 | [PR #107](https://github.com/symbeon-labs/rsbuild-finance-app/pull/107) — closed without merge | Proposed license-driven module availability, environment entitlements and fail-closed navigation | The PR itself did not merge. The current capability/license model exists in main and remains separate from project grants |
| 2026-11-28 | `20261128000000_separate_platform_and_org_authority.sql` | Created the separate platform-administrator registry and server-side `is_platform_administrator()`; moved project predicates into `app_private` with public SECURITY INVOKER wrappers | Canonical separation of platform authority and organization ownership; keep privileged predicate implementations private |
| 2026-11-28 | [PR #174](https://github.com/symbeon-labs/rsbuild-finance-app/pull/174) | Corrected tenant sidebar leakage and separated RSBUILD control-plane navigation from tenant modules | Navigation/UI isolation only; not a substitute for RLS or API authorization |
| 2026-11-30 | [PR #179](https://github.com/symbeon-labs/rsbuild-finance-app/pull/179) | Classified Mundo do Sabor QA samples and documented provenance, minimization, access, segregation and retention boundaries | Data-governance context; does not grant access or prove isolation by itself |
| 2026-12-01 | [PR #217](https://github.com/symbeon-labs/rsbuild-finance-app/pull/217) | Restricted advanced Rubi channel and hardened invitation authorization using platform-admin checks | Product-specific privileged channel and invitation boundary; not a replacement for project access |
| 2026-12-02 | [PR #220](https://github.com/symbeon-labs/rsbuild-finance-app/pull/220) | Protected governance, audit and multi-tenant invitations | Preserve separation of tenant administration and platform authority |
| 2026-12-11 | [PR #224](https://github.com/symbeon-labs/rsbuild-finance-app/pull/224) | Extended B2B collaboration, engagement, demands and hours; removed existing client organization grants while no curated portal exists | Explicit boundary: project RLS exposes complete rows including budget, rates and billed values. Do not grant client organizations access before safe field projection |
| 2026-12-13 | commit `268ff7da` | Decoupled engineering onboarding flow from operational module selection | Onboarding preference is UX only; it does not grant permissions |
| 2026-12-13 | [PR #237](https://github.com/symbeon-labs/rsbuild-finance-app/pull/237) — `lib/project-access.ts`, project portfolio API/UI | Aligns project contribution controls with direct user-to-project grants; removes organization-wide `operator` as an implicit write capability. No database migration is required | Must be verified through CI and direct-grant QA before production claim |

### Related work that remains separate

- [PR #206](https://github.com/symbeon-labs/rsbuild-finance-app/pull/206) documents a reconciliation authorization bypass. It is a separate financial-operation boundary and must not be silently considered fixed by project collaboration changes.
- [PR #104](https://github.com/symbeon-labs/rsbuild-finance-app/pull/104) hardens public table privileges and default ACLs. It is a separate database privilege baseline, remains open, and does not define project membership semantics.
- [PR #235](https://github.com/symbeon-labs/rsbuild-finance-app/pull/235) is an open company onboarding / environment-promotion change. Do not treat an open PR as a merged authorization decision.
- [PR #236](https://github.com/symbeon-labs/rsbuild-finance-app/pull/236) is a separate Rubi task-execution change and remains outside this access-control handoff.

## 8. Decisions to preserve

- No public self-registration that grants organization membership.
- Organization invitations and membership provisioning remain explicit and audited.
- A developer onboarding choice does not elevate role or create a project grant.
- No access by email substring, static PIN, localStorage, sessionStorage or simulated role.
- Project `viewer` is read-only even if the user is an organization `operator`.
- Project `contributor` is write-enabled only inside the directly granted project.
- Do not grant `project_organization_access` to a client organization until a curated portal removes commercial fields from its projection; the current project row includes budgets, rates and billed values.
- Client organizations remain isolated; project grants do not imply access to client operational data.
- Platform administration is a distinct server-verified authority and does not, by itself, imply project-level contribution.
- Service-role writes must perform an equivalent server-side authorization check before mutation.

## 9. Open validation items / non-goals

- Run typecheck, unit tests, build and all relevant pgTAP suites on the PR head.
- Verify direct-user viewer denial for every write route (sprints, tasks, deliverables, dependencies).
- Verify direct-user contributor access is limited to the granted project and disappears after revocation.
- Do not issue organization-level grants for client/collaboration engagements until the safe portal projection and field-level security tests exist. Separately harden the administrative grant API/RLS so this operational rule cannot be bypassed.
- Review whether project viewers/contributors should see budget, hourly rate, billing rate, billed amount and other commercial metadata. The current portfolio projection contains these fields; PR #224 explicitly blocked client organization grants until a curated projection exists. This handoff preserves that boundary.
- Review the separate financial-data authorization issue in PR #206 / PR #104 on its own evidence.

No migration has been applied to any Supabase environment by this handoff. A code merge is not evidence of database application or production homologation.
