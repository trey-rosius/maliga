import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { GET as getTrustKeyPemRoute } from "@/app/.well-known/trust-key.pem/route";
import { buildRekorHashedRekordPayload } from "@/lib/ledger/anchor";
import {
  computeLedgerEntryHash,
  sanitizeLedgerPayload,
  verifyLedgerChainSlice,
  type LedgerEventRow,
} from "@/lib/ledger/chain";
import {
  derSignatureToP1363,
  DEV_LOCAL_SIGNING_KEY_ID,
  getPublicKeyPem,
  signDigest,
  verifySignatureWithPem,
} from "@/lib/ledger/signer";
import { canonicalJson } from "@/lib/verification-pipeline";

function pemToSpkiArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  const buf = Buffer.from(b64, "base64");
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe("4-Layer Tamper-Evident Cryptographic Ledger", () => {
  it("publishes a valid SPKI PEM key at /.well-known/trust-key.pem that verifies ECDSA P-256 signatures in BOTH Node crypto and Web Crypto API", async () => {
    const res = await getTrustKeyPemRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-pem-file");
    expect(res.headers.get("cache-control")).toContain("max-age=3600");

    const pem = await res.text();
    expect(pem).toContain("-----BEGIN PUBLIC KEY-----");
    expect(pem).toContain("-----END PUBLIC KEY-----");

    const entryHash = computeLedgerEntryHash({
      prevHash: "GENESIS",
      canonicalPayload: canonicalJson({
        amountXaf: 148000,
        attestationCode: "MLG-TEST-0001",
      }),
      eventTimestampIso: "2026-12-22T08:00:00.000Z",
    });

    const signed = await signDigest(entryHash);
    expect(signed.signingKeyId).toBe(DEV_LOCAL_SIGNING_KEY_ID);

    // 1. Server-side Node crypto DER verification
    expect(
      verifySignatureWithPem({
        entryHashHex: entryHash,
        signatureB64: signed.signatureB64,
        publicKeyPem: pem,
      })
    ).toBe(true);

    // 2. Client-side Browser Web Crypto API (SPKI + P1363) verification
    const spki = pemToSpkiArrayBuffer(pem);
    const webCryptoKey = await crypto.webcrypto.subtle.importKey(
      "spki",
      spki,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"]
    );
    const p1363Sig = derSignatureToP1363(
      new Uint8Array(Buffer.from(signed.signatureB64, "base64"))
    );
    const sigBuf = p1363Sig.buffer.slice(
      p1363Sig.byteOffset,
      p1363Sig.byteOffset + p1363Sig.byteLength
    ) as ArrayBuffer;

    const webVerified = await crypto.webcrypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      webCryptoKey,
      sigBuf,
      new TextEncoder().encode(entryHash)
    );
    expect(webVerified).toBe(true);
  });

  it("detects modifying even 1 character of canonical_payload, breaking prev_hash, or forging a signature", async () => {
    const { publicKeyPem } = await getPublicKeyPem();

    const payload1 = { amountXaf: 148000, status: "VERIFIED" };
    const canonical1 = canonicalJson(payload1);
    const ts1 = "2026-12-22T08:00:00.000Z";
    const hash1 = computeLedgerEntryHash({
      prevHash: "GENESIS",
      canonicalPayload: canonical1,
      eventTimestampIso: ts1,
    });
    const sig1 = await signDigest(hash1);

    const payload2 = { amountXaf: 450000, status: "VERIFIED" };
    const canonical2 = canonicalJson(payload2);
    const ts2 = "2026-12-22T08:05:00.000Z";
    const hash2 = computeLedgerEntryHash({
      prevHash: hash1,
      canonicalPayload: canonical2,
      eventTimestampIso: ts2,
    });
    const sig2 = await signDigest(hash2);

    const validChain: LedgerEventRow[] = [
      {
        seq: 1,
        id: "11111111-1111-4111-8111-111111111111",
        event_type: "PLEDGE_LOGGED",
        entity_type: "FUNDING_PLEDGE",
        entity_id: "22222222-2222-4222-8222-222222222222",
        certificate_hash: null,
        payload: payload1,
        canonical_payload: canonical1,
        prev_hash: "GENESIS",
        entry_hash: hash1,
        signing_key_id: sig1.signingKeyId,
        signature_b64: sig1.signatureB64,
        event_timestamp: ts1,
      },
      {
        seq: 2,
        id: "33333333-3333-4333-8333-333333333333",
        event_type: "PROOF_VERIFIED",
        entity_type: "DELIVERY_PROOF",
        entity_id: "44444444-4444-4444-8444-444444444444",
        certificate_hash: "a".repeat(64),
        payload: payload2,
        canonical_payload: canonical2,
        prev_hash: hash1,
        entry_hash: hash2,
        signing_key_id: sig2.signingKeyId,
        signature_b64: sig2.signatureB64,
        event_timestamp: ts2,
      },
    ];

    // Valid chain passes 100%
    const okRes = verifyLedgerChainSlice({
      events: validChain,
      publicKeyPem,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.brokenLinks).toBe(0);
    expect(okRes.invalidSignatures).toBe(0);
    expect(okRes.payloadMismatches).toBe(0);

    // Tamper 1 character in canonical_payload (148000 -> 148001)
    const tamperedCanonical = validChain.map((row, idx) =>
      idx === 0
        ? {
            ...row,
            canonical_payload: row.canonical_payload.replace(
              "148000",
              "148001"
            ),
          }
        : row
    );
    const tamperRes = verifyLedgerChainSlice({
      events: tamperedCanonical,
      publicKeyPem,
    });
    expect(tamperRes.ok).toBe(false);
    expect(tamperRes.payloadMismatches).toBe(1);
    expect(tamperRes.brokenLinks).toBe(1);

    // Tamper signature
    const tamperedSig = validChain.map((row, idx) =>
      idx === 1
        ? {
            ...row,
            signature_b64: Buffer.from("forged-signature-bytes").toString(
              "base64"
            ),
          }
        : row
    );
    const sigRes = verifyLedgerChainSlice({
      events: tamperedSig,
      publicKeyPem,
    });
    expect(sigRes.ok).toBe(false);
    expect(sigRes.invalidSignatures).toBe(1);
  });

  it("strips forbidden PII and raw S3 keys before canonicalizing ledger payloads", () => {
    const clean = sanitizeLedgerPayload({
      needRequestId: "22222222-2222-4222-8222-222222222201",
      amountXaf: 148000,
      raw_supply_s3_key: "private/raw/secret/supply.jpg",
      director_phone_private: "+237 677 000 000",
      external_ref_id: "OM-CM-PRIVATE-999",
      donor_org_name: "Private Donor Real Name",
      nested: {
        email: "hidden@example.com",
        sanitizedSupplySha256: "b".repeat(64),
      },
    }) as Record<string, unknown>;

    expect(clean.needRequestId).toBe("22222222-2222-4222-8222-222222222201");
    expect(clean.raw_supply_s3_key).toBeUndefined();
    expect(clean.director_phone_private).toBeUndefined();
    expect(clean.external_ref_id).toBeUndefined();
    expect(clean.donor_org_name).toBeUndefined();
    expect((clean.nested as Record<string, unknown>).email).toBeUndefined();
    expect(
      (clean.nested as Record<string, unknown>).sanitizedSupplySha256
    ).toBe("b".repeat(64));
  });

  it("constructs a valid Sigstore Rekor hashedrekord v0.0.1 payload", async () => {
    const { publicKeyPem } = await getPublicKeyPem();
    const entryHash = "f".repeat(64);
    const signed = await signDigest(entryHash);

    const rekord = buildRekorHashedRekordPayload({
      entryHashHex: entryHash,
      signatureB64: signed.signatureB64,
      publicKeyPem,
    });

    expect(rekord.kind).toBe("hashedrekord");
    expect(rekord.apiVersion).toBe("0.0.1");
    expect(rekord.spec.data.hash.algorithm).toBe("sha256");
    expect(rekord.spec.data.hash.value).toBe(
      crypto
        .createHash("sha256")
        .update(Buffer.from(entryHash, "utf8"))
        .digest("hex")
    );
    expect(
      Buffer.from(rekord.spec.signature.publicKey.content, "base64").toString(
        "utf8"
      )
    ).toBe(publicKeyPem);
  });
});
