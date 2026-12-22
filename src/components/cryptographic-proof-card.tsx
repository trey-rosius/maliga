"use client";

import React, { useEffect, useState } from "react";
import {
  Anchor,
  CheckCircle2,
  ExternalLink,
  Fingerprint,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useApp } from "@/components/providers";

interface LedgerEventClientRow {
  seq: number;
  id: string;
  event_type: string;
  entity_type: string;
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

interface AnchorRecord {
  id: string;
  fromSeq: number;
  toSeq: number;
  headHash: string;
  anchorProvider: string;
  externalLogIndex: number | null;
  externalEntryUuid: string | null;
  externalVerifyUrl: string | null;
  anchoredAt: string;
}

interface LedgerVerifyApiResponse {
  ok: boolean;
  totalEvents: number;
  publicKeyUrl: string;
  certificateLedger?: {
    found: boolean;
    event: LedgerEventClientRow | null;
    anchor: AnchorRecord | null;
    timeline: LedgerEventClientRow[];
  };
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = window.atob(b64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function pemToSpkiArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  const bytes = base64ToUint8Array(b64);
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

function derSignatureToP1363(der: Uint8Array): ArrayBuffer {
  if (der.length < 8 || der[0] !== 0x30) {
    throw new Error("Invalid ASN.1 DER signature header");
  }
  let offset = 2;
  if (der[1] & 0x80) {
    offset = 2 + (der[1] & 0x7f);
  }
  if (der[offset] !== 0x02) throw new Error("Invalid DER INTEGER tag for r");
  const rLen = der[offset + 1];
  const rRaw = der.subarray(offset + 2, offset + 2 + rLen);
  offset = offset + 2 + rLen;

  if (der[offset] !== 0x02) throw new Error("Invalid DER INTEGER tag for s");
  const sLen = der[offset + 1];
  const sRaw = der.subarray(offset + 2, offset + 2 + sLen);

  const out = new Uint8Array(64);
  const rTrim =
    rRaw[0] === 0x00 && rRaw.length > 32
      ? rRaw.subarray(rRaw.length - 32)
      : rRaw;
  const sTrim =
    sRaw[0] === 0x00 && sRaw.length > 32
      ? sRaw.subarray(sRaw.length - 32)
      : sRaw;

  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out.buffer;
}

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function CryptographicProofCard({
  certificateHash,
}: {
  certificateHash: string;
}) {
  const { lang } = useApp();
  const isFr = lang === "fr";
  const [data, setData] = useState<LedgerVerifyApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifyingClient, setVerifyingClient] = useState(false);
  const [clientResult, setClientResult] = useState<{
    status: "VERIFIED" | "FAILED";
    hashMatched: boolean;
    signatureVerified: boolean;
    durationMs: number;
    detail?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/v1/ledger/verify?certificateHash=${encodeURIComponent(certificateHash)}`,
          { cache: "no-store" }
        );
        if (res.ok && !cancelled) {
          setData((await res.json()) as LedgerVerifyApiResponse);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [certificateHash]);

  const entry = data?.certificateLedger?.event ?? null;
  const anchor = data?.certificateLedger?.anchor ?? null;
  const timeline = data?.certificateLedger?.timeline ?? [];

  async function verifyInBrowser() {
    if (!entry) return;
    setVerifyingClient(true);
    setClientResult(null);
    const t0 = performance.now();

    try {
      // 1. Independently fetch public ECDSA P-256 key from /.well-known/trust-key.pem
      const keyRes = await fetch("/.well-known/trust-key.pem", {
        cache: "no-store",
      });
      if (!keyRes.ok) {
        throw new Error(`Could not fetch public key (HTTP ${keyRes.status})`);
      }
      const pem = await keyRes.text();
      const spkiBuffer = pemToSpkiArrayBuffer(pem);

      const cryptoKey = await window.crypto.subtle.importKey(
        "spki",
        spkiBuffer,
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"]
      );

      // 2. Independently recompute SHA-256(prev_hash | canonical_payload | event_timestamp_iso)
      const normalizedTs = new Date(entry.event_timestamp).toISOString();
      const preimage = `${entry.prev_hash}|${entry.canonical_payload}|${normalizedTs}`;
      const preimageBytes = new TextEncoder().encode(preimage);
      const digestBuffer = await window.crypto.subtle.digest(
        "SHA-256",
        preimageBytes
      );
      const recomputedHash = bytesToHex(digestBuffer);
      const hashMatched = recomputedHash === entry.entry_hash;

      // 3. Independently verify ECDSA P-256 SHA-256 signature over utf8(entry_hash)
      const derBytes = base64ToUint8Array(entry.signature_b64);
      const p1363Sig = derSignatureToP1363(derBytes);
      const messageBytes = new TextEncoder().encode(entry.entry_hash);

      const signatureVerified = await window.crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        cryptoKey,
        p1363Sig,
        messageBytes
      );

      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      setClientResult({
        status: hashMatched && signatureVerified ? "VERIFIED" : "FAILED",
        hashMatched,
        signatureVerified,
        durationMs,
      });
    } catch (err) {
      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      setClientResult({
        status: "FAILED",
        hashMatched: false,
        signatureVerified: false,
        durationMs,
        detail:
          err instanceof Error ? err.message : "Browser verification failed.",
      });
    } finally {
      setVerifyingClient(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-xs dark:border-dark-border dark:bg-dark-surface">
      <div className="topo-espresso flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-white">
        <div className="flex items-center gap-2">
          <Fingerprint className="h-4.5 w-4.5 text-sunburst" />
          <div>
            <h2 className="text-sm font-extrabold tracking-tight">
              {isFr
                ? "Preuve d'intégrité cryptographique (Registre immuable)"
                : "Cryptographic Integrity Proof (Append-Only Ledger)"}
            </h2>
            <p className="text-[11px] text-amber-100/75">
              {isFr
                ? "Chaîne SHA-256 signée ECDSA P-256 · Vérifiable localement dans votre navigateur"
                : "ECDSA P-256 signed SHA-256 hash chain · Independently verifiable in your browser"}
            </p>
          </div>
        </div>

        <a
          href="/.well-known/trust-key.pem"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-semibold text-amber-100 hover:bg-white/20"
        >
          <KeyRound className="h-3 w-3 text-sunburst" />
          trust-key.pem
          <ExternalLink className="h-2.5 w-2.5" />
        </a>
      </div>

      <div className="space-y-4 p-5">
        {loading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-ink-500 dark:text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-tangerine" />
            {isFr
              ? "Lecture du journal cryptographique…"
              : "Loading append-only ledger proof…"}
          </div>
        ) : !entry ? (
          <p className="text-xs text-ink-500 dark:text-zinc-400">
            {isFr
              ? "Ce certificat de démonstration précède le journal cryptographique séquentiel. Toutes les nouvelles soumissions génèrent automatiquement une entrée signée ECDSA P-256."
              : "This seeded demo certificate predates the append-only ledger sequence. Every new pledge, proof submission, and verdict automatically seals a signed ECDSA P-256 entry here."}
          </p>
        ) : (
          <>
            {/* Key Chain Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-surface-sub p-3 dark:bg-dark-canvas">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                  {isFr ? "Séquence immuable" : "Immutable Sequence"}
                </span>
                <p className="tabular-mono mt-0.5 text-base font-extrabold text-ink-900 dark:text-white">
                  #{entry.seq}
                </p>
              </div>
              <div className="rounded-xl bg-surface-sub p-3 dark:bg-dark-canvas sm:col-span-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                  {isFr ? "Clé de signature (KMS / P-256)" : "Signing Key ID (KMS / P-256)"}
                </span>
                <p className="tabular-mono mt-0.5 truncate text-xs font-bold text-ink-900 dark:text-sunburst">
                  {entry.signing_key_id}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-border bg-canvas p-3.5 text-xs dark:border-dark-border dark:bg-dark-canvas sm:grid-cols-2">
              <div>
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                  prev_hash
                </span>
                <code className="tabular-mono mt-0.5 block break-all text-[11px] text-ink-600 dark:text-zinc-400">
                  {entry.prev_hash}
                </code>
              </div>
              <div>
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                  entry_hash
                </span>
                <code className="tabular-mono mt-0.5 block break-all text-[11px] font-semibold text-ink-900 dark:text-zinc-100">
                  {entry.entry_hash}
                </code>
              </div>
            </div>

            {/* Client-Side Browser Web Crypto Verification Button & Result */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-sub/60 p-3.5 dark:border-dark-border dark:bg-dark-canvas">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-ink-900 dark:text-white">
                  {isFr
                    ? "Vérification locale zéro-confiance (Web Crypto API)"
                    : "Zero-Trust Local Verification (Browser Web Crypto API)"}
                </p>
                <p className="text-[11px] text-ink-500 dark:text-zinc-400">
                  {isFr
                    ? "Télécharge /.well-known/trust-key.pem et exécute crypto.subtle.verify directement dans votre navigateur."
                    : "Fetches /.well-known/trust-key.pem and runs window.crypto.subtle.verify locally without trusting our server."}
                </p>
              </div>

              <button
                type="button"
                disabled={verifyingClient}
                onClick={() => void verifyInBrowser()}
                className="pressable inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white hover:bg-forest-950 disabled:opacity-60 dark:bg-sunburst dark:text-forest-900 cursor-pointer"
              >
                {verifyingClient ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sunburst dark:text-forest-900" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-sunburst dark:text-forest-900" />
                )}
                {verifyingClient
                  ? isFr
                    ? "Vérification locale…"
                    : "Verifying locally…"
                  : isFr
                    ? "Vérifier indépendamment dans le navigateur"
                    : "Verify Independently in Browser"}
              </button>
            </div>

            {clientResult && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs font-semibold ${
                  clientResult.status === "VERIFIED"
                    ? "border border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {clientResult.status === "VERIFIED" ? (
                    <CheckCircle2 className="h-4 w-4 text-status-verified" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-status-flagged" />
                  )}
                  {clientResult.status === "VERIFIED"
                    ? isFr
                      ? "Signature ECDSA P-256 & Chaîne de hachage vérifiées localement ✓"
                      : "Signature & Hash Chain Verified Locally ✓"
                    : clientResult.detail ||
                      (isFr
                        ? "Échec de la vérification cryptographique locale"
                        : "Local cryptographic verification failed")}
                </span>
                <span className="tabular-mono text-[11px] opacity-80">
                  SHA-256: {clientResult.hashMatched ? "OK" : "FAIL"} · ECDSA:{" "}
                  {clientResult.signatureVerified ? "OK" : "FAIL"} ·{" "}
                  {clientResult.durationMs}ms
                </span>
              </div>
            )}

            {/* Sigstore Rekor External Anchor */}
            {anchor && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sunburst/60 bg-sunburst-soft/60 px-4 py-3 text-xs dark:border-sunburst/30 dark:bg-amber-950/35">
                <div className="flex items-center gap-2">
                  <Anchor className="h-4 w-4 text-forest-900 dark:text-sunburst" />
                  <div>
                    <p className="font-bold text-ink-900 dark:text-white">
                      {isFr
                        ? `Ancré publiquement sur Sigstore Rekor · Index #${anchor.externalLogIndex ?? "—"}`
                        : `Externally Anchored on Sigstore Rekor · Log Index #${anchor.externalLogIndex ?? "—"}`}
                    </p>
                    <p className="tabular-mono text-[11px] text-ink-500 dark:text-zinc-300">
                      Seq #{anchor.fromSeq}–#{anchor.toSeq} ·{" "}
                      {new Date(anchor.anchoredAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                {anchor.externalVerifyUrl && (
                  <a
                    href={anchor.externalVerifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-full bg-forest-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-forest-950 dark:bg-sunburst dark:text-forest-900"
                  >
                    search.sigstore.dev
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            {/* Append-Only Event Timeline */}
            {timeline.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                  {isFr
                    ? "Chronologie immuable des événements"
                    : "Append-Only Event Timeline"}
                </p>
                <ol className="space-y-1.5">
                  {timeline.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-sub/80 px-3 py-2 text-xs dark:bg-dark-canvas"
                    >
                      <div className="flex items-center gap-2">
                        <span className="tabular-mono rounded bg-forest-900 px-1.5 py-0.5 text-[10px] font-bold text-sunburst">
                          #{ev.seq}
                        </span>
                        <span className="font-bold text-ink-900 dark:text-white">
                          {ev.event_type}
                        </span>
                        <code className="tabular-mono hidden text-[10px] text-ink-500 sm:inline dark:text-zinc-400">
                          {ev.entry_hash.slice(0, 14)}…
                        </code>
                      </div>
                      <span className="tabular-mono text-[11px] text-ink-500 dark:text-zinc-400">
                        {new Date(ev.event_timestamp).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
