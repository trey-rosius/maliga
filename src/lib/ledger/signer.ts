import crypto from "node:crypto";
import {
  GetPublicKeyCommand,
  KMSClient,
  SignCommand,
} from "@aws-sdk/client-kms";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

export const DEV_LOCAL_SIGNING_KEY_ID = "DEV_LOCAL_EPHEMERAL";

let _kmsClient: KMSClient | undefined;
let _cachedKmsPublicKeyPem: string | null = null;
let _cachedKmsKeyId: string | null = null;

let _devKeyPair: {
  privateKey: crypto.KeyObject;
  publicKeyPem: string;
} | null = null;
let _devWarningLogged = false;

function getKmsRegion(): string {
  return process.env.KMS_REGION || process.env.AWS_REGION || "us-east-1";
}

function getKmsClient(): KMSClient {
  if (!_kmsClient) {
    _kmsClient = new KMSClient({
      region: getKmsRegion(),
      credentials: fromNodeProviderChain(),
    });
  }
  return _kmsClient;
}

export function getConfiguredKmsKeyId(): string | null {
  const keyId = process.env.KMS_SIGNING_KEY_ID?.trim();
  return keyId && keyId.length > 0 ? keyId : null;
}

/**
 * Deterministic P-256 ECDSA keypair for local development & automated tests ONLY.
 * Derives a fixed valid P-256 scalar so local dev signatures stay verifiable
 * across Next.js hot reloads without requiring cloud KMS credentials.
 */
function getOrCreateDeterministicDevKeyPair(): {
  privateKey: crypto.KeyObject;
  publicKeyPem: string;
} {
  if (_devKeyPair) return _devKeyPair;

  if (!_devWarningLogged) {
    _devWarningLogged = true;
    console.warn(
      "[Maliga][LedgerSigner] KMS_SIGNING_KEY_ID is unset in non-production mode; using deterministic DEV_LOCAL_EPHEMERAL ECDSA P-256 keypair."
    );
  }

  // Deterministic 32-byte private key scalar for NIST P-256 (prime256v1)
  const seed = process.env.DEV_LEDGER_KEY_SEED || "MALIGA_DEV_LOCAL_EPHEMERAL_P256_V1";
  const privBytes = crypto.createHash("sha256").update(seed).digest();

  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(privBytes);
  const pubUncompressed = ecdh.getPublicKey(); // 65 bytes: 0x04 || X(32) || Y(32)

  // Construct JWK for P-256 so Node crypto creates standard KeyObjects cleanly
  const x = pubUncompressed.subarray(1, 33).toString("base64url");
  const y = pubUncompressed.subarray(33, 65).toString("base64url");
  const d = privBytes.toString("base64url");

  const privateKey = crypto.createPrivateKey({
    key: { kty: "EC", crv: "P-256", x, y, d },
    format: "jwk",
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const publicKeyPem = publicKey.export({
    type: "spki",
    format: "pem",
  }) as string;

  _devKeyPair = { privateKey, publicKeyPem };
  return _devKeyPair;
}

/**
 * Converts DER-encoded SPKI public key bytes (returned by AWS KMS GetPublicKey)
 * into a standard PEM string (`-----BEGIN PUBLIC KEY-----...`).
 */
export function spkiDerToPem(derBytes: Uint8Array): string {
  const b64 = Buffer.from(derBytes).toString("base64");
  const lines = b64.match(/.{1,64}/g) ?? [b64];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join("\n")}\n-----END PUBLIC KEY-----\n`;
}

/**
 * Signs an `entry_hash` hex string using ECDSA P-256 with SHA-256 (`MessageType: "RAW"`).
 * Returns standard ASN.1 DER base64 signature (compatible with AWS KMS, Node crypto,
 * OpenSSL, Sigstore Rekor `hashedrekord`, and browser Web Crypto via DER->P1363).
 *
 * Fail-closed in production if `KMS_SIGNING_KEY_ID` is missing.
 */
export async function signDigest(entryHashHex: string): Promise<{
  signingKeyId: string;
  signatureB64: string;
}> {
  const kmsKeyId = getConfiguredKmsKeyId();
  const messageBytes = Buffer.from(entryHashHex, "utf8");

  if (kmsKeyId) {
    const res = await getKmsClient().send(
      new SignCommand({
        KeyId: kmsKeyId,
        Message: messageBytes,
        MessageType: "RAW",
        SigningAlgorithm: "ECDSA_SHA_256",
      })
    );
    if (!res.Signature) {
      throw new Error("AWS KMS SignCommand returned an empty signature.");
    }
    return {
      signingKeyId: res.KeyId || kmsKeyId,
      signatureB64: Buffer.from(res.Signature).toString("base64"),
    };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "KMS_SIGNING_KEY_ID is required in production for hardware-backed ledger signing."
    );
  }

  const dev = getOrCreateDeterministicDevKeyPair();
  const signatureDer = crypto.sign("sha256", messageBytes, dev.privateKey);
  return {
    signingKeyId: DEV_LOCAL_SIGNING_KEY_ID,
    signatureB64: signatureDer.toString("base64"),
  };
}

/**
 * Retrieves the ECDSA P-256 SPKI PEM public key (cached in memory for KMS).
 * Fail-closed in production if `KMS_SIGNING_KEY_ID` is missing.
 */
export async function getPublicKeyPem(): Promise<{
  signingKeyId: string;
  publicKeyPem: string;
}> {
  const kmsKeyId = getConfiguredKmsKeyId();

  if (kmsKeyId) {
    if (_cachedKmsPublicKeyPem && _cachedKmsKeyId === kmsKeyId) {
      return {
        signingKeyId: _cachedKmsKeyId,
        publicKeyPem: _cachedKmsPublicKeyPem,
      };
    }

    const res = await getKmsClient().send(
      new GetPublicKeyCommand({ KeyId: kmsKeyId })
    );
    if (!res.PublicKey) {
      throw new Error("AWS KMS GetPublicKeyCommand returned empty PublicKey.");
    }

    const pem = spkiDerToPem(res.PublicKey);
    _cachedKmsPublicKeyPem = pem;
    _cachedKmsKeyId = res.KeyId || kmsKeyId;
    return { signingKeyId: _cachedKmsKeyId, publicKeyPem: pem };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "KMS_SIGNING_KEY_ID is required in production to publish /.well-known/trust-key.pem."
    );
  }

  const dev = getOrCreateDeterministicDevKeyPair();
  return {
    signingKeyId: DEV_LOCAL_SIGNING_KEY_ID,
    publicKeyPem: dev.publicKeyPem,
  };
}

/**
 * Verifies an ASN.1 DER base64 ECDSA P-256 SHA-256 signature over `entryHashHex`.
 */
export function verifySignatureWithPem(params: {
  entryHashHex: string;
  signatureB64: string;
  publicKeyPem: string;
}): boolean {
  try {
    return crypto.verify(
      "sha256",
      Buffer.from(params.entryHashHex, "utf8"),
      params.publicKeyPem,
      Buffer.from(params.signatureB64, "base64")
    );
  } catch {
    return false;
  }
}

/**
 * Converts an ASN.1 DER ECDSA P-256 signature to raw 64-byte IEEE P1363 (r || s)
 * format required by browser Web Crypto API `crypto.subtle.verify`.
 */
export function derSignatureToP1363(der: Uint8Array): Uint8Array {
  if (der.length < 8 || der[0] !== 0x30) {
    throw new Error("Invalid ASN.1 DER ECDSA signature header.");
  }
  let offset = 2;
  if (der[1] & 0x80) {
    const lenBytes = der[1] & 0x7f;
    offset = 2 + lenBytes;
  }
  if (der[offset] !== 0x02) throw new Error("Invalid DER INTEGER tag for r.");
  const rLen = der[offset + 1];
  const rRaw = der.subarray(offset + 2, offset + 2 + rLen);
  offset = offset + 2 + rLen;

  if (der[offset] !== 0x02) throw new Error("Invalid DER INTEGER tag for s.");
  const sLen = der[offset + 1];
  const sRaw = der.subarray(offset + 2, offset + 2 + sLen);

  const out = new Uint8Array(64);
  const rTrim = rRaw[0] === 0x00 && rRaw.length > 32 ? rRaw.subarray(rRaw.length - 32) : rRaw;
  const sTrim = sRaw[0] === 0x00 && sRaw.length > 32 ? sRaw.subarray(sRaw.length - 32) : sRaw;

  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
}
