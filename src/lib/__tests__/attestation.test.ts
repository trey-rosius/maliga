import { describe, expect, it } from "vitest";
import {
  alternateAttestationCode,
  formatPublicDonorLabel,
  generateAttestationCode,
  normalizeAttestationCode,
} from "../attestation";

describe("Pseudonymous Donor Attestation Pattern (Zero PII on Ledger)", () => {
  it("generates MLG-XXXX-XXXX blinded codes and accepts legacy ATT- codes", () => {
    const code = generateAttestationCode();
    expect(code).toMatch(/^MLG-[A-F0-9]{4}-[A-F0-9]{4}$/);
    expect(normalizeAttestationCode(`  ${code.toLowerCase()}  `)).toBe(code);
    expect(normalizeAttestationCode("att-doua-2026")).toBe("ATT-DOUA-2026");
    expect(alternateAttestationCode("MLG-DOUA-2026")).toBe("ATT-DOUA-2026");
    expect(alternateAttestationCode("ATT-DOUA-2026")).toBe("MLG-DOUA-2026");
    expect(normalizeAttestationCode("INVALID-123")).toBeNull();
  });

  it("defaults to Anonymous and never leaks donorOrgName when ANONYMOUS or ALIAS", () => {
    const anonLabel = formatPublicDonorLabel({
      visibilityMode: "ANONYMOUS",
      donorOrgName: "Private Family Name",
      publicAlias: "Should Not Appear",
      attestationCode: "MLG-8F3A-9C21",
      lang: "en",
    });
    expect(anonLabel).toBe("Anonymous Supporter · MLG-8F3A");
    expect(anonLabel).not.toContain("Private Family Name");

    const aliasLabel = formatPublicDonorLabel({
      visibilityMode: "ALIAS",
      donorOrgName: "Private Legal Name",
      publicAlias: "Douala Running Crew",
      attestationCode: "MLG-8F3A-9C21",
      lang: "en",
    });
    expect(aliasLabel).toBe("Douala Running Crew · MLG-8F3A");
    expect(aliasLabel).not.toContain("Private Legal Name");
  });

  it("shows organization name only when explicitly opted into PUBLIC visibility", () => {
    const publicLabel = formatPublicDonorLabel({
      visibilityMode: "PUBLIC",
      donorOrgName: "Littoral Solar CSR Fund",
      attestationCode: "MLG-YAO1-2026",
      lang: "en",
    });
    expect(publicLabel).toBe("Littoral Solar CSR Fund · MLG-YAO1");
  });
});
