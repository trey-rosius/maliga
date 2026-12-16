export type ResponsivenessTier = "FAST_RESPONDER" | "RESPONSIVE" | "NEWLY_VETTED";

export interface TurnaroundPledgeSample {
  need_request_id: string;
  created_at: string;
}

export interface TurnaroundProofSample {
  organization_id: string;
  need_request_id: string;
  audit_status: string;
  verified_at: string | null;
  created_at: string;
}

export interface OrgResponsivenessMetrics {
  avgProofHours: number | null;
  verifiedProofCount: number;
  rankingScore: number;
  tier: ResponsivenessTier;
}

/**
 * Computes objective average proof-turnaround hours per organization
 * (earliest pledge on a need -> verified delivery proof timestamp).
 */
export function computeAvgProofHoursByOrg(
  pledges: TurnaroundPledgeSample[],
  proofs: TurnaroundProofSample[]
): Map<string, { avgProofHours: number | null; verifiedProofCount: number }> {
  const earliestPledgeByNeed = new Map<string, number>();
  for (const p of pledges) {
    const ts = Date.parse(p.created_at);
    if (!Number.isFinite(ts)) continue;
    const prev = earliestPledgeByNeed.get(p.need_request_id);
    if (prev === undefined || ts < prev) {
      earliestPledgeByNeed.set(p.need_request_id, ts);
    }
  }

  const accByOrg = new Map<
    string,
    { hoursList: number[]; verifiedProofCount: number }
  >();

  for (const pr of proofs) {
    if (pr.audit_status !== "VERIFIED") continue;
    const entry = accByOrg.get(pr.organization_id) ?? {
      hoursList: [],
      verifiedProofCount: 0,
    };
    entry.verifiedProofCount += 1;

    const pledgeTs = earliestPledgeByNeed.get(pr.need_request_id);
    const proofTs = Date.parse(pr.verified_at || pr.created_at);
    if (pledgeTs !== undefined && Number.isFinite(proofTs)) {
      const diffHours = Math.max(1, Math.round((proofTs - pledgeTs) / 3_600_000));
      // Ignore unrealistic negative/backdated seed deltas over 60 days
      if (diffHours <= 24 * 60) {
        entry.hoursList.push(diffHours);
      }
    }
    accByOrg.set(pr.organization_id, entry);
  }

  const out = new Map<
    string,
    { avgProofHours: number | null; verifiedProofCount: number }
  >();
  for (const [orgId, data] of accByOrg.entries()) {
    const avgProofHours =
      data.hoursList.length > 0
        ? Math.max(
            1,
            Math.round(
              data.hoursList.reduce((s, h) => s + h, 0) / data.hoursList.length
            )
          )
        : null;
    out.set(orgId, {
      avgProofHours,
      verifiedProofCount: data.verifiedProofCount,
    });
  }
  return out;
}

/**
 * Computes a fair composite donor-recommendation ranking score combining:
 *  - Trust Ops responsiveness rating (1.0 - 5.0)
 *  - Objective average proof-turnaround speed bonus
 *  - Verified proof track record
 * Newly vetted homes with no rating/proofs yet receive a neutral baseline
 * (never shamed publicly) while proven fast responders rise to the top.
 */
export function computeResponsivenessMetrics(params: {
  responsivenessRating: number | null;
  avgProofHours: number | null;
  verifiedProofCount: number;
}): OrgResponsivenessMetrics {
  const rating =
    params.responsivenessRating !== null &&
    Number.isFinite(Number(params.responsivenessRating))
      ? Number(params.responsivenessRating)
      : null;

  const ratingPoints = rating !== null ? rating * 20 : 62; // Neutral baseline for newly vetted homes
  let speedBonus = 0;
  if (params.avgProofHours !== null) {
    if (params.avgProofHours <= 24) speedBonus = 18;
    else if (params.avgProofHours <= 48) speedBonus = 12;
    else if (params.avgProofHours <= 72) speedBonus = 6;
  }
  const proofBonus = Math.min(15, params.verifiedProofCount * 3);
  const rankingScore = Number((ratingPoints + speedBonus + proofBonus).toFixed(1));

  let tier: ResponsivenessTier = "NEWLY_VETTED";
  if (
    (rating !== null && rating >= 4.5) ||
    (params.avgProofHours !== null &&
      params.avgProofHours <= 24 &&
      (rating === null || rating >= 4.0))
  ) {
    tier = "FAST_RESPONDER";
  } else if (
    (rating !== null && rating >= 3.8) ||
    (params.avgProofHours !== null && params.avgProofHours <= 48)
  ) {
    tier = "RESPONSIVE";
  }

  return {
    avgProofHours: params.avgProofHours,
    verifiedProofCount: params.verifiedProofCount,
    rankingScore,
    tier,
  };
}

export function formatTurnaroundDuration(
  hours: number | null,
  lang: "en" | "fr" = "en"
): string | null {
  if (hours === null || !Number.isFinite(hours)) return null;
  if (hours < 48) {
    return lang === "fr" ? `~${hours} h en moy.` : `Avg ${hours}h proof`;
  }
  const days = Math.max(2, Math.round(hours / 24));
  return lang === "fr" ? `~${days} j en moy.` : `Avg ${days}d proof`;
}
