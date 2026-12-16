import { describe, expect, it } from "vitest";
import {
  buildFourLayerAuditReport,
  DEFAULT_COMMODITY_PRICE_BANDS,
  evaluatePriceBands,
  normalizeReceiptItem,
  runMathAndForensicCheck,
} from "../receipt-audit";
import {
  computeDowngradedTier,
  regionsMatchForVouching,
  shouldAutoPromoteToTrustedVoucher,
  TRUSTED_VOUCHER_MIN_DELIVERIES,
} from "../web-of-trust";

describe("Feature B: AI Receipt Truthfulness & Regional Price-Band Auditing", () => {
  it("normalizes messy local Cameroon receipt labels into standard units", () => {
    const rice = normalizeReceiptItem({
      raw_text: "1 sac riz 50kg",
      quantity: 1,
      unit_price_xaf: 36000,
      total_xaf: 36000,
    });
    expect(rice.commodity_key).toBe("rice");
    expect(rice.normalized_qty).toBe(50);
    expect(rice.standard_unit).toBe("kg");
    expect(rice.normalized_unit_price_xaf).toBe(720);

    const halfBag = normalizeReceiptItem({
      raw_text: "demi-sac riz blanc",
      quantity: 1,
      unit_price_xaf: 13000,
      total_xaf: 13000,
    });
    expect(halfBag.normalized_qty).toBe(25);
    expect(halfBag.normalized_unit_price_xaf).toBe(520);

    const oil = normalizeReceiptItem({
      raw_text: "bidon huile 20L",
      quantity: 2,
      unit_price_xaf: 29000,
      total_xaf: 58000,
    });
    expect(oil.commodity_key).toBe("cooking_oil");
    expect(oil.normalized_qty).toBe(40);
    expect(oil.standard_unit).toBe("L");
    expect(oil.normalized_unit_price_xaf).toBe(1450);

    const soap = normalizeReceiptItem({
      raw_text: "1 carton savon",
      quantity: 1,
      unit_price_xaf: 9600,
      total_xaf: 9600,
    });
    expect(soap.commodity_key).toBe("laundry_soap");
    expect(soap.normalized_qty).toBe(24);
    expect(soap.standard_unit).toBe("bar");
    expect(soap.normalized_unit_price_xaf).toBe(400);
  });

  it("fires non-accusatory PRICE_VARIANCE_ALERT for 1 sac riz 50kg @ 36,000 XAF in Douala (+28.6%)", () => {
    const res = evaluatePriceBands(
      [
        {
          raw_text: "1 sac riz 50kg",
          quantity: 1,
          unit_price_xaf: 36000,
          total_xaf: 36000,
        },
      ],
      DEFAULT_COMMODITY_PRICE_BANDS,
      "Douala, Littoral"
    );

    expect(res.benchmarkRegion).toBe("Douala, Littoral");
    expect(res.alerts).toHaveLength(1);
    expect(res.alerts[0].flag).toBe("PRICE_VARIANCE_ALERT");
    expect(res.alerts[0].submitted_unit_price_xaf).toBe(720);
    expect(res.alerts[0].band_max_xaf).toBe(560);
    expect(res.alerts[0].variance_pct).toBe(28.6);
    expect(res.alerts[0].notice_en).toContain("Price Variance Notice");
  });

  it("applies ~5% Yaoundé transport buffer and falls back to Douala for other regions", () => {
    // 720 XAF/kg <= 588 * 1.25 (735) in Yaoundé, so 720 XAF/kg is inside Yaoundé 25% buffer
    const yaoRes = evaluatePriceBands(
      [
        {
          raw_text: "1 sac riz 50kg",
          quantity: 1,
          unit_price_xaf: 36000,
          total_xaf: 36000,
        },
      ],
      DEFAULT_COMMODITY_PRICE_BANDS,
      "Yaoundé, Centre"
    );
    expect(yaoRes.benchmarkRegion).toBe("Yaoundé, Centre");
    expect(yaoRes.alerts).toHaveLength(0);

    // Unknown city falls back to Douala, Littoral
    const fallbackRes = evaluatePriceBands(
      [
        {
          raw_text: "1 sac riz 50kg",
          quantity: 1,
          unit_price_xaf: 36000,
          total_xaf: 36000,
        },
      ],
      DEFAULT_COMMODITY_PRICE_BANDS,
      "Bafoussam, West"
    );
    expect(fallbackRes.benchmarkRegion).toBe("Douala, Littoral");
    expect(fallbackRes.alerts).toHaveLength(1);
  });

  it("flags MATH_MISMATCH and DATE_OUT_OF_WINDOW while allowing <=50 XAF rounding tolerance", () => {
    const now = new Date("2026-12-16T12:00:00Z");

    // 40 XAF rounding tolerance passes cleanly
    const clean = runMathAndForensicCheck(
      {
        vendor_name: "Marché Mboppi",
        receipt_date: "2026-12-14",
        currency: "XAF",
        is_handwritten: true,
        legibility_score: 0.9,
        grand_total_xaf: 50040,
        line_items: [
          {
            raw_text: "2 sacs riz 50kg",
            quantity: 2,
            unit_price_xaf: 25000,
            total_xaf: 50000,
          },
        ],
      },
      now
    );
    expect(clean.passed).toBe(true);
    expect(clean.flags).toEqual([]);

    // Math mismatch + stale receipt date (>14 days old)
    const bad = runMathAndForensicCheck(
      {
        vendor_name: "Old Vendor",
        receipt_date: "2026-11-01",
        currency: "XAF",
        is_handwritten: true,
        legibility_score: 0.9,
        grand_total_xaf: 90000,
        line_items: [
          {
            raw_text: "2 sacs riz 50kg",
            quantity: 2,
            unit_price_xaf: 25000,
            total_xaf: 60000,
          },
        ],
      },
      now
    );
    expect(bad.passed).toBe(false);
    expect(bad.flags).toContain("MATH_MISMATCH");
    expect(bad.flags).toContain("DATE_OUT_OF_WINDOW");
  });

  it("builds a complete 4-layer triangulated audit_report JSON", () => {
    const report = buildFourLayerAuditReport({
      extractedReceipt: {
        vendor_name: "Marché Mboppi",
        receipt_date: "2026-12-16",
        currency: "XAF",
        is_handwritten: false,
        legibility_score: 0.95,
        grand_total_xaf: 36000,
        line_items: [
          {
            raw_text: "1 sac riz 50kg",
            quantity: 1,
            unit_price_xaf: 36000,
            total_xaf: 36000,
          },
        ],
      },
      referenceDate: new Date("2026-12-16T12:00:00Z"),
      hasExactHashCollision: false,
      duplicateMaxSimilarity: 0.14,
      visualMatchScore: 0.92,
      visualMatchConfidence: "HIGH",
      visualMatchJustification: "One 50kg sack visible matches receipt.",
      supplyItemsVisible: ["1x 50kg rice sack"],
      priceBands: DEFAULT_COMMODITY_PRICE_BANDS,
      orgRegionPublic: "Douala, Littoral",
      counterSignedBy: "mgr-123",
      counterSignedAt: "2026-12-16T12:00:00Z",
    });

    expect(report.version).toBe("4-layer-v1");
    expect(report.layer1_math_forensic.passed).toBe(true);
    expect(report.layer2_deduplication.passed).toBe(true);
    expect(report.layer3_cross_modal.visual_match_confidence).toBe("HIGH");
    expect(report.layer4_two_party_counter_sign.status).toBe("COMPLETE");
    expect(report.flags).toContain("PRICE_VARIANCE_ALERT");
    expect(report.price_band_variances[0].variance_pct).toBe(28.6);
  });
});

describe("Feature D: Peer Vetting / Web of Trust & Reputation Staking", () => {
  it("auto-promotes VERIFIED org to TRUSTED_VOUCHER at >= 5 clean deliveries", () => {
    expect(TRUSTED_VOUCHER_MIN_DELIVERIES).toBe(5);

    expect(
      shouldAutoPromoteToTrustedVoucher({
        currentTier: "VERIFIED",
        vettingStatus: "VERIFIED",
        cleanVerifiedDeliveriesCount: 4,
        hasUnresolvedFraudFlags: false,
      })
    ).toBe(false);

    expect(
      shouldAutoPromoteToTrustedVoucher({
        currentTier: "VERIFIED",
        vettingStatus: "VERIFIED",
        cleanVerifiedDeliveriesCount: 5,
        hasUnresolvedFraudFlags: false,
      })
    ).toBe(true);

    expect(
      shouldAutoPromoteToTrustedVoucher({
        currentTier: "VERIFIED",
        vettingStatus: "VERIFIED",
        cleanVerifiedDeliveriesCount: 8,
        hasUnresolvedFraudFlags: true,
      })
    ).toBe(false);
  });

  it("enforces same city/region for peer vouching", () => {
    expect(regionsMatchForVouching("Douala, Littoral", "Douala, Littoral")).toBe(
      true
    );
    expect(regionsMatchForVouching("Yaoundé, Centre", "Yaounde")).toBe(true);
    expect(regionsMatchForVouching("Douala, Littoral", "Yaoundé, Centre")).toBe(
      false
    );
  });

  it("downgrades voucher tier on confirmed fraud (reputation staking)", () => {
    expect(computeDowngradedTier("TRUSTED_VOUCHER")).toBe("VERIFIED");
    expect(computeDowngradedTier("VERIFIED")).toBe("PILOT");
    expect(computeDowngradedTier("PILOT")).toBe("PILOT");
  });
});
