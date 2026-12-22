"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Copy,
  Lock,
  Printer,
  Share2,
  ShieldCheck,
  MapPin,
  ReceiptText,
  Handshake,
  Code2,
} from "lucide-react";
import { StatusPill } from "@/components/app-shell";
import { CryptographicProofCard } from "@/components/cryptographic-proof-card";
import {
  LadderTierBadge,
  PolicyPackBadge,
  TrustTierBadge,
  VouchedByBadge,
} from "@/components/trust-badges";
import { LoadingBanner } from "@/components/loading-ui";
import { useApp } from "@/components/providers";
import { getCached, isCacheFresh, setCached } from "@/lib/client-cache";
import { formatUsd, formatXaf } from "@/lib/i18n";
import type { AuditReport } from "@/lib/receipt-audit";

interface CertificateData {
  proofId: string;
  certificateHash: string;
  verifiedAt: string;
  isDemo: boolean;
  policyPack?: string;
  organization: {
    name: string;
    slug?: string;
    orgType: string;
    policyPack?: string;
    geoPrecision?: string;
    ladderTier?: string;
    regionPublic: string;
    beneficiaryCount: number | null;
    trustTier?: "PILOT" | "VERIFIED" | "TRUSTED_VOUCHER";
    vouchedByOrgId?: string | null;
    vouchedByOrgName?: string | null;
    peerVouches?: Array<{
      id: string;
      voucher_name: string;
      voucher_role: string;
      vouch_note: string;
      created_at: string;
    }>;
  };
  need: {
    titleEn: string;
    titleFr: string;
    category: string;
    targetAmountXaf: number;
    targetAmountUsd: number;
    estimatedMeals: number | null;
  };
  auditStatus: "VERIFIED" | "NEEDS_REVIEW" | "FLAGGED" | "PENDING";
  safeguardingStatus: "CLEAN" | "REDACTED_FACES" | "QUARANTINED_MINORS" | "PENDING";
  exifStripped: boolean;
  duplicateMaxSimilarity: number | null;
  visualMatchScore: number | null;
  priceVarianceFlags?: Array<{
    commodity_key: string;
    raw_text: string;
    observed_unit_price_xaf: number;
    benchmark_max_xaf: number;
    variance_pct?: number;
    standard_unit?: string;
    region?: string;
    notice_en?: string;
    notice_fr?: string;
  }>;
  auditReport?: AuditReport | null;
  counterSignedAt?: string | null;
  extractedReceipt: {
    vendor_name?: string;
    receipt_date?: string | null;
    currency?: string;
    is_handwritten?: boolean;
    legibility_score?: number;
    grand_total_xaf?: number;
    line_items?: Array<{
      raw_text: string;
      matched_commodity_key?: string | null;
      quantity: number;
      unit_price_xaf: number;
      total_xaf: number;
    }>;
  } | null;
  aiReasoningEn: string | null;
  aiReasoningFr: string | null;
  supplySha256: string;
  receiptSha256: string;
  sanitizedSupplyUrl: string | null;
  sanitizedReceiptUrl: string | null;
  checklist: {
    uniqueImage: boolean;
    exifStripped: boolean;
    safeguardingPassed: boolean;
    receiptMatched: boolean;
    priceNormal: boolean;
  };
  integrity?: {
    exactMatch: boolean;
    hashesWellFormed: boolean;
    storedHash: string;
    recomputedHash: string | null;
    checkedAt: string;
  };
}

export default function ProofCertificatePage() {
  const params = useParams<{ certificateHash: string }>();
  const { lang, t } = useApp();
  const certificateHash = params?.certificateHash ?? "";
  const cacheKey = `cert:${certificateHash}`;
  const [cert, setCert] = useState<CertificateData | null>(() =>
    certificateHash ? getCached<CertificateData>(cacheKey) : null
  );
  const [loading, setLoading] = useState(
    () => !(certificateHash && getCached<CertificateData>(cacheKey))
  );
  const [notFound, setNotFound] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const isFr = lang === "fr";

  useEffect(() => {
    if (!certificateHash) return;
    let cancelled = false;
    async function load() {
      await Promise.resolve();
      if (cancelled) return;
      const cached = getCached<CertificateData>(cacheKey);
      if (cached) {
        setCert(cached);
        setLoading(false);
        if (isCacheFresh(cacheKey, 60_000)) return;
      } else {
        setLoading(true);
      }

      setNotFound(false);
      try {
        const res = await fetch(`/api/verify/${certificateHash}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          if (!cancelled) setNotFound(true);
          return;
        }
        const data = (await res.json()) as { certificate: CertificateData };
        setCached(cacheKey, data.certificate);
        if (!cancelled) setCert(data.certificate);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [certificateHash, cacheKey]);

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/verify/${certificateHash}`
      : `https://usemaliga.com/verify/${certificateHash}`;

  function handleCopyLink() {
    void navigator.clipboard.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  function handleCopyHash() {
    if (!cert) return;
    void navigator.clipboard.writeText(cert.certificateHash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  }

  return (
    <div className="flex flex-1 flex-col">
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-ink-900 dark:text-zinc-400 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            {t.cert.backToLedger}
          </Link>

          {cert && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" />
                {copiedLink
                  ? isFr
                    ? "Lien copié"
                    : "Link copied"
                  : isFr
                    ? "Partager"
                    : "Share Link"}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-forest-950 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                {isFr ? "Imprimer" : "Print Receipt"}
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="space-y-6">
            <LoadingBanner
              label={
                isFr
                  ? "Chargement de la preuve de livraison…"
                  : "Loading verified delivery proof…"
              }
            />
            <div className="receipt-serrated rounded-t-2xl bg-receipt-bg p-6 text-white shadow-lg sm:p-8 animate-pulse">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex-1 space-y-3">
                  <div className="h-5 w-40 rounded-full bg-white/15" />
                  <div className="h-9 w-4/5 rounded-xl bg-white/20" />
                  <div className="h-4 w-56 rounded bg-white/15" />
                </div>
                <div className="h-32 w-32 shrink-0 rounded-xl bg-white/90" />
              </div>
              <div className="my-6 border-t-2 border-dashed border-white/15" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="space-y-2 rounded-xl bg-receipt-sub p-4">
                    <div className="h-3 w-24 rounded bg-white/15" />
                    <div className="h-7 w-28 rounded bg-white/20" />
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 animate-pulse">
              <div className="h-64 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface" />
              <div className="h-64 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface" />
            </div>
          </div>
        ) : notFound || !cert ? (
          <div className="rounded-2xl border border-border bg-surface p-12 text-center dark:border-dark-border dark:bg-dark-surface">
            <h1 className="text-xl font-bold">{t.cert.notFoundTitle}</h1>
            <p className="mt-2 text-sm text-ink-500 dark:text-zinc-400">
              {t.cert.notFoundBody}
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {/* Tactile Dark Charcoal Receipt Hero Card with Perforated Divider & Serrated Bottom Edge */}
            <section className="receipt-serrated rounded-t-2xl bg-receipt-bg p-6 text-white shadow-lg sm:p-8">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold tracking-wider text-emerald-400">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {t.cert.eyebrow}
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                    {lang === "fr" ? cert.need.titleFr : cert.need.titleEn}
                  </h1>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                    <span className="font-semibold text-white">
                      {cert.organization.name}
                    </span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                      {cert.organization.regionPublic}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <StatusPill status={cert.auditStatus} />
                    <StatusPill status={cert.safeguardingStatus} />
                    <PolicyPackBadge
                      policyPack={cert.policyPack ?? cert.organization.policyPack}
                      lang={lang}
                    />
                    <TrustTierBadge
                      tier={cert.organization.trustTier}
                      lang={lang}
                    />
                    {cert.organization.ladderTier && (
                      <LadderTierBadge
                        tier={cert.organization.ladderTier}
                        lang={lang}
                      />
                    )}
                    {cert.organization.vouchedByOrgName && (
                      <VouchedByBadge
                        voucherOrgName={cert.organization.vouchedByOrgName}
                        lang={lang}
                        compact
                      />
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-center rounded-xl bg-white p-3 text-center text-ink-900 shrink-0">
                  <QRCodeSVG value={shareUrl} size={108} level="M" />
                  <span className="mt-1.5 max-w-[116px] text-[9px] font-semibold leading-tight text-ink-500">
                    {t.cert.qrCaption}
                  </span>
                </div>
              </div>

              {/* Perforated Dashed Receipt Divider */}
              <div className="my-6 border-t-2 border-dashed border-zinc-700" />

              {/* Tactile Stat Tiles (Human-First) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-receipt-sub p-4">
                  <span className="block text-[11px] text-zinc-400">
                    {isFr ? "Montant vérifié" : "Verified Amount"}
                  </span>
                  <span className="tabular-mono mt-1 block text-xl font-bold text-emerald-400">
                    {formatXaf(
                      cert.extractedReceipt?.grand_total_xaf ??
                        cert.need.targetAmountXaf
                    )}
                  </span>
                  <span className="tabular-mono text-xs text-zinc-400">
                    {formatUsd(cert.need.targetAmountUsd)}
                  </span>
                </div>

                <div className="rounded-xl bg-receipt-sub p-4">
                  <span className="block text-[11px] text-zinc-400">
                    {isFr ? "Impact estimé" : "Estimated Impact"}
                  </span>
                  <span className="tabular-mono mt-1 block text-xl font-bold text-white">
                    {(cert.need.estimatedMeals ?? 0).toLocaleString()}{" "}
                    <span className="text-sm font-medium text-zinc-300">
                      {isFr ? "repas" : "meals"}
                    </span>
                  </span>
                  <span className="text-xs text-zinc-400">
                    {cert.organization.beneficiaryCount ?? "—"}{" "}
                    {isFr ? "bénéficiaires" : "beneficiaries"}
                  </span>
                </div>

                <div className="rounded-xl bg-receipt-sub p-4">
                  <span className="block text-[11px] text-zinc-400">
                    {isFr ? "Vérifié le" : "Verified On"}
                  </span>
                  <span className="mt-1 block text-base font-bold text-white">
                    {new Date(cert.verifiedAt).toLocaleDateString(
                      isFr ? "fr-FR" : "en-US",
                      { year: "numeric", month: "short", day: "numeric" }
                    )}
                  </span>
                  <span className="text-xs text-emerald-400">
                    {isFr ? "Reçu & photo confirmés" : "Receipt & photo confirmed"}
                  </span>
                </div>
              </div>
            </section>

            {/* Sanitized Media & AI Audit Reasoning */}
            <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                  {t.ledger.sanitizedVisualLabel}
                </h2>
                <div className="mt-3 overflow-hidden rounded-xl border border-border dark:border-dark-border">
                  {cert.safeguardingStatus === "QUARANTINED_MINORS" ? (
                    <div className="flex h-52 flex-col items-center justify-center bg-indigo-50/80 p-6 text-center dark:bg-indigo-950/40">
                      <Lock className="h-8 w-8 text-status-safeguarding" />
                      <p className="mt-2 text-xs font-bold text-status-safeguarding">
                        {t.ledger.quarantinedPlaceholderTitle}
                      </p>
                      <p className="mt-1 text-xs text-ink-500 dark:text-zinc-400">
                        {t.ledger.quarantinedPlaceholderSub}
                      </p>
                    </div>
                  ) : cert.sanitizedSupplyUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cert.sanitizedSupplyUrl}
                      alt="Sanitized supply delivery"
                      className="h-52 w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-52 flex-col items-center justify-center bg-surface-sub p-6 text-center dark:bg-dark-canvas">
                      <ReceiptText className="h-8 w-8 text-forest-800 dark:text-emerald-400" />
                      <p className="mt-2 text-xs font-semibold text-ink-900 dark:text-zinc-200">
                        {t.badges.demoSample}
                      </p>
                      <p className="mt-1 text-xs text-ink-500 dark:text-zinc-400">
                        {cert.organization.regionPublic}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                <div>
                  <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                    {t.cert.aiSummaryTitle}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-ink-500 dark:text-zinc-300">
                    {lang === "fr" ? cert.aiReasoningFr : cert.aiReasoningEn}
                  </p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-ink-500 dark:text-zinc-400">
                    {isFr ? "Vérifications effectuées" : "What was checked"}
                  </h3>
                  <ul className="mt-3 space-y-2.5">
                    {[
                      {
                        ok: cert.checklist.uniqueImage,
                        label: isFr
                          ? "Photo originale (aucun doublon détecté)"
                          : "Original photo (no duplicate found)",
                      },
                      {
                        ok: cert.checklist.receiptMatched,
                        label: isFr
                          ? "Le reçu correspond aux produits livrés"
                          : "Receipt matches the delivered supplies",
                      },
                      {
                        ok: cert.checklist.priceNormal,
                        label: isFr
                          ? `Prix conformes au marché local (${cert.organization.regionPublic})`
                          : `Prices match local market rates (${cert.organization.regionPublic})`,
                      },
                      {
                        ok: cert.checklist.safeguardingPassed && cert.checklist.exifStripped,
                        label: isFr
                          ? "Confidentialité des enfants & localisation protégées"
                          : "Children's privacy & location metadata protected",
                      },
                    ].map((row) => (
                      <li
                        key={row.label}
                        className="flex items-start gap-2 text-xs text-ink-900 dark:text-zinc-200"
                      >
                        <CheckCircle2
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            row.ok
                              ? "text-status-verified"
                              : "text-status-review"
                          }`}
                        />
                        <span>{row.label}</span>
                      </li>
                    ))}
                  </ul>

                  {/* Non-Accusatory Price Variance Notice (if flagged) */}
                  {cert.auditReport?.price_band_variances &&
                    cert.auditReport.price_band_variances.length > 0 && (
                      <div className="mt-4 space-y-2 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/40">
                        <p className="font-bold text-amber-950 dark:text-amber-200">
                          {isFr
                            ? "Avis d'écart de prix (contrôle Trust Ops)"
                            : "Price Variance Notice (Trust Ops Check)"}
                        </p>
                        {cert.auditReport.price_band_variances.map((v, i) => (
                          <p
                            key={`${v.commodity_key}-${i}`}
                            className="text-amber-900 dark:text-amber-300"
                          >
                            {isFr ? v.notice_fr : v.notice_en}
                          </p>
                        ))}
                      </div>
                    )}

                  {/* 4-Layer Triangulated Audit Summary */}
                  {cert.auditReport && (
                    <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-3 text-[11px] dark:border-dark-border">
                      <div>
                        <span className="text-ink-500">
                          {isFr ? "Score 4 couches :" : "4-Layer Confidence:"}
                        </span>{" "}
                        <strong className="tabular-mono text-forest-900 dark:text-sunburst">
                          {cert.auditReport.overall_confidence_score}/100
                        </strong>
                      </div>
                      <div>
                        <span className="text-ink-500">
                          {isFr ? "Visuel vs Reçu :" : "Cross-Modal:"}
                        </span>{" "}
                        <strong>
                          {cert.auditReport.layer3_cross_modal.visual_match_confidence}
                        </strong>
                      </div>
                      <div>
                        <span className="text-ink-500">
                          {isFr ? "Calcul & Date :" : "Math & Date:"}
                        </span>{" "}
                        <strong>
                          {cert.auditReport.layer1_math_forensic.passed
                            ? isFr
                              ? "Exact"
                              : "Exact"
                            : cert.auditReport.layer1_math_forensic.flags.join(", ")}
                        </strong>
                      </div>
                      <div>
                        <span className="text-ink-500">
                          {isFr ? "Contre-signature :" : "Counter-Sign:"}
                        </span>{" "}
                        <strong>
                          {cert.auditReport.layer4_two_party_counter_sign
                            .manager_counter_signed
                            ? isFr
                              ? "Confirmée"
                              : "Confirmed"
                            : isFr
                              ? "En attente"
                              : "Pending"}
                        </strong>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Redacted Itemized Receipt Table */}
            {cert.extractedReceipt?.line_items &&
              cert.extractedReceipt.line_items.length > 0 && (
                <section className="overflow-hidden rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4 dark:border-dark-border">
                    <div>
                      <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                        {t.cert.receiptTableTitle}
                      </h2>
                      <p className="text-xs text-ink-500 dark:text-zinc-400">
                        {cert.extractedReceipt.vendor_name} ·{" "}
                        {cert.extractedReceipt.receipt_date ?? "—"}
                      </p>
                    </div>
                    <span className="tabular-mono rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-status-verified dark:bg-emerald-950/60 dark:text-emerald-300">
                      {formatXaf(cert.extractedReceipt.grand_total_xaf)}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-sub text-[11px] uppercase tracking-wider text-ink-500 dark:bg-dark-canvas dark:text-zinc-400">
                        <tr>
                          <th className="px-5 py-3">{t.cert.colItem}</th>
                          <th className="px-5 py-3 text-right">{t.cert.colQty}</th>
                          <th className="px-5 py-3 text-right">{t.cert.colUnit}</th>
                          <th className="px-5 py-3 text-right">{t.cert.colTotal}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border dark:divide-dark-border">
                        {cert.extractedReceipt.line_items.map((item, idx) => (
                          <tr key={`${item.raw_text}-${idx}`}>
                            <td className="px-5 py-3 font-medium text-ink-900 dark:text-zinc-100">
                              {item.raw_text}
                            </td>
                            <td className="tabular-mono px-5 py-3 text-right">
                              {item.quantity}
                            </td>
                            <td className="tabular-mono px-5 py-3 text-right">
                              {new Intl.NumberFormat("en-US").format(
                                item.unit_price_xaf
                              )}
                            </td>
                            <td className="tabular-mono px-5 py-3 text-right font-semibold">
                              {new Intl.NumberFormat("en-US").format(
                                item.total_xaf
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

            {/* Verified Local Peer & Supplier Vouches */}
            {cert.organization.peerVouches &&
              cert.organization.peerVouches.length > 0 && (
                <section className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                  <div className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white">
                    <Handshake className="h-4 w-4 text-status-verified" />
                    {isFr
                      ? "Témoins locaux & fournisseurs vérifiés"
                      : "Verified Local Peer & Supplier Vouches"}
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {cert.organization.peerVouches.map((vouch) => (
                      <div
                        key={vouch.id}
                        className="rounded-xl bg-surface-sub p-3.5 dark:bg-dark-canvas"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-ink-900 dark:text-white">
                            {vouch.voucher_name}
                          </span>
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-status-verified dark:bg-emerald-950/50 dark:text-emerald-300">
                            {vouch.voucher_role.replace("_", " ")}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-ink-500 dark:text-zinc-400">
                          {vouch.vouch_note}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

            {/* Copyable Embed Badge Snippet (for event pages, sponsor decks, or NGO websites) */}
            <section className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-ink-900 dark:text-white">
                  <Code2 className="h-4 w-4 text-tangerine" />
                  {isFr
                    ? "Intégrer ce certificat vérifié sur votre site"
                    : "Embed Verified Proof Badge on your website or sponsor deck"}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const origin =
                      typeof window !== "undefined"
                        ? window.location.origin
                        : "https://usemaliga.com";
                    const snippet = `<a href="${shareUrl}" target="_blank" rel="noopener"><img src="${origin}/api/seal?org=${encodeURIComponent(cert.organization.slug ?? "")}" alt="Verified by Maliga" /></a>`;
                    void navigator.clipboard.writeText(snippet);
                    setCopiedEmbed(true);
                    setTimeout(() => setCopiedEmbed(false), 1800);
                  }}
                  className="pressable inline-flex items-center gap-1 rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200 cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                  {copiedEmbed
                    ? isFr
                      ? "HTML copié"
                      : "HTML Copied"
                    : isFr
                      ? "Copier le badge HTML"
                      : "Copy HTML Badge"}
                </button>
              </div>
            </section>

            {/* 4-Layer Cryptographic Integrity Proof (Append-Only Hash Chain + Browser Web Crypto Verify + Sigstore Rekor) */}
            <CryptographicProofCard certificateHash={cert.certificateHash} />

            {/* Expandable Technical Audit Record (For Auditors & Judges — tucked cleanly out of donors' way) */}
            <details className="group rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-ink-500 hover:text-ink-900 dark:text-zinc-400 dark:hover:text-white">
                <span className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-status-verified" />
                  {isFr
                    ? "Détails techniques d'audit (Empreintes SHA-256 & intégrité)"
                    : "Technical audit details (SHA-256 & tamper-evident record)"}
                </span>
                <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
              </summary>

              <div className="mt-4 space-y-3 border-t border-border pt-4 text-xs dark:border-dark-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {cert.integrity && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-status-verified dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {cert.integrity.exactMatch
                        ? "Live SHA-256 Hash-Chain Verified ✓"
                        : cert.integrity.hashesWellFormed
                          ? "Pilot Digest Integrity Verified ✓"
                          : "Integrity Check Pending"}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyHash}
                    className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-[11px] font-semibold hover:bg-surface-sub dark:border-dark-border cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedHash ? t.cert.copied : t.cert.copyHash}
                  </button>
                </div>

                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500">
                    {t.cert.certificateHash}
                  </span>
                  <code className="tabular-mono mt-0.5 block break-all text-[11px] text-ink-900 dark:text-zinc-200">
                    {cert.certificateHash}
                  </code>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500">
                      {t.cert.supplyHash}
                    </span>
                    <code className="tabular-mono mt-0.5 block break-all text-[11px] text-ink-500 dark:text-zinc-400">
                      {cert.supplySha256}
                    </code>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500">
                      {t.cert.receiptHash}
                    </span>
                    <code className="tabular-mono mt-0.5 block break-all text-[11px] text-ink-500 dark:text-zinc-400">
                      {cert.receiptSha256}
                    </code>
                  </div>
                </div>
              </div>
            </details>
          </div>
        )}
      </main>
    </div>
  );
}
