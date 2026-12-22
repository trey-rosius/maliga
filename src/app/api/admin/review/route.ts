import { NextResponse } from "next/server";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import {
  createAdminPrivateReadUrl,
  createSanitizedReadUrl,
} from "@/lib/s3";
import {
  AdminReviewRequestSchema,
  type ExtractedReceipt,
} from "@/lib/schemas";
import { computeCertificateHash } from "@/lib/verification-pipeline";
import { safeAppendLedgerEvent } from "@/lib/ledger/chain";
import {
  applyReputationStakingOnConfirmedFraud,
  maybePromoteToTrustedVoucher,
} from "@/lib/web-of-trust";

export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Trust Ops ADMIN role required." },
      { status: 403 }
    );
  }

  const service = getServiceClient();
  const { data: proofs, error } = await service
    .from("delivery_proofs")
    .select(
      `
      id, need_request_id, organization_id, submitted_by,
      raw_supply_s3_key, raw_receipt_s3_key,
      sanitized_supply_s3_key, sanitized_receipt_s3_key,
      supply_sha256, receipt_sha256,
      audit_status, safeguarding_status, exif_stripped,
      duplicate_max_similarity, extracted_receipt, visual_match_score,
      price_variance_flags, audit_report, counter_signed_at,
      ai_reasoning_en, ai_reasoning_fr,
      certificate_hash, is_demo, reviewed_by, reviewed_notes,
      verified_at, created_at,
      organizations(name, region_public, org_type, trust_tier, vouched_by_org_id),
      need_requests(title_en, title_fr, target_amount_xaf, target_amount_usd)
    `
    )
    .in("audit_status", ["NEEDS_REVIEW", "FLAGGED", "PENDING"])
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json(
      { error: `Failed to fetch review queue: ${error.message}` },
      { status: 500 }
    );
  }

  const enriched = await Promise.all(
    (proofs ?? []).map(async (p) => {
      const [
        privateSupplyUrl,
        privateReceiptUrl,
        sanitizedSupplyUrl,
        sanitizedReceiptUrl,
      ] = await Promise.all([
        createAdminPrivateReadUrl(p.raw_supply_s3_key, 300),
        createAdminPrivateReadUrl(p.raw_receipt_s3_key, 300),
        createSanitizedReadUrl(p.sanitized_supply_s3_key, 300),
        createSanitizedReadUrl(p.sanitized_receipt_s3_key, 300),
      ]);

      return {
        id: p.id,
        needRequestId: p.need_request_id,
        organizationId: p.organization_id,
        auditStatus: p.audit_status,
        safeguardingStatus: p.safeguarding_status,
        exifStripped: p.exif_stripped,
        duplicateMaxSimilarity: p.duplicate_max_similarity,
        visualMatchScore: p.visual_match_score,
        extractedReceipt: p.extracted_receipt,
        priceVarianceFlags: p.price_variance_flags,
        auditReport: p.audit_report ?? null,
        counterSignedAt: p.counter_signed_at ?? null,
        aiReasoningEn: p.ai_reasoning_en,
        aiReasoningFr: p.ai_reasoning_fr,
        reviewedNotes: p.reviewed_notes,
        isDemo: p.is_demo,
        createdAt: p.created_at,
        organization: Array.isArray(p.organizations)
          ? p.organizations[0]
          : p.organizations,
        needRequest: Array.isArray(p.need_requests)
          ? p.need_requests[0]
          : p.need_requests,
        media: {
          privateSupplyUrl,
          privateReceiptUrl,
          sanitizedSupplyUrl,
          sanitizedReceiptUrl,
        },
      };
    })
  );

  return NextResponse.json({ queue: enriched });
}

export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Trust Ops ADMIN role required." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = AdminReviewRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid admin review payload.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { proofId, decision, reviewedNotes } = parsed.data;
  const service = getServiceClient();

  const { data: existing, error: fetchError } = await service
    .from("delivery_proofs")
    .select(
      "id, organization_id, need_request_id, supply_sha256, receipt_sha256, extracted_receipt, safeguarding_status, sanitized_supply_s3_key, is_demo"
    )
    .eq("id", proofId)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Delivery proof not found." },
      { status: 404 }
    );
  }

  const nowIso = new Date().toISOString();

  if (decision === "APPROVE") {
    const certificateHash = computeCertificateHash({
      deliveryId: existing.id,
      supplySha256: existing.supply_sha256,
      receiptSha256: existing.receipt_sha256,
      extractedReceipt: existing.extracted_receipt as ExtractedReceipt | null,
      verifiedAt: nowIso,
    });

    // Hard child-safeguarding guard: never publish supply photo if QUARANTINED_MINORS
    const safeSupplyKey =
      existing.safeguarding_status === "QUARANTINED_MINORS"
        ? null
        : existing.sanitized_supply_s3_key;

    const { error: updateErr } = await service
      .from("delivery_proofs")
      .update({
        audit_status: "VERIFIED",
        sanitized_supply_s3_key: safeSupplyKey,
        certificate_hash: certificateHash,
        verified_at: nowIso,
        reviewed_by: actor.userId,
        reviewed_notes: reviewedNotes,
      })
      .eq("id", existing.id);

    if (updateErr) {
      return NextResponse.json(
        { error: `Failed to approve proof: ${updateErr.message}` },
        { status: 500 }
      );
    }

    let webOfTrustPromotion: Awaited<
      ReturnType<typeof maybePromoteToTrustedVoucher>
    > | null = null;
    if (!existing.is_demo) {
      await service
        .from("need_requests")
        .update({ status: "VERIFIED" })
        .eq("id", existing.need_request_id);

      webOfTrustPromotion = await maybePromoteToTrustedVoucher({
        organizationId: existing.organization_id,
        triggerProofId: existing.id,
        actorUserId: actor.userId,
      });

      await safeAppendLedgerEvent({
        eventType: "ADMIN_OVERRIDE",
        entityType: "DELIVERY_PROOF",
        entityId: existing.id,
        certificateHash,
        payload: {
          decision: "APPROVE",
          newAuditStatus: "VERIFIED",
          organizationId: existing.organization_id,
          needRequestId: existing.need_request_id,
          safeguardingStatus: existing.safeguarding_status,
          sanitizedSupplyS3Key: safeSupplyKey,
          certificateHash,
          rationale: reviewedNotes,
          verifiedAt: nowIso,
        },
      });
    }

    return NextResponse.json({
      proofId: existing.id,
      auditStatus: "VERIFIED",
      safeguardingStatus: existing.safeguarding_status,
      certificateHash,
      verifiedAt: nowIso,
      reviewedBy: actor.userId,
      reviewedNotes,
      webOfTrustPromotion,
    });
  }

  if (decision === "REJECT") {
    const { error: updateErr } = await service
      .from("delivery_proofs")
      .update({
        audit_status: "FLAGGED",
        certificate_hash: null,
        verified_at: null,
        reviewed_by: actor.userId,
        reviewed_notes: reviewedNotes,
      })
      .eq("id", existing.id);

    if (updateErr) {
      return NextResponse.json(
        { error: `Failed to reject proof: ${updateErr.message}` },
        { status: 500 }
      );
    }

    // Feature D: Reputation Staking Auto-Downgrade on confirmed fraud for real deliveries
    const reputationStaking = !existing.is_demo
      ? await applyReputationStakingOnConfirmedFraud({
          targetOrgId: existing.organization_id,
          proofId: existing.id,
          adminUserId: actor.userId,
          reason: reviewedNotes,
        })
      : { downgraded: false };

    if (!existing.is_demo) {
      await safeAppendLedgerEvent({
        eventType: "ADMIN_OVERRIDE",
        entityType: "DELIVERY_PROOF",
        entityId: existing.id,
        payload: {
          decision: "REJECT",
          newAuditStatus: "FLAGGED",
          organizationId: existing.organization_id,
          needRequestId: existing.need_request_id,
          rationale: reviewedNotes,
          reputationStakingDowngraded: reputationStaking.downgraded,
        },
      });
    }

    return NextResponse.json({
      proofId: existing.id,
      auditStatus: "FLAGGED",
      reviewedBy: actor.userId,
      reviewedNotes,
      reputationStaking,
    });
  }

  // REQUEST_REUPLOAD
  const { error: updateErr } = await service
    .from("delivery_proofs")
    .update({
      audit_status: "NEEDS_REVIEW",
      certificate_hash: null,
      verified_at: null,
      reviewed_by: actor.userId,
      reviewed_notes: `[REUPLOAD REQUESTED] ${reviewedNotes}`,
    })
    .eq("id", existing.id);

  if (updateErr) {
    return NextResponse.json(
      { error: `Failed to request re-upload: ${updateErr.message}` },
      { status: 500 }
    );
  }

  if (!existing.is_demo) {
    await service
      .from("need_requests")
      .update({ status: "FUNDED" })
      .eq("id", existing.need_request_id);

    await safeAppendLedgerEvent({
      eventType: "ADMIN_OVERRIDE",
      entityType: "DELIVERY_PROOF",
      entityId: existing.id,
      payload: {
        decision: "REQUEST_REUPLOAD",
        newAuditStatus: "NEEDS_REVIEW",
        organizationId: existing.organization_id,
        needRequestId: existing.need_request_id,
        rationale: reviewedNotes,
      },
    });
  }

  return NextResponse.json({
    proofId: existing.id,
    auditStatus: "NEEDS_REVIEW",
    reviewedBy: actor.userId,
    reviewedNotes: `[REUPLOAD REQUESTED] ${reviewedNotes}`,
  });
}
