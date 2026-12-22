import { NextResponse } from "next/server";
import {
  getAnonClient,
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import {
  computeAvgProofHoursByOrg,
  computeResponsivenessMetrics,
} from "@/lib/responsiveness";
import {
  evaluateOverdueStatus,
  normalizeLadderTier,
  normalizePolicyPack,
} from "@/lib/policy-packs";

export async function GET(request: Request) {
  const anon = getAnonClient();
  const actor = await getAuthenticatedActor(request);
  const service = getServiceClient();

  const [orgsRes, needsRes, payoutRes, pledgesTimingRes, proofsTimingRes, vouchesRes] =
    await Promise.all([
      anon
        .from("organizations")
        .select(
          "id, slug, name, org_type, policy_pack, geo_precision, ladder_tier, region_public, beneficiary_count, vetting_status, trust_tier, vouched_by_org_id, responsiveness_rating, responsiveness_note, responsiveness_rated_at, created_at"
        )
        .eq("vetting_status", "VERIFIED")
        .order("name", { ascending: true }),
      anon
        .from("need_requests")
        .select(
          `
          id, organization_id, title_en, title_fr, category,
          expected_items, target_amount_xaf, target_amount_usd,
          estimated_meals, estimated_impact_label, status, created_at,
          organizations!inner(id, slug, name, org_type, policy_pack, region_public, beneficiary_count, vetting_status)
        `
        )
        .order("created_at", { ascending: false }),
      // Direct Mobile Money & Bank payout details are ONLY returned to authenticated users
      actor
        ? service.from("organization_payout_rails").select("*")
        : Promise.resolve({ data: null, error: null }),
      // Only timestamps (zero PII) used to compute objective average proof-turnaround hours & overdue clocks
      service
        .from("funding_pledges")
        .select("need_request_id, proof_due_at, created_at")
        .limit(500),
      service
        .from("delivery_proofs")
        .select(
          "organization_id, need_request_id, audit_status, verified_at, created_at"
        )
        .eq("audit_status", "VERIFIED")
        .limit(500),
      anon
        .from("peer_vouches")
        .select("id, organization_id, voucher_name, voucher_role, vouch_note")
        .eq("verified_by_admin", true),
    ]);

  if (orgsRes.error || needsRes.error) {
    return NextResponse.json(
      {
        error: `Failed to fetch vetted organizations: ${orgsRes.error?.message ?? needsRes.error?.message}`,
      },
      { status: 500 }
    );
  }

  const allNeeds = needsRes.data ?? [];
  const needsByOrg = new Map<string, typeof allNeeds>();
  for (const n of allNeeds) {
    const list = needsByOrg.get(n.organization_id) ?? [];
    list.push(n);
    needsByOrg.set(n.organization_id, list);
  }

  const payoutByOrg = new Map(
    (payoutRes.data ?? []).map((p) => [p.organization_id, p])
  );
  const turnaroundByOrg = computeAvgProofHoursByOrg(
    pledgesTimingRes.data ?? [],
    proofsTimingRes.data ?? []
  );

  const orgNameById = new Map(
    (orgsRes.data ?? []).map((o) => [o.id, o.name])
  );

  const pledgesByNeed = new Map<
    string,
    Array<{ proof_due_at?: string | null; created_at?: string | null }>
  >();
  for (const p of pledgesTimingRes.data ?? []) {
    const list = pledgesByNeed.get(p.need_request_id) ?? [];
    list.push(p);
    pledgesByNeed.set(p.need_request_id, list);
  }

  const vouchesByOrg = new Map<
    string,
    Array<{ id: string; voucher_name: string; voucher_role: string; vouch_note: string }>
  >();
  for (const v of vouchesRes.data ?? []) {
    const list = vouchesByOrg.get(v.organization_id) ?? [];
    list.push(v);
    vouchesByOrg.set(v.organization_id, list);
  }

  const organizations = (orgsRes.data ?? [])
    .map((org) => {
      const orgNeeds = (needsByOrg.get(org.id) ?? []).map((n) => {
        const overdue = evaluateOverdueStatus({
          status: n.status,
          pledges: pledgesByNeed.get(n.id) ?? [],
        });
        return {
          ...n,
          effectiveStatus: overdue.effectiveStatus,
          isOverdue: overdue.isOverdue,
          overdueDays: overdue.overdueDays,
          proofDueAt: overdue.earliestDueAt,
        };
      });
      const openNeeds = orgNeeds.filter((n) => n.status === "OPEN");
      const fundedNeeds = orgNeeds.filter(
        (n) =>
          n.status === "FUNDED" ||
          n.status === "SUBMITTED" ||
          n.status === "UNVERIFIED_OVERDUE"
      );
      const verifiedNeeds = orgNeeds.filter((n) => n.status === "VERIFIED");
      const overdueCount = orgNeeds.filter((n) => n.isOverdue).length;

      const turn = turnaroundByOrg.get(org.id) ?? {
        avgProofHours: null,
        verifiedProofCount: verifiedNeeds.length,
      };
      const responsiveness = computeResponsivenessMetrics({
        responsivenessRating: org.responsiveness_rating,
        avgProofHours: turn.avgProofHours,
        verifiedProofCount: Math.max(
          turn.verifiedProofCount,
          verifiedNeeds.length
        ),
      });

      return {
        ...org,
        policy_pack: normalizePolicyPack(org.policy_pack),
        ladder_tier: normalizeLadderTier(org.ladder_tier),
        peerVouches: vouchesByOrg.get(org.id) ?? [],
        vouched_by_org_name: org.vouched_by_org_id
          ? (orgNameById.get(org.vouched_by_org_id) ?? null)
          : null,
        payoutRails: actor ? (payoutByOrg.get(org.id) ?? null) : null,
        responsiveness,
        stats: {
          openCount: openNeeds.length,
          fundedCount: fundedNeeds.length,
          verifiedCount: verifiedNeeds.length,
          overdueCount,
          totalOpenXaf: openNeeds.reduce((s, n) => s + n.target_amount_xaf, 0),
          totalOpenUsd: Number(
            openNeeds
              .reduce((s, n) => s + Number(n.target_amount_usd ?? 0), 0)
              .toFixed(2)
          ),
          totalOpenMeals: openNeeds.reduce(
            (s, n) => s + (n.estimated_meals ?? 0),
            0
          ),
        },
        openNeeds,
        fundedNeeds,
        verifiedNeeds,
      };
    })
    // Default sort: highest-rated & fastest-responding vetted homes at the top
    .sort((a, b) => {
      if (b.responsiveness.rankingScore !== a.responsiveness.rankingScore) {
        return b.responsiveness.rankingScore - a.responsiveness.rankingScore;
      }
      return b.stats.verifiedCount - a.stats.verifiedCount;
    });

  return NextResponse.json({
    organizations,
    needs: allNeeds,
  });
}
