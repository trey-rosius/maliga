import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import {
  normalizeTrustTier,
  regionsMatchForVouching,
  vouchForOrganization,
} from "@/lib/web-of-trust";

const VouchSchema = z.object({
  targetOrgId: z.string().uuid(),
  reason: z.string().max(300).optional(),
});

/**
 * GET /api/org/vouch
 * Lists organizations in the signed-in TRUSTED_VOUCHER's city/region eligible for peer vouching.
 */
export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor || (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!actor.organizationId) {
    return NextResponse.json({ eligibleOrganizations: [], canVouch: false });
  }

  const service = getServiceClient();
  const { data: myOrg } = await service
    .from("organizations")
    .select("id, name, region_public, vetting_status, trust_tier")
    .eq("id", actor.organizationId)
    .maybeSingle();

  if (
    !myOrg ||
    myOrg.vetting_status !== "VERIFIED" ||
    normalizeTrustTier(myOrg.trust_tier) !== "TRUSTED_VOUCHER"
  ) {
    return NextResponse.json({
      canVouch: false,
      myTrustTier: normalizeTrustTier(myOrg?.trust_tier),
      eligibleOrganizations: [],
    });
  }

  const { data: peers } = await service
    .from("organizations")
    .select("id, name, slug, region_public, org_type, vetting_status, trust_tier, vouched_by_org_id")
    .neq("id", myOrg.id)
    .order("created_at", { ascending: false })
    .limit(50);

  const eligible = (peers ?? []).filter((p) =>
    regionsMatchForVouching(myOrg.region_public, p.region_public)
  );

  return NextResponse.json({
    canVouch: true,
    myTrustTier: "TRUSTED_VOUCHER",
    myRegion: myOrg.region_public,
    eligibleOrganizations: eligible,
  });
}

/**
 * POST /api/org/vouch
 * Allows a TRUSTED_VOUCHER organization to vouch for a peer in the same city/region.
 */
export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor || actor.role !== "ORG_STAFF" || !actor.organizationId) {
    return NextResponse.json(
      { error: "Only staff of a TRUSTED_VOUCHER organization can peer-vouch." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = VouchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid vouch payload." },
      { status: 400 }
    );
  }

  const result = await vouchForOrganization({
    voucherOrgId: actor.organizationId,
    targetOrgId: parsed.data.targetOrgId,
    actorUserId: actor.userId,
    isAdminOverride: false,
    reason: parsed.data.reason,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(result, { status: 200 });
}
