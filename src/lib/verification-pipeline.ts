import crypto from "node:crypto";
import type { Json } from "@/db.types";
import {
  analyzeDeliveryWithBedrock,
  formatPgVector,
  generateImageEmbedding,
  type VisionAuditParseResult,
} from "@/lib/bedrock";
import {
  computeSha256,
  enforceSafeguardingPolicy,
  stripExifAndNormalize,
} from "@/lib/image-sanitization";
import {
  buildContentAddressedSanitizedKey,
  downloadS3Buffer,
  uploadSanitizedBuffer,
} from "@/lib/s3";
import {
  safeAppendLedgerEvent,
  type AppendLedgerEventInput,
} from "@/lib/ledger/chain";
import type {
  AuditStatus,
  ExtractedReceipt,
  PriceVarianceFlag,
  ReceiptLineItem,
  SafeguardingStatus,
} from "@/lib/schemas";
import {
  buildFourLayerAuditReport,
  DEFAULT_COMMODITY_PRICE_BANDS,
  type AuditReport,
  type CommodityPriceBandRow,
  type VisualMatchConfidence,
} from "@/lib/receipt-audit";
import { maybePromoteToTrustedVoucher } from "@/lib/web-of-trust";
import {
  maybeUpgradeLadderTier,
  normalizePolicyPack,
  POLICY_PACKS,
  type PolicyPack,
} from "@/lib/policy-packs";
import { dispatchVerificationWebhook } from "@/lib/webhooks";
import { getServiceClient } from "@/lib/amplify-server";

export interface CommodityBenchmarkRow {
  region: string;
  commodity_key: string;
  min_price_xaf: number;
  max_price_xaf: number;
}

export interface SimilarProofMatch {
  proof_id: string;
  organization_id: string;
  similarity: number;
  certificate_hash: string | null;
  is_demo: boolean;
  created_at: string;
}

/**
 * Gate 4: Compares extracted receipt line items against regional commodity benchmarks.
 * Flags any item > max_price_xaf * 1.25 OR < min_price_xaf * 0.50.
 */
export function evaluatePriceBenchmarks(
  lineItems: ReceiptLineItem[],
  benchmarks: CommodityBenchmarkRow[],
  orgRegionPublic: string
): PriceVarianceFlag[] {
  if (lineItems.length === 0 || benchmarks.length === 0) return [];

  const normalizedOrgRegion = orgRegionPublic.toLowerCase();
  const byKey = new Map<string, CommodityBenchmarkRow>();

  for (const b of benchmarks) {
    const matchesRegion = normalizedOrgRegion.includes(b.region.toLowerCase());
    if (matchesRegion || !byKey.has(b.commodity_key)) {
      byKey.set(b.commodity_key, b);
    }
  }

  const flags: PriceVarianceFlag[] = [];

  for (const item of lineItems) {
    if (!item.matched_commodity_key) continue;
    const benchmark = byKey.get(item.matched_commodity_key);
    if (!benchmark) continue;

    const upperBound = benchmark.max_price_xaf * 1.25;
    const lowerBound = benchmark.min_price_xaf * 0.5;

    if (item.unit_price_xaf > upperBound) {
      const variancePct = Number(
        (
          ((item.unit_price_xaf - benchmark.max_price_xaf) /
            benchmark.max_price_xaf) *
          100
        ).toFixed(1)
      );
      flags.push({
        commodity_key: item.matched_commodity_key,
        raw_text: item.raw_text,
        observed_unit_price_xaf: item.unit_price_xaf,
        benchmark_min_xaf: benchmark.min_price_xaf,
        benchmark_max_xaf: benchmark.max_price_xaf,
        reason: "ABOVE_MARKET_25PCT",
        variance_pct: variancePct,
      });
    } else if (item.unit_price_xaf < lowerBound) {
      const variancePct = Number(
        (
          ((item.unit_price_xaf - benchmark.min_price_xaf) /
            benchmark.min_price_xaf) *
          100
        ).toFixed(1)
      );
      flags.push({
        commodity_key: item.matched_commodity_key,
        raw_text: item.raw_text,
        observed_unit_price_xaf: item.unit_price_xaf,
        benchmark_min_xaf: benchmark.min_price_xaf,
        benchmark_max_xaf: benchmark.max_price_xaf,
        reason: "BELOW_MARKET_50PCT",
        variance_pct: variancePct,
      });
    }
  }

  return flags;
}

/**
 * Gate 5: Deterministic Verdict Rule (exact SKILL.md thresholds).
 */
export function computeDeterministicVerdict(params: {
  hasExactHashCollision: boolean;
  duplicateMaxSimilarity: number;
  visionOk: boolean;
  visualMatchScore: number;
  legibilityScore: number;
  priceVarianceFlagsCount: number;
  safeguardingStatus: SafeguardingStatus;
  hasMathMismatch?: boolean;
  hasDateOutOfWindow?: boolean;
}): AuditStatus {
  // FLAGGED takes highest precedence for exact or perceptual duplicates & severe visual mismatch
  if (
    params.hasExactHashCollision ||
    params.duplicateMaxSimilarity >= 0.9 ||
    (params.visionOk && params.visualMatchScore < 0.45)
  ) {
    return "FLAGGED";
  }

  // Graceful fallback or intermediate edge cases -> NEEDS_REVIEW
  if (
    !params.visionOk ||
    params.safeguardingStatus === "QUARANTINED_MINORS" ||
    params.priceVarianceFlagsCount > 0 ||
    params.hasMathMismatch ||
    params.hasDateOutOfWindow ||
    params.visualMatchScore < 0.7 ||
    params.legibilityScore < 0.6
  ) {
    return "NEEDS_REVIEW";
  }

  return "VERIFIED";
}

/**
 * Deterministic canonical JSON serializer (sorts object keys recursively so
 * PostgreSQL jsonb key reordering never alters a proof's SHA-256 digest).
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
    .join(",")}}`;
}

/**
 * Gate 5: Immutable SHA-256 Proof Certificate fingerprint.
 */
export function computeCertificateHash(params: {
  deliveryId: string;
  supplySha256: string;
  receiptSha256: string;
  extractedReceipt: ExtractedReceipt | null;
  verifiedAt: string;
}): string {
  const normalizedTs = new Date(params.verifiedAt).toISOString();
  const payload =
    params.deliveryId +
    params.supplySha256 +
    params.receiptSha256 +
    canonicalJson(params.extractedReceipt ?? {}) +
    normalizedTs;
  return crypto.createHash("sha256").update(payload).digest("hex");
}

export interface PipelineDependencies {
  downloadRawBuffer: (key: string) => Promise<Buffer>;
  uploadSanitizedBuffer: (
    key: string,
    body: Buffer,
    contentType?: string
  ) => Promise<void>;
  generateEmbedding: (imageBuffer: Buffer) => Promise<number[] | null>;
  analyzeVision: (params: {
    supplyWebp: Buffer;
    receiptWebp: Buffer;
    expectedItems: unknown;
    region: string;
    policyPack?: PolicyPack;
  }) => Promise<VisionAuditParseResult>;
  findExactHashCollision: (params: {
    supplySha256: string;
    receiptSha256: string;
    excludeId: string;
  }) => Promise<boolean>;
  findSimilarEmbeddings: (params: {
    embedding: number[];
    excludeId: string;
    threshold: number;
    targetKind: "supply" | "receipt";
  }) => Promise<SimilarProofMatch[]>;
  getBenchmarks: () => Promise<CommodityBenchmarkRow[]>;
  getPriceBands?: () => Promise<CommodityPriceBandRow[]>;
  persistResult: (record: PersistedProofPayload) => Promise<void>;
  updateNeedRequestStatus: (
    needRequestId: string,
    status: "SUBMITTED" | "VERIFIED"
  ) => Promise<void>;
  onCleanDeliveryVerified?: (params: {
    organizationId: string;
    proofId: string;
    submittedBy: string;
  }) => Promise<void>;
  dispatchWebhook?: (params: {
    organizationId: string;
    apiKeyId?: string | null;
    proofId: string;
    auditStatus: AuditStatus;
    payload: Record<string, unknown>;
  }) => Promise<{ attempted: number; delivered: number }>;
  appendLedgerEvent?: (
    input: AppendLedgerEventInput
  ) => Promise<{ seq: number; entryHash: string } | null>;
}

export interface PersistedProofPayload {
  id: string;
  need_request_id: string;
  organization_id: string;
  submitted_by: string;
  policy_pack: PolicyPack;
  external_metadata?: Record<string, unknown>;
  api_key_id?: string | null;
  raw_supply_s3_key: string;
  raw_receipt_s3_key: string;
  sanitized_supply_s3_key: string | null;
  sanitized_receipt_s3_key: string | null;
  supply_sha256: string;
  receipt_sha256: string;
  supply_embedding: string | null;
  receipt_embedding: string | null;
  audit_status: AuditStatus;
  safeguarding_status: SafeguardingStatus;
  exif_stripped: boolean;
  duplicate_max_similarity: number;
  extracted_receipt: ExtractedReceipt | null;
  visual_match_score: number | null;
  price_variance_flags: PriceVarianceFlag[];
  audit_report: AuditReport;
  counter_signed_by: string | null;
  counter_signed_at: string | null;
  ai_reasoning_en: string;
  ai_reasoning_fr: string;
  certificate_hash: string | null;
  is_demo: boolean;
  verified_at: string | null;
}

export interface PipelineInput {
  deliveryId: string;
  needRequestId: string;
  organizationId: string;
  orgRegionPublic: string;
  policyPack?: PolicyPack;
  expectedItems: unknown;
  submittedBy: string;
  rawSupplyS3Key: string;
  rawReceiptS3Key: string;
  isDemo: boolean;
  counterSignedBy?: string | null;
  counterSignedAt?: string | null;
  externalMetadata?: Record<string, unknown>;
  apiKeyId?: string | null;
}

export interface PipelinePublicSummary {
  proofId: string;
  needRequestId: string;
  organizationId: string;
  policyPack: PolicyPack;
  auditStatus: AuditStatus;
  safeguardingStatus: SafeguardingStatus;
  exifStripped: boolean;
  hasExactHashCollision: boolean;
  duplicateMaxSimilarity: number;
  visualMatchScore: number | null;
  priceVarianceFlags: PriceVarianceFlag[];
  auditReport: AuditReport;
  extractedReceipt: ExtractedReceipt | null;
  sanitizedSupplyS3Key: string | null;
  sanitizedReceiptS3Key: string | null;
  certificateHash: string | null;
  aiReasoningEn: string;
  aiReasoningFr: string;
  verifiedAt: string | null;
  isDemo: boolean;
  webhookDispatched: { attempted: number; delivered: number };
}

/**
 * Full 5-Gate Automated Verification & Child-Safeguarding Pipeline.
 */
export async function runVerificationPipeline(
  input: PipelineInput,
  deps: PipelineDependencies
): Promise<PipelinePublicSummary> {
  const policyPack = normalizePolicyPack(input.policyPack);
  const packRules = POLICY_PACKS[policyPack];

  // ── GATE 1: Tamper-Evident SHA-256 Hashing & Deterministic EXIF Stripping ──
  const [rawSupplyBuffer, rawReceiptBuffer] = await Promise.all([
    deps.downloadRawBuffer(input.rawSupplyS3Key),
    deps.downloadRawBuffer(input.rawReceiptS3Key),
  ]);

  const supplySha256 = computeSha256(rawSupplyBuffer);
  const receiptSha256 = computeSha256(rawReceiptBuffer);

  const [hasExactHashCollision, strippedSupply, strippedReceipt] =
    await Promise.all([
      deps.findExactHashCollision({
        supplySha256,
        receiptSha256,
        excludeId: input.deliveryId,
      }),
      stripExifAndNormalize(rawSupplyBuffer),
      stripExifAndNormalize(rawReceiptBuffer),
    ]);

  // Append tamper-evident PROOF_SUBMITTED event (non-demo, strictly sanitized payload)
  if (!input.isDemo && deps.appendLedgerEvent) {
    await deps.appendLedgerEvent({
      eventType: "PROOF_SUBMITTED",
      entityType: "DELIVERY_PROOF",
      entityId: input.deliveryId,
      payload: {
        needRequestId: input.needRequestId,
        organizationId: input.organizationId,
        policyPack,
        supplySha256,
        receiptSha256,
        exifStripped: true,
      },
    });
  }

  // ── GATE 2: Visual Reuse & Fraud Detection (Bedrock Embeddings + pgvector) ──
  const [supplyEmbedding, receiptEmbedding] = await Promise.all([
    deps.generateEmbedding(strippedSupply.buffer).catch((err) => {
      console.error("[Maliga][Gate2] Supply embedding failed:", err);
      return null;
    }),
    deps.generateEmbedding(strippedReceipt.buffer).catch((err) => {
      console.error("[Maliga][Gate2] Receipt embedding failed:", err);
      return null;
    }),
  ]);

  let duplicateMaxSimilarity = hasExactHashCollision ? 1.0 : 0.0;

  if (supplyEmbedding) {
    const similarSupply = await deps.findSimilarEmbeddings({
      embedding: supplyEmbedding,
      excludeId: input.deliveryId,
      threshold: 0.75,
      targetKind: "supply",
    });
    for (const match of similarSupply) {
      if (match.similarity > duplicateMaxSimilarity) {
        duplicateMaxSimilarity = Number(match.similarity.toFixed(4));
      }
    }
  }

  if (receiptEmbedding) {
    const similarReceipt = await deps.findSimilarEmbeddings({
      embedding: receiptEmbedding,
      excludeId: input.deliveryId,
      threshold: 0.75,
      targetKind: "receipt",
    });
    for (const match of similarReceipt) {
      if (match.similarity > duplicateMaxSimilarity) {
        duplicateMaxSimilarity = Number(match.similarity.toFixed(4));
      }
    }
  }

  // ── GATE 3: Policy-Aware Safeguarding & Vision Receipt Audit ──
  const visionResult = await deps.analyzeVision({
    supplyWebp: strippedSupply.buffer,
    receiptWebp: strippedReceipt.buffer,
    expectedItems: input.expectedItems,
    region: input.orgRegionPublic,
    policyPack,
  });

  let safeguardingStatus: SafeguardingStatus = "QUARANTINED_MINORS";
  let sanitizedSupplyS3Key: string | null = null;
  let sanitizedReceiptS3Key: string | null = null;
  let sanitizedSupplySha256: string | null = null;
  let sanitizedReceiptSha256: string | null = null;
  let extractedReceipt: ExtractedReceipt | null = null;
  let visualMatchScore: number | null = null;
  let visualMatchConfidence: VisualMatchConfidence | null = null;
  let visualMatchJustification: string | null = null;
  let supplyItemsVisible: string[] = [];
  let legibilityScore = 0;
  let priceVarianceFlags: PriceVarianceFlag[] = [];
  let aiReasoningEn: string;
  let aiReasoningFr: string;
  const priceBands = deps.getPriceBands
    ? await deps.getPriceBands()
    : DEFAULT_COMMODITY_PRICE_BANDS;

  if (!visionResult.ok) {
    // Graceful Zod/Bedrock failure fallback: NEVER publish unscreened photos; route to NEEDS_REVIEW
    safeguardingStatus = "PENDING";
    sanitizedSupplyS3Key = null;
    sanitizedReceiptS3Key = null;
    aiReasoningEn = `Automated AI audit could not complete (${visionResult.errorCode}). Photos remain private and submission has been safely routed for Trust Ops manual review.`;
    aiReasoningFr = `L'audit IA automatisé n'a pas pu aboutir (${visionResult.errorCode}). Les photos restent privées et la soumission a été dirigée en toute sécurité vers une vérification manuelle.`;
  } else {
    const audit = visionResult.data;
    extractedReceipt = audit.receipt_data;
    visualMatchScore = Number(audit.visual_match_score.toFixed(2));
    visualMatchConfidence = audit.visual_match_confidence ?? null;
    visualMatchJustification = audit.visual_match_justification ?? null;
    supplyItemsVisible = audit.supply_items_visible ?? [];
    legibilityScore = audit.receipt_data.legibility_score;
    aiReasoningEn = audit.reasoning_en;
    aiReasoningFr = audit.reasoning_fr;

    const enforced = await enforceSafeguardingPolicy({
      supplyWebp: strippedSupply.buffer,
      receiptWebp: strippedReceipt.buffer,
      facesDetected: packRules.blurAllFaces ? audit.faces_detected : false,
      minorsSuspected: packRules.enforceStrictMinorQuarantine
        ? audit.minors_suspected
        : false,
      faceBoxes: packRules.blurAllFaces ? audit.face_boxes : [],
      piiBoxesOnReceipt: audit.pii_boxes_on_receipt,
    });

    safeguardingStatus = enforced.safeguardingStatus;

    // Upload content-addressed sanitized receipt (always PII-redacted)
    sanitizedReceiptSha256 = computeSha256(enforced.sanitizedReceiptBuffer);
    const receiptKey = buildContentAddressedSanitizedKey(sanitizedReceiptSha256);
    await deps.uploadSanitizedBuffer(
      receiptKey,
      enforced.sanitizedReceiptBuffer,
      "image/webp"
    );
    sanitizedReceiptS3Key = receiptKey;

    // Upload content-addressed sanitized supply photo ONLY if NOT quarantined for minors
    if (enforced.sanitizedSupplyBuffer) {
      sanitizedSupplySha256 = computeSha256(enforced.sanitizedSupplyBuffer);
      const supplyKey = buildContentAddressedSanitizedKey(sanitizedSupplySha256);
      await deps.uploadSanitizedBuffer(
        supplyKey,
        enforced.sanitizedSupplyBuffer,
        "image/webp"
      );
      sanitizedSupplyS3Key = supplyKey;
    } else {
      sanitizedSupplyS3Key = null;
      sanitizedSupplySha256 = null;
    }

    // ── GATE 4: Local Market Price Sanity Check (enabled for food/commodity policy packs) ──
    if (packRules.enforceCommodityPriceBands) {
      const benchmarks = await deps.getBenchmarks();
      priceVarianceFlags = evaluatePriceBenchmarks(
        audit.receipt_data.line_items,
        benchmarks,
        input.orgRegionPublic
      );
    }
  }

  // ── 4-Layer Triangulated Confidence Audit Report (Math, Dedup, Cross-Modal, Counter-Sign, Unit Bands) ──
  const counterSignedBy = input.counterSignedBy ?? input.submittedBy;
  const counterSignedAt = input.counterSignedAt ?? new Date().toISOString();
  const auditReport = buildFourLayerAuditReport({
    extractedReceipt,
    hasExactHashCollision,
    duplicateMaxSimilarity,
    visualMatchScore,
    visualMatchConfidence,
    visualMatchJustification,
    supplyItemsVisible,
    priceBands: packRules.enforceCommodityPriceBands ? priceBands : [],
    orgRegionPublic: input.orgRegionPublic,
    counterSignedBy,
    counterSignedAt,
  });

  // Merge any standardized-unit PRICE_VARIANCE_ALERTs not already captured in legacy pack benchmarks
  if (auditReport.price_band_variances.length > 0) {
    const existingKeys = new Set(
      priceVarianceFlags.map((f) => `${f.commodity_key}:${f.raw_text}`)
    );
    for (const alert of auditReport.price_band_variances) {
      const dedupKey = `${alert.commodity_key}:${alert.item}`;
      if (!existingKeys.has(dedupKey)) {
        priceVarianceFlags.push({
          commodity_key: alert.commodity_key,
          raw_text: alert.item,
          observed_unit_price_xaf: alert.submitted_unit_price_xaf,
          benchmark_min_xaf: alert.band_min_xaf,
          benchmark_max_xaf: alert.band_max_xaf,
          reason: "ABOVE_MARKET_25PCT",
          variance_pct: alert.variance_pct,
          standard_unit: alert.standard_unit,
          region: alert.region,
          notice_en: alert.notice_en,
          notice_fr: alert.notice_fr,
        });
      }
    }
  }

  // ── GATE 5: Deterministic Verdict & Cryptographic Certificate ──
  const auditStatus = computeDeterministicVerdict({
    hasExactHashCollision,
    duplicateMaxSimilarity,
    visionOk: visionResult.ok,
    visualMatchScore: visualMatchScore ?? 0,
    legibilityScore,
    priceVarianceFlagsCount: priceVarianceFlags.length,
    safeguardingStatus,
    hasMathMismatch:
      visionResult.ok &&
      auditReport.layer1_math_forensic.flags.includes("MATH_MISMATCH"),
    hasDateOutOfWindow:
      visionResult.ok &&
      auditReport.layer1_math_forensic.flags.includes("DATE_OUT_OF_WINDOW"),
  });

  if (hasExactHashCollision || duplicateMaxSimilarity >= 0.9) {
    const simPct = Math.round(duplicateMaxSimilarity * 100);
    aiReasoningEn = `[DUPLICATE ALERT — ${simPct}% visual match] ${aiReasoningEn}`;
    aiReasoningFr = `[ALERTE DOUBLON — similarité visuelle ${simPct} %] ${aiReasoningFr}`;
  }

  if (safeguardingStatus === "QUARANTINED_MINORS") {
    aiReasoningEn = `[SAFEGUARDING QUARANTINE] Minor suspected in supply photo; image withheld from public ledger. ${aiReasoningEn}`;
    aiReasoningFr = `[QUARANTAINE PROTECTION DE L'ENFANCE] Mineur détecté sur la photo ; image bloquée du registre public. ${aiReasoningFr}`;
  }

  const verifiedAt =
    auditStatus === "VERIFIED" ? new Date().toISOString() : null;
  const certificateHash = verifiedAt
    ? computeCertificateHash({
        deliveryId: input.deliveryId,
        supplySha256,
        receiptSha256,
        extractedReceipt,
        verifiedAt,
      })
    : null;

  await deps.persistResult({
    id: input.deliveryId,
    need_request_id: input.needRequestId,
    organization_id: input.organizationId,
    submitted_by: input.submittedBy,
    policy_pack: policyPack,
    external_metadata: input.externalMetadata ?? {},
    api_key_id: input.apiKeyId ?? null,
    raw_supply_s3_key: input.rawSupplyS3Key,
    raw_receipt_s3_key: input.rawReceiptS3Key,
    sanitized_supply_s3_key: sanitizedSupplyS3Key,
    sanitized_receipt_s3_key: sanitizedReceiptS3Key,
    supply_sha256: supplySha256,
    receipt_sha256: receiptSha256,
    supply_embedding: supplyEmbedding ? formatPgVector(supplyEmbedding) : null,
    receipt_embedding: receiptEmbedding
      ? formatPgVector(receiptEmbedding)
      : null,
    audit_status: auditStatus,
    safeguarding_status: safeguardingStatus,
    exif_stripped: true,
    duplicate_max_similarity: duplicateMaxSimilarity,
    extracted_receipt: extractedReceipt,
    visual_match_score: visualMatchScore,
    price_variance_flags: priceVarianceFlags,
    audit_report: auditReport,
    counter_signed_by: counterSignedBy,
    counter_signed_at: counterSignedAt,
    ai_reasoning_en: aiReasoningEn,
    ai_reasoning_fr: aiReasoningFr,
    certificate_hash: certificateHash,
    is_demo: input.isDemo,
    verified_at: verifiedAt,
  });

  if (!input.isDemo) {
    await deps.updateNeedRequestStatus(
      input.needRequestId,
      auditStatus === "VERIFIED" ? "VERIFIED" : "SUBMITTED"
    );

    if (deps.appendLedgerEvent) {
      const verdictEventType =
        auditStatus === "VERIFIED"
          ? "PROOF_VERIFIED"
          : auditStatus === "FLAGGED"
            ? "PROOF_FLAGGED"
            : "PROOF_NEEDS_REVIEW";

      await deps.appendLedgerEvent({
        eventType: verdictEventType,
        entityType: "DELIVERY_PROOF",
        entityId: input.deliveryId,
        certificateHash,
        payload: {
          needRequestId: input.needRequestId,
          organizationId: input.organizationId,
          policyPack,
          auditStatus,
          safeguardingStatus,
          supplySha256,
          receiptSha256,
          sanitizedSupplySha256,
          sanitizedReceiptSha256,
          sanitizedSupplyS3Key,
          sanitizedReceiptS3Key,
          visualMatchScore,
          duplicateMaxSimilarity,
          grandTotalXaf: extractedReceipt?.grand_total_xaf ?? null,
          priceVarianceCount: priceVarianceFlags.length,
          certificateHash,
          verifiedAt,
        },
      });
    }

    if (
      auditStatus === "VERIFIED" &&
      priceVarianceFlags.length === 0 &&
      deps.onCleanDeliveryVerified
    ) {
      await deps.onCleanDeliveryVerified({
        organizationId: input.organizationId,
        proofId: input.deliveryId,
        submittedBy: input.submittedBy,
      });
    }
  }

  let webhookDispatched = { attempted: 0, delivered: 0 };
  if (!input.isDemo && deps.dispatchWebhook) {
    webhookDispatched = await deps
      .dispatchWebhook({
        organizationId: input.organizationId,
        apiKeyId: input.apiKeyId ?? null,
        proofId: input.deliveryId,
        auditStatus,
        payload: {
          verificationId: input.deliveryId,
          fundingItemId: input.needRequestId,
          workspaceId: input.organizationId,
          policyPack,
          auditStatus,
          safeguardingStatus,
          certificateHash,
          certificatePath: certificateHash ? `/verify/${certificateHash}` : null,
          visualMatchScore,
          duplicateMaxSimilarity,
          priceVarianceCount: priceVarianceFlags.length,
          verifiedAt,
          metadata: input.externalMetadata ?? {},
        },
      })
      .catch((err) => {
        console.error("[Maliga][Gate5] Webhook dispatch failed:", err);
        return { attempted: 0, delivered: 0 };
      });
  }

  return {
    proofId: input.deliveryId,
    needRequestId: input.needRequestId,
    organizationId: input.organizationId,
    policyPack,
    auditStatus,
    safeguardingStatus,
    exifStripped: true,
    hasExactHashCollision,
    duplicateMaxSimilarity,
    visualMatchScore,
    priceVarianceFlags,
    auditReport,
    extractedReceipt,
    sanitizedSupplyS3Key,
    sanitizedReceiptS3Key,
    certificateHash,
    aiReasoningEn,
    aiReasoningFr,
    verifiedAt,
    isDemo: input.isDemo,
    webhookDispatched,
  };
}

/**
 * Production AWS + Amplify Gen 3 PostgreSQL dependency adapter for `runVerificationPipeline`.
 */
export function createProductionPipelineDeps(): PipelineDependencies {
  const service = getServiceClient();

  return {
    downloadRawBuffer: downloadS3Buffer,
    uploadSanitizedBuffer,
    generateEmbedding: generateImageEmbedding,
    analyzeVision: analyzeDeliveryWithBedrock,

    async findExactHashCollision({ supplySha256, receiptSha256, excludeId }) {
      const { data, error } = await service
        .from("delivery_proofs")
        .select("id")
        .neq("id", excludeId)
        .or(`supply_sha256.eq.${supplySha256},receipt_sha256.eq.${receiptSha256}`)
        .limit(1);
      if (error) {
        console.error("[Maliga][Gate1] Exact hash lookup error:", error);
        return false;
      }
      return (data?.length ?? 0) > 0;
    },

    async findSimilarEmbeddings({ embedding, excludeId, threshold, targetKind }) {
      const { data, error } = await service.rpc("find_similar_proofs", {
        query_embedding: formatPgVector(embedding),
        exclude_id: excludeId,
        threshold,
        target_kind: targetKind,
      });
      if (error) {
        console.error("[Maliga][Gate2] pgvector similarity RPC error:", error);
        return [];
      }
      return (data ?? []) as SimilarProofMatch[];
    },

    async getBenchmarks() {
      const { data, error } = await service
        .from("commodity_benchmarks")
        .select("region, commodity_key, min_price_xaf, max_price_xaf");
      if (error) {
        console.error("[Maliga][Gate4] Benchmark fetch error:", error);
        return [];
      }
      return (data ?? []) as CommodityBenchmarkRow[];
    },

    async getPriceBands() {
      const { data, error } = await service
        .from("commodity_price_bands")
        .select(
          "commodity_key, display_name_en, display_name_fr, region, standard_unit, min_unit_price_xaf, max_unit_price_xaf"
        );
      if (error) {
        console.error("[Maliga][Gate4] Price bands fetch error:", error);
        return DEFAULT_COMMODITY_PRICE_BANDS;
      }
      return (data?.length ? data : DEFAULT_COMMODITY_PRICE_BANDS) as CommodityPriceBandRow[];
    },

    async persistResult(record) {
      const { error } = await service.from("delivery_proofs").upsert(
        {
          ...record,
          external_metadata: (record.external_metadata ?? {}) as unknown as Json,
          extracted_receipt: record.extracted_receipt as unknown as Json,
          price_variance_flags: record.price_variance_flags as unknown as Json,
          audit_report: record.audit_report as unknown as Json,
        },
        { onConflict: "id" }
      );
      if (error) {
        throw new Error(`Failed to persist delivery_proofs row: ${error.message}`);
      }
    },

    async updateNeedRequestStatus(needRequestId, status) {
      const { error } = await service
        .from("need_requests")
        .update({ status })
        .eq("id", needRequestId);
      if (error) {
        console.error("[Maliga][Gate5] Need request status update error:", error);
      }
    },

    async onCleanDeliveryVerified({ organizationId, proofId, submittedBy }) {
      await Promise.all([
        maybePromoteToTrustedVoucher({
          organizationId,
          triggerProofId: proofId,
          actorUserId: submittedBy,
        }).catch((err) => {
          console.error("[Maliga][WebOfTrust] Auto-promotion check error:", err);
        }),
        maybeUpgradeLadderTier({ organizationId }).catch((err) => {
          console.error("[Maliga][TrustLadder] Auto-upgrade check error:", err);
        }),
      ]);
    },

    dispatchWebhook: dispatchVerificationWebhook,
    appendLedgerEvent: safeAppendLedgerEvent,
  };
}
