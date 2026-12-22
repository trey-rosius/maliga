import { NextResponse } from "next/server";
import { getPublicKeyPem } from "@/lib/ledger/signer";

/**
 * Served publicly at `GET /.well-known/trust-key.pem` (via next.config.ts rewrite)
 * and `GET /api/well-known/trust-key`.
 *
 * Publishes Maliga's ECDSA P-256 SPKI PEM public key so any browser, donor,
 * or independent auditor can verify ledger_events signatures offline using
 * Web Crypto (`window.crypto.subtle.verify`) or OpenSSL without trusting our API.
 */
export async function GET() {
  try {
    const { publicKeyPem, signingKeyId } = await getPublicKeyPem();
    return new NextResponse(publicKeyPem, {
      status: 200,
      headers: {
        "content-type": "application/x-pem-file; charset=utf-8",
        "cache-control": "public, max-age=3600",
        "x-maliga-signing-key-id": signingKeyId,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Trust signing public key is not configured.",
      },
      { status: 503 }
    );
  }
}
