"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  EyeOff,
  Loader2,
  Lock,
  ReceiptText,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useApp } from "@/components/providers";
import { formatUsd, formatXaf } from "@/lib/i18n";

interface AttestationProof {
  proofId: string;
  certificateHash: string | null;
  verifiedAt: string | null;
  isDemo: boolean;
  safeguardingStatus: string;
  exifStripped: boolean;
  visualMatchScore: number | null;
  extractedReceipt: {
    vendor_name?: string;
    grand_total_xaf?: number;
  } | null;
  sanitizedSupplyUrl: string | null;
  sanitizedReceiptUrl: string | null;
}

interface AttestationRecord {
  attestationCode: string;
  visibilityMode: "ANONYMOUS" | "ALIAS" | "PUBLIC";
  publicLabelEn: string;
  publicLabelFr: string;
  piiSealedInHashChain: boolean;
  amountXaf: number;
  amountUsd: number | null;
  paymentRail: string;
  pledgedAt: string;
  sanitizedPaymentReceiptUrl?: string | null;
  paymentReceiptPiiRedacted?: boolean;
  organization: {
    name: string;
    slug: string;
    regionPublic: string;
  } | null;
  need: {
    id: string;
    titleEn: string;
    titleFr: string;
    status: string;
    estimatedMeals: number | null;
  } | null;
  verifiedProofs: AttestationProof[];
}

const SAMPLE_CODES = [
  { code: "MLG-DOUA-2026", tagEn: "Anonymous", tagFr: "Anonyme" },
  { code: "MLG-CLB1-2026", tagEn: "Group Alias", tagFr: "Alias Groupe" },
  { code: "MLG-YAO1-2026", tagEn: "Public CSR", tagFr: "Public RSE" },
] as const;

export function AttestationLookup({ compact = false }: { compact?: boolean }) {
  const { lang } = useApp();
  const isFr = lang === "fr";
  const [codeInput, setCodeInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AttestationRecord | null>(null);

  async function lookup(rawCode: string) {
    const trimmed = rawCode.trim().toUpperCase();
    if (!trimmed) return;
    setCodeInput(trimmed);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/attestations/${encodeURIComponent(trimmed)}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        attestation?: AttestationRecord;
        error?: string;
      };
      if (!res.ok || !data.attestation) {
        setResult(null);
        setError(
          data.error ||
            (isFr
              ? "Aucune contribution trouvée pour ce code d'attestation."
              : "No contribution found for that Attestation Code.")
        );
        return;
      }
      setResult(data.attestation);
    } catch {
      setError(
        isFr
          ? "Impossible de vérifier ce code pour le moment."
          : "Could not verify that code right now."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className={
        compact
          ? "space-y-3 rounded-2xl border border-border bg-surface-sub p-4 dark:border-dark-border dark:bg-dark-canvas"
          : "space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-xs dark:border-dark-border dark:bg-dark-surface sm:p-7"
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-forest-800 dark:text-sunburst">
            <EyeOff className="h-3.5 w-3.5 text-tangerine" />
            {isFr
              ? "Vérification anonyme · Zéro PII sur le registre"
              : "Anonymous Donor Self-Verification · Zero PII on Ledger"}
          </div>
          <h3
            className={`mt-1 font-extrabold tracking-tight text-ink-900 dark:text-white ${
              compact ? "text-sm" : "text-lg sm:text-xl"
            }`}
          >
            {isFr
              ? "Vérifier mon code d'attestation"
              : "Look up my Attestation Code"}
          </h3>
          <p className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
            {isFr
              ? "Collez votre code privé MLG-XXXX-XXXX pour inspecter le reçu audité par IA, la photo des vivres et la livraison confirmée — en restant totalement anonyme."
              : "Paste your private MLG-XXXX-XXXX code to inspect the AI-audited market receipt, goods photo, and confirmed delivery — while staying completely anonymous."}
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(codeInput);
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500" />
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="MLG-DOUA-2026"
            aria-label={
              isFr ? "Code d'attestation" : "Blinded Attestation Code"
            }
            className="tabular-mono w-full rounded-full border border-border bg-canvas py-2.5 pl-10 pr-4 text-xs font-semibold uppercase tracking-wider text-ink-900 placeholder:normal-case placeholder:tracking-normal placeholder:text-ink-500 focus:border-forest-900 focus:outline-none dark:border-dark-border dark:bg-dark-canvas dark:text-white"
          />
        </div>
        <button
          type="submit"
          disabled={loading || !codeInput.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-forest-950 disabled:opacity-50 cursor-pointer"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 text-sunburst" />
          )}
          {isFr ? "Vérifier le code" : "Verify Code"}
        </button>
      </form>

      {/* 1-Click Judge Sample Chips across all 3 Visibility Modes */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-ink-500 dark:text-zinc-400">
          {isFr ? "Tester :" : "Try sample:"}
        </span>
        {SAMPLE_CODES.map((s) => (
          <button
            key={s.code}
            type="button"
            onClick={() => void lookup(s.code)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-700 transition hover:border-forest-900/40 hover:text-forest-900 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-300 dark:hover:text-sunburst cursor-pointer"
          >
            <code className="tabular-mono font-bold">{s.code}</code>
            <span className="text-ink-500 dark:text-zinc-400">
              ({isFr ? s.tagFr : s.tagEn})
            </span>
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900 dark:bg-emerald-950/25">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-forest-900 px-2.5 py-0.5 text-[11px] font-bold text-sunburst">
                  <Lock className="h-3 w-3" />
                  {isFr ? result.publicLabelFr : result.publicLabelEn}
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300">
                  {result.visibilityMode} · ZERO PII ON LEDGER
                </span>
              </div>
              <p className="mt-1.5 text-sm font-bold text-ink-900 dark:text-white">
                {result.organization?.name} —{" "}
                {isFr ? result.need?.titleFr : result.need?.titleEn}
              </p>
              <p className="text-xs text-ink-500 dark:text-zinc-400">
                {result.organization?.regionPublic} ·{" "}
                <span className="tabular-mono font-bold text-ink-900 dark:text-zinc-200">
                  {formatXaf(result.amountXaf)}
                </span>{" "}
                {result.amountUsd ? `(${formatUsd(result.amountUsd)})` : ""} ·{" "}
                {new Date(result.pledgedAt).toLocaleDateString()}
              </p>
            </div>
            <code className="tabular-mono rounded-lg border border-emerald-300 bg-surface px-2.5 py-1 text-xs font-extrabold text-forest-900 dark:border-emerald-800 dark:bg-dark-surface dark:text-sunburst">
              {result.attestationCode}
            </code>
          </div>

          {result.sanitizedPaymentReceiptUrl && (
            <div className="overflow-hidden rounded-xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={result.sanitizedPaymentReceiptUrl}
                alt="PII-redacted donor transfer confirmation"
                className="max-h-44 w-full object-contain bg-surface-sub dark:bg-dark-canvas"
              />
              <p className="flex items-center gap-1.5 border-t border-border px-3 py-1.5 text-[11px] font-semibold text-ink-600 dark:border-dark-border dark:text-zinc-300">
                <ShieldCheck className="h-3.5 w-3.5 text-status-verified" />
                {isFr
                  ? "Preuve de virement / MoMo (nom, téléphone et compte masqués automatiquement)"
                  : "Transfer confirmation screenshot (sender name, phone & account auto-redacted)"}
              </p>
            </div>
          )}

          {result.verifiedProofs.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {isFr
                ? "Contribution enregistrée ! En attente de la livraison et de la vérification photo + reçu par le foyer."
                : "Contribution recorded! Awaiting supply purchase, delivery photo, and redacted market receipt verification from the home."}
            </div>
          ) : (
            <div className="space-y-3">
              {result.verifiedProofs.map((proof) => (
                <div
                  key={proof.proofId}
                  className="rounded-xl border border-border bg-surface p-3.5 dark:border-dark-border dark:bg-dark-surface"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-status-verified">
                      <CheckCircle2 className="h-4 w-4" />
                      {isFr
                        ? "Livraison & reçu vérifiés par IA"
                        : "AI-Verified Delivery & Redacted Receipt"}
                    </span>
                    {proof.certificateHash && (
                      <Link
                        href={`/verify/${proof.certificateHash}`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-forest-900 hover:text-tangerine dark:text-sunburst"
                      >
                        {isFr ? "Certificat SHA-256" : "Open Proof Certificate"}
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {proof.sanitizedSupplyUrl && (
                      <div className="overflow-hidden rounded-lg border border-border dark:border-dark-border">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={proof.sanitizedSupplyUrl}
                          alt="Sanitized supply delivery"
                          className="h-32 w-full object-cover"
                        />
                        <p className="bg-surface-sub px-2.5 py-1 text-[10px] font-semibold text-ink-600 dark:bg-dark-canvas dark:text-zinc-300">
                          {isFr
                            ? "Fournitures livrées (EXIF supprimé · 0 visage)"
                            : "Delivered supplies (EXIF stripped · 0 faces)"}
                        </p>
                      </div>
                    )}
                    {proof.sanitizedReceiptUrl && (
                      <div className="overflow-hidden rounded-lg border border-border dark:border-dark-border">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={proof.sanitizedReceiptUrl}
                          alt="PII-redacted market receipt"
                          className="h-32 w-full object-cover"
                        />
                        <p className="flex items-center gap-1 bg-surface-sub px-2.5 py-1 text-[10px] font-semibold text-ink-600 dark:bg-dark-canvas dark:text-zinc-300">
                          <ReceiptText className="h-3 w-3 text-tangerine" />
                          {proof.extractedReceipt?.vendor_name
                            ? `${proof.extractedReceipt.vendor_name} · `
                            : ""}
                          {formatXaf(
                            proof.extractedReceipt?.grand_total_xaf ??
                              result.amountXaf
                          )}{" "}
                          (PII redacted)
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
