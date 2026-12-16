"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  CopyCheck,
  X,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Utensils,
  ReceiptText,
  ArrowUpRight,
} from "lucide-react";
import { useApp } from "@/components/providers";
import { StatusPill } from "@/components/app-shell";

import type { AuditReport } from "@/lib/receipt-audit";

interface SandboxResult {
  scenario: string;
  deliveryId: string;
  isDemo: boolean;
  is_demo_simulation?: boolean;
  persistedDemoCertificateUrl?: string | null;
  auditReport?: AuditReport;
  auditStatus: "VERIFIED" | "NEEDS_REVIEW" | "FLAGGED";
  safeguardingStatus: "CLEAN" | "REDACTED_FACES" | "QUARANTINED_MINORS";
  gate1: {
    rawExifPresentBefore: boolean;
    exifPresentAfter: boolean;
    exifStripped: boolean;
    supplySha256: string;
    receiptSha256: string;
  };
  gate2: {
    duplicateMaxSimilarity: number;
    hasExactHashCollision?: boolean;
    threshold: number;
    flaggedAsDuplicate: boolean;
  };
  gate3: {
    facesDetected: boolean;
    minorsSuspected: boolean;
    sanitizedSupplyPublished: boolean;
    sanitizedSupplyPreviewDataUrl: string | null;
    sanitizedReceiptPreviewDataUrl: string;
  };
  gate4: {
    priceVarianceFlags: unknown[];
    benchmarkRegion: string;
  };
  gate5: {
    auditStatus: "VERIFIED" | "NEEDS_REVIEW" | "FLAGGED";
    certificateHash: string | null;
    verifiedAt: string | null;
    reasoningEn: string;
    reasoningFr: string;
  };
}

export type SandboxScenario =
  | "SIMULATE_DOLLAR_PLATE"
  | "CLEAN_DELIVERY"
  | "DUPLICATE_FRAUD"
  | "DUPLICATE_RECEIPT"
  | "INFLATED_RECEIPT"
  | "PRICE_ANOMALY"
  | "MINOR_QUARANTINE"
  | "FACE_BLUR";

export function SandboxDialog({
  open,
  initialScenario,
  onClose,
}: {
  open: boolean;
  initialScenario?: SandboxScenario | null;
  onClose: () => void;
}) {
  const { lang, t } = useApp();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SandboxResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runScenario = useCallback(async (scenario: SandboxScenario) => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/sandbox/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenario }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as SandboxResult;
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation failed.");
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      if (initialScenario) {
        void Promise.resolve().then(() => void runScenario(initialScenario));
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, initialScenario, runScenario]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={titleId}
      className="m-auto w-[min(94vw,52rem)] max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-ink-900 shadow-2xl dark:border-dark-border dark:bg-dark-surface dark:text-zinc-100"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-receipt-bg px-6 py-4 text-white dark:border-dark-border">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-5 w-5 text-emerald-400" />
          <div>
            <h1 id={titleId} className="text-base font-bold tracking-tight">
              {t.ledger.sandboxBannerTitle}
            </h1>
            <p className="text-xs text-zinc-400">
              {lang === "fr"
                ? "Exécution isolée (sharp + 5 étapes) — aucune donnée pilote modifiée"
                : "Isolated execution (real sharp + 5-gate rules) — zero impact on live pilot totals"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sandbox"
          className="rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="space-y-5 p-6">
        {/* Highlighted 1-Click Zero-Login $1 Plate Judge Demo */}
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50/80 p-4 dark:border-emerald-800 dark:bg-emerald-950/40 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <Utensils className="mt-0.5 h-5 w-5 shrink-0 text-status-verified" />
            <div>
              <p className="text-xs font-bold text-ink-900 dark:text-white">
                {lang === "fr"
                  ? "Simuler un Repas à 1 $ (Démo Jury · Sans Connexion)"
                  : "Simulate $1 Plate (Judge Demo · Zero Login Wall)"}
              </p>
              <p className="text-[11px] text-ink-500 dark:text-zinc-400">
                {lang === "fr"
                  ? "Marqué is_demo=true — génère un vrai certificat SHA-256 vérifiable sans polluer les statistiques pilotes."
                  : "Flagged is_demo=true — mints a real verifiable SHA-256 certificate without polluting live pilot stats."}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => void runScenario("SIMULATE_DOLLAR_PLATE")}
            className="shrink-0 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white hover:bg-forest-950 cursor-pointer disabled:opacity-50"
          >
            {lang === "fr" ? "Simuler Repas 1 $" : "Simulate $1 Plate"}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <button
            type="button"
            disabled={running}
            onClick={() => void runScenario("CLEAN_DELIVERY")}
            className="flex flex-col items-start gap-1 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-left transition hover:border-emerald-400 dark:border-emerald-900 dark:bg-emerald-950/40 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4 text-status-verified" />
            <span className="text-xs font-bold text-ink-900 dark:text-white">
              {t.ledger.sandboxClean}
            </span>
            <span className="text-[11px] text-ink-500 dark:text-zinc-400">
              EXIF strip · Normal XAF
            </span>
          </button>

          <button
            type="button"
            disabled={running}
            onClick={() => void runScenario("DUPLICATE_RECEIPT")}
            className="flex flex-col items-start gap-1 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-left transition hover:border-rose-400 dark:border-rose-900 dark:bg-rose-950/40 cursor-pointer disabled:opacity-50"
          >
            <ReceiptText className="h-4 w-4 text-status-flagged" />
            <span className="text-xs font-bold text-ink-900 dark:text-white">
              {lang === "fr" ? "Reçu Dupliqué Bloqué" : "Duplicate Receipt Block"}
            </span>
            <span className="text-[11px] text-ink-500 dark:text-zinc-400">
              SHA-256 + pgvector block
            </span>
          </button>

          <button
            type="button"
            disabled={running}
            onClick={() => void runScenario("INFLATED_RECEIPT")}
            className="flex flex-col items-start gap-1 rounded-xl border border-amber-300 bg-amber-50/85 p-3 text-left transition hover:border-amber-500 dark:border-amber-800 dark:bg-amber-950/50 cursor-pointer disabled:opacity-50"
          >
            <AlertTriangle className="h-4 w-4 text-status-review" />
            <span className="text-xs font-bold text-ink-900 dark:text-white">
              {lang === "fr" ? "Tester un Reçu Gonflé" : "Test Inflated Receipt"}
            </span>
            <span className="text-[11px] text-ink-500 dark:text-zinc-400">
              1 sac riz 50kg @ 36,000 XAF (720/kg)
            </span>
          </button>

          <button
            type="button"
            disabled={running}
            onClick={() => void runScenario("DUPLICATE_FRAUD")}
            className="flex flex-col items-start gap-1 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-left transition hover:border-rose-400 dark:border-rose-900 dark:bg-rose-950/40 cursor-pointer disabled:opacity-50"
          >
            <CopyCheck className="h-4 w-4 text-status-flagged" />
            <span className="text-xs font-bold text-ink-900 dark:text-white">
              {t.ledger.sandboxDuplicate}
            </span>
            <span className="text-[11px] text-ink-500 dark:text-zinc-400">
              pgvector ≥ 0.90 catch
            </span>
          </button>

          <button
            type="button"
            disabled={running}
            onClick={() => void runScenario("MINOR_QUARANTINE")}
            className="flex flex-col items-start gap-1 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-left transition hover:border-indigo-400 dark:border-indigo-900 dark:bg-indigo-950/40 cursor-pointer disabled:opacity-50"
          >
            <Lock className="h-4 w-4 text-status-safeguarding" />
            <span className="text-xs font-bold text-ink-900 dark:text-white">
              {t.ledger.sandboxMinor}
            </span>
            <span className="text-[11px] text-ink-500 dark:text-zinc-400">
              Hard quarantine · 0 leak
            </span>
          </button>

          <button
            type="button"
            disabled={running}
            onClick={() => void runScenario("FACE_BLUR")}
            className="flex flex-col items-start gap-1 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-left transition hover:border-amber-400 dark:border-amber-900 dark:bg-amber-950/40 cursor-pointer disabled:opacity-50"
          >
            <ShieldAlert className="h-4 w-4 text-status-review" />
            <span className="text-xs font-bold text-ink-900 dark:text-white">
              {lang === "fr" ? "Floutage Visage + PII" : "Adult Face Blur + PII"}
            </span>
            <span className="text-[11px] text-ink-500 dark:text-zinc-400">
              sharp blur + dark bar
            </span>
          </button>
        </div>

        {running && (
          <div className="rounded-xl border border-border bg-surface-sub p-4 text-center text-sm font-semibold text-forest-900 dark:border-dark-border dark:bg-dark-canvas dark:text-emerald-400">
            {t.ledger.sandboxRunning}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {result && !running && (
          <div className="space-y-4 rounded-2xl border border-border bg-canvas p-4 dark:border-dark-border dark:bg-dark-canvas">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusPill status={result.auditStatus} />
                <StatusPill status={result.safeguardingStatus} />
              </div>
              <span className="tabular-mono text-xs text-ink-500 dark:text-zinc-400">
                ID: {result.deliveryId.slice(0, 8)}
              </span>
            </div>

            <p className="text-sm leading-relaxed text-ink-900 dark:text-zinc-200">
              {lang === "fr" ? result.gate5.reasoningFr : result.gate5.reasoningEn}
            </p>

            {/* Non-Accusatory PRICE_VARIANCE_ALERT & Itemized Unit-Normalization Breakdown */}
            {result.auditReport &&
              result.auditReport.price_band_variances.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/85 p-3.5 dark:border-amber-800 dark:bg-amber-950/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-950 dark:bg-amber-900 dark:text-amber-200">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      PRICE_VARIANCE_ALERT
                    </span>
                    <span className="tabular-mono rounded-full border border-amber-300 bg-white/80 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:border-amber-800 dark:bg-dark-surface dark:text-amber-200">
                      is_demo_simulation = true
                    </span>
                  </div>
                  {result.auditReport.price_band_variances.map((v, idx) => (
                    <div
                      key={`${v.commodity_key}-${idx}`}
                      className="rounded-lg border border-amber-200 bg-white/90 p-3 text-xs dark:border-amber-900/70 dark:bg-dark-surface"
                    >
                      <p className="font-semibold text-amber-950 dark:text-amber-200">
                        {lang === "fr" ? v.notice_fr : v.notice_en}
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-ink-600 dark:text-zinc-300 sm:grid-cols-4">
                        <div>
                          <span className="block text-[10px] uppercase text-ink-500">
                            {lang === "fr" ? "Article" : "Item"}
                          </span>
                          <strong className="text-ink-900 dark:text-white">
                            {v.item}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-ink-500">
                            {lang === "fr" ? "Normalisé" : "Normalized Unit"}
                          </span>
                          <strong className="tabular-mono text-ink-900 dark:text-white">
                            {v.normalized_qty} {v.standard_unit} ·{" "}
                            {v.submitted_unit_price_xaf} XAF/{v.standard_unit}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-ink-500">
                            {v.region} {lang === "fr" ? "Plafond" : "Band Max"}
                          </span>
                          <strong className="tabular-mono text-ink-900 dark:text-white">
                            {v.band_min_xaf}–{v.band_max_xaf} XAF/{v.standard_unit}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-ink-500">
                            {lang === "fr" ? "Écart" : "Variance"}
                          </span>
                          <strong className="tabular-mono text-status-review">
                            +{v.variance_pct}%
                          </strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

            {/* 4-Layer Triangulated Confidence Strip */}
            {result.auditReport && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-border bg-surface p-2.5 text-[11px] dark:border-dark-border dark:bg-dark-surface">
                  <span className="block text-[10px] font-bold uppercase text-ink-500">
                    L1 · Math & Date
                  </span>
                  <strong
                    className={
                      result.auditReport.layer1_math_forensic.passed
                        ? "text-status-verified"
                        : "text-status-review"
                    }
                  >
                    {result.auditReport.layer1_math_forensic.passed
                      ? "Exact Match"
                      : result.auditReport.layer1_math_forensic.flags.join(", ")}
                  </strong>
                </div>
                <div className="rounded-xl border border-border bg-surface p-2.5 text-[11px] dark:border-dark-border dark:bg-dark-surface">
                  <span className="block text-[10px] font-bold uppercase text-ink-500">
                    L2 · Dedup
                  </span>
                  <strong
                    className={
                      result.auditReport.layer2_deduplication.passed
                        ? "text-status-verified"
                        : "text-status-flagged"
                    }
                  >
                    {result.auditReport.layer2_deduplication.passed
                      ? "Unique"
                      : "Duplicate Caught"}
                  </strong>
                </div>
                <div className="rounded-xl border border-border bg-surface p-2.5 text-[11px] dark:border-dark-border dark:bg-dark-surface">
                  <span className="block text-[10px] font-bold uppercase text-ink-500">
                    L3 · Cross-Modal
                  </span>
                  <strong className="text-ink-900 dark:text-white">
                    {result.auditReport.layer3_cross_modal.visual_match_confidence}
                  </strong>
                </div>
                <div className="rounded-xl border border-border bg-surface p-2.5 text-[11px] dark:border-dark-border dark:bg-dark-surface">
                  <span className="block text-[10px] font-bold uppercase text-ink-500">
                    L4 · Confidence
                  </span>
                  <strong className="tabular-mono text-forest-900 dark:text-sunburst">
                    {result.auditReport.overall_confidence_score}/100
                  </strong>
                </div>
              </div>
            )}

            {/* 5-Gate Telemetry Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface p-3 dark:border-dark-border dark:bg-dark-surface">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <CheckCircle2 className="h-3.5 w-3.5 text-status-verified" />
                  Gate 1 · EXIF & SHA-256
                </div>
                <p className="mt-1 text-xs text-ink-500 dark:text-zinc-400">
                  Raw EXIF before: <strong>{String(result.gate1.rawExifPresentBefore)}</strong> → After sharp:{" "}
                  <strong>{String(result.gate1.exifPresentAfter)}</strong>
                </p>
                <p className="tabular-mono mt-1 truncate text-[11px] text-ink-500">
                  {result.gate1.supplySha256}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-surface p-3 dark:border-dark-border dark:bg-dark-surface">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  {result.gate2.flaggedAsDuplicate ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-status-flagged" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-status-verified" />
                  )}
                  Gate 2 · pgvector Cosine Similarity
                </div>
                <p className="tabular-mono mt-1 text-xs text-ink-500 dark:text-zinc-400">
                  Max similarity:{" "}
                  <strong>{(result.gate2.duplicateMaxSimilarity * 100).toFixed(1)}%</strong>{" "}
                  (threshold: 90.0%)
                </p>
              </div>
            </div>

            {/* Sanitized Media Output Preview */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface p-3 dark:border-dark-border dark:bg-dark-surface">
                <p className="mb-2 text-xs font-bold">
                  {lang === "fr" ? "Sortie Photo Fournitures (Publique)" : "Public Supply Output"}
                </p>
                {result.gate3.sanitizedSupplyPreviewDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={result.gate3.sanitizedSupplyPreviewDataUrl}
                    alt="Sanitized supply output"
                    className="h-36 w-full rounded-lg border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-36 flex-col items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50/70 p-4 text-center dark:border-indigo-900 dark:bg-indigo-950/40">
                    <Lock className="h-6 w-6 text-status-safeguarding" />
                    <p className="mt-1.5 text-xs font-bold text-status-safeguarding">
                      {t.ledger.quarantinedPlaceholderTitle}
                    </p>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-surface p-3 dark:border-dark-border dark:bg-dark-surface">
                <p className="mb-2 text-xs font-bold">
                  {lang === "fr"
                    ? "Reçu Anonymisé (Barre PII Noire)"
                    : "Redacted Receipt Output (PII Dark Bar)"}
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={result.gate3.sanitizedReceiptPreviewDataUrl}
                  alt="Redacted receipt output"
                  className="h-36 w-full rounded-lg border border-border object-cover"
                />
              </div>
            </div>

            {result.gate5.certificateHash && (
              <div className="space-y-2 rounded-xl bg-receipt-bg p-3.5 text-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                    Gate 5 · Immutable Certificate SHA-256 (is_demo=true)
                  </p>
                  {result.persistedDemoCertificateUrl && (
                    <Link
                      href={result.persistedDemoCertificateUrl}
                      onClick={onClose}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 text-[11px] font-bold text-receipt-bg hover:bg-emerald-400"
                    >
                      Open Live Certificate & Hash Check
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
                <p className="tabular-mono break-all text-xs text-zinc-200">
                  {result.gate5.certificateHash}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
