import { NextResponse } from "next/server";
import { getAnonClient, getServiceClient } from "@/lib/amplify-server";
import { createSanitizedReadUrl } from "@/lib/s3";
import { normalizeLadderTier, normalizePolicyPack } from "@/lib/policy-packs";
import type { ExtractedReceipt } from "@/lib/schemas";
import { computeCertificateHash } from "@/lib/verification-pipeline";

/**
 * GET /api/v1/verifications/[certificateHash]
 *
 * Public programmatic Proof Certificate & embeddable Trust Badge endpoint for
 * external event sites, sponsor decks, WhatsApp bots, and partner NGOs.
 */
export async function GET(
  request: Request,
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
  const service = getServiceClient();

  const { data: row, error } = await anon
    .from("public_verified_ledger")
    .select("*")
    .eq("certificate_hash", certificateHash)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json(
      { error: "Verified certificate not found." },
      { status: 404 }
    );
  }

  const supplyKey =
    row.safeguarding_status === "QUARANTINED_MINORS"
      ? null
      : row.sanitized_supply_s3_key;

  const [sanitizedEvidenceUrl, sanitizedReceiptUrl, vouchesRes] =
    await Promise.all([
      createSanitizedReadUrl(supplyKey, 900),
      createSanitizedReadUrl(row.sanitized_receipt_s3_key, 900),
      row.organization_id
        ? service
            .from("peer_vouches")
            .select("id, voucher_name, voucher_role, vouch_note, created_at")
            .eq("organization_id", row.organization_id)
            .eq("verified_by_admin", true)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);

  const recomputedHash =
    row.proof_id && row.supply_sha256 && row.receipt_sha256 && row.verified_at
      ? computeCertificateHash({
          deliveryId: row.proof_id,
          supplySha256: row.supply_sha256,
          receiptSha256: row.receipt_sha256,
          extractedReceipt:
            (row.extracted_receipt as ExtractedReceipt | null) ?? null,
          verifiedAt: row.verified_at,
        })
      : null;

  const origin = new URL(request.url).origin;
  const certificateUrl = `${origin}/verify/${row.certificate_hash}`;
  const sealUrl = `${origin}/api/seal?org=${encodeURIComponent(row.organization_slug ?? "")}`;

  return NextResponse.json({
    apiVersion: "v1",
    verificationId: row.proof_id,
    certificateHash: row.certificate_hash,
    certificateUrl,
    verifiedAt: row.verified_at,
    policyPack: normalizePolicyPack(row.proof_policy_pack ?? row.policy_pack),
    auditStatus: row.audit_status,
    safeguardingStatus: row.safeguarding_status,
    workspace: {
      id: row.organization_id,
      slug: row.organization_slug,
      name: row.organization_name,
      orgType: row.org_type,
      regionPublic: row.region_public,
      geoPrecision: row.geo_precision ?? "CITY_CLUSTER",
      ladderTier: normalizeLadderTier(row.ladder_tier),
      trustTier: row.organization_trust_tier ?? "VERIFIED",
      peerVouches: vouchesRes.data ?? [],
    },
    fundingItem: {
      id: row.need_request_id,
      titleEn: row.need_title_en,
      titleFr: row.need_title_fr,
      category: row.category,
      targetAmountXaf: row.target_amount_xaf,
      targetAmountUsd: row.target_amount_usd,
    },
    evidence: {
      sanitizedEvidenceUrl,
      sanitizedReceiptUrl,
      extractedReceipt: row.extracted_receipt,
      visualMatchScore: row.visual_match_score,
      exifStripped: Boolean(row.exif_stripped),
      duplicateMaxSimilarity: row.duplicate_max_similarity,
      priceVarianceFlags: row.price_variance_flags ?? [],
    },
    checklist: {
      uniqueImage: Boolean(row.check_unique_image),
      exifStripped: Boolean(row.check_exif_stripped),
      safeguardingPassed: Boolean(row.check_safeguarding_passed),
      receiptMatched: Boolean(row.check_receipt_matched),
      priceNormal: Boolean(row.check_price_normal),
    },
    integrity: {
      exactMatch:
        Boolean(recomputedHash) && recomputedHash === row.certificate_hash,
      storedHash: row.certificate_hash,
      recomputedHash,
    },
    embed: {
      badgeSvgUrl: sealUrl,
      htmlSnippet: `<a href="${certificateUrl}" target="_blank" rel="noopener"><img src="${sealUrl}" alt="Verified by Maliga" /></a>`,
      markdownSnippet: `[![Verified by Maliga](${sealUrl})](${certificateUrl})`,
    },
  });
}
