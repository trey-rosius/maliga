import crypto from "node:crypto";

export type DonorVisibilityMode = "ANONYMOUS" | "ALIAS" | "PUBLIC";

const CODE_REGEX = /^(?:MLG|ATT)-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

/**
 * Generates a non-identifying blinded attestation code (e.g. MLG-8F3A-9C21).
 * Safe to reference publicly without exposing donor PII.
 */
export function generateAttestationCode(): string {
  const hex = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `MLG-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

export function normalizeAttestationCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  return CODE_REGEX.test(cleaned) ? cleaned : null;
}

/**
 * Returns the legacy/rebranded alternate prefix (`MLG-` <-> `ATT-`) so
 * existing links remain backward-compatible across the Maliga rebrand.
 */
export function alternateAttestationCode(code: string): string {
  if (code.startsWith("MLG-")) return `ATT-${code.slice(4)}`;
  if (code.startsWith("ATT-")) return `MLG-${code.slice(4)}`;
  return code;
}

export function shortAttestationPrefix(code: string): string {
  const parts = code.split("-");
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : code.slice(0, 8);
}

/**
 * Resolves the public display label strictly respecting off-chain visibility rules.
 * Never exposes donorOrgName when visibilityMode is ANONYMOUS or ALIAS.
 */
export function formatPublicDonorLabel(params: {
  visibilityMode: DonorVisibilityMode;
  publicAlias?: string | null;
  donorOrgName?: string | null;
  attestationCode: string;
  lang?: "en" | "fr";
}): string {
  const shortCode = shortAttestationPrefix(params.attestationCode);
  const isFr = params.lang === "fr";

  if (params.visibilityMode === "PUBLIC") {
    const cleanOrg = params.donorOrgName?.trim();
    if (cleanOrg) return `${cleanOrg} · ${shortCode}`;
  }

  if (params.visibilityMode === "ALIAS") {
    const cleanAlias = params.publicAlias?.trim();
    if (cleanAlias) return `${cleanAlias} · ${shortCode}`;
    return `${isFr ? "Groupe solidaire" : "Community Supporter"} · ${shortCode}`;
  }

  return `${isFr ? "Donateur anonyme" : "Anonymous Supporter"} · ${shortCode}`;
}
