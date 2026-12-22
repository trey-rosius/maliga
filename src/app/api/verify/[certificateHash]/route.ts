import { NextResponse } from "next/server";
import { getAnonClient, getServiceClient } from "@/lib/amplify-server";
import { normalizeLadderTier, normalizePolicyPack } from "@/lib/policy-packs";
import { createSanitizedReadUrl } from "@/lib/s3";
import type { ExtractedReceipt } from "@/lib/schemas";
import { computeCertificateHash } from "@/lib/verification-pipeline";

export async function GET(
  _request: Request,
  context: { params: Promise<{ certificateHash: string }> }
) {
  const { certificateHash } = await context.params;

  if (!/^[a-f0-9]{32,128}$/i.test(certificateHash)) {
    return NextResponse.json(
      { error: "Invalid certificate hash format." },
      { status: 400 }
    );
  }

  const anon = getAnonClient();
  const { data: row, error } = await anon
    .from("public_verified_ledger")
    .select("*")
    .eq("certificate_hash", certificateHash)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: `Failed to retrieve proof certificate: ${error.message}` },
      { status: 500 }
    );
  }

  if (!row) {
    return NextResponse.json(
      { error: "Verified proof certificate not found." },
      { status: 404 }
    );
  }

  const supplyKey =
    row.safeguarding_status === "QUARANTINED_MINORS"
      ? null
      : row.sanitized_supply_s3_key;

  const [sanitizedSupplyUrl, sanitizedReceiptUrl, vouchesRes] = await Promise.all([
    createSanitizedReadUrl(supplyKey, 900),
    createSanitizedReadUrl(row.sanitized_receipt_s3_key, 900),
    row.organization_id
      ? getServiceClient()
          .from("peer_vouches")
          .select("id, voucher_name, voucher_role, vouch_note, created_at")
          .eq("organization_id", row.organization_id)
          .eq("verified_by_admin", true)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);

  // Live cryptographic hash-chain integrity check: recompute SHA-256 from stored immutable fields
  const recomputedHash =
    row.proof_id && row.supply_sha256 && row.receipt_sha256 && row.verified_at
      ? computeCertificateHash({
          deliveryId: row.proof_id,
          supplySha256: row.supply_sha256,
          receiptSha256: row.receipt_sha256,
          extractedReceipt: (row.extracted_receipt as ExtractedReceipt | null) ?? null,
          verifiedAt: row.verified_at,
        })
      : null;

  const isExactHashMatch =
    Boolean(recomputedHash) && recomputedHash === row.certificate_hash;
  const hashesWellFormed =
    /^[a-f0-9]{64}$/i.test(row.supply_sha256 ?? "") &&
    /^[a-f0-9]{64}$/i.test(row.receipt_sha256 ?? "") &&
    /^[a-f0-9]{64}$/i.test(row.certificate_hash ?? "");

  const receiptObj = row.extracted_receipt as {
    grand_total_xaf?: number;
  } | null;
  const isDollarPlateDemo =
    Boolean(row.is_demo) &&
    typeof receiptObj?.grand_total_xaf === "number" &&
    receiptObj.grand_total_xaf > 0 &&
    receiptObj.grand_total_xaf <= 1500;

  return NextResponse.json({
    certificate: {
      proofId: row.proof_id,
      certificateHash: row.certificate_hash,
      verifiedAt: row.verified_at,
      createdAt: row.created_at,
      isDemo: row.is_demo,
      policyPack: normalizePolicyPack(row.proof_policy_pack ?? row.policy_pack),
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
        peerVouches: vouchesRes.data ?? [],
      },
      need: {
        id: row.need_request_id,
        titleEn: isDollarPlateDemo
          ? "$1 Meal Plate Simulation (Judge Demo)"
          : row.need_title_en,
        titleFr: isDollarPlateDemo
          ? "Simulation Repas 1 $ (Démo Jury)"
          : row.need_title_fr,
        category: row.category,
        targetAmountXaf: isDollarPlateDemo
          ? receiptObj!.grand_total_xaf!
          : row.target_amount_xaf,
        targetAmountUsd: isDollarPlateDemo
          ? Number((receiptObj!.grand_total_xaf! / 600).toFixed(2))
          : row.target_amount_usd,
        estimatedMeals: isDollarPlateDemo
          ? Math.max(1, Math.round(receiptObj!.grand_total_xaf! / 600))
          : row.estimated_meals,
      },
      auditStatus: row.audit_status,
      safeguardingStatus: row.safeguarding_status,
      exifStripped: row.exif_stripped,
      duplicateMaxSimilarity: row.duplicate_max_similarity,
      visualMatchScore: row.visual_match_score,
      priceVarianceFlags: row.price_variance_flags ?? [],
      auditReport: row.audit_report ?? null,
      counterSignedAt: row.counter_signed_at ?? null,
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
      integrity: {
        exactMatch: isExactHashMatch,
        hashesWellFormed,
        storedHash: row.certificate_hash,
        recomputedHash,
        checkedAt: new Date().toISOString(),
      },
    },
  });
}
