import { NextResponse } from "next/server";
import { getAnonClient } from "@/lib/amplify-server";
import { createSanitizedReadUrl } from "@/lib/s3";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const region = searchParams.get("region")?.trim() || null;
  const orgType = searchParams.get("orgType")?.trim() || null;
  const includeDemo = searchParams.get("includeDemo") !== "false";
  const limitRaw = Number(searchParams.get("limit") ?? 24);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(50, Math.floor(limitRaw)))
    : 24;

  const anon = getAnonClient();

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
  if (!includeDemo) {
    ledgerQuery = ledgerQuery.eq("is_demo", false);
  }

  const [ledgerRes, orgsRes] = await Promise.all([
    ledgerQuery,
    anon
      .from("organizations")
      .select("id, slug, name, org_type, region_public, beneficiary_count")
      .eq("vetting_status", "VERIFIED"),
  ]);

  if (ledgerRes.error) {
    return NextResponse.json(
      { error: `Failed to load public verification ledger: ${ledgerRes.error.message}` },
      { status: 500 }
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

      return {
        proofId: row.proof_id,
        certificateHash: row.certificate_hash,
        verifiedAt: row.verified_at,
        createdAt: row.created_at,
        isDemo: row.is_demo,
        organization: {
          id: row.organization_id,
          slug: row.organization_slug,
          name: row.organization_name,
          orgType: row.org_type,
          regionPublic: row.region_public,
          beneficiaryCount: row.beneficiary_count,
          trustTier: row.organization_trust_tier ?? "VERIFIED",
          vouchedByOrgId: row.vouched_by_org_id ?? null,
          vouchedByOrgName: row.vouched_by_org_name ?? null,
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
    organizations: orgsRes.data ?? [],
    items,
  });
}
