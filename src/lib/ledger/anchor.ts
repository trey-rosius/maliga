import crypto from "node:crypto";
import type { Json } from "@/db.types";
import { getServiceClient } from "@/lib/amplify-server";
import { getPublicKeyPem } from "@/lib/ledger/signer";

const DEFAULT_REKOR_ENDPOINT = "https://rekor.sigstore.dev/api/v1/log/entries";
const REKOR_TIMEOUT_MS = 10_000;

export interface RekorAnchorResult {
  anchored: boolean;
  reason?: string;
  anchor?: {
    id: string;
    fromSeq: number;
    toSeq: number;
    headHash: string;
    anchorProvider: string;
    externalLogIndex: number | null;
    externalEntryUuid: string | null;
    externalVerifyUrl: string | null;
    anchoredAt: string;
  };
  error?: string;
}

/**
 * Builds a Sigstore Rekor `hashedrekord` v0.0.1 entry payload for a signed
 * `entry_hash` hex string.
 *
 * Because `signDigest(entryHashHex)` signs `utf8(entryHashHex)` with ECDSA_SHA_256,
 * the exact digest verified by Rekor is `SHA-256(utf8(entryHashHex))`.
 */
export function buildRekorHashedRekordPayload(params: {
  entryHashHex: string;
  signatureB64: string;
  publicKeyPem: string;
}) {
  const signedDigestHex = crypto
    .createHash("sha256")
    .update(Buffer.from(params.entryHashHex, "utf8"))
    .digest("hex");

  return {
    apiVersion: "0.0.1",
    kind: "hashedrekord",
    spec: {
      data: {
        hash: {
          algorithm: "sha256",
          value: signedDigestHex,
        },
      },
      signature: {
        content: params.signatureB64,
        publicKey: {
          content: Buffer.from(params.publicKeyPem, "utf8").toString("base64"),
        },
      },
    },
  };
}

/**
 * Anchors the latest unanchored `ledger_events` head hash into the public
 * Sigstore Rekor transparency log and persists the immutable checkpoint in
 * `public.ledger_anchors`.
 *
 * Handles Rekor network timeouts/errors gracefully without throwing.
 */
export async function anchorLatestLedgerHead(options?: {
  rekorEndpoint?: string;
}): Promise<RekorAnchorResult> {
  const service = getServiceClient();

  const [headRes, lastAnchorRes] = await Promise.all([
    service
      .from("ledger_events")
      .select("seq, entry_hash, signature_b64, signing_key_id")
      .order("seq", { ascending: false })
      .limit(1)
      .maybeSingle(),
    service
      .from("ledger_anchors")
      .select("id, to_seq, head_hash")
      .order("to_seq", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (headRes.error) {
    return {
      anchored: false,
      error: `Failed to read ledger head: ${headRes.error.message}`,
    };
  }

  const head = headRes.data;
  if (!head) {
    return { anchored: false, reason: "LEDGER_EMPTY" };
  }

  const lastAnchoredSeq = Number(lastAnchorRes.data?.to_seq ?? 0);
  const headSeq = Number(head.seq);

  if (headSeq <= lastAnchoredSeq) {
    return { anchored: false, reason: "NO_NEW_EVENTS" };
  }

  const fromSeq = lastAnchoredSeq + 1;

  let publicKeyPem: string;
  try {
    const keyInfo = await getPublicKeyPem();
    publicKeyPem = keyInfo.publicKeyPem;
  } catch (err) {
    return {
      anchored: false,
      error:
        err instanceof Error
          ? err.message
          : "Unable to load signing public key.",
    };
  }

  const body = buildRekorHashedRekordPayload({
    entryHashHex: head.entry_hash,
    signatureB64: head.signature_b64,
    publicKeyPem,
  });

  const endpoint =
    options?.rekorEndpoint ||
    process.env.REKOR_ENDPOINT ||
    DEFAULT_REKOR_ENDPOINT;

  let logIndex: number | null = null;
  let entryUuid: string | null = null;
  let inclusionProof: Record<string, unknown> | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REKOR_TIMEOUT_MS);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errText = (await res.text().catch(() => "")).slice(0, 300);
      return {
        anchored: false,
        error: `Sigstore Rekor returned HTTP ${res.status}: ${errText}`,
      };
    }

    const parsed = (await res.json()) as Record<
      string,
      {
        logIndex?: number;
        verification?: {
          inclusionProof?: Record<string, unknown>;
        };
      }
    >;

    const firstKey = Object.keys(parsed)[0];
    if (!firstKey) {
      return {
        anchored: false,
        error: "Sigstore Rekor returned an empty entry map.",
      };
    }

    entryUuid = firstKey;
    const entry = parsed[firstKey];
    logIndex = typeof entry?.logIndex === "number" ? entry.logIndex : null;
    inclusionProof = entry?.verification?.inclusionProof ?? null;
  } catch (err) {
    return {
      anchored: false,
      error:
        err instanceof Error
          ? `Sigstore Rekor request failed: ${err.message}`
          : "Sigstore Rekor request timed out.",
    };
  }

  const externalVerifyUrl =
    logIndex !== null
      ? `https://search.sigstore.dev/?logIndex=${logIndex}`
      : entryUuid
        ? `https://search.sigstore.dev/?hash=${entryUuid}`
        : null;

  const { data: saved, error: saveErr } = await service
    .from("ledger_anchors")
    .insert({
      from_seq: fromSeq,
      to_seq: headSeq,
      head_hash: head.entry_hash,
      anchor_provider: "SIGSTORE_REKOR",
      external_log_index: logIndex,
      external_entry_uuid: entryUuid,
      external_verify_url: externalVerifyUrl,
      inclusion_proof: inclusionProof as unknown as Json,
    })
    .select("*")
    .single();

  if (saveErr || !saved) {
    return {
      anchored: false,
      error: `Anchored on Rekor (logIndex=${logIndex}) but failed to save local checkpoint: ${saveErr?.message}`,
    };
  }

  return {
    anchored: true,
    anchor: {
      id: saved.id,
      fromSeq: Number(saved.from_seq),
      toSeq: Number(saved.to_seq),
      headHash: saved.head_hash,
      anchorProvider: saved.anchor_provider,
      externalLogIndex:
        saved.external_log_index !== null
          ? Number(saved.external_log_index)
          : null,
      externalEntryUuid: saved.external_entry_uuid,
      externalVerifyUrl: saved.external_verify_url,
      anchoredAt: saved.anchored_at,
    },
  };
}
