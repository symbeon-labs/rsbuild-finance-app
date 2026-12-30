import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { canManageOrganizationInvitations } from "@/lib/platform-authorization";
import type { MemberRole } from "@/lib/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACTIVE = ["pending", "sent"] as const;

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

export async function GET(request: Request) {
  const session = await createClient();
  const { data: { user }, error } = await session.auth.getUser();
  if (error || !user?.email) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const admin = createAdminClient();
  const organizationId = new URL(request.url).searchParams.get("organizationId");
  let query = admin.from("organization_invitations")
    .select("id, organization_id, email, role, status, expires_at, created_at, organizations(display_name)")
    .order("created_at", { ascending: false });

  if (organizationId) {
    if (!UUID.test(organizationId)) return NextResponse.json({ error: "invalid_organization" }, { status: 400 });
    const { data: membership, error: membershipError } = await session
      .from("organization_memberships").select("role")
      .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
    const { data: platformAdminData } = await session.rpc("is_platform_administrator");
    const { data: targetOrg } = await admin
      .from("organizations").select("slug").eq("id", organizationId).maybeSingle();
    const canManage = !membershipError && canManageOrganizationInvitations({
      organizationSlug: targetOrg?.slug ?? "",
      organizationRole: (membership?.role ?? null) as MemberRole | null,
      platformAdministrator: platformAdminData === true
    });
    if (!canManage) {
      return NextResponse.json({
        error: targetOrg?.slug === "rsbuild"
          ? "rsbuild_invitation_platform_admin_required"
          : "organization_admin_required"
      }, { status: 403 });
    }
    query = query.eq("organization_id", organizationId);
  } else {
    query = query.eq("email", user.email.trim().toLowerCase())
      .in("status", [...ACTIVE])
      .gt("expires_at", new Date().toISOString())
      .or(`invited_user_id.is.null,invited_user_id.eq.${user.id}`);
  }

  const { data, error: queryError } = await query;
  if (queryError) return NextResponse.json({ error: "invitations_unavailable" }, { status: 502 });
  return NextResponse.json({ invitations: data ?? [] }, {
    headers: { "Cache-Control": "private, no-store" }
  });
}

export async function POST(request: Request) {
  try {
    if (!sameOrigin(request)) return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });

    const session = await createClient();
    const { data: { user }, error: authError } = await session.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
    if (!consumeRateLimit(`${user.id}:/api/organization-invitations`)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    let body: { organizationId?: string; email?: string; role?: string };
    try { body = await request.json(); } catch {
      return NextResponse.json({ error: "invalid_json" }, { status: 400 });
    }

    const organizationId = String(body.organizationId ?? "");
    const email = String(body.email ?? "").trim().toLowerCase();
    const role = String(body.role ?? "viewer");
    if (!UUID.test(organizationId) || email.length > 254 || !EMAIL.test(email)
      || !["viewer", "operator", "admin"].includes(role)) {
      return NextResponse.json({ error: "invalid_invitation" }, { status: 400 });
    }

    const { data: membership, error: membershipError } = await session
      .from("organization_memberships").select("role")
      .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
    const { data: platformAdminData } = await session.rpc("is_platform_administrator");
    const isPlatformAdmin = platformAdminData === true;
    const admin = createAdminClient();
    const { data: targetOrg, error: orgError } = await admin
      .from("organizations").select("id, slug").eq("id", organizationId).maybeSingle();
    if (orgError || !targetOrg) return NextResponse.json({ error: "organization_not_found" }, { status: 404 });
    const canManage = !membershipError && canManageOrganizationInvitations({
      organizationSlug: targetOrg.slug,
      organizationRole: (membership?.role ?? null) as MemberRole | null,
      platformAdministrator: isPlatformAdmin
    });
    if (!canManage) {
      await recordAuditEvent({
        organizationId, actorId: user.id, actorEmail: user.email ?? null,
        eventType: "access.denied", entityType: "organization", entityId: organizationId,
        metadata: { reason: "insufficient_role", path: "/api/organization-invitations", method: "POST" }
      });
      return NextResponse.json({
        error: targetOrg.slug === "rsbuild"
          ? "rsbuild_invitation_platform_admin_required"
          : "organization_admin_required"
      }, { status: 403 });
    }
    if (role === "admin" && membership?.role !== "owner" && !isPlatformAdmin) {
      return NextResponse.json({ error: "only_owner_can_invite_admin" }, { status: 403 });
    }

    let existingAuthUser: { id: string } | null = null;
    for (let page = 1; page <= 20 && !existingAuthUser; page++) {
      const { data: list, error: listError } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (listError) return NextResponse.json({ error: "user_lookup_failed" }, { status: 502 });
      const found = list.users.find((candidate) => candidate.email?.trim().toLowerCase() === email);
      if (found) existingAuthUser = { id: found.id };
      if (!list.users.length || list.users.length < 200) break;
    }

    if (existingAuthUser) {
      const { data: existingMember, error: memberLookupError } = await admin.from("organization_memberships")
        .select("role").eq("organization_id", organizationId).eq("user_id", existingAuthUser.id).maybeSingle();
      if (memberLookupError) return NextResponse.json({ error: "membership_lookup_failed" }, { status: 502 });
      if (existingMember) return NextResponse.json({ error: "user_already_member" }, { status: 409 });
    }

    const { data: existingInvite, error: lookupError } = await admin
      .from("organization_invitations").select("id, status")
      .eq("organization_id", organizationId).eq("email", email).maybeSingle();
    if (lookupError) return NextResponse.json({ error: "invitation_lookup_failed" }, { status: 502 });
    if (existingInvite && ACTIVE.includes(existingInvite.status as typeof ACTIVE[number])) {
      return NextResponse.json({ error: "invitation_already_pending" }, { status: 409 });
    }

    let invitedUserId: string | null = existingAuthUser?.id ?? null;
    let delivery: "email" | "sign_in_required" = existingAuthUser ? "sign_in_required" : "email";
    if (!existingAuthUser) {
      const { data: authInvitation, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: new URL("/auth/callback?next=/", request.url).toString(),
        data: { invitation_flow: "organization" }
      });
      if (!authInvitation?.user?.id || inviteError) {
        return NextResponse.json({ error: "invite_delivery_failed" }, { status: 502 });
      }
      invitedUserId = authInvitation.user.id;
    }

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const invitationRecord = {
      organization_id: organizationId, email, role, invited_by: user.id,
      invited_user_id: invitedUserId, status: delivery === "email" ? "sent" : "pending",
      expires_at: expiresAt, accepted_at: null, accepted_by: null, revoked_at: null, revoked_by: null
    };
    const write = existingInvite
      ? await admin.from("organization_invitations").update(invitationRecord).eq("id", existingInvite.id).select("id").single()
      : await admin.from("organization_invitations").insert(invitationRecord).select("id").single();

    if (write.error || !write.data) {
      if (/rsbuild_invitation_platform_admin_required/i.test(write.error?.message ?? "")) {
        return NextResponse.json({ error: "rsbuild_invitation_platform_admin_required" }, { status: 403 });
      }
      return NextResponse.json({ error: "invitation_record_failed" }, { status: 502 });
    }

    await recordAuditEvent({
      organizationId, actorId: user.id, actorEmail: user.email ?? null,
      eventType: delivery === "email" ? "invitation.sent" : "invitation.pending", entityType: "organization_invitation", entityId: write.data.id,
      metadata: { invitedEmail: email, role, delivery, expiresAt }
    });

    return NextResponse.json({
      ok: true, invitationId: write.data.id, email, role, delivery, expiresAt
    }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error(JSON.stringify({
      event: "organization_invitations_unhandled_error",
      error: err instanceof Error ? err.message : String(err)
    }));
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  const session = await createClient();
  const { data: { user }, error } = await session.auth.getUser();
  if (error || !user?.email) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: { invitationId?: string };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!body.invitationId || !UUID.test(body.invitationId)) {
    return NextResponse.json({ error: "invalid_invitation" }, { status: 400 });
  }

  const { data, error: acceptError } = await session.rpc("accept_organization_invitation", {
    p_invitation_id: body.invitationId
  });
  if (acceptError) {
    const code = acceptError.message || "invitation_accept_failed";
    const status = /invitation_not_found/i.test(code) ? 404
      : /expired/i.test(code) ? 410
      : /authentication|verified_email|owner_membership/i.test(code) ? 403
      : /not_pending/i.test(code) ? 409 : 400;
    return NextResponse.json({ error: "invitation_accept_failed", detail: code }, { status });
  }

  const result = data as { organization_id?: string; role?: string };
  await recordAuditEvent({
    organizationId: result.organization_id ?? "",
    actorId: user.id, actorEmail: user.email,
    eventType: "invitation.accepted", entityType: "organization_invitation",
    entityId: body.invitationId, metadata: { role: result.role }
  });
  return NextResponse.json({ ok: true, organizationId: result.organization_id, role: result.role }, {
    headers: { "Cache-Control": "private, no-store" }
  });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  const session = await createClient();
  const { data: { user }, error } = await session.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: { invitationId?: string };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!body.invitationId || !UUID.test(body.invitationId)) {
    return NextResponse.json({ error: "invalid_invitation" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: invitation, error: lookupError } = await admin
    .from("organization_invitations")
    .select("id, organization_id, status, email, organizations(slug)")
    .eq("id", body.invitationId)
    .maybeSingle();
  if (lookupError) return NextResponse.json({ error: "invitation_lookup_failed" }, { status: 502 });
  if (!invitation) return NextResponse.json({ error: "invitation_not_found" }, { status: 404 });

  const { data: membership, error: membershipError } = await session
    .from("organization_memberships").select("role")
    .eq("organization_id", invitation.organization_id).eq("user_id", user.id).maybeSingle();
  const { data: platformAdminData } = await session.rpc("is_platform_administrator");
  const invitationOrg = invitation.organizations as unknown as { slug?: string } | null;
  const canManage = !membershipError && canManageOrganizationInvitations({
    organizationSlug: invitationOrg?.slug ?? "",
    organizationRole: (membership?.role ?? null) as MemberRole | null,
    platformAdministrator: platformAdminData === true
  });
  if (!canManage) {
    return NextResponse.json({
      error: invitationOrg?.slug === "rsbuild"
        ? "rsbuild_invitation_platform_admin_required"
        : "organization_admin_required"
    }, { status: 403 });
  }
  if (!ACTIVE.includes(invitation.status as typeof ACTIVE[number])) {
    return NextResponse.json({ error: "invitation_not_pending" }, { status: 409 });
  }

  const { data: revoked, error: revokeError } = await admin.from("organization_invitations")
    .update({ status: "revoked", revoked_at: new Date().toISOString(), revoked_by: user.id })
    .eq("id", body.invitationId).in("status", [...ACTIVE]).select("id").maybeSingle();
  if (revokeError) {
    if (/rsbuild_invitation_platform_admin_required/i.test(revokeError.message ?? "")) {
      return NextResponse.json({ error: "rsbuild_invitation_platform_admin_required" }, { status: 403 });
    }
    return NextResponse.json({ error: "invitation_revoke_failed" }, { status: 502 });
  }
  if (!revoked) return NextResponse.json({ error: "invitation_not_pending" }, { status: 409 });

  await recordAuditEvent({
    organizationId: invitation.organization_id,
    actorId: user.id,
    actorEmail: user.email ?? null,
    eventType: "invitation.revoked",
    entityType: "organization_invitation",
    entityId: invitation.id,
    metadata: { invitedEmail: invitation.email }
  });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
}
