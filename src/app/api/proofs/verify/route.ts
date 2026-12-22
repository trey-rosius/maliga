import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import { createSanitizedReadUrl, isS3Configured } from "@/lib/s3";
import { normalizePolicyPack } from "@/lib/policy-packs";
import { VerifyProofRequestSchema } from "@/lib/schemas";
import {
  createProductionPipelineDeps,
  runVerificationPipeline,
} from "@/lib/verification-pipeline";

export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  if (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Only verified organization staff or Trust Ops admins can submit delivery proofs." },
      { status: 403 }
    );
  }

  if (!isS3Configured()) {
    return NextResponse.json(
      {
        error:
          "S3 integration is not connected yet (BUCKET_NAME missing). Connect S3 and Bedrock to preview and download .env.local.",
      },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = VerifyProofRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid verification request payload.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const {
    submissionId,
    needRequestId,
    rawSupplyS3Key,
    rawReceiptS3Key,
    isDemo,
  } = parsed.data;

  const service = getServiceClient();
  const { data: need, error: needError } = await service
    .from("need_requests")
    .select(
      "id, organization_id, expected_items, organizations!inner(id, name, region_public, policy_pack, vetting_status)"
    )
    .eq("id", needRequestId)
    .maybeSingle();

  if (needError || !need) {
    return NextResponse.json(
      { error: "Need request not found." },
      { status: 404 }
    );
  }

  if (
    actor.role === "ORG_STAFF" &&
    actor.organizationId !== need.organization_id
  ) {
    return NextResponse.json(
      { error: "Forbidden: need request belongs to a different organization." },
      { status: 403 }
    );
  }

  const org = Array.isArray(need.organizations)
    ? need.organizations[0]
    : need.organizations;

  const deliveryId = submissionId ?? crypto.randomUUID();

  try {
    const result = await runVerificationPipeline(
      {
        deliveryId,
        needRequestId: need.id,
        organizationId: need.organization_id,
        orgRegionPublic: org?.region_public ?? "Douala, Littoral",
        policyPack: normalizePolicyPack(org?.policy_pack),
        expectedItems: need.expected_items,
        submittedBy: actor.userId,
        rawSupplyS3Key,
        rawReceiptS3Key,
        isDemo: actor.role === "ADMIN" ? isDemo : false,
      },
      createProductionPipelineDeps()
    );

    const [sanitizedSupplyUrl, sanitizedReceiptUrl] = await Promise.all([
      createSanitizedReadUrl(result.sanitizedSupplyS3Key),
      createSanitizedReadUrl(result.sanitizedReceiptS3Key),
    ]);

    return NextResponse.json(
      {
        proofId: result.proofId,
        needRequestId: result.needRequestId,
        organizationId: result.organizationId,
        policyPack: result.policyPack,
        auditStatus: result.auditStatus,
        webhookDispatched: result.webhookDispatched,
        safeguardingStatus: result.safeguardingStatus,
        exifStripped: result.exifStripped,
        hasExactHashCollision: result.hasExactHashCollision,
        duplicateMaxSimilarity: result.duplicateMaxSimilarity,
        visualMatchScore: result.visualMatchScore,
        priceVarianceFlags: result.priceVarianceFlags,
        auditReport: result.auditReport,
        extractedReceipt: result.extractedReceipt,
        sanitizedSupplyUrl,
        sanitizedReceiptUrl,
        certificateHash: result.certificateHash,
        aiReasoningEn: result.aiReasoningEn,
        aiReasoningFr: result.aiReasoningFr,
        verifiedAt: result.verifiedAt,
        isDemo: result.isDemo,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("[Maliga][Verify] Pipeline execution failed:", err);
    return NextResponse.json(
      {
        error:
          "Verification pipeline encountered an unexpected error. Raw uploads remain private.",
      },
      { status: 500 }
    );
  }
}
