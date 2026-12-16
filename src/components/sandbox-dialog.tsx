"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  X,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Utensils,
  ReceiptText,
  ArrowUpRight,
  ChevronDown,
  ShieldAlert,
  Loader2,
  XCircle,
} from "lucide-react";
import { useApp } from "@/components/providers";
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

const SCENARIO_TABS: Array<{
  id: SandboxScenario;
  labelEn: string;
  labelFr: string;
  icon: typeof Utensils;
}> = [
  {
    id: "SIMULATE_DOLLAR_PLATE",
    labelEn: "$1 Meal Verified",
    labelFr: "Repas 1 $ Vérifié",
    icon: Utensils,
  },
  {
    id: "INFLATED_RECEIPT",
    labelEn: "Inflated Receipt",
    labelFr: "Reçu Gonflé",
    icon: AlertTriangle,
  },
  {
    id: "DUPLICATE_RECEIPT",
    labelEn: "Duplicate Blocked",
    labelFr: "Doublon Bloqué",
    icon: ReceiptText,
  },
  {
    id: "MINOR_QUARANTINE",
    labelEn: "Child Privacy Guard",
    labelFr: "Protection Enfant",
    icon: Lock,
  },
  {
    id: "FACE_BLUR",
    labelEn: "Face Blur + PII",
    labelFr: "Floutage + PII",
    icon: ShieldAlert,
  },
];

function normalizeTabScenario(s: SandboxScenario | null | undefined): SandboxScenario {
  if (!s || s === "CLEAN_DELIVERY") return "SIMULATE_DOLLAR_PLATE";
  if (s === "PRICE_ANOMALY") return "INFLATED_RECEIPT";
  if (s === "DUPLICATE_FRAUD") return "DUPLICATE_RECEIPT";
  return s;
}

export function SandboxDialog({
  open,
  initialScenario,
  onClose,
}: {
  open: boolean;
  initialScenario?: SandboxScenario | null;
  onClose: () => void;
}) {
  const { lang } = useApp();
  const isFr = lang === "fr";
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [activeScenario, setActiveScenario] = useState<SandboxScenario>(
    normalizeTabScenario(initialScenario)
  );
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SandboxResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runScenario = useCallback(async (scenario: SandboxScenario) => {
    const normalized = normalizeTabScenario(scenario);
    setActiveScenario(normalized);
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/sandbox/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenario: normalized }),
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
      const target = normalizeTabScenario(initialScenario);
      void Promise.resolve().then(() => void runScenario(target));
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, initialScenario, runScenario]);

  const variance = result?.auditReport?.price_band_variances?.[0] ?? null;
  const isBlocked = result?.auditStatus === "FLAGGED";
  const isReview = result?.auditStatus === "NEEDS_REVIEW";
  const isQuarantined = result?.safeguardingStatus === "QUARANTINED_MINORS";

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={titleId}
      className="m-auto w-[min(94vw,44rem)] max-h-[90vh] overflow-y-auto rounded-2xl bg-surface p-0 text-ink-900 shadow-2xl ring-1 ring-forest-900/10 dark:bg-dark-surface dark:text-zinc-100 dark:ring-white/10"
    >
      {/* Clean Header */}
      <div className="sticky top-0 z-10 flex items-center justify-between bg-receipt-bg px-5 py-4 text-white">
        <div>
          <h1 id={titleId} className="text-sm font-bold tracking-tight sm:text-base">
            {isFr ? "Démo interactive de vérification" : "Interactive Verification Demo"}
          </h1>
          <p className="mt-0.5 text-xs text-amber-100/70">
            {isFr
              ? "Choisissez un scénario pour voir comment Maliga audite les reçus et bloque la fraude."
              : "Pick a scenario to see how Maliga audits receipts, protects privacy, and blocks fraud."}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close demo"
          className="pressable rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sunburst cursor-pointer"
        >
          <X className="h-4.5 w-4.5" />
        </button>
      </div>

      <div className="space-y-4 p-5">
        {/* Single Clean Scenario Switcher (Clear Active State, Zero Rainbow Clutter) */}
        <div
          role="tablist"
          aria-label={isFr ? "Scénarios de test" : "Demo Scenarios"}
          className="flex flex-wrap gap-1.5 rounded-2xl bg-surface-sub p-1.5 dark:bg-dark-canvas"
        >
          {SCENARIO_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeScenario === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={running}
                onClick={() => void runScenario(tab.id)}
                className={`pressable inline-flex flex-1 basis-[calc(50%-0.375rem)] sm:basis-auto items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 cursor-pointer disabled:opacity-60 ${
                  active
                    ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                    : "text-ink-500 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-surface dark:hover:text-white"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? "text-sunburst dark:text-forest-900" : "opacity-75"
                  }`}
                />
                <span>{isFr ? tab.labelFr : tab.labelEn}</span>
              </button>
            );
          })}
        </div>

        {/* Loading State */}
        {running && (
          <div className="flex items-center justify-center gap-2.5 rounded-2xl bg-surface-sub/60 py-14 text-xs font-semibold text-ink-500 dark:bg-dark-canvas dark:text-zinc-300">
            <Loader2 className="h-4 w-4 animate-spin text-tangerine" />
            <span>
              {isFr
                ? "Exécution du pipeline d'audit et de protection…"
                : "Running real EXIF strip, redaction, and price-band audit…"}
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900">
            {error}
          </div>
        )}

        {/* Focused, Scannable Result Stage */}
        {result && !running && (
          <div className="space-y-4">
            {/* 1. Clear Outcome Banner */}
            <div
              className={`rounded-2xl p-4 ring-1 ring-inset ${
                isBlocked
                  ? "bg-rose-50/70 ring-rose-200 dark:bg-rose-950/35 dark:ring-rose-900"
                  : isQuarantined
                    ? "bg-indigo-50/70 ring-indigo-200 dark:bg-indigo-950/35 dark:ring-indigo-900"
                    : isReview
                      ? "bg-amber-50/80 ring-amber-200 dark:bg-amber-950/35 dark:ring-amber-900"
                      : "bg-emerald-50/70 ring-emerald-200 dark:bg-emerald-950/35 dark:ring-emerald-900"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {isBlocked ? (
                    <XCircle className="h-4.5 w-4.5 text-status-flagged" />
                  ) : isQuarantined ? (
                    <Lock className="h-4.5 w-4.5 text-status-safeguarding" />
                  ) : isReview ? (
                    <AlertTriangle className="h-4.5 w-4.5 text-status-review" />
                  ) : (
                    <ShieldCheck className="h-4.5 w-4.5 text-status-verified" />
                  )}
                  <span className="text-sm font-bold text-ink-900 dark:text-white">
                    {isBlocked
                      ? isFr
                        ? "Bloqué — Reçu déjà utilisé"
                        : "Blocked — Duplicate Receipt Caught"
                      : isQuarantined
                        ? isFr
                          ? "Photo bloquée — Mineur protégé"
                          : "Photo Withheld — Child Privacy Protected"
                        : variance
                          ? isFr
                            ? "En attente — Écart de prix détecté"
                            : "Held for Review — Price Variance Notice"
                          : isFr
                            ? "Vérifié — Certificat émis"
                            : "Verified — Proof Sealed"}
                  </span>
                </div>
                <span className="rounded-full bg-surface/80 px-2.5 py-0.5 text-[10px] font-semibold text-ink-500 ring-1 ring-inset ring-forest-900/10 dark:bg-dark-surface dark:text-zinc-400 dark:ring-white/10">
                  {isFr ? "Simulation isolée" : "Demo simulation"}
                </span>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-ink-600 dark:text-zinc-300">
                {isFr ? result.gate5.reasoningFr : result.gate5.reasoningEn}
              </p>

              {/* Focused Price-Band Breakdown (only when Inflated Receipt fires) */}
              {variance && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-3.5 py-2.5 text-xs ring-1 ring-inset ring-amber-300/70 dark:bg-dark-surface dark:ring-amber-800">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                      PRICE_VARIANCE_ALERT · {variance.region}
                    </span>
                    <p className="mt-0.5 font-semibold text-ink-900 dark:text-white">
                      {variance.item} →{" "}
                      <span className="tabular-mono">
                        {variance.submitted_unit_price_xaf} XAF/{variance.standard_unit}
                      </span>{" "}
                      <span className="font-normal text-ink-500">
                        (max {variance.band_max_xaf} XAF/{variance.standard_unit})
                      </span>
                    </p>
                  </div>
                  <span className="tabular-mono rounded-full bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                    +{variance.variance_pct}%
                  </span>
                </div>
              )}
            </div>

            {/* 2. Real Visual Proof Output (Immediately Visible Above the Fold) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-inset ring-forest-900/10 dark:bg-dark-canvas dark:ring-white/10">
                {result.gate3.sanitizedSupplyPreviewDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={result.gate3.sanitizedSupplyPreviewDataUrl}
                    alt="Sanitized supply output"
                    className="h-40 w-full object-cover"
                  />
                ) : (
                  <div className="flex h-40 flex-col items-center justify-center bg-indigo-50/70 p-4 text-center dark:bg-indigo-950/35">
                    <Lock className="h-6 w-6 text-status-safeguarding" />
                    <p className="mt-2 text-xs font-bold text-status-safeguarding">
                      {isFr
                        ? "Image bloquée (mineur détecté)"
                        : "Supply photo withheld (minor detected)"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-500 dark:text-zinc-400">
                      {isFr
                        ? "Jamais publiée sur le registre public"
                        : "Never published to the public ledger"}
                    </p>
                  </div>
                )}
                <div className="flex items-center justify-between px-3 py-2 text-[11px] text-ink-500 dark:text-zinc-400">
                  <span className="font-semibold text-ink-900 dark:text-zinc-200">
                    {isFr ? "Photo fournitures" : "Supply Photo"}
                  </span>
                  <span>
                    {result.safeguardingStatus === "REDACTED_FACES"
                      ? isFr
                        ? "Visage flouté · GPS retiré"
                        : "Face blurred · GPS stripped"
                      : isQuarantined
                        ? isFr
                          ? "Quarantaine active"
                          : "Quarantined"
                        : isFr
                          ? "GPS retiré · 0 visage"
                          : "GPS stripped · 0 faces"}
                  </span>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-inset ring-forest-900/10 dark:bg-dark-canvas dark:ring-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={result.gate3.sanitizedReceiptPreviewDataUrl}
                  alt="Redacted receipt output"
                  className="h-40 w-full object-cover"
                />
                <div className="flex items-center justify-between px-3 py-2 text-[11px] text-ink-500 dark:text-zinc-400">
                  <span className="font-semibold text-ink-900 dark:text-zinc-200">
                    {isFr ? "Reçu anonymisé" : "Redacted Receipt"}
                  </span>
                  <span>
                    {isFr
                      ? "Téléphone & nom masqués"
                      : "Phone & cashier redacted"}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Compact 4-Check Verification Strip (No Duplicate Telemetry Cards) */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                {
                  label: isFr ? "Calcul & date" : "Math & Date",
                  ok: result.auditReport?.layer1_math_forensic.passed ?? true,
                  value: result.auditReport?.layer1_math_forensic.passed
                    ? isFr
                      ? "Exact"
                      : "Exact"
                    : "Mismatch",
                },
                {
                  label: isFr ? "Anti-doublon" : "Uniqueness",
                  ok: !result.gate2.flaggedAsDuplicate,
                  value: result.gate2.flaggedAsDuplicate
                    ? `${Math.round(result.gate2.duplicateMaxSimilarity * 100)}% match`
                    : isFr
                      ? "Unique"
                      : "Unique",
                },
                {
                  label: isFr ? "Prix locaux" : "Local Prices",
                  ok: !variance,
                  value: variance
                    ? `+${variance.variance_pct}%`
                    : isFr
                      ? "Conforme"
                      : "In band",
                },
                {
                  label: isFr ? "Vie privée" : "Privacy",
                  ok: !isQuarantined,
                  value: isQuarantined
                    ? isFr
                      ? "Quarantaine"
                      : "Quarantined"
                    : result.safeguardingStatus === "REDACTED_FACES"
                      ? isFr
                        ? "Flouté"
                        : "Blurred"
                      : isFr
                        ? "Protégé"
                        : "Clean",
                },
              ].map((check) => (
                <div
                  key={check.label}
                  className="flex items-center gap-2 rounded-xl bg-surface-sub/80 px-3 py-2 text-xs dark:bg-dark-canvas"
                >
                  {check.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-status-verified" />
                  ) : (
                    <AlertTriangle
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isBlocked
                          ? "text-status-flagged"
                          : isQuarantined
                            ? "text-status-safeguarding"
                            : "text-status-review"
                      }`}
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-[10px] text-ink-500 dark:text-zinc-400">
                      {check.label}
                    </p>
                    <p className="tabular-mono truncate font-bold text-ink-900 dark:text-white">
                      {check.value}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* 4. Certificate CTA + Optional Collapsed Technical Audit Details */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <details className="group flex-1 text-xs text-ink-500 dark:text-zinc-400">
                <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-semibold hover:text-ink-900 dark:hover:text-white">
                  <ChevronDown className="h-3.5 w-3.5 transition-transform duration-150 group-open:rotate-180" />
                  {isFr
                    ? "Voir les détails techniques (EXIF, SHA-256, score IA)"
                    : "Technical audit details (EXIF, SHA-256, AI score)"}
                </summary>
                <div className="mt-2.5 space-y-1.5 rounded-xl bg-surface-sub/70 p-3 text-[11px] dark:bg-dark-canvas">
                  <p>
                    EXIF before: <strong>{String(result.gate1.rawExifPresentBefore)}</strong> → after sharp:{" "}
                    <strong>{String(result.gate1.exifPresentAfter)}</strong> ·{" "}
                    pgvector max:{" "}
                    <strong className="tabular-mono">
                      {(result.gate2.duplicateMaxSimilarity * 100).toFixed(1)}%
                    </strong>
                    {result.auditReport && (
                      <>
                        {" "}· 4-Layer Score:{" "}
                        <strong className="tabular-mono">
                          {result.auditReport.overall_confidence_score}/100
                        </strong>
                      </>
                    )}
                  </p>
                  <p className="tabular-mono break-all text-[10px] opacity-80">
                    Supply SHA-256: {result.gate1.supplySha256}
                  </p>
                  {result.gate5.certificateHash && (
                    <p className="tabular-mono break-all text-[10px] opacity-80">
                      Certificate SHA-256: {result.gate5.certificateHash}
                    </p>
                  )}
                </div>
              </details>

              {result.persistedDemoCertificateUrl && (
                <Link
                  href={result.persistedDemoCertificateUrl}
                  onClick={onClose}
                  className="pressable inline-flex shrink-0 items-center gap-1.5 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white hover:bg-forest-950"
                >
                  {isFr ? "Ouvrir le certificat" : "Open Live Certificate"}
                  <ArrowUpRight className="h-3.5 w-3.5 text-sunburst" />
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
