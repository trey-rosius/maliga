import { getServiceClient } from "@/lib/amplify-server";

export type PolicyPack =
  | "CHILD_SAFEGUARDING_FOOD"
  | "EVENT_SPONSORSHIP"
  | "COMMUNITY_MILESTONE";

export type GeoPrecision = "CITY_CLUSTER" | "NEIGHBORHOOD" | "EXACT_VENUE";

export type LadderTier =
  | "TIER_1_STARTER"
  | "TIER_2_VERIFIED"
  | "TIER_3_ESTABLISHED";

export interface PolicyPackDefinition {
  id: PolicyPack;
  labelEn: string;
  labelFr: string;
  shortLabelEn: string;
  shortLabelFr: string;
  descriptionEn: string;
  descriptionFr: string;
  defaultGeoPrecision: GeoPrecision;
  enforceStrictMinorQuarantine: boolean;
  blurAllFaces: boolean;
  enforceCommodityPriceBands: boolean;
  impactUnitEn: string;
  impactUnitFr: string;
  visionPromptGuidance: string;
}

export const POLICY_PACKS: Record<PolicyPack, PolicyPackDefinition> = {
  CHILD_SAFEGUARDING_FOOD: {
    id: "CHILD_SAFEGUARDING_FOOD",
    labelEn: "Child Safeguarding & Food",
    labelFr: "Protection Enfant & Vivres",
    shortLabelEn: "Food & Child Safety",
    shortLabelFr: "Vivres & Protection",
    descriptionEn:
      "Auto-quarantines minors, blurs faces, strips EXIF, matches supplies to market receipts, and enforces regional XAF wholesale price bands. City-cluster map privacy only.",
    descriptionFr:
      "Quarantaine auto des mineurs, floutage visages, suppression EXIF, correspondance vivres/reçus et contrôle des prix de gros. Localisation par ville uniquement.",
    defaultGeoPrecision: "CITY_CLUSTER",
    enforceStrictMinorQuarantine: true,
    blurAllFaces: true,
    enforceCommodityPriceBands: true,
    impactUnitEn: "meals",
    impactUnitFr: "repas",
    visionPromptGuidance:
      "POLICY PACK: CHILD_SAFEGUARDING_FOOD (Flagship Pilot). Image 1 must depict food/essential supplies delivered to a children's home or community kitchen. Strictly quarantine if ANY minor/child appears even partially. Match sacks of rice, oil jerrycans, milk tins, beans, soap, or school kits against the market receipt in Image 2.",
  },
  EVENT_SPONSORSHIP: {
    id: "EVENT_SPONSORSHIP",
    labelEn: "Event Sponsorship & Meetups",
    labelFr: "Parrainage d'Événements",
    shortLabelEn: "Event Accountability",
    shortLabelFr: "Événements & Sponsors",
    descriptionEn:
      "Audits vendor invoices against venue setup, catering, AV, or swag photos, blocks cross-event duplicate receipts, and publishes exact-venue sponsor breakdowns.",
    descriptionFr:
      "Audite les factures fournisseurs face aux photos de salle, buffet ou matériel, bloque les doublons inter-événements et publie la répartition par lieu.",
    defaultGeoPrecision: "EXACT_VENUE",
    enforceStrictMinorQuarantine: true,
    blurAllFaces: false,
    enforceCommodityPriceBands: false,
    impactUnitEn: "attendees",
    impactUnitFr: "participants",
    visionPromptGuidance:
      "POLICY PACK: EVENT_SPONSORSHIP. Image 1 depicts a community event, meetup, catering setup, AV/sound equipment, stage, or attendee swag delivery. Image 2 is the vendor invoice or receipt (catering, venue rental, sound, banners, Wi-Fi, swag). Verify that photographed setup/deliverables match the invoiced items and quantities. Still flag minors_suspected if any unaccompanied children appear clearly in focus, and redact vendor phone numbers/bank details on Image 2.",
  },
  COMMUNITY_MILESTONE: {
    id: "COMMUNITY_MILESTONE",
    labelEn: "Community & Diaspora Projects",
    labelFr: "Projets Communautaires & Diaspora",
    shortLabelEn: "Milestone Proof",
    shortLabelFr: "Jalons & Travaux",
    descriptionEn:
      "Verifies boreholes, school repairs, medical drives, and local infrastructure via progress evidence, contractor receipts, and peer/community witness sign-offs.",
    descriptionFr:
      "Vérifie forages, réfections d'écoles, campagnes médicales et travaux locaux par preuves photo, factures d'entrepreneurs et témoins locaux.",
    defaultGeoPrecision: "NEIGHBORHOOD",
    enforceStrictMinorQuarantine: true,
    blurAllFaces: true,
    enforceCommodityPriceBands: false,
    impactUnitEn: "residents",
    impactUnitFr: "habitants",
    visionPromptGuidance:
      "POLICY PACK: COMMUNITY_MILESTONE. Image 1 depicts a grassroots infrastructure or community milestone (borehole/water pump, roof repair, classroom desks, medical supplies, solar installation, or construction materials). Image 2 is the contractor or hardware supplier receipt/invoice. Match visible materials or completed work against the invoiced line items and redact personal phone/bank/ID details on Image 2.",
  },
};

export function normalizePolicyPack(
  value: string | null | undefined
): PolicyPack {
  if (value === "EVENT_SPONSORSHIP") return "EVENT_SPONSORSHIP";
  if (value === "COMMUNITY_MILESTONE") return "COMMUNITY_MILESTONE";
  return "CHILD_SAFEGUARDING_FOOD";
}

export function normalizeGeoPrecision(
  value: string | null | undefined,
  policyPack: PolicyPack
): GeoPrecision {
  // Child-safeguarding policy packs ALWAYS lock public map precision to CITY_CLUSTER
  if (policyPack === "CHILD_SAFEGUARDING_FOOD") {
    return "CITY_CLUSTER";
  }
  if (value === "EXACT_VENUE") return "EXACT_VENUE";
  if (value === "NEIGHBORHOOD") return "NEIGHBORHOOD";
  return POLICY_PACKS[policyPack].defaultGeoPrecision;
}

export interface LadderTierMeta {
  id: LadderTier;
  labelEn: string;
  labelFr: string;
  maxTargetXaf: number | null;
  minVerifiedDeliveries: number;
}

export const LADDER_TIERS: Record<LadderTier, LadderTierMeta> = {
  TIER_1_STARTER: {
    id: "TIER_1_STARTER",
    labelEn: "Tier 1 · Starter",
    labelFr: "Niveau 1 · Départ",
    maxTargetXaf: 250_000,
    minVerifiedDeliveries: 0,
  },
  TIER_2_VERIFIED: {
    id: "TIER_2_VERIFIED",
    labelEn: "Tier 2 · Verified",
    labelFr: "Niveau 2 · Vérifié",
    maxTargetXaf: 1_500_000,
    minVerifiedDeliveries: 2,
  },
  TIER_3_ESTABLISHED: {
    id: "TIER_3_ESTABLISHED",
    labelEn: "Tier 3 · Established",
    labelFr: "Niveau 3 · Établi",
    maxTargetXaf: null,
    minVerifiedDeliveries: 5,
  },
};

export function normalizeLadderTier(
  value: string | null | undefined
): LadderTier {
  if (value === "TIER_3_ESTABLISHED") return "TIER_3_ESTABLISHED";
  if (value === "TIER_2_VERIFIED") return "TIER_2_VERIFIED";
  return "TIER_1_STARTER";
}

/**
 * Trust Ladder progression rule:
 * - TIER_1_STARTER: 0-1 clean verified proof loops (starter micro-tranche cap)
 * - TIER_2_VERIFIED: >= 2 clean verified proofs (or vetted baseline orgs)
 * - TIER_3_ESTABLISHED: >= 5 clean verified proofs with 0 unresolved fraud flags
 */
export function computeLadderTierFromDeliveries(params: {
  cleanVerifiedDeliveries: number;
  hasUnresolvedFraudFlags: boolean;
  vettingStatus: string;
}): LadderTier {
  if (params.vettingStatus !== "VERIFIED" || params.hasUnresolvedFraudFlags) {
    return "TIER_1_STARTER";
  }
  if (params.cleanVerifiedDeliveries >= 5) return "TIER_3_ESTABLISHED";
  if (params.cleanVerifiedDeliveries >= 2) return "TIER_2_VERIFIED";
  return "TIER_1_STARTER";
}

export async function maybeUpgradeLadderTier(params: {
  organizationId: string;
}): Promise<{ upgraded: boolean; ladderTier: LadderTier }> {
  const service = getServiceClient();
  const { data: org } = await service
    .from("organizations")
    .select("id, vetting_status, ladder_tier")
    .eq("id", params.organizationId)
    .maybeSingle();

  if (!org) return { upgraded: false, ladderTier: "TIER_1_STARTER" };

  const { data: proofs } = await service
    .from("delivery_proofs")
    .select("audit_status, price_variance_flags")
    .eq("organization_id", params.organizationId)
    .eq("is_demo", false);

  const list = proofs ?? [];
  const hasUnresolvedFraudFlags = list.some((p) => p.audit_status === "FLAGGED");
  const cleanVerifiedDeliveries = list.filter((p) => {
    if (p.audit_status !== "VERIFIED") return false;
    const flags = Array.isArray(p.price_variance_flags)
      ? p.price_variance_flags
      : [];
    return flags.length === 0;
  }).length;

  const targetTier = computeLadderTierFromDeliveries({
    cleanVerifiedDeliveries,
    hasUnresolvedFraudFlags,
    vettingStatus: org.vetting_status,
  });

  const currentTier = normalizeLadderTier(org.ladder_tier);
  const rank: Record<LadderTier, number> = {
    TIER_1_STARTER: 1,
    TIER_2_VERIFIED: 2,
    TIER_3_ESTABLISHED: 3,
  };

  if (rank[targetTier] > rank[currentTier]) {
    await service
      .from("organizations")
      .update({ ladder_tier: targetTier })
      .eq("id", org.id);
    return { upgraded: true, ladderTier: targetTier };
  }

  return { upgraded: false, ladderTier: currentTier };
}

/**
 * Fallback city centroids for privacy-safe Public Trust Map plotting.
 */
const CITY_CENTROIDS: Array<{ match: string; lat: number; lng: number }> = [
  { match: "douala", lat: 4.0511, lng: 9.7679 },
  { match: "yaound", lat: 3.848, lng: 11.5021 },
  { match: "bafoussam", lat: 5.4778, lng: 10.4176 },
  { match: "buea", lat: 4.156, lng: 9.232 },
  { match: "limbe", lat: 4.0242, lng: 9.2069 },
  { match: "bamenda", lat: 5.9631, lng: 10.1591 },
  { match: "kribi", lat: 2.9373, lng: 9.9077 },
  { match: "garoua", lat: 9.3014, lng: 13.3977 },
  { match: "lagos", lat: 6.5244, lng: 3.3792 },
  { match: "nairobi", lat: -1.2921, lng: 36.8219 },
  { match: "accra", lat: 5.6037, lng: -0.187 },
  { match: "kigali", lat: -1.9441, lng: 30.0619 },
  { match: "dakar", lat: 14.7167, lng: -17.4677 },
  { match: "abidjan", lat: 5.36, lng: -4.0083 },
  { match: "kinshasa", lat: -4.4419, lng: 15.2663 },
  { match: "london", lat: 51.5072, lng: -0.1276 },
  { match: "paris", lat: 48.8566, lng: 2.3522 },
  { match: "new york", lat: 40.7128, lng: -74.006 },
];

export function resolveCityCentroid(regionPublic: string): {
  lat: number;
  lng: number;
} {
  const norm = regionPublic
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  for (const entry of CITY_CENTROIDS) {
    if (norm.includes(entry.match)) {
      return { lat: entry.lat, lng: entry.lng };
    }
  }
  return { lat: 4.0511, lng: 9.7679 }; // Default Douala Gulf of Guinea hub
}

/**
 * Privacy-Tiered Geo-Pinning:
 * - CITY_CLUSTER (mandatory for CHILD_SAFEGUARDING_FOOD): coarsens coordinates
 *   to ~2.2km grid (0.02 deg) so vulnerable children's home locations can NEVER be pinpointed.
 * - NEIGHBORHOOD: coarsens to ~550m grid (0.005 deg).
 * - EXACT_VENUE: preserves exact public venue coordinates for events/meetups.
 */
export function resolvePrivacySafeCoordinates(params: {
  lat: number | null | undefined;
  lng: number | null | undefined;
  regionPublic: string;
  geoPrecision: string | null | undefined;
  policyPack: PolicyPack;
}): {
  lat: number;
  lng: number;
  effectivePrecision: GeoPrecision;
  privacyRadiusMeters: number;
} {
  const effectivePrecision = normalizeGeoPrecision(
    params.geoPrecision,
    params.policyPack
  );
  const fallback = resolveCityCentroid(params.regionPublic);
  const rawLat =
    typeof params.lat === "number" && Number.isFinite(params.lat)
      ? params.lat
      : fallback.lat;
  const rawLng =
    typeof params.lng === "number" && Number.isFinite(params.lng)
      ? params.lng
      : fallback.lng;

  if (effectivePrecision === "CITY_CLUSTER") {
    return {
      lat: Number((Math.round(rawLat * 50) / 50).toFixed(4)),
      lng: Number((Math.round(rawLng * 50) / 50).toFixed(4)),
      effectivePrecision,
      privacyRadiusMeters: 2200,
    };
  }

  if (effectivePrecision === "NEIGHBORHOOD") {
    return {
      lat: Number((Math.round(rawLat * 200) / 200).toFixed(4)),
      lng: Number((Math.round(rawLng * 200) / 200).toFixed(4)),
      effectivePrecision,
      privacyRadiusMeters: 550,
    };
  }

  return {
    lat: Number(rawLat.toFixed(5)),
    lng: Number(rawLng.toFixed(5)),
    effectivePrecision: "EXACT_VENUE",
    privacyRadiusMeters: 0,
  };
}

/**
 * Anti-Ghosting Overdue Clock Evaluator:
 * Determines if a funded/unverified funding item has exceeded its `proof_due_at` deadline.
 */
export function evaluateOverdueStatus(params: {
  status: string;
  pledges: Array<{ proof_due_at?: string | null; created_at?: string | null }>;
  now?: Date;
}): {
  isOverdue: boolean;
  overdueDays: number;
  earliestDueAt: string | null;
  effectiveStatus: string;
} {
  if (params.status === "VERIFIED") {
    return {
      isOverdue: false,
      overdueDays: 0,
      earliestDueAt: null,
      effectiveStatus: "VERIFIED",
    };
  }

  const nowMs = (params.now ?? new Date()).getTime();
  let earliestMs: number | null = null;
  let earliestDueAt: string | null = null;

  for (const p of params.pledges) {
    const dueIso = p.proof_due_at;
    if (!dueIso) continue;
    const ms = Date.parse(dueIso);
    if (!Number.isFinite(ms)) continue;
    if (earliestMs === null || ms < earliestMs) {
      earliestMs = ms;
      earliestDueAt = new Date(ms).toISOString();
    }
  }

  if (params.status === "UNVERIFIED_OVERDUE") {
    const days =
      earliestMs !== null && earliestMs < nowMs
        ? Math.max(1, Math.ceil((nowMs - earliestMs) / (1000 * 60 * 60 * 24)))
        : 1;
    return {
      isOverdue: true,
      overdueDays: days,
      earliestDueAt,
      effectiveStatus: "UNVERIFIED_OVERDUE",
    };
  }

  if (
    (params.status === "FUNDED" || params.status === "SUBMITTED") &&
    earliestMs !== null &&
    earliestMs < nowMs
  ) {
    const overdueDays = Math.max(
      1,
      Math.ceil((nowMs - earliestMs) / (1000 * 60 * 60 * 24))
    );
    return {
      isOverdue: true,
      overdueDays,
      earliestDueAt,
      effectiveStatus: "UNVERIFIED_OVERDUE",
    };
  }

  return {
    isOverdue: false,
    overdueDays: 0,
    earliestDueAt,
    effectiveStatus: params.status,
  };
}
