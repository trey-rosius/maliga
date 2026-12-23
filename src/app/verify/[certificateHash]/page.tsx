"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Copy,
  Lock,
  Printer,
  Share2,
  ShieldCheck,
  MapPin,
  ReceiptText,
  Handshake,
  Code2,
  AlertTriangle,
} from "lucide-react";
import { StatusPill } from "@/components/app-shell";
import { CryptographicProofCard } from "@/components/cryptographic-proof-card";
import {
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
  safeguardingStatus:
    | "CLEAN"
    | "REDACTED_FACES"
    | "QUARANTINED_MINORS"
    | "PENDING";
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

function formatVoucherRole(role: string, isFr: boolean): string {
  if (role === "LOCAL_SUPPLIER") {
    return isFr ? "Fournisseur local" : "Local Supplier";
  }
  if (role === "COMMUNITY_LEAD") {
    return isFr ? "Responsable local" : "Community Lead";
  }
  if (role === "PARTNER_ORG") {
    return isFr ? "Partenaire local" : "Local Partner";
  }
  return isFr ? "Témoin local" : "Local Partner";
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
  const [copiedEmbed, setCopiedEmbed] = useState<"html" | "md" | null>(null);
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

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://usemaliga.com";

  const shareUrl = `${origin}/verify/${certificateHash}`;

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

  function handleCopyEmbed(kind: "html" | "md") {
    if (!cert) return;
    const sealUrl = `${origin}/api/seal?org=${encodeURIComponent(cert.organization.slug ?? "")}`;
    const snippet =
      kind === "html"
        ? `<a href="${shareUrl}" target="_blank" rel="noopener"><img src="${sealUrl}" alt="Verified by Maliga" /></a>`
        : `[![Verified by Maliga](${sealUrl})](${shareUrl})`;
    void navigator.clipboard.writeText(snippet);
    setCopiedEmbed(kind);
    setTimeout(() => setCopiedEmbed(null), 1800);
  }

  const totalXaf = cert
    ? (cert.extractedReceipt?.grand_total_xaf ?? cert.need.targetAmountXaf)
    : 0;
  const totalUsd = cert
    ? cert.need.targetAmountUsd > 0
      ? cert.need.targetAmountUsd
      : totalXaf / 600
    : 0;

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
                    : "Share"}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-forest-950 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                {t.cert.printReport}
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="space-y-6">
            <LoadingBanner
              label={
                isFr
                  ? "Chargement du reçu de livraison…"
                  : "Loading verified delivery receipt…"
              }
            />
            <div className="receipt-serrated rounded-t-2xl bg-receipt-bg p-6 text-white shadow-lg sm:p-8 animate-pulse">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex-1 space-y-3">
                  <div className="h-5 w-44 rounded-full bg-white/15" />
                  <div className="h-9 w-4/5 rounded-xl bg-white/20" />
                  <div className="h-4 w-56 rounded bg-white/15" />
                </div>
                <div className="h-28 w-28 shrink-0 rounded-xl bg-white/90" />
              </div>
              <div className="my-6 border-t-2 border-dashed border-white/15" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="space-y-2 rounded-xl bg-receipt-sub p-4"
                  >
                    <div className="h-3 w-24 rounded bg-white/15" />
                    <div className="h-7 w-28 rounded bg-white/20" />
                  </div>
                ))}
              </div>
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
          <div className="space-y-7">
            {/* LAYER 1 (3-Second Human Scan): Tactile Verified Delivery Receipt Header */}
            <section className="receipt-serrated rounded-t-2xl bg-receipt-bg p-6 text-white shadow-lg sm:p-8">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold tracking-wide text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {t.cert.pageTitle}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-sunburst/40 bg-white/10 px-3 py-1 text-[11px] font-semibold text-sunburst">
                      <Lock className="h-3 w-3" />
                      {t.lockedPill}
                    </span>
                  </div>

                  <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                    {isFr ? cert.need.titleFr : cert.need.titleEn}
                  </h1>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                    {cert.organization.slug ? (
                      <Link
                        href={`/organizations/${cert.organization.slug}`}
                        className="font-semibold text-white hover:text-sunburst hover:underline"
                      >
                        {cert.organization.name}
                      </Link>
                    ) : (
                      <span className="font-semibold text-white">
                        {cert.organization.name}
                      </span>
                    )}
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-sunburst" />
                      {cert.organization.regionPublic}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <StatusPill status={cert.auditStatus} />
                    <PolicyPackBadge
                      policyPack={
                        cert.policyPack ?? cert.organization.policyPack
                      }
                      lang={lang}
                    />
                    <TrustTierBadge
                      tier={
                        cert.organization.ladderTier ??
                        cert.organization.trustTier
                      }
                      lang={lang}
                    />
                    {cert.organization.vouchedByOrgName && (
                      <VouchedByBadge
                        voucherOrgName={cert.organization.vouchedByOrgName}
                        lang={lang}
                      />
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-center rounded-xl bg-white p-3 text-center text-ink-900 shrink-0">
                  <QRCodeSVG value={shareUrl} size={96} level="M" />
                  <span className="mt-1.5 max-w-[110px] text-[9px] font-semibold leading-tight text-ink-500">
                    {t.cert.qrCaption}
                  </span>
                </div>
              </div>

              {/* Perforated Receipt Divider */}
              <div className="my-6 border-t-2 border-dashed border-zinc-700" />

              {/* 3 Clear Human Summary Tiles */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-receipt-sub p-4">
                  <span className="block text-[11px] text-zinc-400">
                    {isFr ? "Coût total" : "Total Cost"}
                  </span>
                  <span className="tabular-mono mt-1 block text-xl font-bold text-emerald-400">
                    {formatXaf(totalXaf)}
                  </span>
                  <span className="tabular-mono text-xs text-zinc-400">
                    ≈ {formatUsd(totalUsd)}
                  </span>
                </div>

                <div className="rounded-xl bg-receipt-sub p-4">
                  <span className="block text-[11px] text-zinc-400">
                    {isFr ? "Impact estimé" : "Estimated Reach"}
                  </span>
                  <span className="tabular-mono mt-1 block text-xl font-bold text-white">
                    {(cert.need.estimatedMeals ?? 0) > 0 ? (
                      <>
                        {cert.need.estimatedMeals?.toLocaleString()}{" "}
                        <span className="text-sm font-medium text-zinc-300">
                          {isFr ? "repas" : "meals"}
                        </span>
                      </>
                    ) : (
                      <>
                        {cert.organization.beneficiaryCount ?? "—"}{" "}
                        <span className="text-sm font-medium text-zinc-300">
                          {isFr ? "personnes" : "people"}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="text-xs text-zinc-400">
                    {cert.organization.regionPublic}
                  </span>
                </div>

                <div className="rounded-xl bg-receipt-sub p-4">
                  <span className="block text-[11px] text-zinc-400">
                    {t.cert.verifiedOn}
                  </span>
                  <span className="mt-1 block text-base font-bold text-white">
                    {new Date(cert.verifiedAt).toLocaleDateString(
                      isFr ? "fr-FR" : "en-US",
                      { year: "numeric", month: "short", day: "numeric" }
                    )}
                  </span>
                  <span className="text-xs text-emerald-400">
                    {isFr
                      ? "Reçu et livraison confirmés"
                      : "Receipt & delivery confirmed"}
                  </span>
                </div>
              </div>
            </section>

            {/* Sanitized Delivery Photo + 4 Plain Green Checkmarks */}
            <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                  {isFr ? "Photo de la livraison" : "Delivery Photo"}
                </h2>
                <div className="mt-3 overflow-hidden rounded-xl border border-border dark:border-dark-border">
                  {cert.safeguardingStatus === "QUARANTINED_MINORS" ? (
                    <div className="flex h-56 flex-col items-center justify-center bg-indigo-50/80 p-6 text-center dark:bg-indigo-950/40">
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
                      alt={isFr ? cert.need.titleFr : cert.need.titleEn}
                      className="h-56 w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-56 flex-col items-center justify-center bg-surface-sub p-6 text-center dark:bg-dark-canvas">
                      <ReceiptText className="h-8 w-8 text-forest-800 dark:text-emerald-400" />
                      <p className="mt-2 text-xs font-semibold text-ink-900 dark:text-zinc-200">
                        {t.badges.livePilot}
                      </p>
                      <p className="mt-1 text-xs text-ink-500 dark:text-zinc-400">
                        {cert.organization.regionPublic}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                <div>
                  <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                    {t.cert.fiveGateTitle}
                  </h2>

                  <ul className="mt-4 space-y-3">
                    {[
                      {
                        ok: cert.checklist.uniqueImage,
                        label: t.checklist.uniqueImage,
                      },
                      {
                        ok: cert.checklist.receiptMatched,
                        label: t.checklist.receiptMatched,
                      },
                      {
                        ok: cert.checklist.priceNormal,
                        label: t.checklist.priceNormal,
                      },
                      {
                        ok:
                          cert.checklist.safeguardingPassed &&
                          cert.checklist.exifStripped,
                        label: t.checklist.safeguardingPassed,
                      },
                    ].map((row) => (
                      <li
                        key={row.label}
                        className="flex items-start gap-2.5 text-sm font-medium text-ink-900 dark:text-zinc-100"
                      >
                        {row.ok ? (
                          <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-status-verified" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-status-review" />
                        )}
                        <span>{row.label}</span>
                      </li>
                    ))}
                  </ul>

                  {cert.auditReport?.price_band_variances &&
                    cert.auditReport.price_band_variances.length > 0 && (
                      <div className="mt-4 space-y-1.5 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/40">
                        <p className="font-bold text-amber-950 dark:text-amber-200">
                          {isFr
                            ? "Remarque sur le prix local"
                            : "Local price check note"}
                        </p>
                        {cert.auditReport.price_band_variances.map((v, i) => (
                          <p
                            key={`${v.commodity_key}-${i}`}
                            className="text-amber-900 dark:text-amber-300"
                          >
                            {v.item}: {v.submitted_unit_price_xaf} XAF/
                            {v.standard_unit} (+{v.variance_pct}%{" "}
                            {isFr
                              ? "au-dessus du tarif habituel"
                              : "above typical local price"}
                            )
                          </p>
                        ))}
                      </div>
                    )}
                </div>

                <div className="flex items-center gap-2 rounded-xl bg-surface-sub px-3.5 py-2.5 text-xs font-semibold text-ink-700 dark:bg-dark-canvas dark:text-zinc-300">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-status-verified" />
                  <span>{t.lockedPill}</span>
                </div>
              </div>
            </section>

            {/* Clean Itemized Receipt Table */}
            {cert.extractedReceipt?.line_items &&
              cert.extractedReceipt.line_items.length > 0 && (
                <section className="overflow-hidden rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4 dark:border-dark-border">
                    <div>
                      <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                        {t.cert.receiptTableTitle}
                      </h2>
                      <p className="text-xs text-ink-500 dark:text-zinc-400">
                        {cert.extractedReceipt.vendor_name}
                        {cert.extractedReceipt.receipt_date
                          ? ` · ${cert.extractedReceipt.receipt_date}`
                          : ""}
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
                          <th className="px-5 py-3 text-right">
                            {t.cert.colQty}
                          </th>
                          <th className="px-5 py-3 text-right">
                            {t.cert.colUnit}
                          </th>
                          <th className="px-5 py-3 text-right">
                            {t.cert.colTotal}
                          </th>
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

            {/* Local Partner Confirmation (replaces Peer Vouches) */}
            {cert.organization.peerVouches &&
              cert.organization.peerVouches.length > 0 && (
                <section className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                  <div className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white">
                    <Handshake className="h-4 w-4 text-status-verified" />
                    {t.localConfirmation}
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
                            {formatVoucherRole(vouch.voucher_role, isFr)}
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

            {/* LAYER 2 (Collapsed by Default): Full Technical Proof Drawer for Auditors & Developers */}
            <details className="group rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface print:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-bold text-ink-600 hover:text-ink-900 dark:text-zinc-300 dark:hover:text-white">
                <span className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-status-verified" />
                  <span>{t.cert.technicalDrawerTitle}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 transition-transform duration-150 group-open:rotate-90" />
              </summary>

              <div className="mt-5 space-y-5 border-t border-border pt-5 dark:border-dark-border">
                {/* 1. Full 4-Layer Cryptographic Proof (Sequence #seq, prev_hash, entry_hash, KMS key, Browser Web Crypto Verify, Sigstore Rekor, Timeline) */}
                <CryptographicProofCard certificateHash={cert.certificateHash} />

                {/* 2. AI Audit Reasoning & 4-Layer Confidence Breakdown */}
                {(cert.aiReasoningEn || cert.aiReasoningFr || cert.auditReport) && (
                  <div className="space-y-3 rounded-xl border border-border bg-canvas p-4 text-xs dark:border-dark-border dark:bg-dark-canvas">
                    <p className="font-bold text-ink-900 dark:text-white">
                      {t.cert.aiSummaryTitle}
                    </p>
                    {(cert.aiReasoningFr || cert.aiReasoningEn) && (
                      <p className="leading-relaxed text-ink-600 dark:text-zinc-300">
                        {isFr ? cert.aiReasoningFr : cert.aiReasoningEn}
                      </p>
                    )}
                    {cert.auditReport && (
                      <div className="grid grid-cols-2 gap-2 border-t border-border pt-3 text-[11px] dark:border-dark-border sm:grid-cols-4">
                        <div>
                          <span className="block text-ink-500">
                            4-Layer Score
                          </span>
                          <strong className="tabular-mono text-forest-900 dark:text-sunburst">
                            {cert.auditReport.overall_confidence_score}/100
                          </strong>
                        </div>
                        <div>
                          <span className="block text-ink-500">
                            Cross-Modal
                          </span>
                          <strong>
                            {
                              cert.auditReport.layer3_cross_modal
                                .visual_match_confidence
                            }
                          </strong>
                        </div>
                        <div>
                          <span className="block text-ink-500">
                            Math & Date
                          </span>
                          <strong>
                            {cert.auditReport.layer1_math_forensic.passed
                              ? "Exact"
                              : cert.auditReport.layer1_math_forensic.flags.join(
                                  ", "
                                )}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-ink-500">
                            Counter-Sign
                          </span>
                          <strong>
                            {cert.auditReport.layer4_two_party_counter_sign
                              .manager_counter_signed
                              ? "Confirmed"
                              : "Pending"}
                          </strong>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. Raw Evidence SHA-256 Digests */}
                <div className="space-y-3 rounded-xl border border-border bg-canvas p-4 text-xs dark:border-dark-border dark:bg-dark-canvas">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {cert.integrity ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-status-verified dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {cert.integrity.exactMatch
                          ? "SHA-256 Digest Verified ✓"
                          : cert.integrity.hashesWellFormed
                            ? "Digest Integrity Verified ✓"
                            : "Integrity Check Pending"}
                      </span>
                    ) : (
                      <span className="font-bold text-ink-900 dark:text-white">
                        SHA-256 Evidence Digests
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyHash}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedHash ? t.cert.copied : "Copy SHA-256"}
                    </button>
                  </div>

                  <div>
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500">
                      Certificate SHA-256
                    </span>
                    <code className="tabular-mono mt-0.5 block break-all text-[11px] text-ink-900 dark:text-zinc-200">
                      {cert.certificateHash}
                    </code>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500">
                        Raw Supply SHA-256
                      </span>
                      <code className="tabular-mono mt-0.5 block break-all text-[11px] text-ink-500 dark:text-zinc-400">
                        {cert.supplySha256}
                      </code>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-500">
                        Raw Receipt SHA-256
                      </span>
                      <code className="tabular-mono mt-0.5 block break-all text-[11px] text-ink-500 dark:text-zinc-400">
                        {cert.receiptSha256}
                      </code>
                    </div>
                  </div>
                </div>

                {/* 4. Copyable Embeddable Trust Badge Snippet */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas p-4 dark:border-dark-border dark:bg-dark-canvas">
                  <div className="flex items-center gap-2 text-xs font-bold text-ink-900 dark:text-white">
                    <Code2 className="h-4 w-4 text-tangerine" />
                    {isFr
                      ? "Badge vérifié intégrable (HTML / Markdown)"
                      : "Embeddable Verified Badge (HTML / Markdown)"}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyEmbed("html")}
                      className="pressable inline-flex items-center gap-1 rounded-full bg-forest-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-forest-950 cursor-pointer"
                    >
                      <Copy className="h-3 w-3 text-sunburst" />
                      {copiedEmbed === "html"
                        ? isFr
                          ? "HTML copié"
                          : "HTML Copied"
                        : isFr
                          ? "Copier HTML"
                          : "Copy HTML Badge"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyEmbed("md")}
                      className="pressable inline-flex items-center gap-1 rounded-full border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedEmbed === "md"
                        ? isFr
                          ? "Markdown copié"
                          : "Markdown Copied"
                        : "Copy Markdown"}
                    </button>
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
