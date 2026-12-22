import crypto from "node:crypto";
import type { Json } from "@/db.types";
import { getServiceClient } from "@/lib/amplify-server";
import { canonicalJson } from "@/lib/verification-pipeline";
import { signDigest, verifySignatureWithPem } from "@/lib/ledger/signer";

export type LedgerEventType =
  | "PLEDGE_LOGGED"
  | "PROOF_SUBMITTED"
  | "PROOF_VERIFIED"
  | "PROOF_NEEDS_REVIEW"
  | "PROOF_FLAGGED"
  | "ADMIN_OVERRIDE"
  | "PLEDGE_OVERDUE";

export type LedgerEntityType =
  | "FUNDING_PLEDGE"
  | "DELIVERY_PROOF"
  | "ORGANIZATION";

export interface LedgerEventRow {
  seq: number;
  id: string;
  event_type: LedgerEventType;
  entity_type: LedgerEntityType;
  entity_id: string;
  certificate_hash: string | null;
  payload: Record<string, unknown>;
  canonical_payload: string;
  prev_hash: string;
  entry_hash: string;
  signing_key_id: string;
  signature_b64: string;
  event_timestamp: string;
}

const FORBIDDEN_PII_KEYS = new Set([
  "raw_supply_s3_key",
  "raw_receipt_s3_key",
  "rawSupplyS3Key",
  "rawReceiptS3Key",
  "director_name_private",
  "director_phone_private",
  "director_email_private",
  "street_address_private",
  "external_ref_id",
  "externalRefId",
  "donor_org_name",
  "donorOrgName",
  "donor_email",
  "email",
  "phone",
  "momo_number",
  "bank_account_number",
]);

/**
 * Defense-in-depth PII sanitizer: recursively strips forbidden private fields
 * before anything is canonicalized and sealed into the immutable hash chain.
 */
export function sanitizeLedgerPayload(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => sanitizeLedgerPayload(v));
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_PII_KEYS.has(k)) continue;
    clean[k] = sanitizeLedgerPayload(v);
  }
  return clean;
}

/**
 * Deterministic hash chain digest:
 * `SHA-256(prev_hash || '|' || canonical_payload || '|' || event_timestamp_iso)`
 */
export function computeLedgerEntryHash(params: {
  prevHash: string;
  canonicalPayload: string;
  eventTimestampIso: string;
}): string {
  const normalizedTs = new Date(params.eventTimestampIso).toISOString();
  const preimage = `${params.prevHash}|${params.canonicalPayload}|${normalizedTs}`;
  return crypto.createHash("sha256").update(preimage, "utf8").digest("hex");
}

export interface AppendLedgerEventInput {
  eventType: LedgerEventType;
  entityType: LedgerEntityType;
  entityId: string;
  certificateHash?: string | null;
  payload: Record<string, unknown>;
  eventTimestamp?: Date;
}

/**
 * Concurrency-safe, advisory-locked append to `public.ledger_events`.
 * Retries automatically on `LEDGER_HEAD_CONFLICT` (40001) so concurrent
 * verification/pledge requests NEVER fork the cryptographic hash chain.
 */
export async function appendLedgerEvent(
  input: AppendLedgerEventInput
): Promise<{
  seq: number;
  id: string;
  prevHash: string;
  entryHash: string;
  signingKeyId: string;
  signatureB64: string;
  eventTimestamp: string;
}> {
  const service = getServiceClient();
  const sanitized = sanitizeLedgerPayload(input.payload) as Record<
    string,
    unknown
  >;
  const canonicalPayload = canonicalJson(sanitized);

  const maxAttempts = 10;
  let lastError: string = "Unknown ledger append error";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const headRes = await service.rpc("get_ledger_head_locked");
    if (headRes.error) {
      throw new Error(`Failed to read ledger head: ${headRes.error.message}`);
    }
    const headRow = Array.isArray(headRes.data) ? headRes.data[0] : headRes.data;
    const prevHash = headRow?.head_hash || "GENESIS";

    const eventTimestampIso = (input.eventTimestamp ?? new Date()).toISOString();
    const entryHash = computeLedgerEntryHash({
      prevHash,
      canonicalPayload,
      eventTimestampIso,
    });

    const { signingKeyId, signatureB64 } = await signDigest(entryHash);

    const insertRes = await service.rpc("insert_ledger_event_locked", {
      p_event_type: input.eventType,
      p_entity_type: input.entityType,
      p_entity_id: input.entityId,
      p_certificate_hash: (input.certificateHash ?? null) as unknown as string,
      p_payload: sanitized as unknown as Json,
      p_canonical_payload: canonicalPayload,
      p_expected_prev_hash: prevHash,
      p_entry_hash: entryHash,
      p_signing_key_id: signingKeyId,
      p_signature_b64: signatureB64,
      p_event_timestamp: eventTimestampIso,
    });

    if (!insertRes.error) {
      const inserted = Array.isArray(insertRes.data)
        ? insertRes.data[0]
        : insertRes.data;
      if (!inserted) {
        throw new Error("insert_ledger_event_locked returned no row.");
      }
      return {
        seq: Number(inserted.seq),
        id: inserted.id,
        prevHash: inserted.prev_hash,
        entryHash: inserted.entry_hash,
        signingKeyId: inserted.signing_key_id,
        signatureB64: inserted.signature_b64,
        eventTimestamp: new Date(inserted.event_timestamp).toISOString(),
      };
    }

    lastError = insertRes.error.message;
    const isConflict =
      lastError.includes("LEDGER_HEAD_CONFLICT") ||
      lastError.includes("transient backend condition") ||
      insertRes.error.code === "P0001" ||
      insertRes.error.code === "40001";

    if (!isConflict) {
      throw new Error(`Ledger append failed: ${lastError}`);
    }

    // Backoff with jitter before retrying against the new head hash
    await new Promise((r) => setTimeout(r, 15 + Math.floor(Math.random() * 40)));
  }

  throw new Error(
    `Ledger append exceeded ${maxAttempts} concurrency retries: ${lastError}`
  );
}

/**
 * Safe non-blocking wrapper for pipeline/route wiring: logs loudly on failure
 * (e.g. missing KMS key in an unconfigured env) without crashing user flows.
 */
export async function safeAppendLedgerEvent(
  input: AppendLedgerEventInput
): Promise<Awaited<ReturnType<typeof appendLedgerEvent>> | null> {
  try {
    return await appendLedgerEvent(input);
  } catch (err) {
    console.error("[Maliga][Ledger] Failed to append ledger event:", {
      eventType: input.eventType,
      entityId: input.entityId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export interface ChainVerificationFailure {
  seq: number;
  reason: string;
}

export interface ChainVerificationSummary {
  ok: boolean;
  checkedCount: number;
  brokenLinks: number;
  invalidSignatures: number;
  payloadMismatches: number;
  failures: ChainVerificationFailure[];
}

/**
 * Pure, deterministic verifier over an ordered slice of `ledger_events` rows.
 * Checks canonical payload fidelity, entry_hash recomputation, prev_hash
 * continuity, and ECDSA P-256 signature validity.
 */
export function verifyLedgerChainSlice(params: {
  events: LedgerEventRow[];
  publicKeyPem: string | null;
  expectedInitialPrevHash?: string;
}): ChainVerificationSummary {
  const failures: ChainVerificationFailure[] = [];
  let brokenLinks = 0;
  let invalidSignatures = 0;
  let payloadMismatches = 0;

  const sorted = [...params.events].sort((a, b) => Number(a.seq) - Number(b.seq));

  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i];
    const seq = Number(row.seq);

    // 1. Canonical payload must match stored jsonb payload
    const recomputedCanonical = canonicalJson(row.payload ?? {});
    if (recomputedCanonical !== row.canonical_payload) {
      payloadMismatches += 1;
      failures.push({
        seq,
        reason: "CANONICAL_PAYLOAD_MISMATCH",
      });
    }

    // 2. Entry hash must match SHA-256(prev_hash | canonical_payload | event_timestamp_iso)
    const recomputedHash = computeLedgerEntryHash({
      prevHash: row.prev_hash,
      canonicalPayload: row.canonical_payload,
      eventTimestampIso: row.event_timestamp,
    });
    if (recomputedHash !== row.entry_hash) {
      brokenLinks += 1;
      failures.push({
        seq,
        reason: "ENTRY_HASH_MISMATCH",
      });
    }

    // 3. Chain continuity: seq 1 must link to GENESIS; subsequent rows link to prev entry_hash
    if (seq === 1) {
      if (row.prev_hash !== "GENESIS") {
        brokenLinks += 1;
        failures.push({ seq, reason: "GENESIS_PREV_HASH_INVALID" });
      }
    } else if (i > 0) {
      const prevRow = sorted[i - 1];
      if (
        Number(prevRow.seq) === seq - 1 &&
        row.prev_hash !== prevRow.entry_hash
      ) {
        brokenLinks += 1;
        failures.push({ seq, reason: "PREV_HASH_CHAIN_BROKEN" });
      }
    } else if (
      params.expectedInitialPrevHash &&
      row.prev_hash !== params.expectedInitialPrevHash
    ) {
      brokenLinks += 1;
      failures.push({ seq, reason: "PREV_HASH_CHAIN_BROKEN" });
    }

    // 4. ECDSA P-256 signature verification
    if (params.publicKeyPem) {
      const sigOk = verifySignatureWithPem({
        entryHashHex: row.entry_hash,
        signatureB64: row.signature_b64,
        publicKeyPem: params.publicKeyPem,
      });
      if (!sigOk) {
        invalidSignatures += 1;
        failures.push({ seq, reason: "INVALID_ECDSA_SIGNATURE" });
      }
    }
  }

  return {
    ok: failures.length === 0,
    checkedCount: sorted.length,
    brokenLinks,
    invalidSignatures,
    payloadMismatches,
    failures,
  };
}
