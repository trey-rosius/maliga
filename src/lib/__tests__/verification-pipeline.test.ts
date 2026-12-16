import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { parseBedrockAuditJson } from "@/lib/bedrock";
import {
  computeSha256,
  enforceSafeguardingPolicy,
  stripExifAndNormalize,
} from "@/lib/image-sanitization";
import {
  assertPrivateRawKey,
  assertPublicSanitizedKey,
} from "@/lib/s3";
import {
  evaluatePriceBenchmarks,
  runVerificationPipeline,
  type CommodityBenchmarkRow,
  type PersistedProofPayload,
  type PipelineDependencies,
} from "@/lib/verification-pipeline";
import type { BedrockVisionAudit } from "@/lib/schemas";

async function makeSyntheticJpegWithExif(): Promise<Buffer> {
  // Create a 300x300 RGB image with a high-contrast pattern in the center and embedded EXIF metadata
  const rawPixels = Buffer.alloc(300 * 300 * 3);
  for (let y = 0; y < 300; y++) {
    for (let x = 0; x < 300; x++) {
      const idx = (y * 300 + x) * 3;
      const inCenter = x >= 90 && x < 210 && y >= 90 && y < 210;
      const checker = ((Math.floor(x / 10) + Math.floor(y / 10)) % 2) === 0;
      if (inCenter) {
        rawPixels[idx] = checker ? 240 : 20;
        rawPixels[idx + 1] = checker ? 30 : 220;
        rawPixels[idx + 2] = 40;
      } else {
        rawPixels[idx] = 235;
        rawPixels[idx + 1] = 240;
        rawPixels[idx + 2] = 236;
      }
    }
  }

  return sharp(rawPixels, { raw: { width: 300, height: 300, channels: 3 } })
    .withExif({
      IFD0: {
        Make: "TestCamera",
        Model: "FieldPhone-GPS",
        Artist: "Private Director Name",
        Copyright: "Sensitive Location Metadata",
      },
    })
    .jpeg({ quality: 92 })
    .toBuffer();
}

const DOUALA_BENCHMARKS: CommodityBenchmarkRow[] = [
  {
    region: "Douala",
    commodity_key: "rice_50kg",
    min_price_xaf: 23000,
    max_price_xaf: 28500,
  },
  {
    region: "Douala",
    commodity_key: "cooking_oil_5l",
    min_price_xaf: 6000,
    max_price_xaf: 8200,
  },
];

function makeValidVisionAudit(
  overrides: Partial<BedrockVisionAudit> = {}
): BedrockVisionAudit {
  return {
    faces_detected: false,
    minors_suspected: false,
    face_boxes: [],
    pii_boxes_on_receipt: [
      { x: 0.1, y: 0.8, w: 0.5, h: 0.1, label: "vendor_phone" },
    ],
    receipt_data: {
      vendor_name: "Marché Mboppi Wholesale",
      receipt_date: "2026-12-08",
      currency: "XAF",
      line_items: [
        {
          raw_text: "4 sacs riz 50kg",
          matched_commodity_key: "rice_50kg",
          quantity: 4,
          unit_price_xaf: 26000,
          total_xaf: 104000,
        },
        {
          raw_text: "4 bidons huile 5L",
          matched_commodity_key: "cooking_oil_5l",
          quantity: 4,
          unit_price_xaf: 7200,
          total_xaf: 28800,
        },
      ],
      grand_total_xaf: 132800,
      is_handwritten: true,
      legibility_score: 0.9,
    },
    supply_items_visible: ["4x 50kg rice bags", "4x 5L cooking oil jerrycans"],
    visual_match_score: 0.93,
    reasoning_en: "Supplies match receipt within Douala benchmarks.",
    reasoning_fr: "Les fournitures correspondent au reçu dans les repères de Douala.",
    ...overrides,
  };
}

function makeMockDeps(params: {
  supplyBuffer: Buffer;
  receiptBuffer: Buffer;
  exactCollision?: boolean;
  similarScore?: number;
  visionResult?:
    | { ok: true; data: BedrockVisionAudit }
    | { ok: false; errorCode: string; errorMessage: string };
}) {
  const uploaded: Record<string, Buffer> = {};
  let persisted: PersistedProofPayload | null = null;
  let updatedNeedStatus: string | null = null;

  const deps: PipelineDependencies = {
    downloadRawBuffer: vi.fn(async (key: string) =>
      key.includes("supply") ? params.supplyBuffer : params.receiptBuffer
    ),
    uploadSanitizedBuffer: vi.fn(async (key: string, body: Buffer) => {
      uploaded[key] = body;
    }),
    generateEmbedding: vi.fn(async () => Array.from({ length: 1024 }, () => 0.01)),
    analyzeVision: vi.fn(
      async () =>
        params.visionResult ?? {
          ok: true as const,
          data: makeValidVisionAudit(),
        }
    ),
    findExactHashCollision: vi.fn(async () => Boolean(params.exactCollision)),
    findSimilarEmbeddings: vi.fn(async () =>
      params.similarScore !== undefined
        ? [
            {
              proof_id: "existing-proof-id",
              organization_id: "11111111-1111-4111-8111-111111111101",
              similarity: params.similarScore,
              certificate_hash: "existinghash",
              is_demo: false,
              created_at: new Date().toISOString(),
            },
          ]
        : []
    ),
    getBenchmarks: vi.fn(async () => DOUALA_BENCHMARKS),
    persistResult: vi.fn(async (record: PersistedProofPayload) => {
      persisted = record;
    }),
    updateNeedRequestStatus: vi.fn(async (_id, status) => {
      updatedNeedStatus = status;
    }),
  };

  return {
    deps,
    getUploaded: () => uploaded,
    getPersisted: () => persisted as PersistedProofPayload | null,
    getUpdatedNeedStatus: () => updatedNeedStatus,
  };
}

describe("Gate 1 — Deterministic EXIF Stripping & SHA-256", () => {
  it("strips 100% of EXIF metadata and converts image to WebP", async () => {
    const rawWithExif = await makeSyntheticJpegWithExif();
    const rawMeta = await sharp(rawWithExif).metadata();
    expect(rawMeta.exif).toBeDefined();

    const hashA = computeSha256(rawWithExif);
    const hashB = computeSha256(rawWithExif);
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);

    const stripped = await stripExifAndNormalize(rawWithExif);
    expect(stripped.exifStripped).toBe(true);

    const outMeta = await sharp(stripped.buffer).metadata();
    expect(outMeta.format).toBe("webp");
    expect(outMeta.exif).toBeUndefined();
    expect(outMeta.xmp).toBeUndefined();
    expect(outMeta.iptc).toBeUndefined();
  });
});

describe("Gate 3 — Safeguarding Face Blur, Minor Quarantine & Receipt PII Redaction", () => {
  it("blurs adult face boxes and paints solid dark redaction bars over receipt PII", async () => {
    const rawSupply = await makeSyntheticJpegWithExif();
    const strippedSupply = await stripExifAndNormalize(rawSupply);
    const strippedReceipt = await stripExifAndNormalize(rawSupply);

    const result = await enforceSafeguardingPolicy({
      supplyWebp: strippedSupply.buffer,
      receiptWebp: strippedReceipt.buffer,
      facesDetected: true,
      minorsSuspected: false,
      faceBoxes: [{ x: 0.3, y: 0.3, w: 0.4, h: 0.4 }],
      piiBoxesOnReceipt: [{ x: 0.1, y: 0.8, w: 0.6, h: 0.12, label: "phone" }],
    });

    expect(result.safeguardingStatus).toBe("REDACTED_FACES");
    expect(result.sanitizedSupplyBuffer).not.toBeNull();
    // Redacted supply image bytes must differ from unredacted WebP
    expect(
      Buffer.compare(strippedSupply.buffer, result.sanitizedSupplyBuffer!)
    ).not.toBe(0);

    // Check that receipt PII region around (x=120, y=255) is dark charcoal (#141816 -> ~20,24,22)
    const { data: receiptPixels, info } = await sharp(
      result.sanitizedReceiptBuffer
    )
      .raw()
      .toBuffer({ resolveWithObject: true });
    const sampleIdx = (255 * info.width + 120) * info.channels;
    expect(receiptPixels[sampleIdx]).toBeLessThan(35);
    expect(receiptPixels[sampleIdx + 1]).toBeLessThan(40);
    expect(receiptPixels[sampleIdx + 2]).toBeLessThan(35);
  });

  it("quarantines suspected minor photos and NEVER uploads supply photo to public/sanitized/", async () => {
    const img = await makeSyntheticJpegWithExif();
    const { deps, getUploaded, getPersisted } = makeMockDeps({
      supplyBuffer: img,
      receiptBuffer: img,
      visionResult: {
        ok: true,
        data: makeValidVisionAudit({
          faces_detected: true,
          minors_suspected: true,
          face_boxes: [{ x: 0.25, y: 0.2, w: 0.3, h: 0.3 }],
        }),
      },
    });

    const summary = await runVerificationPipeline(
      {
        deliveryId: "55555555-5555-4555-8555-555555555501",
        needRequestId: "22222222-2222-4222-8222-222222222201",
        organizationId: "11111111-1111-4111-8111-111111111101",
        orgRegionPublic: "Douala, Littoral",
        expectedItems: [{ item: "rice_50kg", qty: 4 }],
        submittedBy: "staff-user-1",
        rawSupplyS3Key: "private/raw/sub1/supply.jpg",
        rawReceiptS3Key: "private/raw/sub1/receipt.jpg",
        isDemo: false,
      },
      deps
    );

    expect(summary.safeguardingStatus).toBe("QUARANTINED_MINORS");
    expect(summary.sanitizedSupplyS3Key).toBeNull();
    expect(summary.sanitizedReceiptS3Key).toMatch(/^public\/sanitized\/.*receipt\.webp$/);
    expect(summary.auditStatus).toBe("NEEDS_REVIEW");
    expect(summary.certificateHash).toBeNull();

    const uploadedKeys = Object.keys(getUploaded());
    expect(uploadedKeys.some((k) => k.includes("supply"))).toBe(false);
    expect(uploadedKeys.some((k) => k.includes("receipt"))).toBe(true);
    expect(getPersisted()?.sanitized_supply_s3_key).toBeNull();
  });
});

describe("Gate 2 — Visual Reuse & Exact Hash Duplicate Flagging", () => {
  it("flags submission when pgvector cosine similarity >= 0.90", async () => {
    const img = await makeSyntheticJpegWithExif();
    const { deps, getPersisted } = makeMockDeps({
      supplyBuffer: img,
      receiptBuffer: img,
      similarScore: 0.942,
    });

    const summary = await runVerificationPipeline(
      {
        deliveryId: "55555555-5555-4555-8555-555555555502",
        needRequestId: "22222222-2222-4222-8222-222222222201",
        organizationId: "11111111-1111-4111-8111-111111111101",
        orgRegionPublic: "Douala, Littoral",
        expectedItems: [],
        submittedBy: "staff-user-1",
        rawSupplyS3Key: "private/raw/sub2/supply.jpg",
        rawReceiptS3Key: "private/raw/sub2/receipt.jpg",
        isDemo: false,
      },
      deps
    );

    expect(summary.auditStatus).toBe("FLAGGED");
    expect(summary.duplicateMaxSimilarity).toBeGreaterThanOrEqual(0.94);
    expect(summary.certificateHash).toBeNull();
    expect(summary.aiReasoningEn).toContain("DUPLICATE ALERT");
    expect(getPersisted()?.audit_status).toBe("FLAGGED");
  });

  it("flags submission immediately on exact SHA-256 hash collision", async () => {
    const img = await makeSyntheticJpegWithExif();
    const { deps } = makeMockDeps({
      supplyBuffer: img,
      receiptBuffer: img,
      exactCollision: true,
    });

    const summary = await runVerificationPipeline(
      {
        deliveryId: "55555555-5555-4555-8555-555555555503",
        needRequestId: "22222222-2222-4222-8222-222222222201",
        organizationId: "11111111-1111-4111-8111-111111111101",
        orgRegionPublic: "Douala, Littoral",
        expectedItems: [],
        submittedBy: "staff-user-1",
        rawSupplyS3Key: "private/raw/sub3/supply.jpg",
        rawReceiptS3Key: "private/raw/sub3/receipt.jpg",
        isDemo: false,
      },
      deps
    );

    expect(summary.hasExactHashCollision).toBe(true);
    expect(summary.duplicateMaxSimilarity).toBe(1);
    expect(summary.auditStatus).toBe("FLAGGED");
  });
});

describe("Gate 3/4/5 — Zod Fallback, Price Variance & Clean Verification", () => {
  it("parses fenced Bedrock JSON cleanly and rejects malformed or schema-invalid JSON via Zod", () => {
    const valid = parseBedrockAuditJson(
      "```json\n" + JSON.stringify(makeValidVisionAudit()) + "\n```"
    );
    expect(valid.ok).toBe(true);

    const malformed = parseBedrockAuditJson("Sorry, I cannot process this image.");
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.errorCode).toBe("MALFORMED_JSON_NO_OBJECT");

    const invalidSchema = parseBedrockAuditJson(
      JSON.stringify({ faces_detected: "yes", visual_match_score: 5.0 })
    );
    expect(invalidSchema.ok).toBe(false);
    if (!invalidSchema.ok) expect(invalidSchema.errorCode).toBe("ZOD_VALIDATION_FAILED");
  });

  it("routes safely to NEEDS_REVIEW without publishing unscreened photos when Bedrock Zod validation fails", async () => {
    const img = await makeSyntheticJpegWithExif();
    const { deps, getUploaded } = makeMockDeps({
      supplyBuffer: img,
      receiptBuffer: img,
      visionResult: {
        ok: false,
        errorCode: "ZOD_VALIDATION_FAILED",
        errorMessage: "visual_match_score: Number must be <= 1",
      },
    });

    const summary = await runVerificationPipeline(
      {
        deliveryId: "55555555-5555-4555-8555-555555555504",
        needRequestId: "22222222-2222-4222-8222-222222222201",
        organizationId: "11111111-1111-4111-8111-111111111101",
        orgRegionPublic: "Douala, Littoral",
        expectedItems: [],
        submittedBy: "staff-user-1",
        rawSupplyS3Key: "private/raw/sub4/supply.jpg",
        rawReceiptS3Key: "private/raw/sub4/receipt.jpg",
        isDemo: false,
      },
      deps
    );

    expect(summary.auditStatus).toBe("NEEDS_REVIEW");
    expect(summary.safeguardingStatus).toBe("PENDING");
    expect(summary.sanitizedSupplyS3Key).toBeNull();
    expect(summary.sanitizedReceiptS3Key).toBeNull();
    expect(Object.keys(getUploaded())).toHaveLength(0);
  });

  it("flags >25% market price inflation and <50% underpricing in Gate 4", () => {
    const flags = evaluatePriceBenchmarks(
      [
        {
          raw_text: "Rice 50kg",
          matched_commodity_key: "rice_50kg",
          quantity: 2,
          unit_price_xaf: 40000, // > 28500 * 1.25 (35625)
          total_xaf: 80000,
        },
        {
          raw_text: "Cooking Oil 5L",
          matched_commodity_key: "cooking_oil_5l",
          quantity: 1,
          unit_price_xaf: 2000, // < 6000 * 0.50 (3000)
          total_xaf: 2000,
        },
      ],
      DOUALA_BENCHMARKS,
      "Douala, Littoral"
    );

    expect(flags).toHaveLength(2);
    expect(flags[0].reason).toBe("ABOVE_MARKET_25PCT");
    expect(flags[1].reason).toBe("BELOW_MARKET_50PCT");
  });

  it("verifies a clean delivery end-to-end and generates an immutable SHA-256 certificate_hash", async () => {
    const img = await makeSyntheticJpegWithExif();
    const { deps, getUploaded, getUpdatedNeedStatus } = makeMockDeps({
      supplyBuffer: img,
      receiptBuffer: img,
    });

    const summary = await runVerificationPipeline(
      {
        deliveryId: "55555555-5555-4555-8555-555555555505",
        needRequestId: "22222222-2222-4222-8222-222222222201",
        organizationId: "11111111-1111-4111-8111-111111111101",
        orgRegionPublic: "Douala, Littoral",
        expectedItems: [{ item: "rice_50kg", qty: 4 }],
        submittedBy: "staff-user-1",
        rawSupplyS3Key: "private/raw/sub5/supply.jpg",
        rawReceiptS3Key: "private/raw/sub5/receipt.jpg",
        isDemo: false,
      },
      deps
    );

    expect(summary.auditStatus).toBe("VERIFIED");
    expect(summary.safeguardingStatus).toBe("CLEAN");
    expect(summary.exifStripped).toBe(true);
    expect(summary.certificateHash).toMatch(/^[a-f0-9]{64}$/);
    expect(summary.sanitizedSupplyS3Key).toMatch(/^public\/sanitized\/.*supply\.webp$/);
    expect(summary.sanitizedReceiptS3Key).toMatch(/^public\/sanitized\/.*receipt\.webp$/);
    expect(Object.keys(getUploaded())).toHaveLength(2);
    expect(getUpdatedNeedStatus()).toBe("VERIFIED");
  });

  it("enforces strict S3 prefix isolation between private/raw/ and public/sanitized/", () => {
    expect(() => assertPrivateRawKey("private/raw/abc/supply.jpg")).not.toThrow();
    expect(() => assertPrivateRawKey("public/sanitized/abc/supply.webp")).toThrow();
    expect(() => assertPrivateRawKey("private/raw/../secret.jpg")).toThrow();

    expect(() =>
      assertPublicSanitizedKey("public/sanitized/abc/supply.webp")
    ).not.toThrow();
    expect(() =>
      assertPublicSanitizedKey("private/raw/abc/supply.jpg")
    ).toThrow();
  });
});
