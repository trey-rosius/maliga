"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  Copy,
  FileCheck2,
  HeartHandshake,
  Landmark,
  ListChecks,
  Lock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
  Utensils,
  Wallet,
  X,
  Star,
  Zap,
  Loader2,
} from "lucide-react";
import { StatusPill } from "@/components/app-shell";
import { TrustTierBadge, VouchedByBadge } from "@/components/trust-badges";
import { LoadingBanner } from "@/components/loading-ui";
import {
  PaymentReceiptUploader,
  type UploadedTransferReceipt,
} from "@/components/payment-receipt-uploader";
import { useApp } from "@/components/providers";
import { getBrowserBackend } from "@/lib/amplify-browser";
import {
  getCached,
  invalidateCache,
  isCacheFresh,
  setCached,
} from "@/lib/client-cache";
import { formatUsd, formatXaf } from "@/lib/i18n";
import { formatNeedCategory } from "@/lib/need-categories";
import { formatTurnaroundDuration } from "@/lib/responsiveness";

interface OrgNeedItem {
  id: string;
  organization_id: string;
  title_en: string;
  title_fr: string;
  category: string;
  expected_items?: Array<{ item: string; qty: number }> | null;
  target_amount_xaf: number;
  target_amount_usd: number;
  estimated_meals: number | null;
  notes?: string | null;
  evidencePhotoUrl?: string | null;
  status: string;
  created_at: string;
}

interface PayoutRails {
  momo_provider: string | null;
  momo_number: string | null;
  momo_account_name: string | null;
  bank_name: string | null;
  bank_account_holder: string | null;
  bank_account_number: string | null;
  bank_swift_code: string | null;
  payment_instructions: string | null;
  updated_at?: string | null;
}

interface VerifiedProofCard {
  proofId: string;
  certificateHash: string;
  verifiedAt: string | null;
  createdAt: string;
  isDemo: boolean;
  needRequestId: string;
  needTitleEn: string;
  needTitleFr: string;
  category: string;
  targetAmountXaf: number;
  targetAmountUsd: number;
  estimatedMeals: number | null;
  safeguardingStatus:
    | "PENDING"
    | "CLEAN"
    | "REDACTED_FACES"
    | "QUARANTINED_MINORS";
  visualMatchScore: number | null;
  extractedReceipt: {
    merchant_name?: string;
    grand_total_xaf?: number;
    total_xaf?: number;
    items?: Array<{ name: string; qty?: number; line_total_xaf?: number }>;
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
}

interface OrgDossierResponse {
  organization: {
    id: string;
    slug: string;
    name: string;
    org_type: string;
    region_public: string;
    beneficiary_count: number | null;
    vetting_status: string;
    trust_tier?: "PILOT" | "VERIFIED" | "TRUSTED_VOUCHER";
    vouched_by_org_id?: string | null;
    vouched_by_org_name?: string | null;
    vouched_by_org_slug?: string | null;
    responsiveness_rating?: number | null;
    responsiveness_note?: string | null;
    created_at: string;
  };
  responsiveness?: {
    avgProofHours: number | null;
    verifiedProofCount: number;
    rankingScore: number;
    tier: "FAST_RESPONDER" | "RESPONSIVE" | "NEWLY_VETTED";
  };
  viewerAuthenticated: boolean;
  viewerRole: string | null;
  safeguardingDossier: {
    vettingStatus: string;
    directorIdentityOnFile: boolean;
    exactAddressShieldedByRls: boolean;
    nonCustodialDirectTransfer: boolean;
    hasConfiguredPayoutRails: boolean;
  };
  payoutRails: PayoutRails | null;
  kpis: {
    verifiedDeliveries: number;
    totalVerifiedXaf: number;
    totalVerifiedUsd: number;
    totalVerifiedMeals: number;
    avgVisualMatchScore: number | null;
    openNeedsCount: number;
    fundedNeedsCount: number;
    verifiedNeedsCount: number;
    totalOpenXaf: number;
    totalOpenUsd: number;
    totalOpenMeals: number;
  };
  needs: {
    open: OrgNeedItem[];
    funded: OrgNeedItem[];
    verified: OrgNeedItem[];
  };
  verifiedProofs: VerifiedProofCard[];
}

export default function OrganizationProfilePage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? "";
  const { lang, t, actor } = useApp();
  const isFr = lang === "fr";

  const cacheKey = `org-profile:${slug}:${actor?.userId ?? "anon"}`;
  const [data, setData] = useState<OrgDossierResponse | null>(() =>
    getCached<OrgDossierResponse>(cacheKey)
  );
  const [loading, setLoading] = useState(
    () => !getCached<OrgDossierResponse>(cacheKey)
  );
  const [notFoundError, setNotFoundError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"needs" | "proofs">("needs");

  // Direct pledge modal state
  const [pledgeOpen, setPledgeOpen] = useState(false);
  const [selectedNeedId, setSelectedNeedId] = useState("");
  const [donorOrgName, setDonorOrgName] = useState("");
  const [donorType, setDonorType] = useState<
    "DIASPORA_GROUP" | "CSR" | "FOUNDATION" | "INDIVIDUAL"
  >("DIASPORA_GROUP");
  const [amountXaf, setAmountXaf] = useState("150000");
  const [paymentRail, setPaymentRail] = useState<
    "BANK_TRANSFER" | "MOBILE_MONEY" | "DIRECT_SUPPLIER" | "CASH_HANDOFF"
  >("MOBILE_MONEY");
  const [externalRefId, setExternalRefId] = useState("");
  const [transferReceipt, setTransferReceipt] =
    useState<UploadedTransferReceipt | null>(null);
  const [visibilityMode, setVisibilityMode] = useState<
    "ANONYMOUS" | "ALIAS" | "PUBLIC"
  >("ANONYMOUS");
  const [publicAlias, setPublicAlias] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pledgeError, setPledgeError] = useState<string | null>(null);
  const [pledgeSuccess, setPledgeSuccess] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const dialogTitleId = useId();

  function copyValue(key: string, value: string) {
    void navigator.clipboard.writeText(value);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1800);
  }

  const loadDossier = useCallback(
    async (force = false) => {
      if (!slug) return;
      const cached = getCached<OrgDossierResponse>(cacheKey);
      if (cached && !force) {
        setData(cached);
        setLoading(false);
        if (isCacheFresh(cacheKey, 25_000)) return;
      } else if (!cached) {
        setLoading(true);
      }

      setNotFoundError(null);
      try {
        let authHeaders: Record<string, string> = {};
        if (actor) {
          const { data: sessionData } =
            await getBrowserBackend().auth.getSession();
          const token = sessionData?.session?.access_token;
          if (token) authHeaders = { authorization: `Bearer ${token}` };
        }

        const res = await fetch(
          `/api/organizations/${encodeURIComponent(slug)}`,
          {
            headers: authHeaders,
            cache: "no-store",
          }
        );

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          setNotFoundError(err.error || "Organization not found.");
          setData(null);
          return;
        }

        const payload = (await res.json()) as OrgDossierResponse;
        setCached(cacheKey, payload);
        setData(payload);
      } finally {
        setLoading(false);
      }
    },
    [slug, actor, cacheKey]
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadDossier();
    });
    return () => {
      cancelled = true;
    };
  }, [loadDossier]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (pledgeOpen && !dialog.open) dialog.showModal();
    else if (!pledgeOpen && dialog.open) dialog.close();
  }, [pledgeOpen]);

  function openPledgeModal(need?: OrgNeedItem) {
    if (!data) return;
    const allFundable = [...data.needs.open, ...data.needs.funded];
    const target = need ?? allFundable[0] ?? data.needs.verified[0];
    setSelectedNeedId(target?.id ?? "");
    setAmountXaf(String(target?.target_amount_xaf ?? 100000));
    setDonorOrgName(actor?.name ?? "");
    setTransferReceipt(null);
    setExternalRefId("");
    setVisibilityMode("ANONYMOUS");
    setPublicAlias("");
    setPledgeError(null);
    setPledgeOpen(true);
  }

  async function handleSubmitPledge(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNeedId) return;
    setSubmitting(true);
    setPledgeError(null);
    try {
      const { data: sessionData } = await getBrowserBackend().auth.getSession();
      const token = sessionData?.session?.access_token;
      const res = await fetch("/api/pledges", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          needRequestId: selectedNeedId,
          donorOrgName: donorOrgName.trim(),
          donorType,
          amountXaf: Number(amountXaf),
          paymentRail,
          externalRefId: externalRefId.trim() || undefined,
          sanitizedPaymentReceiptS3Key:
            transferReceipt?.sanitizedS3Key ?? null,
          visibilityMode,
          publicAlias: visibilityMode === "ALIAS" ? publicAlias.trim() : null,
        }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setPledgeError(err.error || "Unable to log pledge.");
        return;
      }

      const created = (await res.json().catch(() => ({}))) as {
        pledge?: { attestation_code?: string };
      };
      const code = created.pledge?.attestation_code;

      setExternalRefId("");
      setTransferReceipt(null);
      setPublicAlias("");
      setVisibilityMode("ANONYMOUS");
      setPledgeOpen(false);
      setPledgeSuccess(
        code
          ? isFr
            ? `Promesse directe enregistrée ! Votre code d'attestation privé : ${code} — collez-le dans le vérificateur public à tout moment sans révéler votre identité.`
            : `Direct funding pledge recorded! Your private Attestation Code is ${code} — paste it into the public verifier anytime to audit receipts & delivery anonymously.`
          : isFr
            ? "Promesse directe enregistrée. Vous pouvez suivre la preuve de livraison dans votre Portail Donateur."
            : "Direct funding pledge recorded! Track the AI-verified proof of delivery anytime in your Donor Portal."
      );
      invalidateCache("donor:");
      invalidateCache("org-profile:");
      await loadDossier(true);
    } finally {
      setSubmitting(false);
    }
  }

  const canFund = actor && (actor.role === "DONOR" || actor.role === "ADMIN");
  const isOrgStaffViewer = actor?.role === "ORG_STAFF";
  const isOwnOrg = Boolean(
    isOrgStaffViewer && data && actor?.organizationId === data.organization.id
  );
  const allActiveNeeds = data ? [...data.needs.open, ...data.needs.funded] : [];
  const allModalNeeds = data
    ? allActiveNeeds.length > 0
      ? allActiveNeeds
      : data.needs.verified
    : [];

  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      <main className="mx-auto max-w-6xl w-full space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/donor"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 transition hover:text-forest-900 dark:text-zinc-400 dark:hover:text-emerald-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {isFr
              ? "Retour aux organisations vérifiées"
              : "Back to Vetted Organizations"}
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 transition hover:text-forest-900 dark:text-zinc-400 dark:hover:text-emerald-300"
          >
            {isFr ? "Registre Public" : "Public Verification Ledger"}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading && (
          <div className="space-y-6">
            <LoadingBanner
              label={
                isFr
                  ? "Chargement du profil de l'organisation…"
                  : "Loading organization details…"
              }
            />
            <div className="overflow-hidden rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface animate-pulse">
              <div className="flex flex-col justify-between gap-5 p-6 lg:flex-row lg:items-start">
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <div className="h-5 w-28 rounded-full bg-surface-sub dark:bg-dark-canvas" />
                    <div className="h-5 w-28 rounded-full bg-surface-sub dark:bg-dark-canvas" />
                  </div>
                  <div className="h-9 w-80 max-w-full rounded-xl bg-surface-sub dark:bg-dark-canvas" />
                  <div className="flex gap-4">
                    <div className="h-4 w-28 rounded bg-surface-sub dark:bg-dark-canvas" />
                    <div className="h-4 w-40 rounded bg-surface-sub dark:bg-dark-canvas" />
                  </div>
                </div>
                <div className="h-10 w-44 rounded-full bg-forest-900/20 dark:bg-dark-canvas" />
              </div>
              <div className="flex gap-6 border-t border-border bg-surface-sub px-6 py-3.5 dark:border-dark-border dark:bg-dark-canvas">
                <div className="h-4 w-24 rounded bg-surface dark:bg-dark-surface" />
                <div className="h-4 w-44 rounded bg-surface dark:bg-dark-surface" />
                <div className="h-4 w-32 rounded bg-surface dark:bg-dark-surface" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 animate-pulse">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="space-y-2 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface"
                >
                  <div className="h-3.5 w-24 rounded bg-surface-sub dark:bg-dark-canvas" />
                  <div className="h-7 w-28 rounded bg-surface-sub dark:bg-dark-canvas" />
                  <div className="h-3 w-20 rounded bg-surface-sub dark:bg-dark-canvas" />
                </div>
              ))}
            </div>

            <div className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface animate-pulse">
              <div className="h-5 w-52 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="h-20 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-20 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
              </div>
            </div>
          </div>
        )}

        {!loading && notFoundError && (
          <div className="rounded-2xl border border-border bg-surface p-10 text-center dark:border-dark-border dark:bg-dark-surface">
            <ShieldAlert className="mx-auto h-10 w-10 text-status-review" />
            <h1 className="mt-3 text-lg font-bold">
              {isFr ? "Organisation introuvable" : "Organization Unavailable"}
            </h1>
            <p className="mt-1 text-sm text-ink-500 dark:text-zinc-400">
              {notFoundError}
            </p>
            <Link
              href="/donor"
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-forest-950"
            >
              {isFr
                ? "Voir les organisations vérifiées"
                : "Browse Vetted Organizations"}
            </Link>
          </div>
        )}

        {!loading && data && (
          <>
            {pledgeSuccess && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-xs font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-status-verified" />
                  <span>{pledgeSuccess}</span>
                </div>
                <Link
                  href="/donor?tab=donations"
                  className="inline-flex items-center gap-1 font-bold underline"
                >
                  {isFr ? "Voir tous mes dons" : "View All My Donations"}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}

            {/* Organization Hero & Vetting Dossier */}
            <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-xs dark:border-dark-border dark:bg-dark-surface">
              <div className="flex flex-col justify-between gap-5 p-6 lg:flex-row lg:items-start">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill
                      status={
                        data.organization.vetting_status === "VERIFIED"
                          ? "VERIFIED"
                          : "PENDING"
                      }
                      label={
                        data.organization.vetting_status === "VERIFIED"
                          ? isFr
                            ? "ORGANISATION VÉRIFIÉE"
                            : "TRUST OPS VETTED"
                          : data.organization.vetting_status
                      }
                    />
                    <TrustTierBadge
                      tier={data.organization.trust_tier}
                      lang={lang}
                    />
                    <span className="inline-flex items-center gap-1 rounded-full bg-surface-sub px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-600 dark:bg-dark-canvas dark:text-zinc-300">
                      <Building2 className="h-3 w-3" />
                      {data.organization.org_type.replaceAll("_", " ")}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      <ShieldCheck className="h-3 w-3" />
                      {isFr
                        ? "Protection des mineurs active"
                        : "Child-Safeguarding Protected"}
                    </span>
                  </div>

                  {data.organization.vouched_by_org_name && (
                    <div>
                      <VouchedByBadge
                        voucherOrgName={data.organization.vouched_by_org_name}
                        lang={lang}
                      />
                    </div>
                  )}

                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-ink-900 dark:text-white sm:text-3xl">
                      {data.organization.name}
                    </h1>
                    <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-ink-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-forest-800 dark:text-emerald-400" />
                        {data.organization.region_public}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-forest-800 dark:text-emerald-400" />
                        {data.organization.beneficiary_count ?? "—"}{" "}
                        {isFr
                          ? "enfants / bénéficiaires pris en charge"
                          : "children / beneficiaries supported"}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarCheck2 className="h-3.5 w-3.5 text-forest-800 dark:text-emerald-400" />
                        {isFr ? "Vérifiée depuis le " : "Vetted since "}
                        {new Date(
                          data.organization.created_at
                        ).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {canFund ? (
                    <button
                      type="button"
                      onClick={() => openPledgeModal()}
                      disabled={allModalNeeds.length === 0}
                      className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-forest-950 disabled:opacity-50 cursor-pointer"
                    >
                      <HeartHandshake className="h-4 w-4" />
                      {isFr
                        ? "Financer cette organisation"
                        : "Fund This Organization"}
                    </button>
                  ) : isOwnOrg ? (
                    <Link
                      href="/org?tab=need"
                      className="inline-flex items-center gap-2 rounded-full bg-sunburst px-5 py-2.5 text-xs font-extrabold text-forest-900 shadow-xs transition hover:bg-amber-300"
                    >
                      {isFr
                        ? "Gérer mes besoins & preuves"
                        : "Manage Needs & Proofs"}
                      <ArrowUpRight className="h-4 w-4" />
                    </Link>
                  ) : isOrgStaffViewer ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-sub px-4 py-2 text-xs font-semibold text-ink-500 dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-300">
                      {isFr
                        ? "Aperçu public (Compte Organisation)"
                        : "Public Preview (Organization Account)"}
                    </span>
                  ) : (
                    <Link
                      href={`/login?next=${encodeURIComponent(`/organizations/${data.organization.slug}`)}`}
                      className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-forest-950"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      {isFr
                        ? "Connexion Donateur pour financer"
                        : "Sign In as Donor to Fund"}
                    </Link>
                  )}
                </div>
              </div>

              {/* Compact 1-Line Trust Bar */}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border bg-surface-sub px-6 py-3.5 text-xs font-medium text-ink-600 dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-300">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-status-verified" />
                  {isFr ? "Identité vérifiée" : "Vetted home"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  {isFr
                    ? "Adresse exacte protégée"
                    : "Exact street address kept private"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Landmark className="h-3.5 w-3.5 text-forest-800 dark:text-emerald-400" />
                  {isFr ? "100 % direct · 0 % frais" : "100% direct · 0% fees"}
                </span>
                {data.organization.responsiveness_rating != null && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sunburst px-2.5 py-0.5 text-[11px] font-extrabold text-forest-900">
                    <Star className="h-3 w-3 fill-forest-900 text-forest-900" />
                    {Number(data.organization.responsiveness_rating).toFixed(1)} / 5{" "}
                    {isFr ? "Réactivité Trust Ops" : "Trust Ops Responsiveness"}
                  </span>
                )}
                {formatTurnaroundDuration(
                  data.responsiveness?.avgProofHours ?? null,
                  lang
                ) && (
                  <span className="inline-flex items-center gap-1 font-semibold text-forest-900 dark:text-sunburst">
                    <Zap className="h-3.5 w-3.5 text-tangerine" />
                    {formatTurnaroundDuration(
                      data.responsiveness?.avgProofHours ?? null,
                      lang
                    )}
                  </span>
                )}
              </div>
              {data.organization.responsiveness_note && (
                <div className="border-t border-border/70 bg-amber-50/50 px-6 py-2.5 text-xs text-ink-700 dark:border-dark-border dark:bg-amber-950/20 dark:text-amber-100/90">
                  <span className="font-bold text-forest-900 dark:text-sunburst">
                    {isFr ? "Note Trust Ops : " : "Trust Ops Note: "}
                  </span>
                  {data.organization.responsiveness_note}
                </div>
              )}
            </section>

            {/* 4-Card Org Impact KPI Bento */}
            <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                <div className="flex items-center justify-between text-xs font-medium text-ink-500">
                  <span>
                    {isFr ? "Aide vérifiée reçue" : "Verified Aid Delivered"}
                  </span>
                  <Wallet className="h-4 w-4 text-status-verified" />
                </div>
                <p className="tabular-mono mt-2 text-2xl font-bold">
                  {formatXaf(data.kpis.totalVerifiedXaf)}
                </p>
                <p className="tabular-mono mt-0.5 text-[11px] text-ink-500">
                  ≈ {formatUsd(data.kpis.totalVerifiedUsd)}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                <div className="flex items-center justify-between text-xs font-medium text-ink-500">
                  <span>
                    {isFr ? "Preuves vérifiées" : "Verified Deliveries"}
                  </span>
                  <FileCheck2 className="h-4 w-4 text-status-verified" />
                </div>
                <p className="tabular-mono mt-2 text-2xl font-bold text-status-verified">
                  {data.kpis.verifiedDeliveries}
                </p>
                <p className="tabular-mono mt-0.5 text-[11px] text-ink-500">
                  {data.kpis.avgVisualMatchScore !== null
                    ? `${Math.round(data.kpis.avgVisualMatchScore * 100)}% avg AI match`
                    : isFr
                      ? "Première livraison en cours"
                      : "Awaiting first audited delivery"}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                <div className="flex items-center justify-between text-xs font-medium text-ink-500">
                  <span>{isFr ? "Besoins ouverts" : "Open Requirements"}</span>
                  <ListChecks className="h-4 w-4 text-forest-800 dark:text-emerald-400" />
                </div>
                <p className="tabular-mono mt-2 text-2xl font-bold">
                  {data.kpis.openNeedsCount}
                </p>
                <p className="tabular-mono mt-0.5 text-[11px] text-ink-500">
                  {data.kpis.totalOpenXaf > 0
                    ? `${formatXaf(data.kpis.totalOpenXaf)} (${formatUsd(data.kpis.totalOpenUsd)})`
                    : isFr
                      ? "Tous couverts"
                      : "Fully funded"}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
                <div className="flex items-center justify-between text-xs font-medium text-ink-500">
                  <span>{isFr ? "Repas vérifiés" : "Verified Meals"}</span>
                  <Utensils className="h-4 w-4 text-forest-800 dark:text-emerald-400" />
                </div>
                <p className="tabular-mono mt-2 text-2xl font-bold">
                  {data.kpis.totalVerifiedMeals.toLocaleString()}
                </p>
                <p className="tabular-mono mt-0.5 text-[11px] text-ink-500">
                  +{data.kpis.totalOpenMeals.toLocaleString()}{" "}
                  {isFr ? "en besoins ouverts" : "in open needs"}
                </p>
              </div>
            </section>

            {/* Direct Receiving Details (Mobile Money & Bank RIB) */}
            <section className="rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Landmark className="h-5 w-5 text-forest-900 dark:text-emerald-400" />
                  <div>
                    <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                      {isFr
                        ? "Envoyer un don directement"
                        : "Send support directly"}
                    </h2>
                    <p className="text-xs text-ink-500 dark:text-zinc-400">
                      {isFr
                        ? "Coordonnées Mobile Money & Banque vérifiées."
                        : "Verified Mobile Money & Bank details for direct transfers."}
                    </p>
                  </div>
                </div>
                {isOwnOrg ? (
                  <Link
                    href="/org?tab=payout"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-sub px-3 py-1 text-[11px] font-bold text-ink-900 transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-canvas dark:text-sunburst"
                  >
                    {isFr ? "Modifier mes coordonnées" : "Edit Payout Details"}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                ) : (
                  data.viewerAuthenticated && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isFr ? "Accès Donateur vérifié" : "Verified Donor Access"}
                    </span>
                  )
                )}
              </div>

              {!data.viewerAuthenticated ? (
                <div className="mt-4 flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-border bg-surface-sub p-4 sm:flex-row sm:items-center dark:border-dark-border dark:bg-dark-canvas">
                  <div className="flex items-start gap-2.5 text-xs text-ink-600 dark:text-zinc-300">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-forest-900 dark:text-emerald-400" />
                    <div>
                      <p className="font-bold text-ink-900 dark:text-white">
                        {isFr
                          ? "Connectez-vous pour afficher le numéro MTN/Orange Money et le RIB bancaire"
                          : "Sign in to reveal this orphanage's verified Mobile Money & Bank RIB"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-500 dark:text-zinc-400">
                        {isFr
                          ? "Pour éviter le spam et la fraude, les coordonnées bancaires ne sont jamais exposées aux visiteurs anonymes."
                          : "To prevent scraping and social-engineering scams, payout accounts are never exposed to anonymous visitors."}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/login?next=${encodeURIComponent(`/organizations/${data.organization.slug}`)}`}
                    className="shrink-0 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white hover:bg-forest-950"
                  >
                    {isFr ? "Connexion Donateur" : "Sign In to Reveal"}
                  </Link>
                </div>
              ) : data.payoutRails &&
                (data.payoutRails.momo_number ||
                  data.payoutRails.bank_account_number) ? (
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {data.payoutRails.momo_number && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-forest-800 dark:text-emerald-300">
                            <Smartphone className="h-3.5 w-3.5" />
                            {data.payoutRails.momo_provider?.replaceAll(
                              "_",
                              " "
                            ) ?? "Mobile Money"}
                          </p>
                          <p className="tabular-mono mt-1 text-sm font-bold text-ink-900 dark:text-white">
                            {data.payoutRails.momo_number}
                          </p>
                          {data.payoutRails.momo_account_name && (
                            <p className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
                              {isFr ? "Titulaire : " : "Account Name: "}
                              {data.payoutRails.momo_account_name}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            copyValue("momo", data.payoutRails!.momo_number!)
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface px-3 py-1.5 text-[11px] font-bold hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                          {copiedField === "momo"
                            ? isFr
                              ? "Copié"
                              : "Copied"
                            : isFr
                              ? "Copier"
                              : "Copy"}
                        </button>
                      </div>
                    )}

                    {data.payoutRails.bank_account_number && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-canvas p-4 dark:border-dark-border dark:bg-dark-canvas">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-500">
                            <Landmark className="h-3.5 w-3.5" />
                            {data.payoutRails.bank_name || "Bank Transfer"}
                          </p>
                          <p className="tabular-mono mt-1 break-all text-sm font-bold text-ink-900 dark:text-white">
                            {data.payoutRails.bank_account_number}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
                            {data.payoutRails.bank_account_holder || ""}
                            {data.payoutRails.bank_swift_code
                              ? ` · SWIFT: ${data.payoutRails.bank_swift_code}`
                              : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            copyValue(
                              "bank",
                              data.payoutRails!.bank_account_number!
                            )
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface px-3 py-1.5 text-[11px] font-bold hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                          {copiedField === "bank"
                            ? isFr
                              ? "Copié"
                              : "Copied"
                            : isFr
                              ? "Copier"
                              : "Copy"}
                        </button>
                      </div>
                    )}
                  </div>

                  {data.payoutRails.payment_instructions && (
                    <p className="rounded-xl bg-surface-sub px-4 py-2.5 text-xs text-ink-600 dark:bg-dark-canvas dark:text-zinc-300">
                      <span className="font-bold">
                        {isFr ? "Note de virement : " : "Transfer Note: "}
                      </span>
                      {data.payoutRails.payment_instructions}
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-4 rounded-xl bg-surface-sub p-4 text-xs text-ink-500 dark:bg-dark-canvas dark:text-zinc-400">
                  {isFr
                    ? "Cette organisation n'a pas encore renseigné ses coordonnées Mobile Money / Banque — vous pouvez régler le fournisseur directement et enregistrer le reçu."
                    : "This organization has not added Mobile Money or Bank details yet — you can pay a local supplier directly and log the receipt reference."}
                </p>
              )}
            </section>

            {/* Sub-tabs: Modern Segmented Pill Bar */}
            <section className="space-y-4">
              <div
                role="tablist"
                aria-label="Organization profile sections"
                className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-border bg-surface-sub p-1.5 dark:border-dark-border dark:bg-dark-surface"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "needs"}
                  onClick={() => setActiveTab("needs")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 dark:focus-visible:ring-sunburst/60 cursor-pointer ${
                    activeTab === "needs"
                      ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                      : "text-ink-600 hover:bg-surface hover:text-ink-900 dark:text-zinc-300 dark:hover:bg-dark-canvas dark:hover:text-white"
                  }`}
                >
                  <span>
                    {isFr
                      ? "Besoins & Listes d'articles"
                      : "Requirements & Itemized Lists"}
                  </span>
                  <span
                    className={`tabular-mono rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      activeTab === "needs"
                        ? "bg-sunburst text-forest-900 dark:bg-forest-900 dark:text-sunburst"
                        : "bg-surface text-ink-600 dark:bg-dark-canvas dark:text-zinc-300"
                    }`}
                  >
                    {data.needs.open.length +
                      data.needs.funded.length +
                      data.needs.verified.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "proofs"}
                  onClick={() => setActiveTab("proofs")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 dark:focus-visible:ring-sunburst/60 cursor-pointer ${
                    activeTab === "proofs"
                      ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                      : "text-ink-600 hover:bg-surface hover:text-ink-900 dark:text-zinc-300 dark:hover:bg-dark-canvas dark:hover:text-white"
                  }`}
                >
                  <span>
                    {isFr
                      ? "Preuves de livraison vérifiées"
                      : "Verified Delivery Proofs"}
                  </span>
                  <span
                    className={`tabular-mono rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      activeTab === "proofs"
                        ? "bg-sunburst text-forest-900 dark:bg-forest-900 dark:text-sunburst"
                        : "bg-surface text-ink-600 dark:bg-dark-canvas dark:text-zinc-300"
                    }`}
                  >
                    {data.verifiedProofs.length}
                  </span>
                </button>
              </div>

              {activeTab === "needs" && (
                <div className="space-y-6">
                  {/* Active Open & Funded Needs */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-forest-800 dark:text-emerald-400">
                      {isFr
                        ? `Besoins actifs (${allActiveNeeds.length})`
                        : `Active Priority Requirements (${allActiveNeeds.length})`}
                    </h3>
                    {allActiveNeeds.length === 0 ? (
                      <div className="rounded-2xl border border-border bg-surface p-6 text-xs text-ink-500 dark:border-dark-border dark:bg-dark-surface">
                        {isFr
                          ? "Aucun besoin ouvert actuellement — toutes les demandes actives ont été financées."
                          : "No open requirements at the moment — all current requests are funded."}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {allActiveNeeds.map((need) => (
                          <article
                            key={need.id}
                            className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface"
                          >
                            <div>
                              {need.evidencePhotoUrl && (
                                <div className="mb-3 overflow-hidden rounded-xl border border-border dark:border-dark-border">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={need.evidencePhotoUrl}
                                    alt={isFr ? need.title_fr : need.title_en}
                                    className="h-44 w-full object-cover"
                                  />
                                </div>
                              )}
                              <div className="flex items-start justify-between gap-2">
                                <span className="rounded-full bg-surface-sub px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink-500 dark:bg-dark-canvas dark:text-zinc-300">
                                  {formatNeedCategory(need.category, isFr)}
                                </span>
                                <StatusPill
                                  status={
                                    need.status === "VERIFIED"
                                      ? "VERIFIED"
                                      : "PENDING"
                                  }
                                  label={need.status}
                                />
                              </div>

                              <h4 className="mt-2.5 text-base font-bold text-ink-900 dark:text-white">
                                {isFr ? need.title_fr : need.title_en}
                              </h4>

                              {need.notes && (
                                <p className="mt-1.5 text-xs leading-relaxed text-ink-500 dark:text-zinc-400">
                                  {need.notes}
                                </p>
                              )}

                              <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-surface-sub p-3 text-xs dark:bg-dark-canvas">
                                <div>
                                  <span className="block text-[10px] font-medium uppercase text-ink-500">
                                    {isFr ? "Objectif" : "Target"}
                                  </span>
                                  <span className="tabular-mono font-bold text-ink-900 dark:text-white">
                                    {formatXaf(need.target_amount_xaf)}
                                  </span>
                                  <span className="tabular-mono ml-1 text-[10px] text-ink-500">
                                    ({formatUsd(need.target_amount_usd)})
                                  </span>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-medium uppercase text-ink-500">
                                    {isFr ? "Repas est." : "Est. Meals"}
                                  </span>
                                  <span className="tabular-mono font-bold text-ink-900 dark:text-white">
                                    {(need.estimated_meals ?? 0).toLocaleString()}
                                  </span>
                                </div>
                              </div>

                              {Array.isArray(need.expected_items) &&
                                need.expected_items.length > 0 && (
                                  <div className="mt-3">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">
                                      {isFr
                                        ? "Articles demandés :"
                                        : "Itemized Supplies:"}
                                    </p>
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                      {need.expected_items.map((it) => (
                                        <span
                                          key={`${it.item}-${it.qty}`}
                                          className="tabular-mono rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] font-semibold text-ink-700 dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200"
                                        >
                                          {it.qty}× {it.item}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                )}
                            </div>

                            <div className="mt-4 pt-3 border-t border-border/60 dark:border-dark-border/60">
                              {canFund ? (
                                <button
                                  type="button"
                                  onClick={() => openPledgeModal(need)}
                                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-forest-950 cursor-pointer"
                                >
                                  <HeartHandshake className="h-3.5 w-3.5" />
                                  {isFr
                                    ? "Financer ce besoin"
                                    : "Fund This Requirement"}
                                </button>
                              ) : isOwnOrg ? (
                                <div className="flex flex-wrap items-center gap-2">
                                  <Link
                                    href="/org?tab=need"
                                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-border bg-surface-sub px-4 py-2 text-xs font-bold text-ink-900 transition hover:bg-canvas dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                                  >
                                    {isFr ? "Modifier ce besoin" : "Edit Requirement"}
                                  </Link>
                                  <Link
                                    href="/org?tab=capture"
                                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-forest-950 dark:bg-sunburst dark:text-forest-900"
                                  >
                                    {isFr ? "Soumettre preuve" : "Submit Proof"}
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  </Link>
                                </div>
                              ) : isOrgStaffViewer ? (
                                <p className="text-center text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                                  {isFr
                                    ? "Visible par les donateurs vérifiés"
                                    : "Visible to verified donors"}
                                </p>
                              ) : (
                                <Link
                                  href={`/login?next=${encodeURIComponent(`/organizations/${data.organization.slug}`)}`}
                                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-border bg-surface-sub px-4 py-2 text-xs font-bold text-ink-900 hover:bg-canvas dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                                >
                                  <Lock className="h-3.5 w-3.5" />
                                  {isFr
                                    ? "Connexion pour financer"
                                    : "Sign In to Fund"}
                                </Link>
                              )}
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Completed / Verified Needs */}
                  {data.needs.verified.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-status-verified">
                        {isFr
                          ? `Besoins déjà livrés et vérifiés (${data.needs.verified.length})`
                          : `Fulfilled & Audited Requirements (${data.needs.verified.length})`}
                      </h3>
                      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface dark:divide-dark-border dark:border-dark-border dark:bg-dark-surface">
                        {data.needs.verified.map((need) => {
                          const linkedProof = data.verifiedProofs.find(
                            (p) => p.needRequestId === need.id
                          );
                          return (
                            <div
                              key={need.id}
                              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
                            >
                              <div>
                                <p className="font-bold text-ink-900 dark:text-white">
                                  {isFr ? need.title_fr : need.title_en}
                                </p>
                                <p className="tabular-mono mt-0.5 text-[11px] text-ink-500">
                                  {formatXaf(need.target_amount_xaf)} ·{" "}
                                  {(need.estimated_meals ?? 0).toLocaleString()}{" "}
                                  meals
                                </p>
                              </div>
                              <div className="flex items-center gap-2.5">
                                <StatusPill status="VERIFIED" />
                                {linkedProof?.certificateHash && (
                                  <Link
                                    href={`/verify/${linkedProof.certificateHash}`}
                                    className="inline-flex items-center gap-1 font-bold text-forest-800 hover:underline dark:text-emerald-400"
                                  >
                                    {isFr ? "Certificat" : "Certificate"}
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  </Link>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "proofs" && (
                <div>
                  {data.verifiedProofs.length === 0 ? (
                    <div className="rounded-2xl border border-border bg-surface p-8 text-center text-xs text-ink-500 dark:border-dark-border dark:bg-dark-surface">
                      {isFr
                        ? "Aucune preuve de livraison vérifiée publiée pour le moment."
                        : "No verified delivery proofs published yet for this organization."}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                      {data.verifiedProofs.map((proof) => {
                        const receiptTotal =
                          proof.extractedReceipt?.grand_total_xaf ??
                          proof.extractedReceipt?.total_xaf ??
                          proof.targetAmountXaf;
                        const isQuarantined =
                          proof.safeguardingStatus === "QUARANTINED_MINORS";

                        return (
                          <article
                            key={proof.proofId}
                            className="flex flex-col overflow-hidden rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface"
                          >
                            <div className="relative flex h-44 items-center justify-center bg-surface-sub dark:bg-dark-canvas">
                              {isQuarantined ? (
                                <div className="flex flex-col items-center gap-2 px-4 text-center">
                                  <ShieldCheck className="h-9 w-9 text-indigo-500" />
                                  <span className="rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                                    {isFr
                                      ? "Protégé — Protection des mineurs"
                                      : "Safeguarding Protected"}
                                  </span>
                                  <span className="text-[10px] text-ink-500">
                                    {isFr
                                      ? "Photo mise en quarantaine · Reçu audité"
                                      : "Supply photo quarantined · Receipt verified"}
                                  </span>
                                </div>
                              ) : proof.sanitizedSupplyUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={proof.sanitizedSupplyUrl}
                                  alt={
                                    isFr ? proof.needTitleFr : proof.needTitleEn
                                  }
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex flex-col items-center gap-1.5 text-ink-500">
                                  <FileCheck2 className="h-8 w-8 text-status-verified" />
                                  <span className="text-[11px] font-semibold">
                                    {isFr
                                      ? "Preuve auditée par IA"
                                      : "AI-Audited Delivery"}
                                  </span>
                                </div>
                              )}
                              {proof.isDemo && (
                                <span className="absolute right-2.5 top-2.5 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-white">
                                  DEMO
                                </span>
                              )}
                            </div>

                            <div className="flex flex-1 flex-col justify-between p-4">
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <StatusPill status="VERIFIED" />
                                  <span className="tabular-mono text-[10px] text-ink-500">
                                    {proof.verifiedAt
                                      ? new Date(
                                          proof.verifiedAt
                                        ).toLocaleDateString()
                                      : ""}
                                  </span>
                                </div>

                                <h4 className="mt-2 text-sm font-bold text-ink-900 dark:text-white">
                                  {isFr ? proof.needTitleFr : proof.needTitleEn}
                                </h4>

                                <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-surface-sub p-2.5 text-xs dark:bg-dark-canvas">
                                  <div>
                                    <span className="block text-[10px] uppercase text-ink-500">
                                      {isFr ? "Montant reçu" : "Receipt Total"}
                                    </span>
                                    <span className="tabular-mono font-bold">
                                      {formatXaf(receiptTotal)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="block text-[10px] uppercase text-ink-500">
                                      AI Match
                                    </span>
                                    <span className="tabular-mono font-bold text-status-verified">
                                      {proof.visualMatchScore !== null
                                        ? `${Math.round(proof.visualMatchScore * 100)}%`
                                        : "—"}
                                    </span>
                                  </div>
                                </div>

                                {(isFr
                                  ? proof.aiReasoningFr
                                  : proof.aiReasoningEn) && (
                                  <p className="mt-2.5 line-clamp-2 text-[11px] text-ink-500 dark:text-zinc-400">
                                    {isFr
                                      ? proof.aiReasoningFr
                                      : proof.aiReasoningEn}
                                  </p>
                                )}
                              </div>

                              <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3 dark:border-dark-border/60">
                                <span className="text-xs text-ink-500">
                                  {proof.verifiedAt
                                    ? new Date(proof.verifiedAt).toLocaleDateString(
                                        isFr ? "fr-FR" : "en-US",
                                        { month: "short", day: "numeric", year: "numeric" }
                                      )
                                    : ""}
                                </span>
                                <Link
                                  href={`/verify/${proof.certificateHash}`}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-forest-900 hover:underline dark:text-emerald-400"
                                >
                                  {isFr ? "Voir la preuve" : "View Proof"}
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                </Link>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Native <dialog> Modal to Log a Direct Non-Custodial Pledge */}
      <dialog
        ref={dialogRef}
        onClose={() => setPledgeOpen(false)}
        aria-labelledby={dialogTitleId}
        className="m-auto w-[min(94vw,34rem)] rounded-2xl border border-border bg-surface p-0 text-ink-900 shadow-2xl dark:border-dark-border dark:bg-dark-surface dark:text-zinc-100"
      >
        <div className="flex items-center justify-between border-b border-border bg-receipt-bg px-5 py-4 text-white dark:border-dark-border">
          <div>
            <h1 id={dialogTitleId} className="text-sm font-bold">
              {data
                ? `${isFr ? "Financer" : "Fund"} ${data.organization.name}`
                : t.donor.logPledge}
            </h1>
            {data && (
              <p className="text-[11px] text-zinc-400">
                {data.organization.region_public} · 100% Direct Non-Custodial
                Transfer
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPledgeOpen(false)}
            aria-label="Close pledge modal"
            className="rounded-full p-1 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmitPledge} className="space-y-4 p-5">
          <div>
            <label className="block text-xs font-semibold">
              {isFr
                ? "Affecter à un besoin prioritaire"
                : "Allocate toward priority requirement"}
            </label>
            <select
              required
              value={selectedNeedId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedNeedId(nextId);
                const found = allModalNeeds.find((n) => n.id === nextId);
                if (found) setAmountXaf(String(found.target_amount_xaf));
              }}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-medium dark:border-dark-border dark:bg-dark-canvas"
            >
              {allModalNeeds.map((n) => (
                <option key={n.id} value={n.id}>
                  {isFr ? n.title_fr : n.title_en} ·{" "}
                  {formatXaf(n.target_amount_xaf)} ({n.status})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold">
              {isFr
                ? "Votre nom ou groupe (privé par défaut)"
                : "Your Name or Group (kept private unless Public)"}
            </label>
            <input
              type="text"
              required
              value={donorOrgName}
              onChange={(e) => setDonorOrgName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold">
                {t.donor.donorType}
              </label>
              <select
                value={donorType}
                onChange={(e) =>
                  setDonorType(e.target.value as typeof donorType)
                }
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
              >
                <option value="DIASPORA_GROUP">Diaspora Group</option>
                <option value="CSR">Corporate CSR</option>
                <option value="FOUNDATION">Foundation</option>
                <option value="INDIVIDUAL">Individual</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold">
                {isFr ? "Moyen de paiement" : "How Did You Send It?"}
              </label>
              <select
                value={paymentRail}
                onChange={(e) =>
                  setPaymentRail(e.target.value as typeof paymentRail)
                }
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
              >
                <option value="MOBILE_MONEY">Mobile Money (MTN/Orange)</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="DIRECT_SUPPLIER">Direct Supplier Payment</option>
                <option value="CASH_HANDOFF">Receipted Cash Handoff</option>
              </select>
            </div>
          </div>

          <PaymentReceiptUploader
            value={transferReceipt}
            onChange={setTransferReceipt}
            onExtracted={({ refId, amountXaf: extractedAmt }) => {
              if (refId && !externalRefId.trim()) setExternalRefId(refId);
              if (extractedAmt && extractedAmt >= 1000) {
                setAmountXaf(String(extractedAmt));
              }
            }}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold">
                {t.donor.amountXaf}
              </label>
              <input
                type="number"
                required
                min={1000}
                value={amountXaf}
                onChange={(e) => setAmountXaf(e.target.value)}
                className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold">
                {isFr
                  ? "N° de confirmation MoMo / Banque"
                  : "MoMo / Bank Confirmation ID"}
                {transferReceipt && (
                  <span className="ml-1 font-normal text-ink-500">
                    ({isFr ? "optionnel" : "optional"})
                  </span>
                )}
              </label>
              <input
                type="text"
                required={!transferReceipt}
                placeholder={
                  isFr
                    ? "Ex. PP261211... (SMS MoMo ou reçu)"
                    : "e.g. PP261211... (from MoMo SMS or slip)"
                }
                value={externalRefId}
                onChange={(e) => setExternalRefId(e.target.value)}
                className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
              />
              <p className="mt-1 text-[10px] leading-snug text-ink-500 dark:text-zinc-400">
                {isFr
                  ? "Le numéro de transaction reçu par SMS MTN/Orange ou sur le bordereau (reste privé)."
                  : "The transaction number from your MTN MoMo / Orange Money SMS or bank receipt (kept private)."}
              </p>
            </div>
          </div>

          {/* 3-State Opt-In Visibility Toggle (Anonymous by Default — Off-Chain) */}
          <div className="space-y-2 rounded-xl border border-border bg-surface-sub p-3.5 dark:border-dark-border dark:bg-dark-canvas">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink-900 dark:text-white">
                {isFr
                  ? "Visibilité sur le registre public"
                  : "Public Ledger Visibility"}
              </span>
              <span className="text-[10px] font-semibold text-status-verified">
                {isFr ? "Anonyme par défaut" : "Anonymous by default"}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                {
                  id: "ANONYMOUS" as const,
                  label: isFr ? "Anonyme" : "Anonymous",
                  sub: "MLG-XXXX",
                },
                {
                  id: "ALIAS" as const,
                  label: isFr ? "Alias / Groupe" : "Alias / Group",
                  sub: isFr ? "Nom choisi" : "Custom label",
                },
                {
                  id: "PUBLIC" as const,
                  label: isFr ? "Public / RSE" : "Public / CSR",
                  sub: isFr ? "Nom complet" : "Full name",
                },
              ].map((opt) => {
                const active = visibilityMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setVisibilityMode(opt.id)}
                    className={`rounded-xl border px-2.5 py-2 text-left transition cursor-pointer ${
                      active
                        ? "border-forest-900 bg-forest-900 text-white dark:border-sunburst dark:bg-sunburst dark:text-forest-900"
                        : "border-border bg-surface text-ink-700 hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-300"
                    }`}
                  >
                    <span className="block text-[11px] font-bold">
                      {opt.label}
                    </span>
                    <span
                      className={`block text-[10px] ${
                        active
                          ? "text-amber-100/80 dark:text-forest-900/75"
                          : "text-ink-500 dark:text-zinc-400"
                      }`}
                    >
                      {opt.sub}
                    </span>
                  </button>
                );
              })}
            </div>
            {visibilityMode === "ALIAS" && (
              <input
                type="text"
                required
                placeholder={
                  isFr
                    ? "Ex. Amis de la Diaspora ou Douala Running Crew"
                    : "e.g. Douala Running Crew or Diaspora Friends"
                }
                value={publicAlias}
                onChange={(e) => setPublicAlias(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-surface"
              />
            )}
            <p className="text-[11px] leading-relaxed text-ink-500 dark:text-zinc-400">
              {isFr
                ? "Aucune donnée personnelle n'est scellée dans le registre SHA-256. Un code MLG-XXXX-XXXX privé est généré pour vérifier la livraison à tout moment."
                : "Zero donor PII is written into the SHA-256 ledger. You'll receive a private MLG-XXXX-XXXX code to verify receipts & delivery publicly anytime."}
            </p>
          </div>

          {pledgeError && (
            <p className="rounded-xl bg-rose-50 p-2.5 text-xs font-semibold text-rose-700">
              {pledgeError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !selectedNeedId}
            aria-busy={submitting}
            className="pressable inline-flex w-full items-center justify-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-forest-950 disabled:opacity-85 cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-sunburst" />
                <span>{isFr ? "Enregistrement du don…" : "Recording pledge…"}</span>
              </>
            ) : (
              t.donor.submitPledge
            )}
          </button>
        </form>
      </dialog>
    </div>
  );
}
