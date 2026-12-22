import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { getServiceClient } from "@/lib/amplify-server";
import { normalizePolicyPack } from "@/lib/policy-packs";
import {
  assertPrivateRawKey,
  buildRawS3Key,
  createSanitizedReadUrl,
  getBucketName,
  getS3Client,
  isS3Configured,
} from "@/lib/s3";
import {
  createProductionPipelineDeps,
  runVerificationPipeline,
} from "@/lib/verification-pipeline";
import {
  authenticateWorkspaceApiKey,
  isSafeOutboundUrl,
} from "@/lib/webhooks";

const MAX_EXTERNAL_BYTES = 6 * 1024 * 1024; // 6 MB per image

const HeadlessVerifySchema = z.object({
  policyPack: z
    .enum([
      "CHILD_SAFEGUARDING_FOOD",
      "EVENT_SPONSORSHIP",
      "COMMUNITY_MILESTONE",
    ])
    .optional(),
  fundingItemId: z.string().uuid().optional(),
  title: z.string().min(3).max(180).optional(),
  declaredAmountXaf: z.number().int().positive().max(250_000_000).optional(),
  expectedItems: z.array(z.record(z.string(), z.unknown())).optional(),
  // Option A: External HTTPS evidence URLs [evidencePhotoUrl, receiptUrl]
  evidenceUrls: z.array(z.string().url()).min(2).max(2).optional(),
  // Option B: Direct base64 / data URI strings
  evidenceImageBase64: z.string().min(20).optional(),
  receiptImageBase64: z.string().min(20).optional(),
  // Option C: Pre-uploaded private/raw S3 keys
  rawSupplyS3Key: z.string().optional(),
  rawReceiptS3Key: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

async function fetchExternalEvidenceBuffer(
  url: string
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!isSafeOutboundUrl(url)) {
    throw new Error(`Disallowed evidence URL (must be public HTTPS): ${url}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Failed to fetch evidence URL (HTTP ${res.status})`);
    }
    const contentType =
      res.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";
    if (!contentType.startsWith("image/")) {
      throw new Error(`Evidence URL must return an image (got ${contentType})`);
    }
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > MAX_EXTERNAL_BYTES) {
      throw new Error("Evidence image must be between 1 byte and 6 MB.");
    }
    return { buffer: Buffer.from(arr), contentType };
  } finally {
    clearTimeout(timer);
  }
}

function decodeBase64Image(
  raw: string
): { buffer: Buffer; contentType: string } {
  const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  const contentType = match ? match[1] : "image/jpeg";
  const b64 = match ? match[2] : raw;
  const buffer = Buffer.from(b64, "base64");
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_EXTERNAL_BYTES) {
    throw new Error("Decoded image must be between 1 byte and 6 MB.");
  }
  return { buffer, contentType };
}

/**
 * GET /api/v1/verifications
 * Lists recent programmatic verifications submitted by the authenticated workspace API key.
 */
export async function GET(request: Request) {
  const ctx = await authenticateWorkspaceApiKey(request);
  if (!ctx) {
    return NextResponse.json(
      {
        error:
          "Invalid or missing workspace API key. Send Authorization: Bearer mlg_live_...",
      },
      { status: 401 }
    );
  }

  const service = getServiceClient();
  const { data, error } = await service
    .from("delivery_proofs")
    .select(
      "id, need_request_id, policy_pack, audit_status, safeguarding_status, visual_match_score, duplicate_max_similarity, certificate_hash, verified_at, created_at, external_metadata"
    )
    .eq("organization_id", ctx.organizationId)
    .order("created_at", { ascending: false })
    .limit(25);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const origin = new URL(request.url).origin;
  return NextResponse.json({
    apiVersion: "v1",
    workspace: {
      id: ctx.organizationId,
      slug: ctx.organizationSlug,
      name: ctx.organizationName,
      policyPack: ctx.policyPack,
    },
    verifications: (data ?? []).map((row) => ({
      verificationId: row.id,
      fundingItemId: row.need_request_id,
      policyPack: row.policy_pack,
      status: row.audit_status,
      safeguardingStatus: row.safeguarding_status,
      visualMatchScore: row.visual_match_score,
      duplicateMaxSimilarity: row.duplicate_max_similarity,
      certificateHash: row.certificate_hash,
      certificateUrl: row.certificate_hash
        ? `${origin}/verify/${row.certificate_hash}`
        : null,
      verifiedAt: row.verified_at,
      createdAt: row.created_at,
      metadata: row.external_metadata ?? {},
    })),
  });
}

/**
 * POST /api/v1/verifications
 *
 * Headless Verification API for external event platforms, WhatsApp bots,
 * community tools, and NGO portals. Authenticated via `Authorization: Bearer mlg_live_...`.
 */
export async function POST(request: Request) {
  const ctx = await authenticateWorkspaceApiKey(request);
  if (!ctx) {
    return NextResponse.json(
      {
        error:
          "Invalid or missing workspace API key. Send Authorization: Bearer mlg_live_...",
      },
      { status: 401 }
    );
  }

  if (!isS3Configured()) {
    return NextResponse.json(
      {
        error:
          "S3 storage integration is not configured on this environment (BUCKET_NAME missing).",
      },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = HeadlessVerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid verification payload.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const policyPack = normalizePolicyPack(data.policyPack ?? ctx.policyPack);
  const deliveryId = crypto.randomUUID();
  const service = getServiceClient();

  // 1. Resolve or auto-create a funding item (need_request) scoped to this workspace
  let fundingItemId = data.fundingItemId ?? null;
  let expectedItems: unknown = data.expectedItems ?? [];

  if (fundingItemId) {
    const { data: existing } = await service
      .from("need_requests")
      .select("id, organization_id, expected_items")
      .eq("id", fundingItemId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();
    if (!existing) {
      return NextResponse.json(
        { error: "fundingItemId not found in this workspace." },
        { status: 404 }
      );
    }
    expectedItems = existing.expected_items;
  } else {
    const declaredXaf = data.declaredAmountXaf ?? 100000;
    const title =
      data.title?.trim() ||
      (policyPack === "EVENT_SPONSORSHIP"
        ? "API Verified Event Spend"
        : policyPack === "COMMUNITY_MILESTONE"
          ? "API Verified Community Milestone"
          : "API Verified Supply Delivery");
    const { data: createdNeed, error: needErr } = await service
      .from("need_requests")
      .insert({
        organization_id: ctx.organizationId,
        title_en: title,
        title_fr: title,
        category:
          policyPack === "CHILD_SAFEGUARDING_FOOD" ? "FOOD_SUPPLIES" : "OTHER",
        expected_items: (data.expectedItems ?? []) as never,
        target_amount_xaf: declaredXaf,
        target_amount_usd: Number((declaredXaf / 600).toFixed(2)),
        estimated_meals: 0,
        status: "SUBMITTED",
      })
      .select("id")
      .single();

    if (needErr || !createdNeed) {
      return NextResponse.json(
        { error: `Failed to initialize funding item: ${needErr?.message}` },
        { status: 500 }
      );
    }
    fundingItemId = createdNeed.id;
  }

  // 2. Acquire raw evidence & receipt buffers (or pre-uploaded private S3 keys)
  let rawSupplyS3Key: string;
  let rawReceiptS3Key: string;

  try {
    if (data.rawSupplyS3Key && data.rawReceiptS3Key) {
      assertPrivateRawKey(data.rawSupplyS3Key);
      assertPrivateRawKey(data.rawReceiptS3Key);
      rawSupplyS3Key = data.rawSupplyS3Key;
      rawReceiptS3Key = data.rawReceiptS3Key;
    } else {
      let supplyPayload: { buffer: Buffer; contentType: string };
      let receiptPayload: { buffer: Buffer; contentType: string };

      if (data.evidenceUrls && data.evidenceUrls.length === 2) {
        [supplyPayload, receiptPayload] = await Promise.all([
          fetchExternalEvidenceBuffer(data.evidenceUrls[0]),
          fetchExternalEvidenceBuffer(data.evidenceUrls[1]),
        ]);
      } else if (data.evidenceImageBase64 && data.receiptImageBase64) {
        supplyPayload = decodeBase64Image(data.evidenceImageBase64);
        receiptPayload = decodeBase64Image(data.receiptImageBase64);
      } else {
        return NextResponse.json(
          {
            error:
              "Provide evidenceUrls: [evidenceUrl, receiptUrl], or evidenceImageBase64 + receiptImageBase64, or rawSupplyS3Key + rawReceiptS3Key.",
          },
          { status: 400 }
        );
      }

      rawSupplyS3Key = buildRawS3Key(
        deliveryId,
        "supply",
        supplyPayload.contentType
      );
      rawReceiptS3Key = buildRawS3Key(
        deliveryId,
        "receipt",
        receiptPayload.contentType
      );

      await Promise.all([
        getS3Client().send(
          new PutObjectCommand({
            Bucket: getBucketName(),
            Key: rawSupplyS3Key,
            Body: supplyPayload.buffer,
            ContentType: supplyPayload.contentType,
          })
        ),
        getS3Client().send(
          new PutObjectCommand({
            Bucket: getBucketName(),
            Key: rawReceiptS3Key,
            Body: receiptPayload.buffer,
            ContentType: receiptPayload.contentType,
          })
        ),
      ]);
    }
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not ingest provided evidence images.",
      },
      { status: 400 }
    );
  }

  // 3. Execute the exact same 5-Gate Policy-Aware AI Verification Pipeline
  try {
    const result = await runVerificationPipeline(
      {
        deliveryId,
        needRequestId: fundingItemId,
        organizationId: ctx.organizationId,
        orgRegionPublic: ctx.orgRegionPublic,
        policyPack,
        expectedItems,
        submittedBy: `api_key:${ctx.apiKeyId}`,
        rawSupplyS3Key,
        rawReceiptS3Key,
        isDemo: false,
        externalMetadata: data.metadata ?? {},
        apiKeyId: ctx.apiKeyId,
      },
      createProductionPipelineDeps()
    );

    const origin = new URL(request.url).origin;
    const [sanitizedEvidenceUrl, sanitizedReceiptUrl] = await Promise.all([
      createSanitizedReadUrl(result.sanitizedSupplyS3Key, 900),
      createSanitizedReadUrl(result.sanitizedReceiptS3Key, 900),
    ]);

    const certificateUrl = result.certificateHash
      ? `${origin}/verify/${result.certificateHash}`
      : null;
    const sealUrl = `${origin}/api/seal?org=${encodeURIComponent(ctx.organizationSlug)}`;

    return NextResponse.json(
      {
        apiVersion: "v1",
        verificationId: result.proofId,
        fundingItemId: result.needRequestId,
        workspaceId: result.organizationId,
        policyPack: result.policyPack,
        status: result.auditStatus,
        safeguardingStatus: result.safeguardingStatus,
        certificateHash: result.certificateHash,
        certificateUrl,
        embedBadgeUrl: sealUrl,
        verifiedAt: result.verifiedAt,
        visualMatchScore: result.visualMatchScore,
        duplicateMaxSimilarity: result.duplicateMaxSimilarity,
        priceVarianceFlags: result.priceVarianceFlags,
        auditReport: result.auditReport,
        extractedReceipt: result.extractedReceipt,
        sanitizedEvidenceUrl,
        sanitizedReceiptUrl,
        reasoning: {
          en: result.aiReasoningEn,
          fr: result.aiReasoningFr,
        },
        webhookDispatched: result.webhookDispatched,
      },
      { status: result.auditStatus === "VERIFIED" ? 201 : 200 }
    );
  } catch (err) {
    console.error("[Maliga][API v1] Verification pipeline error:", err);
    return NextResponse.json(
      {
        error:
          "Verification pipeline failed safely. Raw uploads remain private.",
      },
      { status: 500 }
    );
  }
}
