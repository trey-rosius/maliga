import type {
  ExtractedReceipt,
  PriceVarianceFlag,
  ReceiptLineItem,
} from "@/lib/schemas";

export interface CommodityPriceBandRow {
  commodity_key: string;
  display_name_en: string;
  display_name_fr: string;
  region: string;
  standard_unit: "kg" | "L" | "bar" | "unit" | string;
  min_unit_price_xaf: number;
  max_unit_price_xaf: number;
}

export interface NormalizedUnitItem {
  raw_label: string;
  commodity_key: string | null;
  normalized_qty: number | null;
  standard_unit: "kg" | "L" | "bar" | "unit" | null;
  normalized_unit_price_xaf: number | null;
  total_xaf: number;
}

export interface PriceBandVarianceAlert {
  flag: "PRICE_VARIANCE_ALERT";
  item: string;
  commodity_key: string;
  standard_unit: string;
  normalized_qty: number;
  submitted_unit_price_xaf: number;
  band_min_xaf: number;
  band_max_xaf: number;
  variance_pct: number;
  region: string;
  notice_en: string;
  notice_fr: string;
}

export interface MathLineCheck {
  raw_label: string;
  quantity: number;
  unit_price_xaf: number;
  expected_line_total_xaf: number;
  reported_line_total_xaf: number;
  discrepancy_xaf: number;
  passed: boolean;
}

export interface Layer1MathForensic {
  passed: boolean;
  line_checks: MathLineCheck[];
  computed_grand_total_xaf: number;
  reported_grand_total_xaf: number;
  grand_total_discrepancy_xaf: number;
  receipt_date: string | null;
  date_in_window: boolean;
  flags: Array<"MATH_MISMATCH" | "DATE_OUT_OF_WINDOW">;
}

export interface Layer2Deduplication {
  passed: boolean;
  has_exact_hash_collision: boolean;
  max_visual_similarity: number;
  threshold: number;
  flags: Array<"DUPLICATE_HASH" | "DUPLICATE_VISUAL">;
}

export type VisualMatchConfidence = "HIGH" | "MEDIUM" | "LOW_MISMATCH";

export interface Layer3CrossModal {
  passed: boolean;
  visual_match_score: number | null;
  visual_match_confidence: VisualMatchConfidence;
  justification: string;
  supply_items_visible: string[];
}

export interface Layer4TwoPartyCounterSign {
  supplier_receipt_present: boolean;
  manager_counter_signed: boolean;
  counter_signed_by: string | null;
  counter_signed_at: string | null;
  status: "COMPLETE" | "AWAITING_MANAGER_COUNTERSIGN";
}

export type AuditReportFlag =
  | "MATH_MISMATCH"
  | "DATE_OUT_OF_WINDOW"
  | "DUPLICATE_HASH"
  | "DUPLICATE_VISUAL"
  | "PRICE_VARIANCE_ALERT"
  | "LOW_VISUAL_MATCH"
  | "AWAITING_MANAGER_COUNTERSIGN";

export interface AuditReport {
  version: "4-layer-v1";
  overall_confidence_score: number;
  flags: AuditReportFlag[];
  layer1_math_forensic: Layer1MathForensic;
  layer2_deduplication: Layer2Deduplication;
  layer3_cross_modal: Layer3CrossModal;
  layer4_two_party_counter_sign: Layer4TwoPartyCounterSign;
  normalized_items: NormalizedUnitItem[];
  price_band_variances: PriceBandVarianceAlert[];
  benchmark_region: string;
}

export const MATH_TOLERANCE_XAF = 50;
export const RECEIPT_MAX_AGE_DAYS = 14;
export const RECEIPT_MAX_FUTURE_DAYS = 1;
export const PRICE_BAND_ALERT_MULTIPLIER = 1.25;

export const DEFAULT_COMMODITY_PRICE_BANDS: CommodityPriceBandRow[] = [
  // Douala, Littoral wholesale baseline
  {
    commodity_key: "rice",
    display_name_en: "Parboiled / White Rice",
    display_name_fr: "Riz étuvé / blanc",
    region: "Douala, Littoral",
    standard_unit: "kg",
    min_unit_price_xaf: 400,
    max_unit_price_xaf: 560,
  },
  {
    commodity_key: "cooking_oil",
    display_name_en: "Refined Cooking Oil",
    display_name_fr: "Huile végétale",
    region: "Douala, Littoral",
    standard_unit: "L",
    min_unit_price_xaf: 1200,
    max_unit_price_xaf: 1550,
  },
  {
    commodity_key: "beans",
    display_name_en: "Dry Beans",
    display_name_fr: "Haricots secs",
    region: "Douala, Littoral",
    standard_unit: "kg",
    min_unit_price_xaf: 650,
    max_unit_price_xaf: 950,
  },
  {
    commodity_key: "sugar",
    display_name_en: "Granulated Sugar",
    display_name_fr: "Sucre granulé",
    region: "Douala, Littoral",
    standard_unit: "kg",
    min_unit_price_xaf: 750,
    max_unit_price_xaf: 1000,
  },
  {
    commodity_key: "laundry_soap",
    display_name_en: "Laundry Soap Bar",
    display_name_fr: "Savon de ménage",
    region: "Douala, Littoral",
    standard_unit: "bar",
    min_unit_price_xaf: 300,
    max_unit_price_xaf: 500,
  },
  // Yaoundé, Centre (~5% transport buffer)
  {
    commodity_key: "rice",
    display_name_en: "Parboiled / White Rice",
    display_name_fr: "Riz étuvé / blanc",
    region: "Yaoundé, Centre",
    standard_unit: "kg",
    min_unit_price_xaf: 420,
    max_unit_price_xaf: 588,
  },
  {
    commodity_key: "cooking_oil",
    display_name_en: "Refined Cooking Oil",
    display_name_fr: "Huile végétale",
    region: "Yaoundé, Centre",
    standard_unit: "L",
    min_unit_price_xaf: 1260,
    max_unit_price_xaf: 1628,
  },
  {
    commodity_key: "beans",
    display_name_en: "Dry Beans",
    display_name_fr: "Haricots secs",
    region: "Yaoundé, Centre",
    standard_unit: "kg",
    min_unit_price_xaf: 683,
    max_unit_price_xaf: 998,
  },
  {
    commodity_key: "sugar",
    display_name_en: "Granulated Sugar",
    display_name_fr: "Sucre granulé",
    region: "Yaoundé, Centre",
    standard_unit: "kg",
    min_unit_price_xaf: 788,
    max_unit_price_xaf: 1050,
  },
  {
    commodity_key: "laundry_soap",
    display_name_en: "Laundry Soap Bar",
    display_name_fr: "Savon de ménage",
    region: "Yaoundé, Centre",
    standard_unit: "bar",
    min_unit_price_xaf: 315,
    max_unit_price_xaf: 525,
  },
];

function stripAccents(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Layer 1: Deterministic Math & Receipt Date Forensic Check.
 */
export function runMathAndForensicCheck(
  receipt: ExtractedReceipt | null,
  referenceDate: Date = new Date()
): Layer1MathForensic {
  if (!receipt) {
    return {
      passed: false,
      line_checks: [],
      computed_grand_total_xaf: 0,
      reported_grand_total_xaf: 0,
      grand_total_discrepancy_xaf: 0,
      receipt_date: null,
      date_in_window: true,
      flags: [],
    };
  }

  const lineChecks: MathLineCheck[] = receipt.line_items.map((item) => {
    const expected = Math.round(item.quantity * item.unit_price_xaf);
    const reported = Math.round(item.total_xaf);
    const discrepancy = Math.abs(expected - reported);
    return {
      raw_label: item.raw_text,
      quantity: item.quantity,
      unit_price_xaf: item.unit_price_xaf,
      expected_line_total_xaf: expected,
      reported_line_total_xaf: reported,
      discrepancy_xaf: discrepancy,
      passed: discrepancy <= MATH_TOLERANCE_XAF,
    };
  });

  const computedGrandTotal = Math.round(
    receipt.line_items.reduce((sum, item) => sum + item.total_xaf, 0)
  );
  const reportedGrandTotal = Math.round(receipt.grand_total_xaf);
  const grandTotalDiscrepancy =
    receipt.line_items.length > 0
      ? Math.abs(computedGrandTotal - reportedGrandTotal)
      : 0;

  const hasMathMismatch =
    lineChecks.some((c) => !c.passed) ||
    (receipt.line_items.length > 0 &&
      grandTotalDiscrepancy > MATH_TOLERANCE_XAF);

  let dateInWindow = true;
  const rawDate = receipt.receipt_date?.trim() || null;
  if (rawDate) {
    const parsedTs = Date.parse(rawDate);
    if (!Number.isNaN(parsedTs)) {
      const diffMs = referenceDate.getTime() - parsedTs;
      const diffDays = diffMs / (1000 * 60 * 60 * 24);
      if (
        diffDays > RECEIPT_MAX_AGE_DAYS ||
        diffDays < -RECEIPT_MAX_FUTURE_DAYS
      ) {
        dateInWindow = false;
      }
    }
  }

  const flags: Array<"MATH_MISMATCH" | "DATE_OUT_OF_WINDOW"> = [];
  if (hasMathMismatch) flags.push("MATH_MISMATCH");
  if (!dateInWindow) flags.push("DATE_OUT_OF_WINDOW");

  return {
    passed: flags.length === 0,
    line_checks: lineChecks,
    computed_grand_total_xaf: computedGrandTotal,
    reported_grand_total_xaf: reportedGrandTotal,
    grand_total_discrepancy_xaf: grandTotalDiscrepancy,
    receipt_date: rawDate,
    date_in_window: dateInWindow,
    flags,
  };
}

/**
 * Normalizes messy local receipt descriptions (e.g. "1 sac riz 50kg",
 * "demi-sac riz", "bidon huile 20L", "carton savon") into standard units
 * (kg / L / bar) and computes `normalized_unit_price_xaf`.
 */
export function normalizeReceiptItem(item: ReceiptLineItem): NormalizedUnitItem {
  // 1. Honor explicit Bedrock-normalized unit fields if valid
  if (
    item.commodity_key &&
    item.normalized_qty &&
    item.normalized_qty > 0 &&
    item.standard_unit
  ) {
    const unitPrice =
      item.normalized_unit_price_xaf && item.normalized_unit_price_xaf > 0
        ? Math.round(item.normalized_unit_price_xaf)
        : Math.round(item.total_xaf / item.normalized_qty);
    return {
      raw_label: item.raw_text,
      commodity_key: item.commodity_key.toLowerCase(),
      normalized_qty: Number(item.normalized_qty.toFixed(2)),
      standard_unit: item.standard_unit as "kg" | "L" | "bar" | "unit",
      normalized_unit_price_xaf: unitPrice,
      total_xaf: Math.round(item.total_xaf),
    };
  }

  const text = stripAccents(item.raw_text);
  const legacyKey = (item.matched_commodity_key ?? "").toLowerCase();

  let commodityKey: string | null = null;
  let standardUnit: "kg" | "L" | "bar" | "unit" | null = null;
  let packSize = 1;

  if (
    legacyKey === "rice" ||
    legacyKey.startsWith("rice_") ||
    /\b(riz|rice)\b/.test(text)
  ) {
    commodityKey = "rice";
    standardUnit = "kg";
    const kgMatch = text.match(/(\d+(?:\.\d+)?)\s*kg\b/);
    if (kgMatch) {
      packSize = Number(kgMatch[1]);
    } else if (/demi[\s-]?sac|1\/2\s*sac|half[\s-]?bag/.test(text)) {
      packSize = 25;
    } else if (/\bsac|bag\b/.test(text) || legacyKey === "rice_50kg") {
      packSize = 50;
    }
  } else if (
    legacyKey === "cooking_oil" ||
    legacyKey.startsWith("cooking_oil") ||
    /\b(huile|oil)\b/.test(text)
  ) {
    commodityKey = "cooking_oil";
    standardUnit = "L";
    const lMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:l|litre|litres|liter|liters)\b/);
    if (lMatch) {
      packSize = Number(lMatch[1]);
    } else if (legacyKey === "cooking_oil_5l") {
      packSize = 5;
    } else if (/bidon|jerrycan|jerrican/.test(text)) {
      packSize = 20;
    }
  } else if (
    legacyKey === "beans" ||
    legacyKey.startsWith("beans_") ||
    /\b(haricot|haricots|bean|beans|niebe)\b/.test(text)
  ) {
    commodityKey = "beans";
    standardUnit = "kg";
    const kgMatch = text.match(/(\d+(?:\.\d+)?)\s*kg\b/);
    if (kgMatch) {
      packSize = Number(kgMatch[1]);
    } else if (/demi[\s-]?sac|1\/2\s*sac/.test(text)) {
      packSize = 25;
    } else if (/\bsac|bag\b/.test(text) || legacyKey === "beans_50kg") {
      packSize = 50;
    }
  } else if (
    legacyKey === "sugar" ||
    legacyKey.startsWith("sugar_") ||
    /\b(sucre|sugar)\b/.test(text)
  ) {
    commodityKey = "sugar";
    standardUnit = "kg";
    const kgMatch = text.match(/(\d+(?:\.\d+)?)\s*kg\b/);
    if (kgMatch) {
      packSize = Number(kgMatch[1]);
    } else if (/\bsac|bag\b/.test(text)) {
      packSize = 50;
    } else {
      packSize = 1;
    }
  } else if (
    legacyKey === "laundry_soap" ||
    legacyKey.startsWith("soap_") ||
    /\b(savon|soap)\b/.test(text)
  ) {
    commodityKey = "laundry_soap";
    standardUnit = "bar";
    const barMatch = text.match(/(\d+)\s*(?:bar|bars|morceaux|pains|pieces|pcs)\b/);
    if (barMatch) {
      packSize = Number(barMatch[1]);
    } else if (/carton|box/.test(text) || legacyKey === "soap_carton") {
      packSize = 24;
    } else {
      packSize = 1;
    }
  }

  if (!commodityKey || !standardUnit) {
    return {
      raw_label: item.raw_text,
      commodity_key: null,
      normalized_qty: null,
      standard_unit: null,
      normalized_unit_price_xaf: null,
      total_xaf: Math.round(item.total_xaf),
    };
  }

  const normalizedQty = Number((item.quantity * packSize).toFixed(2));
  const normalizedUnitPrice =
    normalizedQty > 0 ? Math.round(item.total_xaf / normalizedQty) : null;

  return {
    raw_label: item.raw_text,
    commodity_key: commodityKey,
    normalized_qty: normalizedQty,
    standard_unit: standardUnit,
    normalized_unit_price_xaf: normalizedUnitPrice,
    total_xaf: Math.round(item.total_xaf),
  };
}

/**
 * Resolves regional commodity price bands for an organization's region,
 * falling back cleanly to `Douala, Littoral`.
 */
export function resolveRegionalPriceBands(
  bands: CommodityPriceBandRow[],
  orgRegionPublic: string
): { resolvedRegion: string; byKey: Map<string, CommodityPriceBandRow> } {
  const source = bands.length > 0 ? bands : DEFAULT_COMMODITY_PRICE_BANDS;
  const targetNorm = stripAccents(orgRegionPublic || "");

  let resolvedRegion = "Douala, Littoral";
  if (targetNorm.includes("yaounde") || targetNorm.includes("centre")) {
    resolvedRegion = "Yaoundé, Centre";
  } else if (targetNorm.includes("douala") || targetNorm.includes("littoral")) {
    resolvedRegion = "Douala, Littoral";
  }

  const byKey = new Map<string, CommodityPriceBandRow>();
  // First seed with Douala fallback
  for (const band of source) {
    if (stripAccents(band.region).includes("douala")) {
      byKey.set(band.commodity_key, band);
    }
  }
  // Override with exact matched region if present
  for (const band of source) {
    const bandRegionNorm = stripAccents(band.region);
    if (
      bandRegionNorm === stripAccents(resolvedRegion) ||
      (targetNorm.length >= 4 &&
        (targetNorm.includes(bandRegionNorm.split(",")[0].trim()) ||
          bandRegionNorm.includes(targetNorm.split(",")[0].trim())))
    ) {
      byKey.set(band.commodity_key, band);
      resolvedRegion = band.region;
    }
  }

  return { resolvedRegion, byKey };
}

/**
 * Evaluates normalized receipt items against regional `commodity_price_bands`.
 * Flags any item > `max_unit_price_xaf * 1.25` with a non-accusatory `PRICE_VARIANCE_ALERT`.
 */
export function evaluatePriceBands(
  lineItems: ReceiptLineItem[],
  bands: CommodityPriceBandRow[],
  orgRegionPublic: string
): {
  benchmarkRegion: string;
  normalizedItems: NormalizedUnitItem[];
  alerts: PriceBandVarianceAlert[];
  legacyFlags: PriceVarianceFlag[];
} {
  const { resolvedRegion, byKey } = resolveRegionalPriceBands(
    bands,
    orgRegionPublic
  );
  const normalizedItems = lineItems.map(normalizeReceiptItem);
  const alerts: PriceBandVarianceAlert[] = [];
  const legacyFlags: PriceVarianceFlag[] = [];

  for (const norm of normalizedItems) {
    if (
      !norm.commodity_key ||
      !norm.normalized_qty ||
      !norm.normalized_unit_price_xaf ||
      !norm.standard_unit
    ) {
      continue;
    }
    const band = byKey.get(norm.commodity_key);
    if (!band) continue;

    const upperBound = band.max_unit_price_xaf * PRICE_BAND_ALERT_MULTIPLIER;
    if (norm.normalized_unit_price_xaf > upperBound) {
      const variancePct = Number(
        (
          ((norm.normalized_unit_price_xaf - band.max_unit_price_xaf) /
            band.max_unit_price_xaf) *
          100
        ).toFixed(1)
      );

      const noticeEn = `Price Variance Notice: +${variancePct}% above ${band.region} wholesale band (${norm.normalized_unit_price_xaf} vs max ${band.max_unit_price_xaf} XAF/${band.standard_unit}) — flagged for Trust Ops check`;
      const noticeFr = `Avis d'écart de prix : +${variancePct} % au-dessus de la fourchette de gros ${band.region} (${norm.normalized_unit_price_xaf} vs max ${band.max_unit_price_xaf} XAF/${band.standard_unit}) — soumis au contrôle Trust Ops`;

      alerts.push({
        flag: "PRICE_VARIANCE_ALERT",
        item: norm.raw_label,
        commodity_key: norm.commodity_key,
        standard_unit: band.standard_unit,
        normalized_qty: norm.normalized_qty,
        submitted_unit_price_xaf: norm.normalized_unit_price_xaf,
        band_min_xaf: band.min_unit_price_xaf,
        band_max_xaf: band.max_unit_price_xaf,
        variance_pct: variancePct,
        region: band.region,
        notice_en: noticeEn,
        notice_fr: noticeFr,
      });

      legacyFlags.push({
        commodity_key: norm.commodity_key,
        raw_text: norm.raw_label,
        observed_unit_price_xaf: norm.normalized_unit_price_xaf,
        benchmark_min_xaf: band.min_unit_price_xaf,
        benchmark_max_xaf: band.max_unit_price_xaf,
        reason: "ABOVE_MARKET_25PCT",
        variance_pct: variancePct,
        standard_unit: band.standard_unit,
        region: band.region,
        notice_en: noticeEn,
        notice_fr: noticeFr,
      });
    }
  }

  return {
    benchmarkRegion: resolvedRegion,
    normalizedItems,
    alerts,
    legacyFlags,
  };
}

export function deriveVisualMatchConfidence(
  score: number | null,
  explicit?: VisualMatchConfidence | null
): VisualMatchConfidence {
  if (explicit === "HIGH" || explicit === "MEDIUM" || explicit === "LOW_MISMATCH") {
    return explicit;
  }
  if (score === null) return "LOW_MISMATCH";
  if (score >= 0.8) return "HIGH";
  if (score >= 0.55) return "MEDIUM";
  return "LOW_MISMATCH";
}

/**
 * Builds the persisted 4-Layer Triangulated Confidence `audit_report` JSON.
 */
export function buildFourLayerAuditReport(params: {
  extractedReceipt: ExtractedReceipt | null;
  referenceDate?: Date;
  hasExactHashCollision: boolean;
  duplicateMaxSimilarity: number;
  visualMatchScore: number | null;
  visualMatchConfidence?: VisualMatchConfidence | null;
  visualMatchJustification?: string | null;
  supplyItemsVisible?: string[];
  priceBands: CommodityPriceBandRow[];
  orgRegionPublic: string;
  counterSignedBy?: string | null;
  counterSignedAt?: string | null;
}): AuditReport {
  const layer1 = runMathAndForensicCheck(
    params.extractedReceipt,
    params.referenceDate
  );

  const dupFlags: Array<"DUPLICATE_HASH" | "DUPLICATE_VISUAL"> = [];
  if (params.hasExactHashCollision) dupFlags.push("DUPLICATE_HASH");
  if (params.duplicateMaxSimilarity >= 0.9) dupFlags.push("DUPLICATE_VISUAL");
  const layer2: Layer2Deduplication = {
    passed: dupFlags.length === 0,
    has_exact_hash_collision: params.hasExactHashCollision,
    max_visual_similarity: Number(params.duplicateMaxSimilarity.toFixed(4)),
    threshold: 0.9,
    flags: dupFlags,
  };

  const confidence = deriveVisualMatchConfidence(
    params.visualMatchScore,
    params.visualMatchConfidence
  );
  const layer3: Layer3CrossModal = {
    passed: confidence !== "LOW_MISMATCH",
    visual_match_score: params.visualMatchScore,
    visual_match_confidence: confidence,
    justification:
      params.visualMatchJustification?.trim() ||
      (confidence === "HIGH"
        ? "Physical supplies visible in the delivery photo align closely with itemized receipt quantities."
        : confidence === "MEDIUM"
          ? "Supplies partially match receipt items; minor angle or packaging occlusion noted."
          : "Visible goods do not clearly correspond to the uploaded receipt items; routed for Trust Ops review."),
    supply_items_visible: params.supplyItemsVisible ?? [],
  };

  const counterSigned = Boolean(params.counterSignedBy && params.counterSignedAt);
  const layer4: Layer4TwoPartyCounterSign = {
    supplier_receipt_present: Boolean(params.extractedReceipt),
    manager_counter_signed: counterSigned,
    counter_signed_by: params.counterSignedBy ?? null,
    counter_signed_at: params.counterSignedAt ?? null,
    status: counterSigned ? "COMPLETE" : "AWAITING_MANAGER_COUNTERSIGN",
  };

  const bandEval = evaluatePriceBands(
    params.extractedReceipt?.line_items ?? [],
    params.priceBands,
    params.orgRegionPublic
  );

  const flags: AuditReportFlag[] = [...layer1.flags, ...layer2.flags];
  if (bandEval.alerts.length > 0) flags.push("PRICE_VARIANCE_ALERT");
  if (confidence === "LOW_MISMATCH") flags.push("LOW_VISUAL_MATCH");
  if (!counterSigned) flags.push("AWAITING_MANAGER_COUNTERSIGN");

  // Weighted 0–100 triangulated confidence score across all 4 layers + price bands
  let score = 0;
  score += layer1.passed ? 25 : layer1.flags.includes("MATH_MISMATCH") ? 5 : 15;
  score += layer2.passed ? 25 : 0;
  score +=
    confidence === "HIGH" ? 25 : confidence === "MEDIUM" ? 16 : 5;
  score += bandEval.alerts.length === 0 ? 15 : 4;
  score += counterSigned ? 10 : 5;

  return {
    version: "4-layer-v1",
    overall_confidence_score: Math.max(0, Math.min(100, Math.round(score))),
    flags,
    layer1_math_forensic: layer1,
    layer2_deduplication: layer2,
    layer3_cross_modal: layer3,
    layer4_two_party_counter_sign: layer4,
    normalized_items: bandEval.normalizedItems,
    price_band_variances: bandEval.alerts,
    benchmark_region: bandEval.benchmarkRegion,
  };
}
