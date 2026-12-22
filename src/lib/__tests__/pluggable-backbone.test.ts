import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import {
  computeLadderTierFromDeliveries,
  evaluateOverdueStatus,
  normalizeGeoPrecision,
  normalizePolicyPack,
  resolvePrivacySafeCoordinates,
} from "@/lib/policy-packs";
import {
  auditStatusToWebhookEvent,
  generateWorkspaceApiKey,
  isSafeOutboundUrl,
  signWebhookPayload,
  verifyApiKeyHash,
  verifyWebhookSignature,
} from "@/lib/webhooks";
import {
  runVerificationPipeline,
  type PipelineDependencies,
} from "@/lib/verification-pipeline";

describe("Pluggable Trust Backbone — Policy Packs, Privacy Map, Trust Ladder & Overdue Clocks", () => {
  it("locks CHILD_SAFEGUARDING_FOOD map coordinates strictly to CITY_CLUSTER even if EXACT_VENUE is requested", () => {
    expect(normalizeGeoPrecision("EXACT_VENUE", "CHILD_SAFEGUARDING_FOOD")).toBe(
      "CITY_CLUSTER"
    );

    const exact = resolvePrivacySafeCoordinates({
      lat: 4.071482,
      lng: 9.681845,
      regionPublic: "Douala, Littoral",
      geoPrecision: "EXACT_VENUE",
      policyPack: "CHILD_SAFEGUARDING_FOOD",
    });

    expect(exact.effectivePrecision).toBe("CITY_CLUSTER");
    expect(exact.privacyRadiusMeters).toBe(2200);
    // Coarsened to 0.02-degree grid (~2.2km) — never leaks exact street pin
    expect(exact.lat).not.toBe(4.071482);
    expect(exact.lng).not.toBe(9.681845);
  });

  it("preserves EXACT_VENUE coordinates for EVENT_SPONSORSHIP public events", () => {
    const venue = resolvePrivacySafeCoordinates({
      lat: 4.04831,
      lng: 9.70432,
      regionPublic: "Akwa, Douala",
      geoPrecision: "EXACT_VENUE",
      policyPack: "EVENT_SPONSORSHIP",
    });

    expect(venue.effectivePrecision).toBe("EXACT_VENUE");
    expect(venue.privacyRadiusMeters).toBe(0);
    expect(venue.lat).toBe(4.04831);
    expect(venue.lng).toBe(9.70432);
  });

  it("evaluates Trust Ladder progression cleanly and blocks upgrades on unresolved fraud flags", () => {
    expect(
      computeLadderTierFromDeliveries({
        cleanVerifiedDeliveries: 1,
        hasUnresolvedFraudFlags: false,
        vettingStatus: "VERIFIED",
      })
    ).toBe("TIER_1_STARTER");

    expect(
      computeLadderTierFromDeliveries({
        cleanVerifiedDeliveries: 2,
        hasUnresolvedFraudFlags: false,
        vettingStatus: "VERIFIED",
      })
    ).toBe("TIER_2_VERIFIED");

    expect(
      computeLadderTierFromDeliveries({
        cleanVerifiedDeliveries: 5,
        hasUnresolvedFraudFlags: false,
        vettingStatus: "VERIFIED",
      })
    ).toBe("TIER_3_ESTABLISHED");

    expect(
      computeLadderTierFromDeliveries({
        cleanVerifiedDeliveries: 8,
        hasUnresolvedFraudFlags: true,
        vettingStatus: "VERIFIED",
      })
    ).toBe("TIER_1_STARTER");
  });

  it("flips FUNDED items past proof_due_at to UNVERIFIED_OVERDUE and never flags VERIFIED items", () => {
    const now = new Date("2026-12-22T12:00:00Z");

    const overdue = evaluateOverdueStatus({
      status: "FUNDED",
      pledges: [{ proof_due_at: "2026-12-18T12:00:00Z" }],
      now,
    });
    expect(overdue.isOverdue).toBe(true);
    expect(overdue.overdueDays).toBe(4);
    expect(overdue.effectiveStatus).toBe("UNVERIFIED_OVERDUE");

    const verified = evaluateOverdueStatus({
      status: "VERIFIED",
      pledges: [{ proof_due_at: "2026-12-10T12:00:00Z" }],
      now,
    });
    expect(verified.isOverdue).toBe(false);
    expect(verified.effectiveStatus).toBe("VERIFIED");
  });

  it("normalizes unknown policy packs safely to CHILD_SAFEGUARDING_FOOD", () => {
    expect(normalizePolicyPack("EVENT_SPONSORSHIP")).toBe("EVENT_SPONSORSHIP");
    expect(normalizePolicyPack("COMMUNITY_MILESTONE")).toBe(
      "COMMUNITY_MILESTONE"
    );
    expect(normalizePolicyPack("UNKNOWN")).toBe("CHILD_SAFEGUARDING_FOOD");
  });
});

describe("Headless API Keys, Signed HMAC-SHA256 Webhooks & SSRF Protection", () => {
  it("generates mlg_live_ API keys and validates SHA-256 hashes in constant time", () => {
    const generated = generateWorkspaceApiKey();
    expect(generated.rawKey.startsWith("mlg_live_")).toBe(true);
    expect(generated.keyPrefix).toBe(generated.rawKey.slice(0, 17));
    expect(generated.webhookSecret.startsWith("whsec_")).toBe(true);
    expect(verifyApiKeyHash(generated.rawKey, generated.keyHash)).toBe(true);
    expect(verifyApiKeyHash("mlg_live_wrong_key", generated.keyHash)).toBe(
      false
    );
  });

  it("signs and verifies HMAC-SHA256 webhook payloads cleanly", () => {
    const payload = JSON.stringify({
      event: auditStatusToWebhookEvent("VERIFIED"),
      verificationId: "11111111-1111-4111-8111-111111111111",
    });
    const secret = "whsec_test_secret_12345";
    const sig = signWebhookPayload(payload, secret);

    expect(sig.startsWith("sha256=")).toBe(true);
    expect(verifyWebhookSignature(payload, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(payload + "tampered", sig, secret)).toBe(
      false
    );
  });

  it("blocks SSRF private/IMDS URLs and allows public HTTPS endpoints", () => {
    expect(isSafeOutboundUrl("https://hooks.partner-event.org/maliga")).toBe(
      true
    );
    expect(isSafeOutboundUrl("http://169.254.169.254/latest/meta-data")).toBe(
      false
    );
    expect(isSafeOutboundUrl("https://10.0.0.15/internal")).toBe(false);
    expect(isSafeOutboundUrl("https://192.168.1.10/webhook")).toBe(false);
    expect(isSafeOutboundUrl("file:///etc/passwd")).toBe(false);
  });

  it("runs EVENT_SPONSORSHIP through the 5-gate pipeline, skips rice bands, and dispatches webhook", async () => {
    const sampleImg = await sharp({
      create: {
        width: 240,
        height: 180,
        channels: 3,
        background: { r: 220, g: 180, b: 90 },
      },
    })
      .jpeg()
      .toBuffer();

    const dispatchWebhook = vi
      .fn()
      .mockResolvedValue({ attempted: 1, delivered: 1 });

    const deps: PipelineDependencies = {
      downloadRawBuffer: async () => sampleImg,
      uploadSanitizedBuffer: async () => {},
      generateEmbedding: async () => Array(1024).fill(0.01),
      analyzeVision: async () => ({
        ok: true,
        data: {
          faces_detected: false,
          minors_suspected: false,
          face_boxes: [],
          pii_boxes_on_receipt: [],
          receipt_data: {
            vendor_name: "Saveurs d'Akwa Catering",
            receipt_date: new Date().toISOString().slice(0, 10),
            currency: "XAF",
            is_handwritten: false,
            legibility_score: 0.96,
            grand_total_xaf: 450000,
            line_items: [
              {
                raw_text: "Buffet 220 attendees",
                matched_commodity_key: null,
                quantity: 220,
                unit_price_xaf: 1500,
                total_xaf: 330000,
              },
              {
                raw_text: "Sound & projector rental",
                matched_commodity_key: null,
                quantity: 1,
                unit_price_xaf: 120000,
                total_xaf: 120000,
              },
            ],
          },
          supply_items_visible: ["Catering buffet trays", "Stage speakers"],
          visual_match_score: 0.95,
          visual_match_confidence: "HIGH",
          visual_match_justification: "Event catering and AV match invoice.",
          reasoning_en: "Event sponsorship verified.",
          reasoning_fr: "Parrainage d'événement vérifié.",
        },
      }),
      findExactHashCollision: async () => false,
      findSimilarEmbeddings: async () => [],
      getBenchmarks: async () => [],
      persistResult: async () => {},
      updateNeedRequestStatus: async () => {},
      dispatchWebhook,
    };

    const summary = await runVerificationPipeline(
      {
        deliveryId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        needRequestId: "22222222-2222-4222-8222-222222222206",
        organizationId: "11111111-1111-4111-8111-111111111105",
        orgRegionPublic: "Akwa, Douala",
        policyPack: "EVENT_SPONSORSHIP",
        expectedItems: [{ item: "event_catering", qty: 220 }],
        submittedBy: "api_key:test-key",
        rawSupplyS3Key: "private/raw/evt1/supply.jpg",
        rawReceiptS3Key: "private/raw/evt1/receipt.jpg",
        isDemo: false,
        apiKeyId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        externalMetadata: { eventSlug: "douala-tech-summit-2026" },
      },
      deps
    );

    expect(summary.policyPack).toBe("EVENT_SPONSORSHIP");
    expect(summary.auditStatus).toBe("VERIFIED");
    expect(summary.certificateHash).toMatch(/^[a-f0-9]{64}$/);
    expect(summary.webhookDispatched).toEqual({ attempted: 1, delivered: 1 });
    expect(dispatchWebhook).toHaveBeenCalledTimes(1);
    expect(dispatchWebhook.mock.calls[0][0].auditStatus).toBe("VERIFIED");
  });
});
