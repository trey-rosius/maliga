import { describe, expect, it } from "vitest";
import {
  formatPublicDonorLabel,
  generateAttestationCode,
  normalizeAttestationCode,
} from "../attestation";

describe("Pseudonymous Donor Attestation Pattern (Zero PII On-Chain)", () => {
  it("generates and validates ATT-XXXX-XXXX blinded attestation codes", () => {
    const code = generateAttestationCode();
    expect(code).toMatch(/^ATT-[A-F0-9]{4}-[A-F0-9]{4}$/);
    expect(normalizeAttestationCode(`  ${code.toLowerCase()}  `)).toBe(code);
    expect(normalizeAttestationCode("INVALID-123")).toBeNull();
  });

  it("never exposes donor real name in ANONYMOUS or ALIAS visibility modes", () => {
    const realName = "Jean-Claude Secret Donor";
    const anonLabel = formatPublicDonorLabel({
      visibilityMode: "ANONYMOUS",
      donorOrgName: realName,
      publicAlias: "Douala Running Crew",
      attestationCode: "ATT-8F3A-9C21",
      lang: "en",
    });
    expect(anonLabel).toBe("Anonymous Supporter · ATT-8F3A");
    expect(anonLabel).not.toContain(realName);
    expect(anonLabel).not.toContain("Douala Running Crew");

    const aliasLabel = formatPublicDonorLabel({
      visibilityMode: "ALIAS",
      donorOrgName: realName,
      publicAlias: "Douala Running Crew",
      attestationCode: "ATT-8F3A-9C21",
      lang: "en",
    });
    expect(aliasLabel).toBe("Douala Running Crew · ATT-8F3A");
    expect(aliasLabel).not.toContain(realName);
  });

  it("displays full organization name only when explicitly opted into PUBLIC mode", () => {
    const publicLabel = formatPublicDonorLabel({
      visibilityMode: "PUBLIC",
      donorOrgName: "Littoral Solar CSR Fund",
      attestationCode: "ATT-YAO1-2026",
      lang: "en",
    });
    expect(publicLabel).toBe("Littoral Solar CSR Fund · ATT-YAO1");
  });
});
