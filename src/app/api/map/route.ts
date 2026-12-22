import { NextResponse } from "next/server";
import { getAnonClient, getServiceClient } from "@/lib/amplify-server";
import {
  evaluateOverdueStatus,
  normalizeLadderTier,
  normalizePolicyPack,
  resolvePrivacySafeCoordinates,
} from "@/lib/policy-packs";

/**
 * GET /api/map
 *
 * Privacy-Tiered Public Trust Map endpoint:
 * - Returns verified workspaces with coordinates strictly snapped to each
 *   policy pack's privacy rule (`CITY_CLUSTER` for children's homes — NEVER
 *   exact addresses; `EXACT_VENUE` for public events; `NEIGHBORHOOD` for projects).
 * - Exposes verified proof totals, peer vouch counts, overdue flags, and latest
 *   certificate link so donors/sponsors can discover honest local operators.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const policyPackFilter = searchParams.get("policyPack")?.trim() || null;

  const anon = getAnonClient();
  const service = getServiceClient();

  const [orgsRes, ledgerRes, vouchesRes, needsRes, pledgesRes] =
    await Promise.all([
      anon
        .from("organizations")
        .select(
          "id, slug, name, org_type, policy_pack, geo_precision, lat_public, lng_public, region_public, beneficiary_count, trust_tier, ladder_tier, responsiveness_rating"
        )
        .eq("vetting_status", "VERIFIED")
        .order("name", { ascending: true }),
      anon
        .from("public_verified_ledger")
        .select(
          "proof_id, organization_id, certificate_hash, verified_at, target_amount_xaf, target_amount_usd, estimated_meals, need_title_en, need_title_fr, is_demo"
        )
        .order("verified_at", { ascending: false })
        .limit(500),
      anon
        .from("peer_vouches")
        .select("id, organization_id, voucher_name, voucher_role")
        .eq("verified_by_admin", true),
      anon
        .from("need_requests")
        .select("id, organization_id, status"),
      service
        .from("funding_pledges")
        .select("need_request_id, proof_due_at, created_at")
        .limit(500),
    ]);

  if (orgsRes.error) {
    return NextResponse.json(
      { error: `Failed to load Public Trust Map: ${orgsRes.error.message}` },
      { status: 500 }
    );
  }

  const pledgesByNeed = new Map<
    string,
    Array<{ proof_due_at?: string | null; created_at?: string | null }>
  >();
  for (const p of pledgesRes.data ?? []) {
    const list = pledgesByNeed.get(p.need_request_id) ?? [];
    list.push(p);
    pledgesByNeed.set(p.need_request_id, list);
  }

  const overdueCountByOrg = new Map<string, number>();
  const openCountByOrg = new Map<string, number>();
  for (const n of needsRes.data ?? []) {
    if (n.status === "OPEN") {
      openCountByOrg.set(
        n.organization_id,
        (openCountByOrg.get(n.organization_id) ?? 0) + 1
      );
    }
    const evalRes = evaluateOverdueStatus({
      status: n.status,
      pledges: pledgesByNeed.get(n.id) ?? [],
    });
    if (evalRes.isOverdue) {
      overdueCountByOrg.set(
        n.organization_id,
        (overdueCountByOrg.get(n.organization_id) ?? 0) + 1
      );
    }
  }

  const vouchesByOrg = new Map<
    string,
    Array<{ id: string; voucher_name: string; voucher_role: string }>
  >();
  for (const v of vouchesRes.data ?? []) {
    const list = vouchesByOrg.get(v.organization_id) ?? [];
    list.push(v);
    vouchesByOrg.set(v.organization_id, list);
  }

  const proofsByOrg = new Map<
    string,
    Array<{
      proof_id: string | null;
      certificate_hash: string | null;
      verified_at: string | null;
      target_amount_xaf: number | null;
      target_amount_usd: number | null;
      estimated_meals: number | null;
      need_title_en: string | null;
      need_title_fr: string | null;
    }>
  >();
  for (const p of ledgerRes.data ?? []) {
    if (!p.organization_id) continue;
    const list = proofsByOrg.get(p.organization_id) ?? [];
    list.push(p);
    proofsByOrg.set(p.organization_id, list);
  }

  const pins = (orgsRes.data ?? [])
    .map((org) => {
      const policyPack = normalizePolicyPack(org.policy_pack);
      const geo = resolvePrivacySafeCoordinates({
        lat: org.lat_public,
        lng: org.lng_public,
        regionPublic: org.region_public,
        geoPrecision: org.geo_precision,
        policyPack,
      });
      const orgProofs = proofsByOrg.get(org.id) ?? [];
      const latestProof = orgProofs[0] ?? null;
      const orgVouches = vouchesByOrg.get(org.id) ?? [];

      return {
        organizationId: org.id,
        slug: org.slug,
        name: org.name,
        orgType: org.org_type,
        policyPack,
        geoPrecision: geo.effectivePrecision,
        privacyRadiusMeters: geo.privacyRadiusMeters,
        lat: geo.lat,
        lng: geo.lng,
        regionPublic: org.region_public,
        beneficiaryCount: org.beneficiary_count,
        trustTier: org.trust_tier ?? "VERIFIED",
        ladderTier: normalizeLadderTier(org.ladder_tier),
        responsivenessRating: org.responsiveness_rating,
        verifiedProofsCount: orgProofs.length,
        totalVerifiedXaf: orgProofs.reduce(
          (sum, p) => sum + Number(p.target_amount_xaf ?? 0),
          0
        ),
        totalVerifiedUsd: Number(
          orgProofs
            .reduce((sum, p) => sum + Number(p.target_amount_usd ?? 0), 0)
            .toFixed(2)
        ),
        openNeedsCount: openCountByOrg.get(org.id) ?? 0,
        overdueCount: overdueCountByOrg.get(org.id) ?? 0,
        peerVouchCount: orgVouches.length,
        topVoucherName: orgVouches[0]?.voucher_name ?? null,
        latestCertificateHash: latestProof?.certificate_hash ?? null,
        latestVerifiedAt: latestProof?.verified_at ?? null,
        latestTitleEn: latestProof?.need_title_en ?? null,
        latestTitleFr: latestProof?.need_title_fr ?? null,
      };
    })
    .filter((pin) =>
      policyPackFilter && policyPackFilter !== "ALL"
        ? pin.policyPack === policyPackFilter
        : true
    );

  return NextResponse.json({
    pins,
    summary: {
      totalWorkspaces: pins.length,
      childSafeguardingCount: pins.filter(
        (p) => p.policyPack === "CHILD_SAFEGUARDING_FOOD"
      ).length,
      eventSponsorshipCount: pins.filter(
        (p) => p.policyPack === "EVENT_SPONSORSHIP"
      ).length,
      communityMilestoneCount: pins.filter(
        (p) => p.policyPack === "COMMUNITY_MILESTONE"
      ).length,
    },
  });
}
