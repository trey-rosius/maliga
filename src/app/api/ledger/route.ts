import { NextResponse } from "next/server";
import { getAnonClient, getServiceClient } from "@/lib/amplify-server";
import {
  evaluateOverdueStatus,
  normalizeLadderTier,
  normalizePolicyPack,
} from "@/lib/policy-packs";
import { safeAppendLedgerEvent } from "@/lib/ledger/chain";
import { createSanitizedReadUrl } from "@/lib/s3";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const region = searchParams.get("region")?.trim() || null;
  const orgType = searchParams.get("orgType")?.trim() || null;
  const policyPack = searchParams.get("policyPack")?.trim() || null;
  const includeDemo = searchParams.get("includeDemo") !== "false";
  const limitRaw = Number(searchParams.get("limit") ?? 24);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(50, Math.floor(limitRaw)))
    : 24;

  const anon = getAnonClient();
  const service = getServiceClient();

  let ledgerQuery = anon
    .from("public_verified_ledger")
    .select("*")
    .order("verified_at", { ascending: false })
    .limit(limit);

  if (region) {
    ledgerQuery = ledgerQuery.ilike("region_public", `%${region}%`);
  }
  if (orgType) {
    ledgerQuery = ledgerQuery.eq("org_type", orgType);
  }
  if (policyPack && policyPack !== "ALL") {
    ledgerQuery = ledgerQuery.eq("policy_pack", policyPack);
  }
  if (!includeDemo) {
    ledgerQuery = ledgerQuery.eq("is_demo", false);
  }

  let funnelProofsQuery = service
    .from("delivery_proofs")
    .select(
      "id, organization_id, need_request_id, policy_pack, audit_status, safeguarding_status, duplicate_max_similarity, ai_reasoning_en, ai_reasoning_fr, is_demo, created_at, organizations(name, slug, region_public, policy_pack), need_requests(title_en, title_fr, target_amount_xaf)"
    )
    .order("created_at", { ascending: false })
    .limit(200);

  if (!includeDemo) {
    funnelProofsQuery = funnelProofsQuery.eq("is_demo", false);
  }

  const [ledgerRes, orgsRes, vouchesRes, funnelProofsRes, needsRes, pledgesRes] =
    await Promise.all([
      ledgerQuery,
      anon
        .from("organizations")
        .select(
          "id, slug, name, org_type, policy_pack, geo_precision, ladder_tier, region_public, beneficiary_count"
        )
        .eq("vetting_status", "VERIFIED"),
      anon
        .from("peer_vouches")
        .select("id, organization_id")
        .eq("verified_by_admin", true),
      funnelProofsQuery,
      service
        .from("need_requests")
        .select(
          "id, organization_id, title_en, title_fr, target_amount_xaf, target_amount_usd, status, created_at, organizations!inner(name, slug, region_public, policy_pack, vetting_status)"
        )
        .in("status", ["FUNDED", "SUBMITTED", "UNVERIFIED_OVERDUE"])
        .limit(200),
      service
        .from("funding_pledges")
        .select("need_request_id, proof_due_at, created_at")
        .limit(500),
    ]);

  if (ledgerRes.error) {
    return NextResponse.json(
      {
        error: `Failed to load public verification ledger: ${ledgerRes.error.message}`,
      },
      { status: 500 }
    );
  }

  const vouchCountByOrg = new Map<string, number>();
  for (const v of vouchesRes.data ?? []) {
    vouchCountByOrg.set(
      v.organization_id,
      (vouchCountByOrg.get(v.organization_id) ?? 0) + 1
    );
  }

  const rows = ledgerRes.data ?? [];

  const items = await Promise.all(
    rows.map(async (row) => {
      // Child safeguarding double-guard: never sign a supply photo when quarantined
      const supplyKey =
        row.safeguarding_status === "QUARANTINED_MINORS"
          ? null
          : row.sanitized_supply_s3_key;

      const [sanitizedSupplyUrl, sanitizedReceiptUrl] = await Promise.all([
        createSanitizedReadUrl(supplyKey, 900),
        createSanitizedReadUrl(row.sanitized_receipt_s3_key, 900),
      ]);

      const receiptObj = row.extracted_receipt as {
        grand_total_xaf?: number;
        vendor_name?: string;
      } | null;
      const isDollarPlateDemo =
        Boolean(row.is_demo) &&
        typeof receiptObj?.grand_total_xaf === "number" &&
        receiptObj.grand_total_xaf > 0 &&
        receiptObj.grand_total_xaf <= 1500;

      const effectiveTitleEn = isDollarPlateDemo
        ? "$1 Meal Plate Simulation (Judge Demo)"
        : row.need_title_en;
      const effectiveTitleFr = isDollarPlateDemo
        ? "Simulation Repas 1 $ (Démo Jury)"
        : row.need_title_fr;
      const effectiveTargetXaf = isDollarPlateDemo
        ? receiptObj!.grand_total_xaf!
        : row.target_amount_xaf;
      const effectiveTargetUsd = isDollarPlateDemo
        ? Number((receiptObj!.grand_total_xaf! / 600).toFixed(2))
        : row.target_amount_usd;
      const effectiveMeals = isDollarPlateDemo
        ? Math.max(1, Math.round(receiptObj!.grand_total_xaf! / 600))
        : row.estimated_meals;

      const resolvedPolicyPack = normalizePolicyPack(
        row.proof_policy_pack ?? row.policy_pack
      );

      return {
        proofId: row.proof_id,
        certificateHash: row.certificate_hash,
        verifiedAt: row.verified_at,
        createdAt: row.created_at,
        isDemo: row.is_demo,
        policyPack: resolvedPolicyPack,
        organization: {
          id: row.organization_id,
          slug: row.organization_slug,
          name: row.organization_name,
          orgType: row.org_type,
          policyPack: normalizePolicyPack(row.policy_pack),
          geoPrecision: row.geo_precision ?? "CITY_CLUSTER",
          ladderTier: normalizeLadderTier(row.ladder_tier),
          regionPublic: row.region_public,
          beneficiaryCount: row.beneficiary_count,
          trustTier: row.organization_trust_tier ?? "VERIFIED",
          vouchedByOrgId: row.vouched_by_org_id ?? null,
          vouchedByOrgName: row.vouched_by_org_name ?? null,
          peerVouchCount: row.organization_id
            ? (vouchCountByOrg.get(row.organization_id) ?? 0)
            : 0,
        },
        need: {
          id: row.need_request_id,
          titleEn: effectiveTitleEn,
          titleFr: effectiveTitleFr,
          category: row.category,
          targetAmountXaf: effectiveTargetXaf,
          targetAmountUsd: effectiveTargetUsd,
          estimatedMeals: effectiveMeals,
        },
        auditStatus: row.audit_status,
        safeguardingStatus: row.safeguarding_status,
        exifStripped: row.exif_stripped,
        duplicateMaxSimilarity: row.duplicate_max_similarity,
        visualMatchScore: row.visual_match_score,
        priceVarianceFlags: row.price_variance_flags ?? [],
        extractedReceipt: row.extracted_receipt,
        aiReasoningEn: row.ai_reasoning_en,
        aiReasoningFr: row.ai_reasoning_fr,
        supplySha256: row.supply_sha256,
        receiptSha256: row.receipt_sha256,
        sanitizedSupplyUrl,
        sanitizedReceiptUrl,
        checklist: {
          uniqueImage: Boolean(row.check_unique_image),
          exifStripped: Boolean(row.check_exif_stripped),
          safeguardingPassed: Boolean(row.check_safeguarding_passed),
          receiptMatched: Boolean(row.check_receipt_matched),
          priceNormal: Boolean(row.check_price_normal),
        },
      };
    })
  );

  // Transparent Audit Funnel & Anti-Ghosting Overdue Log (strictly zero PII / zero raw images)
  const pledgesByNeed = new Map<
    string,
    Array<{ proof_due_at?: string | null; created_at?: string | null }>
  >();
  for (const p of pledgesRes.data ?? []) {
    const list = pledgesByNeed.get(p.need_request_id) ?? [];
    list.push(p);
    pledgesByNeed.set(p.need_request_id, list);
  }

  const overdueItems: Array<{
    kind: "OVERDUE";
    id: string;
    organizationName: string;
    organizationSlug: string;
    regionPublic: string;
    policyPack: string;
    titleEn: string;
    titleFr: string;
    amountXaf: number;
    overdueDays: number;
    dueAt: string | null;
    reasonEn: string;
    reasonFr: string;
    timestamp: string;
  }> = [];

  for (const n of needsRes.data ?? []) {
    const org = Array.isArray(n.organizations)
      ? n.organizations[0]
      : n.organizations;
    if (!org || org.vetting_status !== "VERIFIED") continue;
    const overdue = evaluateOverdueStatus({
      status: n.status,
      pledges: pledgesByNeed.get(n.id) ?? [],
    });
    if (!overdue.isOverdue) continue;

    // Auto-transition past-due FUNDED/SUBMITTED items to UNVERIFIED_OVERDUE and seal PLEDGE_OVERDUE once
    if (n.status !== "UNVERIFIED_OVERDUE") {
      await service
        .from("need_requests")
        .update({ status: "UNVERIFIED_OVERDUE" })
        .eq("id", n.id);
      const { data: existingOverdue } = await service
        .from("ledger_events")
        .select("seq")
        .eq("event_type", "PLEDGE_OVERDUE")
        .eq("entity_id", n.id)
        .limit(1);
      if (!existingOverdue || existingOverdue.length === 0) {
        await safeAppendLedgerEvent({
          eventType: "PLEDGE_OVERDUE",
          entityType: "FUNDING_PLEDGE",
          entityId: n.id,
          payload: {
            needRequestId: n.id,
            organizationId: n.organization_id,
            overdueDays: overdue.overdueDays,
            proofDueAt: overdue.earliestDueAt,
          },
        });
      }
    }

    overdueItems.push({
      kind: "OVERDUE",
      id: n.id,
      organizationName: org.name,
      organizationSlug: org.slug,
      regionPublic: org.region_public,
      policyPack: normalizePolicyPack(org.policy_pack),
      titleEn: n.title_en,
      titleFr: n.title_fr,
      amountXaf: n.target_amount_xaf,
      overdueDays: overdue.overdueDays,
      dueAt: overdue.earliestDueAt,
      reasonEn: `Funding proof overdue by ${overdue.overdueDays} day(s) — workspace flagged publicly until verified delivery is closed.`,
      reasonFr: `Preuve de livraison en retard de ${overdue.overdueDays} jour(s) — espace signalé publiquement jusqu'à clôture vérifiée.`,
      timestamp: overdue.earliestDueAt ?? n.created_at,
    });
  }

  const allFunnelProofs = funnelProofsRes.data ?? [];
  const flaggedOrReviewItems = allFunnelProofs
    .filter(
      (p) => p.audit_status === "FLAGGED" || p.audit_status === "NEEDS_REVIEW"
    )
    .slice(0, 20)
    .map((p) => {
      const org = Array.isArray(p.organizations)
        ? p.organizations[0]
        : p.organizations;
      const need = Array.isArray(p.need_requests)
        ? p.need_requests[0]
        : p.need_requests;
      return {
        kind: p.audit_status as "FLAGGED" | "NEEDS_REVIEW",
        id: p.id,
        organizationName: org?.name ?? "Verified Workspace",
        organizationSlug: org?.slug ?? "",
        regionPublic: org?.region_public ?? "",
        policyPack: normalizePolicyPack(p.policy_pack ?? org?.policy_pack),
        titleEn: need?.title_en ?? "Submitted Delivery Proof",
        titleFr: need?.title_fr ?? "Preuve soumise",
        amountXaf: need?.target_amount_xaf ?? 0,
        duplicateMaxSimilarity: p.duplicate_max_similarity,
        safeguardingStatus: p.safeguarding_status,
        reasonEn:
          p.ai_reasoning_en ??
          "Held by automated AI audit for Trust Ops verification.",
        reasonFr:
          p.ai_reasoning_fr ??
          "Retenu par l'audit IA automatisé pour contrôle Trust Ops.",
        timestamp: p.created_at,
      };
    });

  const funnel = {
    verified: allFunnelProofs.filter((p) => p.audit_status === "VERIFIED")
      .length,
    needsReview: allFunnelProofs.filter(
      (p) => p.audit_status === "NEEDS_REVIEW"
    ).length,
    flagged: allFunnelProofs.filter((p) => p.audit_status === "FLAGGED").length,
    overdue: overdueItems.length,
  };

  const kpis = {
    verifiedDeliveries: items.length,
    estimatedMeals: items.reduce(
      (sum, item) => sum + (item.need.estimatedMeals ?? 0),
      0
    ),
    activeVettedOrgs: orgsRes.data?.length ?? 0,
    safeguardingChecksPassed: items.filter(
      (item) => item.checklist.safeguardingPassed
    ).length,
    totalVerifiedXaf: items.reduce(
      (sum, item) => sum + (item.need.targetAmountXaf ?? 0),
      0
    ),
    totalVerifiedUsd: Number(
      items
        .reduce((sum, item) => sum + Number(item.need.targetAmountUsd ?? 0), 0)
        .toFixed(2)
    ),
  };

  return NextResponse.json({
    kpis,
    funnel,
    accountabilityLog: [...overdueItems, ...flaggedOrReviewItems],
    organizations: orgsRes.data ?? [],
    items,
  });
}
