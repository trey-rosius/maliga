import { NextResponse } from "next/server";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { z } from "zod";
import {
  getAuthenticatedActor,
  getBackendUrl,
  getServiceClient,
} from "@/lib/amplify-server";
import {
  computeAvgProofHoursByOrg,
  computeResponsivenessMetrics,
} from "@/lib/responsiveness";
import { vouchForOrganization } from "@/lib/web-of-trust";

const AdminActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("UPDATE_ORG_STATUS"),
    organizationId: z.string().uuid(),
    vettingStatus: z.enum(["PENDING", "VERIFIED", "SUSPENDED"]),
  }),
  z.object({
    action: z.literal("RATE_ORG_RESPONSIVENESS"),
    organizationId: z.string().uuid(),
    responsivenessRating: z.number().min(1).max(5).nullable(),
    responsivenessNote: z.string().max(240).nullable().optional(),
  }),
  z.object({
    action: z.literal("CREATE_ORG"),
    name: z.string().min(3).max(160),
    slug: z.string().min(3).max(80).regex(/^[a-z0-9-]+$/),
    orgType: z.enum([
      "CHILDRENS_HOME",
      "COMMUNITY_KITCHEN",
      "LOCAL_NGO",
      "SCHOOL_PROGRAM",
    ]),
    regionPublic: z.string().min(2).max(120),
    beneficiaryCount: z.number().int().nonnegative().optional(),
    directorNamePrivate: z.string().min(2).max(120),
    directorPhonePrivate: z.string().min(6).max(60),
    directorEmailPrivate: z.string().email().optional().or(z.literal("")),
  }),
  z.object({
    action: z.literal("CREATE_STAFF_ACCOUNT"),
    email: z.string().email(),
    fullName: z.string().min(2).max(120),
    organizationId: z.string().uuid(),
    preferredLang: z.enum(["en", "fr"]).default("fr"),
  }),
  z.object({
    action: z.literal("UPDATE_BENCHMARK"),
    benchmarkId: z.string().uuid(),
    minPriceXaf: z.number().int().positive(),
    maxPriceXaf: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("VOUCH_ORGANIZATION"),
    voucherOrgId: z.string().uuid(),
    targetOrgId: z.string().uuid(),
    reason: z.string().max(300).optional(),
  }),
  z.object({
    action: z.literal("UPDATE_ORG_TRUST_TIER"),
    organizationId: z.string().uuid(),
    trustTier: z.enum(["PILOT", "VERIFIED", "TRUSTED_VOUCHER"]),
    reason: z.string().max(300).optional(),
  }),
]);

export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  if (actor.role !== "ADMIN") {
    return NextResponse.json({ error: "ADMIN role required." }, { status: 403 });
  }

  const service = getServiceClient();
  const serverAdmin = createServerAdmin({
    baseUrl: `${getBackendUrl()}/auth`,
  });

  const [
    orgsRes,
    contactsRes,
    payoutsRes,
    benchmarksRes,
    priceBandsRes,
    trustAuditLogsRes,
    profilesRes,
    pledgesRes,
    proofsRes,
    authUsersRes,
  ] = await Promise.all([
    service
      .from("organizations")
      .select("*")
      .order("created_at", { ascending: false }),
    service.from("organization_private_contacts").select("*"),
    service.from("organization_payout_rails").select("*"),
    service
      .from("commodity_benchmarks")
      .select("*")
      .order("region", { ascending: true })
      .order("commodity_key", { ascending: true }),
    service
      .from("commodity_price_bands")
      .select("*")
      .order("region", { ascending: true })
      .order("commodity_key", { ascending: true }),
    service
      .from("trust_audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40),
    service
      .from("profiles")
      .select("id, role, full_name, organization_id, preferred_lang, created_at")
      .order("created_at", { ascending: false }),
    service
      .from("funding_pledges")
      .select(
        `
          id, need_request_id, donor_user_id, donor_org_name, donor_type,
          amount_xaf, amount_usd, payment_rail, external_ref_id, is_public_donor, created_at,
          need_requests(title_en, title_fr, status, organizations(name, region_public))
        `
      )
      .order("created_at", { ascending: false })
      .limit(100),
    service
      .from("delivery_proofs")
      .select("organization_id, need_request_id, audit_status, verified_at, created_at")
      .eq("audit_status", "VERIFIED")
      .limit(300),
    serverAdmin.listUsers({ limit: 100, offset: 0 }).catch(() => ({
      data: { users: [] },
      error: null,
    })),
  ]);

  const contactsMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.organization_id, c])
  );
  const payoutsMap = new Map(
    (payoutsRes.data ?? []).map((p) => [p.organization_id, p])
  );
  const orgNameMap = new Map(
    (orgsRes.data ?? []).map((o) => [o.id, o.name])
  );
  const turnaroundMap = computeAvgProofHoursByOrg(
    (pledgesRes.data ?? []).map((p) => ({
      need_request_id: p.need_request_id,
      created_at: p.created_at,
    })),
    proofsRes.data ?? []
  );

  const organizations = (orgsRes.data ?? []).map((org) => {
    const turn = turnaroundMap.get(org.id) ?? {
      avgProofHours: null,
      verifiedProofCount: 0,
    };
    const responsiveness = computeResponsivenessMetrics({
      responsivenessRating: org.responsiveness_rating,
      avgProofHours: turn.avgProofHours,
      verifiedProofCount: turn.verifiedProofCount,
    });
    return {
      ...org,
      vouched_by_org_name: org.vouched_by_org_id
        ? (orgNameMap.get(org.vouched_by_org_id) ?? null)
        : null,
      privateContact: contactsMap.get(org.id) ?? null,
      payoutRails: payoutsMap.get(org.id) ?? null,
      responsiveness,
    };
  });

  const pledgeStatsByUser = new Map<
    string,
    { count: number; totalXaf: number; totalUsd: number }
  >();
  for (const p of pledgesRes.data ?? []) {
    if (!p.donor_user_id) continue;
    const prev = pledgeStatsByUser.get(p.donor_user_id) ?? {
      count: 0,
      totalXaf: 0,
      totalUsd: 0,
    };
    prev.count += 1;
    prev.totalXaf += p.amount_xaf;
    prev.totalUsd += Number(p.amount_usd ?? p.amount_xaf / 600);
    pledgeStatsByUser.set(p.donor_user_id, prev);
  }

  const profilesMap = new Map(
    (profilesRes.data ?? []).map((pr) => [pr.id, pr])
  );
  const authUsers =
    (authUsersRes?.data as {
      users?: Array<{
        id: string;
        email?: string | null;
        name?: string | null;
        createdAt?: string | null;
      }>;
    } | null)?.users ?? [];
  const authUsersMap = new Map(authUsers.map((u) => [u.id, u]));

  const allUserIds = new Set<string>([
    ...profilesMap.keys(),
    ...authUsersMap.keys(),
  ]);

  const users = Array.from(allUserIds).map((id) => {
    const profile = profilesMap.get(id);
    const authUser = authUsersMap.get(id);
    const stats = pledgeStatsByUser.get(id) ?? {
      count: 0,
      totalXaf: 0,
      totalUsd: 0,
    };
    return {
      id,
      email: authUser?.email ?? null,
      fullName: profile?.full_name ?? authUser?.name ?? "Unnamed User",
      role: profile?.role ?? "DONOR",
      organizationId: profile?.organization_id ?? null,
      organizationName: profile?.organization_id
        ? (orgNameMap.get(profile.organization_id) ?? null)
        : null,
      preferredLang: profile?.preferred_lang ?? "en",
      createdAt: profile?.created_at ?? authUser?.createdAt ?? null,
      pledgeCount: stats.count,
      totalPledgedXaf: stats.totalXaf,
      totalPledgedUsd: Number(stats.totalUsd.toFixed(2)),
    };
  });

  return NextResponse.json({
    organizations,
    benchmarks: benchmarksRes.data ?? [],
    priceBands: priceBandsRes.data ?? [],
    trustAuditLogs: (trustAuditLogsRes.data ?? []).map((log) => ({
      ...log,
      organizationName: orgNameMap.get(log.organization_id) ?? null,
      relatedOrgName: log.related_org_id
        ? (orgNameMap.get(log.related_org_id) ?? null)
        : null,
    })),
    users,
    pledges: pledgesRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  if (actor.role !== "ADMIN") {
    return NextResponse.json({ error: "ADMIN role required." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = AdminActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid Trust Ops payload.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const service = getServiceClient();
  const payload = parsed.data;

  if (payload.action === "UPDATE_ORG_STATUS") {
    const { data: currentOrg } = await service
      .from("organizations")
      .select("trust_tier")
      .eq("id", payload.organizationId)
      .maybeSingle();

    const nextTrustTier =
      payload.vettingStatus === "VERIFIED" &&
      currentOrg?.trust_tier === "PILOT"
        ? "VERIFIED"
        : undefined;

    const { data, error } = await service
      .from("organizations")
      .update({
        vetting_status: payload.vettingStatus,
        ...(nextTrustTier ? { trust_tier: nextTrustTier } : {}),
      })
      .eq("id", payload.organizationId)
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ organization: data });
  }

  if (payload.action === "VOUCH_ORGANIZATION") {
    const result = await vouchForOrganization({
      voucherOrgId: payload.voucherOrgId,
      targetOrgId: payload.targetOrgId,
      actorUserId: actor.userId,
      isAdminOverride: true,
      reason: payload.reason,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result);
  }

  if (payload.action === "UPDATE_ORG_TRUST_TIER") {
    const { data: prev } = await service
      .from("organizations")
      .select("trust_tier, name")
      .eq("id", payload.organizationId)
      .maybeSingle();

    const { data, error } = await service
      .from("organizations")
      .update({ trust_tier: payload.trustTier })
      .eq("id", payload.organizationId)
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    await service.from("trust_audit_logs").insert({
      organization_id: payload.organizationId,
      event_type: "MANUAL_TIER_UPDATE",
      previous_tier: prev?.trust_tier ?? null,
      new_tier: payload.trustTier,
      reason:
        payload.reason?.trim() ||
        `Trust Ops updated ${prev?.name ?? "organization"} tier to ${payload.trustTier}.`,
      actor_user_id: actor.userId,
    });
    return NextResponse.json({ organization: data });
  }

  if (payload.action === "RATE_ORG_RESPONSIVENESS") {
    const cleanNote = payload.responsivenessNote?.trim() || null;
    const roundedRating =
      payload.responsivenessRating !== null
        ? Number(payload.responsivenessRating.toFixed(1))
        : null;
    const { data, error } = await service
      .from("organizations")
      .update({
        responsiveness_rating: roundedRating,
        responsiveness_note: roundedRating !== null ? cleanNote : null,
        responsiveness_rated_at:
          roundedRating !== null ? new Date().toISOString() : null,
      })
      .eq("id", payload.organizationId)
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ organization: data });
  }

  if (payload.action === "CREATE_ORG") {
    const { data: org, error: orgError } = await service
      .from("organizations")
      .insert({
        name: payload.name,
        slug: payload.slug,
        org_type: payload.orgType,
        region_public: payload.regionPublic,
        beneficiary_count: payload.beneficiaryCount ?? null,
        vetting_status: "VERIFIED",
      })
      .select("*")
      .single();

    if (orgError || !org) {
      return NextResponse.json(
        { error: orgError?.message ?? "Failed to create organization." },
        { status: 400 }
      );
    }

    await service.from("organization_private_contacts").upsert({
      organization_id: org.id,
      director_name_private: payload.directorNamePrivate,
      director_phone_private: payload.directorPhonePrivate,
      director_email_private: payload.directorEmailPrivate || null,
    });

    return NextResponse.json({ organization: org }, { status: 201 });
  }

  if (payload.action === "CREATE_STAFF_ACCOUNT") {
    const serverAdmin = createServerAdmin({
      baseUrl: `${getBackendUrl()}/auth`,
    });
    const created = await serverAdmin.createUser({
      email: payload.email.trim().toLowerCase(),
      name: payload.fullName.trim(),
    });
    if (created.error || !created.data?.user?.id) {
      return NextResponse.json(
        { error: created.error?.message ?? "Failed to create Better Auth user." },
        { status: 400 }
      );
    }

    const { error: profErr } = await service.from("profiles").upsert(
      {
        id: created.data.user.id,
        role: "ORG_STAFF",
        full_name: payload.fullName,
        organization_id: payload.organizationId,
        preferred_lang: payload.preferredLang,
      },
      { onConflict: "id" }
    );

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }

    return NextResponse.json(
      {
        staffUser: {
          id: created.data.user.id,
          email: payload.email,
          fullName: payload.fullName,
          organizationId: payload.organizationId,
          role: "ORG_STAFF",
        },
      },
      { status: 201 }
    );
  }

  // UPDATE_BENCHMARK
  if (payload.maxPriceXaf < payload.minPriceXaf) {
    return NextResponse.json(
      { error: "maxPriceXaf must be >= minPriceXaf." },
      { status: 400 }
    );
  }

  const { data: benchmark, error: bErr } = await service
    .from("commodity_benchmarks")
    .update({
      min_price_xaf: payload.minPriceXaf,
      max_price_xaf: payload.maxPriceXaf,
      updated_at: new Date().toISOString(),
    })
    .eq("id", payload.benchmarkId)
    .select("*")
    .single();

  if (bErr) {
    return NextResponse.json({ error: bErr.message }, { status: 500 });
  }

  return NextResponse.json({ benchmark });
}
