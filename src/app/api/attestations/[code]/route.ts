import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/amplify-server";
import {
  alternateAttestationCode,
  formatPublicDonorLabel,
  normalizeAttestationCode,
  type DonorVisibilityMode,
} from "@/lib/attestation";
import { createSanitizedReadUrl } from "@/lib/s3";

interface RawProofRow {
  id: string;
  audit_status: string;
  safeguarding_status: string;
  exif_stripped: boolean;
  visual_match_score: number | null;
  certificate_hash: string | null;
  verified_at: string | null;
  is_demo: boolean;
  extracted_receipt: unknown;
  sanitized_supply_s3_key: string | null;
  sanitized_receipt_s3_key: string | null;
  ai_reasoning_en: string | null;
  ai_reasoning_fr: string | null;
}

interface ExtractedReceiptPayload {
  vendor_name?: string;
  receipt_date?: string;
  grand_total_xaf?: number;
  line_items?: Array<{
    raw_text: string;
    quantity: number;
    unit_price_xaf: number;
    total_xaf: number;
  }>;
}

/**
 * Public zero-PII Attestation Code Lookup (`GET /api/attestations/MLG-XXXX-XXXX`).
 * Allows anonymous donors to independently verify the exact receipt, goods photo,
 * and SHA-256 certificate linked to their contribution without exposing their real
 * name, email, phone number, or bank/MoMo transaction reference.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code: rawCode } = await context.params;
  const normalized = normalizeAttestationCode(decodeURIComponent(rawCode || ""));

  if (!normalized) {
    return NextResponse.json(
      {
        error:
          "Invalid Attestation Code format. Expected MLG-XXXX-XXXX (e.g. MLG-DOUA-2026).",
      },
      { status: 400 }
    );
  }

  const service = getServiceClient();

  const altCode = alternateAttestationCode(normalized);
  const { data: pledge, error } = await service
    .from("funding_pledges")
    .select(
      `
      attestation_code,
      visibility_mode,
      public_alias,
      donor_org_name,
      donor_type,
      amount_xaf,
      amount_usd,
      payment_rail,
      sanitized_payment_receipt_s3_key,
      payment_receipt_pii_redacted,
      created_at,
      need_requests (
        id,
        title_en,
        title_fr,
        category,
        status,
        target_amount_xaf,
        target_amount_usd,
        estimated_meals,
        organizations (
          id,
          slug,
          name,
          region_public,
          org_type,
          vetting_status
        ),
        delivery_proofs (
          id,
          audit_status,
          safeguarding_status,
          exif_stripped,
          visual_match_score,
          certificate_hash,
          verified_at,
          is_demo,
          extracted_receipt,
          sanitized_supply_s3_key,
          sanitized_receipt_s3_key,
          ai_reasoning_en,
          ai_reasoning_fr
        )
      )
    `
    )
    .in("attestation_code", [normalized, altCode])
    .limit(1)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!pledge) {
    return NextResponse.json(
      { error: "No contribution found for that Attestation Code." },
      { status: 404 }
    );
  }

  const visibilityMode = (pledge.visibility_mode ||
    "ANONYMOUS") as DonorVisibilityMode;
  const need = Array.isArray(pledge.need_requests)
    ? pledge.need_requests[0]
    : pledge.need_requests;
  const org = need
    ? Array.isArray(need.organizations)
      ? need.organizations[0]
      : need.organizations
    : null;
  const rawProofs: RawProofRow[] = need?.delivery_proofs
    ? Array.isArray(need.delivery_proofs)
      ? (need.delivery_proofs as RawProofRow[])
      : [need.delivery_proofs as RawProofRow]
    : [];

  // Only surface VERIFIED proofs publicly (never unverified or raw uploads)
  const verifiedProofs = await Promise.all(
    rawProofs
      .filter((p) => p.audit_status === "VERIFIED")
      .map(async (p) => {
        const isQuarantined = p.safeguarding_status === "QUARANTINED_MINORS";
        const [supplyUrl, receiptUrl] = await Promise.all([
          !isQuarantined && p.sanitized_supply_s3_key
            ? createSanitizedReadUrl(p.sanitized_supply_s3_key, 1800)
            : Promise.resolve(null),
          p.sanitized_receipt_s3_key
            ? createSanitizedReadUrl(p.sanitized_receipt_s3_key, 1800)
            : Promise.resolve(null),
        ]);
        return {
          proofId: p.id,
          certificateHash: p.certificate_hash,
          verifiedAt: p.verified_at,
          isDemo: p.is_demo,
          safeguardingStatus: p.safeguarding_status,
          exifStripped: p.exif_stripped,
          visualMatchScore: p.visual_match_score,
          extractedReceipt: (p.extracted_receipt ??
            null) as ExtractedReceiptPayload | null,
          sanitizedSupplyUrl: supplyUrl,
          sanitizedReceiptUrl: receiptUrl,
          aiReasoningEn: p.ai_reasoning_en,
          aiReasoningFr: p.ai_reasoning_fr,
        };
      })
  );

  const sanitizedPaymentReceiptUrl = pledge.sanitized_payment_receipt_s3_key
    ? await createSanitizedReadUrl(pledge.sanitized_payment_receipt_s3_key, 1800)
    : null;

  // Strictly zero donor PII (no donor_user_id, no email, no phone, no external_ref_id;
  // donor_org_name is ONLY used if visibilityMode === "PUBLIC").
  return NextResponse.json({
    attestation: {
      attestationCode: pledge.attestation_code,
      visibilityMode,
      publicLabelEn: formatPublicDonorLabel({
        visibilityMode,
        publicAlias: pledge.public_alias,
        donorOrgName:
          visibilityMode === "PUBLIC" ? pledge.donor_org_name : null,
        attestationCode: pledge.attestation_code,
        lang: "en",
      }),
      publicLabelFr: formatPublicDonorLabel({
        visibilityMode,
        publicAlias: pledge.public_alias,
        donorOrgName:
          visibilityMode === "PUBLIC" ? pledge.donor_org_name : null,
        attestationCode: pledge.attestation_code,
        lang: "fr",
      }),
      piiSealedInHashChain: false,
      amountXaf: pledge.amount_xaf,
      amountUsd: pledge.amount_usd,
      paymentRail: pledge.payment_rail,
      pledgedAt: pledge.created_at,
      sanitizedPaymentReceiptUrl,
      paymentReceiptPiiRedacted: Boolean(pledge.payment_receipt_pii_redacted),
      organization: org
        ? {
            name: org.name,
            slug: org.slug,
            regionPublic: org.region_public,
            orgType: org.org_type,
            vettingStatus: org.vetting_status,
          }
        : null,
      need: need
        ? {
            id: need.id,
            titleEn: need.title_en,
            titleFr: need.title_fr,
            category: need.category,
            status: need.status,
            estimatedMeals: need.estimated_meals,
          }
        : null,
      verifiedProofs,
    },
  });
}
