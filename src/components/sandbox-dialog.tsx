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
    labelEn: "Verified Delivery",
    labelFr: "Livraison vérifiée",
    icon: Utensils,
  },
  {
    id: "INFLATED_RECEIPT",
    labelEn: "Unusual Price",
    labelFr: "Prix inhabituel",
    icon: AlertTriangle,
  },
  {
    id: "DUPLICATE_RECEIPT",
    labelEn: "Reused Receipt",
    labelFr: "Reçu réutilisé",
    icon: ReceiptText,
  },
  {
    id: "MINOR_QUARANTINE",
    labelEn: "Child Privacy",
    labelFr: "Protection enfant",
    icon: Lock,
  },
  {
    id: "FACE_BLUR",
    labelEn: "Face & Phone Mask",
    labelFr: "Visage & téléphone",
    icon: ShieldAlert,
  },
];

function normalizeTabScenario(
  s: SandboxScenario | null | undefined
): SandboxScenario {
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
  const { lang, t } = useApp();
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
      setError(err instanceof Error ? err.message : "Test could not run.");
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
          <h1
            id={titleId}
            className="text-sm font-bold tracking-tight sm:text-base"
          >
            {isFr ? "Tester une vérification" : "Try a live check"}
          </h1>
          <p className="mt-0.5 text-xs text-amber-100/70">
            {isFr
              ? "Voyez comment Maliga vérifie les reçus, repère les prix anormaux et protège la vie privée."
              : "See how Maliga checks receipts, catches reused photos, and protects privacy."}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close test"
          className="pressable rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sunburst cursor-pointer"
        >
          <X className="h-4.5 w-4.5" />
        </button>
      </div>

      <div className="space-y-4 p-5">
        {/* Clean Scenario Switcher */}
        <div
          role="tablist"
          aria-label={isFr ? "Exemples" : "Test Examples"}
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
            <span>{t.ledger.sandboxRunning}</span>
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
            {/* 1. Plain Outcome Banner */}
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
                        ? "En attente de contrôle — Ce reçu a déjà été utilisé"
                        : "Paused for check — This receipt was used before"
                      : isQuarantined
                        ? isFr
                          ? "Photo masquée — Protection des enfants active"
                          : "Photo hidden — Child privacy protected"
                        : variance
                          ? isFr
                            ? "En cours de vérification — Prix plus élevé que d'habitude"
                            : "Being double-checked — Price higher than usual"
                          : isFr
                            ? "Vérifié — Reçu prêt à être partagé"
                            : "Verified — Delivery receipt ready"}
                  </span>
                </div>
                <span className="rounded-full bg-surface/80 px-2.5 py-0.5 text-[10px] font-semibold text-ink-500 ring-1 ring-inset ring-forest-900/10 dark:bg-dark-surface dark:text-zinc-400 dark:ring-white/10">
                  {isFr ? "Exemple démo" : "Sample test"}
                </span>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-ink-600 dark:text-zinc-300">
                {isBlocked
                  ? isFr
                    ? "Maliga a repéré que cette photo de reçu correspond à une livraison précédente et l'a bloquée automatiquement."
                    : "Maliga noticed this receipt photo matches an earlier delivery and paused it automatically."
                  : isQuarantined
                    ? isFr
                      ? "Un enfant a été détecté sur la photo. Elle n'est jamais publiée, seul le reçu vérifié reste visible."
                      : "A child was detected in the photo. It is kept private automatically so only the verified receipt is shown."
                    : variance
                      ? isFr
                        ? "Le prix unitaire dépasse les tarifs habituels du marché local. Notre équipe vérifie le reçu avant de le valider."
                        : "The unit price is higher than usual local market prices, so our team is double-checking the receipt."
                      : isFr
                        ? "Photo originale, reçu conforme aux articles livrés, prix normal du marché et données personnelles masquées."
                        : "Original photo, receipt matches the delivered items, fair local market price, and personal details hidden."}
              </p>

              {/* Focused Price Breakdown */}
              {variance && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-3.5 py-2.5 text-xs ring-1 ring-inset ring-amber-300/70 dark:bg-dark-surface dark:ring-amber-800">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                      {isFr ? "Écart de prix local" : "Local Price Notice"} ·{" "}
                      {variance.region}
                    </span>
                    <p className="mt-0.5 font-semibold text-ink-900 dark:text-white">
                      {variance.item} →{" "}
                      <span className="tabular-mono">
                        {variance.submitted_unit_price_xaf} XAF/
                        {variance.standard_unit}
                      </span>{" "}
                      <span className="font-normal text-ink-500">
                        ({isFr ? "habituel max" : "typical max"}{" "}
                        {variance.band_max_xaf} XAF/{variance.standard_unit})
                      </span>
                    </p>
                  </div>
                  <span className="tabular-mono rounded-full bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                    +{variance.variance_pct}%
                  </span>
                </div>
              )}
            </div>

            {/* 2. Real Visual Proof Output */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-inset ring-forest-900/10 dark:bg-dark-canvas dark:ring-white/10">
                {result.gate3.sanitizedSupplyPreviewDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={result.gate3.sanitizedSupplyPreviewDataUrl}
                    alt="Checked supply photo"
                    className="h-40 w-full object-cover"
                  />
                ) : (
                  <div className="flex h-40 flex-col items-center justify-center bg-indigo-50/70 p-4 text-center dark:bg-indigo-950/35">
                    <Lock className="h-6 w-6 text-status-safeguarding" />
                    <p className="mt-2 text-xs font-bold text-status-safeguarding">
                      {isFr
                        ? "Photo masquée par sécurité"
                        : "Photo hidden for child safety"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-500 dark:text-zinc-400">
                      {isFr
                        ? "Jamais montrée au public"
                        : "Never shown publicly"}
                    </p>
                  </div>
                )}
                <div className="flex items-center justify-between px-3 py-2 text-[11px] text-ink-500 dark:text-zinc-400">
                  <span className="font-semibold text-ink-900 dark:text-zinc-200">
                    {isFr ? "Photo des articles" : "Supply Photo"}
                  </span>
                  <span>
                    {result.safeguardingStatus === "REDACTED_FACES"
                      ? isFr
                        ? "Visages masqués"
                        : "Faces blurred"
                      : isQuarantined
                        ? isFr
                          ? "Gardée privée"
                          : "Kept private"
                        : isFr
                          ? "Lieu & visages masqués"
                          : "Location & faces hidden"}
                  </span>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-inset ring-forest-900/10 dark:bg-dark-canvas dark:ring-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={result.gate3.sanitizedReceiptPreviewDataUrl}
                  alt="Checked receipt photo"
                  className="h-40 w-full object-cover"
                />
                <div className="flex items-center justify-between px-3 py-2 text-[11px] text-ink-500 dark:text-zinc-400">
                  <span className="font-semibold text-ink-900 dark:text-zinc-200">
                    {isFr ? "Photo du reçu" : "Checked Receipt"}
                  </span>
                  <span>
                    {isFr
                      ? "Téléphone & nom masqués"
                      : "Phone & name hidden"}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Plain 4-Check Strip */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                {
                  label: isFr ? "Calcul du reçu" : "Receipt Math",
                  ok: result.auditReport?.layer1_math_forensic.passed ?? true,
                  value: result.auditReport?.layer1_math_forensic.passed
                    ? isFr
                      ? "Exact"
                      : "Exact"
                    : isFr
                      ? "À vérifier"
                      : "Check needed",
                },
                {
                  label: isFr ? "Photo originale" : "Original Photo",
                  ok: !result.gate2.flaggedAsDuplicate,
                  value: result.gate2.flaggedAsDuplicate
                    ? isFr
                      ? "Déjà vue"
                      : "Used before"
                    : isFr
                      ? "Originale"
                      : "Original",
                },
                {
                  label: isFr ? "Prix du marché" : "Market Price",
                  ok: !variance,
                  value: variance
                    ? `+${variance.variance_pct}%`
                    : isFr
                      ? "Normal"
                      : "Fair price",
                },
                {
                  label: isFr ? "Sécurité" : "Privacy",
                  ok: !isQuarantined,
                  value: isQuarantined
                    ? isFr
                      ? "Masquée"
                      : "Hidden"
                    : result.safeguardingStatus === "REDACTED_FACES"
                      ? isFr
                        ? "Flouté"
                        : "Blurred"
                      : isFr
                        ? "Protégé"
                        : "Protected",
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

            {/* 4. Receipt CTA + Collapsed Technical Proof Drawer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <details className="group flex-1 text-xs text-ink-500 dark:text-zinc-400">
                <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-semibold hover:text-ink-900 dark:hover:text-white">
                  <ChevronDown className="h-3.5 w-3.5 transition-transform duration-150 group-open:rotate-180" />
                  {t.cert.technicalDrawerTitle}
                </summary>
                <div className="mt-2.5 space-y-1.5 rounded-xl bg-surface-sub/70 p-3 text-[11px] dark:bg-dark-canvas">
                  <p>{isFr ? result.gate5.reasoningFr : result.gate5.reasoningEn}</p>
                  <p>
                    EXIF stripped:{" "}
                    <strong>{String(result.gate1.exifStripped)}</strong> ·
                    Similarity:{" "}
                    <strong className="tabular-mono">
                      {(result.gate2.duplicateMaxSimilarity * 100).toFixed(1)}%
                    </strong>
                    {result.auditReport && (
                      <>
                        {" "}
                        · Score:{" "}
                        <strong className="tabular-mono">
                          {result.auditReport.overall_confidence_score}/100
                        </strong>
                      </>
                    )}
                  </p>
                  <p className="tabular-mono break-all text-[10px] opacity-80">
                    Supply digest: {result.gate1.supplySha256}
                  </p>
                  {result.gate5.certificateHash && (
                    <p className="tabular-mono break-all text-[10px] opacity-80">
                      Certificate digest: {result.gate5.certificateHash}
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
                  {t.ledger.viewCertificate}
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
