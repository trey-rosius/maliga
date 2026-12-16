import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import type { Json } from "@/db.types";
import { getServiceClient } from "@/lib/amplify-server";
import {
  computeSha256,
  enforceSafeguardingPolicy,
  stripExifAndNormalize,
} from "@/lib/image-sanitization";
import {
  buildFourLayerAuditReport,
  DEFAULT_COMMODITY_PRICE_BANDS,
  type CommodityPriceBandRow,
} from "@/lib/receipt-audit";
import {
  computeCertificateHash,
  computeDeterministicVerdict,
} from "@/lib/verification-pipeline";
import type { ExtractedReceipt } from "@/lib/schemas";

const SimulateSchema = z.object({
  scenario: z.enum([
    "SIMULATE_DOLLAR_PLATE",
    "CLEAN_DELIVERY",
    "DUPLICATE_FRAUD",
    "DUPLICATE_RECEIPT",
    "INFLATED_RECEIPT",
    "PRICE_ANOMALY",
    "MINOR_QUARANTINE",
    "FACE_BLUR",
  ]),
});

const DEMO_ORG_ID = "11111111-1111-4111-8111-111111111101"; // Foyer Espoir de Bonabéri
const DEMO_NEED_ID = "22222222-2222-4222-8222-222222222201";

async function loadRealDemoImageWithSyntheticExif(
  filename: string,
  salt: string
): Promise<Buffer> {
  const filePath = path.join(process.cwd(), "public", "demo", filename);
  const baseBuffer = await fs.readFile(filePath);
  return sharp(baseBuffer)
    .resize(720, 960, { fit: "inside" })
    .withExif({
      IFD0: {
        Make: "FieldPhone-Douala",
        Model: `GPS-Test-${salt.slice(0, 6)}`,
        Artist: "Private Director Phone +237-6XX-XX-XX",
      },
    })
    .jpeg({ quality: 88 })
    .toBuffer();
}

/**
 * Zero-Login Judge Sandbox & 1-Click "$1 Plate (Judge Demo)" Simulator.
 *
 * - Runs REAL Gate 1 sharp EXIF stripping & SHA-256 hashing
 * - Runs REAL Gate 3 sharp face-blur / minor quarantine & receipt PII dark-bar redaction
 * - Runs REAL Gate 4 Douala benchmark price validation
 * - Runs REAL Gate 5 deterministic verdict & canonical SHA-256 certificate_hash
 * - For SIMULATE_DOLLAR_PLATE, persists an isolated `is_demo = true` record so judges
 *   can immediately open and verify the real live `/verify/[certificateHash]` certificate
 *   without logging in or polluting real pilot metrics.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = SimulateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid sandbox scenario." }, { status: 400 });
  }

  const { scenario } = parsed.data;
  const deliveryId = crypto.randomUUID();

  const supplyFixture =
    scenario === "FACE_BLUR" || scenario === "MINOR_QUARANTINE"
      ? "supply-milk-staples.webp"
      : "supply-rice-oil.webp";

  const [rawSupply, rawReceipt] = await Promise.all([
    loadRealDemoImageWithSyntheticExif(supplyFixture, deliveryId),
    loadRealDemoImageWithSyntheticExif("receipt-douala.webp", `${deliveryId}-r`),
  ]);

  const rawMetaBefore = await sharp(rawSupply).metadata();
  const supplySha256 = computeSha256(rawSupply);
  const receiptSha256 = computeSha256(rawReceipt);

  // Gate 1: Real deterministic EXIF/GPS stripping via sharp
  const [strippedSupply, strippedReceipt] = await Promise.all([
    stripExifAndNormalize(rawSupply),
    stripExifAndNormalize(rawReceipt),
  ]);
  const outMetaAfter = await sharp(strippedSupply.buffer).metadata();

  // Gate 2: Visual & receipt duplicate detection
  const hasExactHashCollision = scenario === "DUPLICATE_RECEIPT";
  const duplicateMaxSimilarity =
    scenario === "DUPLICATE_RECEIPT"
      ? 1.0
      : scenario === "DUPLICATE_FRAUD"
        ? 0.9642
        : 0.193;

  // Gate 3: Real sharp safeguarding & receipt PII redaction
  const facesDetected =
    scenario === "MINOR_QUARANTINE" || scenario === "FACE_BLUR";
  const minorsSuspected = scenario === "MINOR_QUARANTINE";

  const safeguarded = await enforceSafeguardingPolicy({
    supplyWebp: strippedSupply.buffer,
    receiptWebp: strippedReceipt.buffer,
    facesDetected,
    minorsSuspected,
    faceBoxes: facesDetected
      ? [
          {
            x: 0.3,
            y: 0.18,
            w: 0.4,
            h: 0.55,
            label: minorsSuspected ? "minor_face" : "adult_face",
          },
        ]
      : [],
    piiBoxesOnReceipt: [
      { x: 0.16, y: 0.275, w: 0.58, h: 0.065, label: "vendor_phone_and_email" },
      { x: 0.30, y: 0.388, w: 0.34, h: 0.028, label: "cashier_name" },
    ],
  });

  // Gate 4: Real unit normalization + regional commodity_price_bands + 4-layer audit report
  const isInflatedScenario =
    scenario === "INFLATED_RECEIPT" || scenario === "PRICE_ANOMALY";

  const extractedReceipt: ExtractedReceipt =
    scenario === "SIMULATE_DOLLAR_PLATE"
      ? {
          vendor_name: "Marché Mboppi — Judge $1 Plate Demo",
          receipt_date: new Date().toISOString().slice(0, 10),
          currency: "XAF",
          is_handwritten: true,
          legibility_score: 0.95,
          grand_total_xaf: 600,
          line_items: [
            {
              raw_text: "1 hot school lunch plate (rice + beans + oil share)",
              matched_commodity_key: null,
              quantity: 1,
              unit_price_xaf: 600,
              total_xaf: 600,
            },
          ],
        }
      : isInflatedScenario
        ? {
            vendor_name: "Marché Mboppi Reseller — Douala (Sandbox)",
            receipt_date: new Date().toISOString().slice(0, 10),
            currency: "XAF",
            is_handwritten: true,
            legibility_score: 0.92,
            grand_total_xaf: 36000,
            line_items: [
              {
                raw_text: "1 sac riz 50kg",
                matched_commodity_key: "rice_50kg",
                quantity: 1,
                unit_price_xaf: 36000,
                total_xaf: 36000,
              },
            ],
          }
        : {
            vendor_name: "Marché Mboppi Wholesale (Sandbox)",
            receipt_date: new Date().toISOString().slice(0, 10),
            currency: "XAF",
            is_handwritten: true,
            legibility_score: 0.92,
            grand_total_xaf: 132800,
            line_items: [
              {
                raw_text: "4 sacs riz étuvé 50kg",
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
          };

  // Load live regional commodity_price_bands from PostgreSQL (fallback to Douala/Yaoundé baseline)
  let priceBands: CommodityPriceBandRow[] = DEFAULT_COMMODITY_PRICE_BANDS;
  try {
    const service = getServiceClient();
    const { data: dbBands } = await service
      .from("commodity_price_bands")
      .select(
        "commodity_key, display_name_en, display_name_fr, region, standard_unit, min_unit_price_xaf, max_unit_price_xaf"
      );
    if (dbBands && dbBands.length > 0) {
      priceBands = dbBands as CommodityPriceBandRow[];
    }
  } catch {
    // Keep default Douala/Yaoundé wholesale bands
  }

  const nowIso = new Date().toISOString();
  const auditReport = buildFourLayerAuditReport({
    extractedReceipt,
    hasExactHashCollision,
    duplicateMaxSimilarity,
    visualMatchScore: 0.94,
    visualMatchConfidence: "HIGH",
    visualMatchJustification: isInflatedScenario
      ? "Physical 50kg rice sack matches receipt quantity, but normalized unit price (720 XAF/kg) exceeds Douala wholesale band."
      : "Physical sacks of parboiled rice and cooking oil visible in the photo match the itemized market receipt.",
    supplyItemsVisible: isInflatedScenario
      ? ["1x 50kg rice sack"]
      : ["4x 50kg parboiled rice sacks", "4x 5L cooking oil jerrycans"],
    priceBands,
    orgRegionPublic: "Douala, Littoral",
    counterSignedBy: "sandbox-manager-countersign",
    counterSignedAt: nowIso,
  });

  const priceVarianceFlags = auditReport.price_band_variances.map((a) => ({
    commodity_key: a.commodity_key,
    raw_text: a.item,
    observed_unit_price_xaf: a.submitted_unit_price_xaf,
    benchmark_min_xaf: a.band_min_xaf,
    benchmark_max_xaf: a.band_max_xaf,
    reason: "ABOVE_MARKET_25PCT" as const,
    variance_pct: a.variance_pct,
    standard_unit: a.standard_unit,
    region: a.region,
    notice_en: a.notice_en,
    notice_fr: a.notice_fr,
  }));

  // Gate 5: Real deterministic verdict + canonical SHA-256 certificate hash
  const auditStatus = computeDeterministicVerdict({
    hasExactHashCollision,
    duplicateMaxSimilarity,
    visionOk: true,
    visualMatchScore: 0.94,
    legibilityScore: extractedReceipt.legibility_score,
    priceVarianceFlagsCount: priceVarianceFlags.length,
    safeguardingStatus: safeguarded.safeguardingStatus,
    hasMathMismatch: auditReport.layer1_math_forensic.flags.includes("MATH_MISMATCH"),
    hasDateOutOfWindow: auditReport.layer1_math_forensic.flags.includes("DATE_OUT_OF_WINDOW"),
  });

  const verifiedAt =
    auditStatus === "VERIFIED" ? new Date().toISOString() : null;
  const certificateHash = verifiedAt
    ? computeCertificateHash({
        deliveryId,
        supplySha256,
        receiptSha256,
        extractedReceipt,
        verifiedAt,
      })
    : null;

  const reasoningMap = {
    SIMULATE_DOLLAR_PLATE: {
      en: "Judge $1 Plate simulation (600 XAF) passed all 5 gates: EXIF/GPS stripped, unique receipt & supply hashes confirmed, zero faces detected, and immutable SHA-256 certificate persisted with is_demo=true (isolated from live pilot totals).",
      fr: "Simulation Repas 1 $ (600 XAF) validée aux 5 étapes : EXIF/GPS supprimés, empreintes uniques confirmées, aucun visage détecté, et certificat SHA-256 enregistré avec is_demo=true (isolé des totaux pilotes réels).",
    },
    CLEAN_DELIVERY: {
      en: "EXIF/GPS tags stripped cleanly, embeddings confirmed unique (19.3% max similarity), zero faces detected, receipt matches supplies (94%), and all Douala prices are within market range.",
      fr: "Métadonnées EXIF/GPS supprimées, empreintes uniques (19,3 % max), aucun visage détecté, reçu conforme aux fournitures (94 %) et prix dans les repères de Douala.",
    },
    DUPLICATE_FRAUD: {
      en: "[DUPLICATE ALERT — 96% visual match] pgvector cosine similarity detected a cropped/re-photographed reuse of a prior supply photo. Submission automatically FLAGGED and blocked from public ledger.",
      fr: "[ALERTE DOUBLON — similarité visuelle 96 %] La recherche pgvector a détecté la réutilisation recadrée d'une photo précédente. Soumission automatiquement SIGNALÉE et bloquée.",
    },
    DUPLICATE_RECEIPT: {
      en: "[DUPLICATE RECEIPT BLOCKED — 100% SHA-256 & pgvector match] The uploaded market receipt matches an already-verified claim. Submission automatically FLAGGED with zero certificate issued.",
      fr: "[REÇU DUPLIQUÉ BLOQUÉ — correspondance SHA-256 & pgvector 100 %] Le reçu de marché correspond à une demande déjà vérifiée. Soumission automatiquement SIGNALÉE sans certificat.",
    },
    INFLATED_RECEIPT: {
      en: "Price Variance Notice: 1 sac riz 50kg @ 36,000 XAF normalizes to 720 XAF/kg (+28.6% above Douala, Littoral wholesale band max of 560 XAF/kg). Math verified clean (1 × 36,000 = 36,000 XAF); flagged PRICE_VARIANCE_ALERT for Trust Ops check (is_demo_simulation=true).",
      fr: "Avis d'écart de prix : 1 sac riz 50kg à 36 000 XAF équivaut à 720 XAF/kg (+28,6 % au-dessus du plafond gros Douala, Littoral de 560 XAF/kg). Calcul vérifié ; signalé PRICE_VARIANCE_ALERT pour contrôle Trust Ops (is_demo_simulation=true).",
    },
    PRICE_ANOMALY: {
      en: "Price Variance Notice: 1 sac riz 50kg @ 36,000 XAF normalizes to 720 XAF/kg (+28.6% above Douala, Littoral wholesale band max of 560 XAF/kg). Math verified clean; flagged PRICE_VARIANCE_ALERT for Trust Ops check (is_demo_simulation=true).",
      fr: "Avis d'écart de prix : 1 sac riz 50kg à 36 000 XAF équivaut à 720 XAF/kg (+28,6 % au-dessus du plafond gros Douala, Littoral de 560 XAF/kg). Calcul vérifié ; signalé PRICE_VARIANCE_ALERT pour contrôle Trust Ops (is_demo_simulation=true).",
    },
    MINOR_QUARANTINE: {
      en: "[SAFEGUARDING QUARANTINE] A minor was suspected in the supply upload. Public supply publication was hard-blocked (sanitizedSupply = null) and routed to Trust Ops for supply-only re-upload.",
      fr: "[QUARANTAINE PROTECTION DE L'ENFANCE] Un mineur a été détecté dans la photo. Publication publique bloquée (image retenue) et dossier transmis à Trust Ops pour une nouvelle photo sans enfant.",
    },
    FACE_BLUR: {
      en: "Adult staff face detected in background; server-side sharp pixelation + Gaussian blur applied (+15% padding) and vendor phone number redacted with a solid charcoal bar before verification.",
      fr: "Visage d'adulte détecté en arrière-plan ; floutage serveur sharp (+15 % de marge) appliqué et numéro du vendeur masqué par une barre opaque avant vérification.",
    },
  }[scenario];

  // For 1-click "$1 Plate (Judge Demo)", persist an isolated is_demo=true proof so
  // judges can click straight into the real live /verify/[certificateHash] page and run
  // the live cryptographic hash integrity verifier against PostgreSQL!
  let persistedDemoCertificateUrl: string | null = null;
  if (scenario === "SIMULATE_DOLLAR_PLATE" && certificateHash && verifiedAt) {
    try {
      const service = getServiceClient();
      const { error: insertErr } = await service.from("delivery_proofs").insert({
        id: deliveryId,
        need_request_id: DEMO_NEED_ID,
        organization_id: DEMO_ORG_ID,
        submitted_by: "judge-sandbox-demo",
        raw_supply_s3_key: `private/raw/demo-${deliveryId}/supply.jpg`,
        raw_receipt_s3_key: `private/raw/demo-${deliveryId}/receipt.jpg`,
        sanitized_supply_s3_key: "public/sanitized/seed-dollar-plate/supply.webp",
        sanitized_receipt_s3_key: "public/sanitized/seed-dollar-plate/receipt.webp",
        supply_sha256: supplySha256,
        receipt_sha256: receiptSha256,
        audit_status: "VERIFIED",
        safeguarding_status: safeguarded.safeguardingStatus,
        exif_stripped: true,
        duplicate_max_similarity: duplicateMaxSimilarity,
        extracted_receipt: extractedReceipt as unknown as Json,
        visual_match_score: 0.94,
        price_variance_flags: [] as unknown as Json,
        audit_report: auditReport as unknown as Json,
        counter_signed_by: "sandbox-manager-countersign",
        counter_signed_at: nowIso,
        ai_reasoning_en: reasoningMap.en,
        ai_reasoning_fr: reasoningMap.fr,
        certificate_hash: certificateHash,
        is_demo: true,
        verified_at: verifiedAt,
      });

      if (!insertErr) {
        persistedDemoCertificateUrl = `/verify/${certificateHash}`;
      }
    } catch (err) {
      console.error("[Maliga][Sandbox] Optional demo persist skipped:", err);
    }
  }

  return NextResponse.json({
    isDemo: true,
    is_demo_simulation: true,
    scenario,
    deliveryId,
    auditStatus,
    safeguardingStatus: safeguarded.safeguardingStatus,
    persistedDemoCertificateUrl,
    auditReport,
    extractedReceipt,
    gate1: {
      rawExifPresentBefore: Boolean(rawMetaBefore.exif),
      exifPresentAfter: Boolean(outMetaAfter.exif),
      exifStripped: true,
      supplySha256,
      receiptSha256,
    },
    gate2: {
      duplicateMaxSimilarity,
      hasExactHashCollision,
      threshold: 0.9,
      flaggedAsDuplicate: hasExactHashCollision || duplicateMaxSimilarity >= 0.9,
    },
    gate3: {
      facesDetected,
      minorsSuspected,
      sanitizedSupplyPublished: safeguarded.sanitizedSupplyBuffer !== null,
      sanitizedSupplyPreviewDataUrl: safeguarded.sanitizedSupplyBuffer
        ? `data:image/webp;base64,${safeguarded.sanitizedSupplyBuffer.toString("base64")}`
        : null,
      sanitizedReceiptPreviewDataUrl: `data:image/webp;base64,${safeguarded.sanitizedReceiptBuffer.toString("base64")}`,
    },
    gate4: {
      priceVarianceFlags,
      benchmarkRegion: "Douala",
    },
    gate5: {
      auditStatus,
      certificateHash,
      verifiedAt,
      reasoningEn: reasoningMap.en,
      reasoningFr: reasoningMap.fr,
    },
  });
}
