import { getServiceClient } from "@/lib/amplify-server";

export const TRUSTED_VOUCHER_MIN_DELIVERIES = 5;

export type TrustTier = "PILOT" | "VERIFIED" | "TRUSTED_VOUCHER";

export function normalizeTrustTier(value: string | null | undefined): TrustTier {
  if (value === "TRUSTED_VOUCHER") return "TRUSTED_VOUCHER";
  if (value === "VERIFIED") return "VERIFIED";
  return "PILOT";
}

/**
 * Pure business rule: Auto-promote VERIFIED org to TRUSTED_VOUCHER once it
 * reaches `TRUSTED_VOUCHER_MIN_DELIVERIES` (5) real clean verified deliveries
 * with zero unresolved fraud flags.
 */
export function shouldAutoPromoteToTrustedVoucher(params: {
  currentTier: TrustTier;
  vettingStatus: string;
  cleanVerifiedDeliveriesCount: number;
  hasUnresolvedFraudFlags: boolean;
}): boolean {
  return (
    params.vettingStatus === "VERIFIED" &&
    params.currentTier === "VERIFIED" &&
    !params.hasUnresolvedFraudFlags &&
    params.cleanVerifiedDeliveriesCount >= TRUSTED_VOUCHER_MIN_DELIVERIES
  );
}

/**
 * Pure reputation staking rule: Downgrade voucher's trust tier by one level
 * when a vouched organization receives a confirmed fraud flag.
 */
export function computeDowngradedTier(currentTier: TrustTier): TrustTier {
  if (currentTier === "TRUSTED_VOUCHER") return "VERIFIED";
  if (currentTier === "VERIFIED") return "PILOT";
  return "PILOT";
}

function normalizeCityToken(region: string): string {
  return region
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(",")[0]
    .trim()
    .toLowerCase();
}

/**
 * Pure geographic rule: A TRUSTED_VOUCHER can vouch for an organization in the
 * same city / primary region.
 */
export function regionsMatchForVouching(regionA: string, regionB: string): boolean {
  const a = normalizeCityToken(regionA);
  const b = normalizeCityToken(regionB);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Checks an organization's real (non-demo) verified delivery count and
 * automatically upgrades `VERIFIED` -> `TRUSTED_VOUCHER` at >= 5 clean deliveries.
 */
export async function maybePromoteToTrustedVoucher(params: {
  organizationId: string;
  triggerProofId?: string | null;
  actorUserId?: string | null;
}): Promise<{
  promoted: boolean;
  previousTier?: TrustTier;
  newTier?: TrustTier;
  cleanVerifiedCount?: number;
}> {
  const service = getServiceClient();

  const { data: org, error: orgErr } = await service
    .from("organizations")
    .select("id, name, vetting_status, trust_tier")
    .eq("id", params.organizationId)
    .maybeSingle();

  if (orgErr || !org) return { promoted: false };

  const currentTier = normalizeTrustTier(org.trust_tier);
  if (org.vetting_status !== "VERIFIED" || currentTier !== "VERIFIED") {
    return { promoted: false, previousTier: currentTier };
  }

  const { data: proofs, error: proofErr } = await service
    .from("delivery_proofs")
    .select("id, audit_status, price_variance_flags")
    .eq("organization_id", params.organizationId)
    .eq("is_demo", false);

  if (proofErr || !proofs) return { promoted: false };

  const hasUnresolvedFraudFlags = proofs.some(
    (p) => p.audit_status === "FLAGGED"
  );

  const cleanVerifiedCount = proofs.filter((p) => {
    if (p.audit_status !== "VERIFIED") return false;
    const flags = Array.isArray(p.price_variance_flags)
      ? p.price_variance_flags
      : [];
    return flags.length === 0;
  }).length;

  if (
    !shouldAutoPromoteToTrustedVoucher({
      currentTier,
      vettingStatus: org.vetting_status,
      cleanVerifiedDeliveriesCount: cleanVerifiedCount,
      hasUnresolvedFraudFlags,
    })
  ) {
    return { promoted: false, previousTier: currentTier, cleanVerifiedCount };
  }

  const { error: updateErr } = await service
    .from("organizations")
    .update({ trust_tier: "TRUSTED_VOUCHER" })
    .eq("id", org.id);

  if (updateErr) {
    console.error("[Maliga][WebOfTrust] Auto-promotion update failed:", updateErr);
    return { promoted: false };
  }

  await service.from("trust_audit_logs").insert({
    organization_id: org.id,
    related_proof_id: params.triggerProofId ?? null,
    event_type: "AUTO_PROMOTED_TRUSTED_VOUCHER",
    previous_tier: currentTier,
    new_tier: "TRUSTED_VOUCHER",
    reason: `Automatically promoted to TRUSTED_VOUCHER after ${cleanVerifiedCount} clean non-demo verified deliveries (>= ${TRUSTED_VOUCHER_MIN_DELIVERIES}) with zero unresolved fraud flags.`,
    actor_user_id: params.actorUserId ?? null,
  });

  return {
    promoted: true,
    previousTier: currentTier,
    newTier: "TRUSTED_VOUCHER",
    cleanVerifiedCount,
  };
}

/**
 * Allows a TRUSTED_VOUCHER organization (or Trust Ops linking an org) to vouch
 * for another organization in the same city/region, staking its reputation.
 */
export async function vouchForOrganization(params: {
  voucherOrgId: string;
  targetOrgId: string;
  actorUserId: string;
  isAdminOverride?: boolean;
  reason?: string;
}): Promise<
  | {
      ok: true;
      voucherOrgName: string;
      targetOrgName: string;
    }
  | { ok: false; error: string; status: number }
> {
  if (params.voucherOrgId === params.targetOrgId) {
    return {
      ok: false,
      error: "An organization cannot vouch for itself.",
      status: 400,
    };
  }

  const service = getServiceClient();
  const { data: orgs, error } = await service
    .from("organizations")
    .select("id, name, region_public, vetting_status, trust_tier")
    .in("id", [params.voucherOrgId, params.targetOrgId]);

  if (error || !orgs) {
    return { ok: false, error: "Could not load organizations.", status: 500 };
  }

  const voucher = orgs.find((o) => o.id === params.voucherOrgId);
  const target = orgs.find((o) => o.id === params.targetOrgId);

  if (!voucher || !target) {
    return {
      ok: false,
      error: "Voucher or target organization not found.",
      status: 404,
    };
  }

  if (
    voucher.vetting_status !== "VERIFIED" ||
    normalizeTrustTier(voucher.trust_tier) !== "TRUSTED_VOUCHER"
  ) {
    return {
      ok: false,
      error:
        "Only a verified TRUSTED_VOUCHER organization can vouch for another organization.",
      status: 403,
    };
  }

  if (
    !params.isAdminOverride &&
    !regionsMatchForVouching(voucher.region_public, target.region_public)
  ) {
    return {
      ok: false,
      error: `Peer vouching requires the same city/region (${voucher.region_public} vs ${target.region_public}).`,
      status: 400,
    };
  }

  const { error: updateErr } = await service
    .from("organizations")
    .update({ vouched_by_org_id: voucher.id })
    .eq("id", target.id);

  if (updateErr) {
    return {
      ok: false,
      error: `Failed to record vouch: ${updateErr.message}`,
      status: 500,
    };
  }

  await service.from("trust_audit_logs").insert({
    organization_id: target.id,
    related_org_id: voucher.id,
    event_type: "VOUCH_GRANTED",
    previous_tier: target.trust_tier,
    new_tier: target.trust_tier,
    reason:
      params.reason?.trim() ||
      `${voucher.name} (${voucher.region_public}) vouched for ${target.name} with reputation staked.`,
    actor_user_id: params.actorUserId,
  });

  return {
    ok: true,
    voucherOrgName: voucher.name,
    targetOrgName: target.name,
  };
}

/**
 * Reputation Staking Auto-Downgrade: When a vouched organization receives a
 * confirmed fraud flag in Trust Ops, automatically downgrade its voucher's
 * `trust_tier` (TRUSTED_VOUCHER -> VERIFIED, VERIFIED -> PILOT), log the reason
 * in `trust_audit_logs`, and revoke vouching privileges.
 */
export async function applyReputationStakingOnConfirmedFraud(params: {
  targetOrgId: string;
  proofId: string;
  adminUserId: string;
  reason: string;
}): Promise<{
  downgraded: boolean;
  voucherOrgId?: string;
  voucherOrgName?: string;
  previousTier?: TrustTier;
  newTier?: TrustTier;
}> {
  const service = getServiceClient();

  const { data: target, error: targetErr } = await service
    .from("organizations")
    .select("id, name, vouched_by_org_id")
    .eq("id", params.targetOrgId)
    .maybeSingle();

  if (targetErr || !target || !target.vouched_by_org_id) {
    return { downgraded: false };
  }

  const { data: voucher, error: voucherErr } = await service
    .from("organizations")
    .select("id, name, trust_tier")
    .eq("id", target.vouched_by_org_id)
    .maybeSingle();

  if (voucherErr || !voucher) {
    return { downgraded: false };
  }

  const previousTier = normalizeTrustTier(voucher.trust_tier);
  const newTier = computeDowngradedTier(previousTier);

  const { error: updateErr } = await service
    .from("organizations")
    .update({ trust_tier: newTier })
    .eq("id", voucher.id);

  if (updateErr) {
    console.error(
      "[Maliga][WebOfTrust] Reputation staking downgrade failed:",
      updateErr
    );
    return { downgraded: false };
  }

  await service.from("trust_audit_logs").insert({
    organization_id: voucher.id,
    related_org_id: target.id,
    related_proof_id: params.proofId,
    event_type: "REPUTATION_STAKING_DOWNGRADE",
    previous_tier: previousTier,
    new_tier: newTier,
    reason: `Reputation staking penalty: vouched organization "${target.name}" received a confirmed fraud flag in Trust Ops (${params.reason}). Voucher downgraded ${previousTier} -> ${newTier}; vouching privileges revoked.`,
    actor_user_id: params.adminUserId,
  });

  return {
    downgraded: true,
    voucherOrgId: voucher.id,
    voucherOrgName: voucher.name,
    previousTier,
    newTier,
  };
}
