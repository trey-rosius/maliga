"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  HeartHandshake,
  MapPin,
  ReceiptText,
  X,
  Lock,
  Search,
  Users,
  Landmark,
  Copy,
  Star,
  Zap,
  Loader2,
  Clock,
  Handshake,
} from "lucide-react";
import { StatusPill } from "@/components/app-shell";
import {
  PolicyPackBadge,
  TrustTierBadge,
  VouchedByBadge,
} from "@/components/trust-badges";
import { DonorOrgSkeletonGrid, LoadingBanner } from "@/components/loading-ui";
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
}

interface VettedOrgDirectoryItem {
  id: string;
  slug: string;
  name: string;
  org_type: string;
  policy_pack?: string;
  geo_precision?: string;
  ladder_tier?: string;
  region_public: string;
  beneficiary_count: number | null;
  vetting_status: string;
  trust_tier?: "PILOT" | "VERIFIED" | "TRUSTED_VOUCHER";
  vouched_by_org_id?: string | null;
  vouched_by_org_name?: string | null;
  peerVouches?: Array<{
    id: string;
    voucher_name: string;
    voucher_role: string;
    vouch_note: string;
  }>;
  responsiveness_rating?: number | null;
  responsiveness_note?: string | null;
  created_at?: string;
  responsiveness?: {
    avgProofHours: number | null;
    verifiedProofCount: number;
    rankingScore: number;
    tier: "FAST_RESPONDER" | "RESPONSIVE" | "NEWLY_VETTED";
  };
  payoutRails?: PayoutRails | null;
  stats: {
    openCount: number;
    fundedCount: number;
    verifiedCount: number;
    overdueCount?: number;
    totalOpenXaf: number;
    totalOpenUsd: number;
    totalOpenMeals: number;
  };
  openNeeds: OrgNeedItem[];
  fundedNeeds: OrgNeedItem[];
  verifiedNeeds: OrgNeedItem[];
}

interface PledgeRow {
  id: string;
  donor_org_name: string;
  donor_type: string;
  amount_xaf: number;
  amount_usd: number | null;
  payment_rail: string;
  external_ref_id: string;
  is_public_donor: boolean;
  attestation_code?: string;
  visibility_mode?: "ANONYMOUS" | "ALIAS" | "PUBLIC";
  public_alias?: string | null;
  paymentReceiptUrl?: string | null;
  created_at: string;
  need_requests?: {
    title_en: string;
    title_fr: string;
    status: string;
    estimated_meals: number | null;
    organizations?: { name: string; slug?: string; region_public: string } | null;
    delivery_proofs?: Array<{
      id: string;
      audit_status: "PENDING" | "VERIFIED" | "NEEDS_REVIEW" | "FLAGGED";
      safeguarding_status:
        | "PENDING"
        | "CLEAN"
        | "REDACTED_FACES"
        | "QUARANTINED_MINORS";
      visual_match_score: number | null;
      certificate_hash: string | null;
    }>;
  } | null;
}

type OrgFilter =
  | "ALL"
  | "CHILD_SAFEGUARDING_FOOD"
  | "EVENT_SPONSORSHIP"
  | "COMMUNITY_MILESTONE"
  | "DOUALA"
  | "YAOUNDE";
type DonorTab = "homes" | "donations";
type DonationStatusFilter = "ALL" | "VERIFIED" | "AWAITING";

export default function DonorPortalPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10 sm:px-6">
          <DonorOrgSkeletonGrid count={3} />
        </div>
      }
    >
      <DonorPortalContent />
    </Suspense>
  );
}

function DonorPortalContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { lang, t, actor, authLoading } = useApp();
  const isFr = lang === "fr";
  const isDonorOrAdmin = Boolean(
    actor && (actor.role === "DONOR" || actor.role === "ADMIN")
  );
  const activeTab: DonorTab =
    searchParams.get("tab") === "donations" ? "donations" : "homes";
  const [donationFilter, setDonationFilter] =
    useState<DonationStatusFilter>("ALL");

  function switchDonorTab(next: DonorTab) {
    router.replace(next === "donations" ? "/donor?tab=donations" : "/donor", {
      scroll: false,
    });
  }

  const orgsCacheKey = `donor:orgs:${actor?.userId ?? "anon"}`;
  const pledgesCacheKey = `donor:pledges:${actor?.userId ?? "anon"}`;

  const [organizations, setOrganizations] = useState<VettedOrgDirectoryItem[]>(
    () => getCached<VettedOrgDirectoryItem[]>(orgsCacheKey) ?? []
  );
  const [pledges, setPledges] = useState<PledgeRow[]>(
    () => getCached<PledgeRow[]>(pledgesCacheKey) ?? []
  );
  const [orgsLoading, setOrgsLoading] = useState(
    () => !getCached<VettedOrgDirectoryItem[]>(orgsCacheKey)
  );
  const [pledgesLoading, setPledgesLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<OrgFilter>("ALL");
  const [sortBy, setSortBy] = useState<"RECOMMENDED" | "URGENT" | "NEWEST">(
    "RECOMMENDED"
  );

  // Modal state: fund an organization directly
  const [fundOrg, setFundOrg] = useState<VettedOrgDirectoryItem | null>(null);
  const [selectedNeedId, setSelectedNeedId] = useState("");

  // Pledge form state
  const [donorOrgName, setDonorOrgName] = useState("");
  const [donorType, setDonorType] = useState<
    "DIASPORA_GROUP" | "CSR" | "FOUNDATION" | "SPONSOR" | "INDIVIDUAL"
  >("DIASPORA_GROUP");
  const [amountXaf, setAmountXaf] = useState("150000");
  const [paymentRail, setPaymentRail] = useState<
    "BANK_TRANSFER" | "MOBILE_MONEY" | "DIRECT_SUPPLIER" | "CASH_HANDOFF"
  >("DIRECT_SUPPLIER");
  const [supplierNameOptional, setSupplierNameOptional] = useState("");
  const [proofDueDays, setProofDueDays] = useState<7 | 14>(14);
  const [externalRefId, setExternalRefId] = useState("");
  const [transferReceipt, setTransferReceipt] =
    useState<UploadedTransferReceipt | null>(null);
  const [visibilityMode, setVisibilityMode] = useState<
    "ANONYMOUS" | "ALIAS" | "PUBLIC"
  >("ANONYMOUS");
  const [publicAlias, setPublicAlias] = useState("");
  const [latestAttestationCode, setLatestAttestationCode] = useState<
    string | null
  >(null);
  const [updatingVisibilityId, setUpdatingVisibilityId] = useState<
    string | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [expectedDates, setExpectedDates] = useState<Record<7 | 14, string>>({
    7: "",
    14: "",
  });

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const now = Date.now();
      const fmt = (days: number) =>
        new Date(now + days * 24 * 60 * 60 * 1000).toLocaleDateString(
          isFr ? "fr-FR" : "en-US",
          { month: "short", day: "numeric" }
        );
      setExpectedDates({ 7: fmt(7), 14: fmt(14) });
    });
    return () => {
      cancelled = true;
    };
  }, [isFr]);

  function formatPaymentRailLabel(rail: string): string {
    if (rail in t.paymentRails) {
      return t.paymentRails[rail as keyof typeof t.paymentRails];
    }
    return rail.replaceAll("_", " ");
  }

  function formatExpectedDate(daysFromNow: 7 | 14): string {
    return expectedDates[daysFromNow] || `${daysFromNow} ${isFr ? "jours" : "days"}`;
  }

  function copyValue(key: string, value: string) {
    void navigator.clipboard.writeText(value);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1800);
  }

  const fundDialogRef = useRef<HTMLDialogElement>(null);
  const fundTitleId = useId();

  const loadData = useCallback(
    async (force = false) => {
      const cachedOrgs = getCached<VettedOrgDirectoryItem[]>(orgsCacheKey);
      const cachedPledges = getCached<PledgeRow[]>(pledgesCacheKey);
      const shouldLoadPledges = Boolean(
        actor && (actor.role === "DONOR" || actor.role === "ADMIN")
      );

      if (cachedOrgs && !force) {
        setOrganizations(cachedOrgs);
        setOrgsLoading(false);
      } else if (!cachedOrgs) {
        setOrgsLoading(true);
      }

      if (shouldLoadPledges) {
        if (cachedPledges && !force) {
          setPledges(cachedPledges);
          setPledgesLoading(false);
        } else if (!cachedPledges) {
          setPledgesLoading(true);
        }
      }

      if (
        !force &&
        isCacheFresh(orgsCacheKey, 25_000) &&
        (!shouldLoadPledges || isCacheFresh(pledgesCacheKey, 25_000))
      ) {
        return;
      }

      try {
        let authHeaders: Record<string, string> = {};
        if (actor) {
          try {
            const { data } = await getBrowserBackend().auth.getSession();
            const token = data?.session?.access_token;
            if (token) authHeaders = { authorization: `Bearer ${token}` };
          } catch {
            // Fall back to HTTP-only session cookies
          }
        }

        let needsRes = await fetch("/api/needs", {
          headers: authHeaders,
          credentials: "include",
          cache: "no-store",
        });
        if (!needsRes.ok && needsRes.status >= 500) {
          await new Promise((r) => setTimeout(r, 1400));
          needsRes = await fetch("/api/needs", {
            headers: authHeaders,
            credentials: "include",
            cache: "no-store",
          });
        }
        if (needsRes.ok) {
          const payload = (await needsRes.json()) as {
            organizations?: VettedOrgDirectoryItem[];
          };
          const list = payload.organizations ?? [];
          setCached(orgsCacheKey, list);
          setOrganizations(list);
        }

        if (shouldLoadPledges) {
          let res = await fetch("/api/pledges", {
            headers: authHeaders,
            credentials: "include",
            cache: "no-store",
          });
          if (!res.ok && res.status >= 500) {
            await new Promise((r) => setTimeout(r, 1400));
            res = await fetch("/api/pledges", {
              headers: authHeaders,
              credentials: "include",
              cache: "no-store",
            });
          }
          if (res.ok) {
            const payload = (await res.json()) as { pledges: PledgeRow[] };
            const list = payload.pledges ?? [];
            setCached(pledgesCacheKey, list);
            setPledges(list);
          }
        }
      } finally {
        setOrgsLoading(false);
        setPledgesLoading(false);
      }
    },
    [actor, orgsCacheKey, pledgesCacheKey]
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  function openFundOrganization(
    org: VettedOrgDirectoryItem,
    specificNeed?: OrgNeedItem
  ) {
    const selectableNeeds = [...org.openNeeds, ...org.fundedNeeds];
    const targetNeed = specificNeed ?? selectableNeeds[0] ?? org.verifiedNeeds[0];
    setFundOrg(org);
    setSelectedNeedId(targetNeed?.id ?? "");
    setAmountXaf(String(targetNeed?.target_amount_xaf ?? 100000));
    setDonorOrgName(actor?.name ?? "");
    setTransferReceipt(null);
    setExternalRefId("");
    setVisibilityMode("ANONYMOUS");
    setPublicAlias("");
    setError(null);
  }

  useEffect(() => {
    const dialog = fundDialogRef.current;
    if (!dialog) return;
    if (fundOrg && !dialog.open) dialog.showModal();
    else if (!fundOrg && dialog.open) dialog.close();
  }, [fundOrg]);

  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = organizations.filter((org) => {
      if (
        filter === "DOUALA" &&
        !org.region_public.toLowerCase().includes("douala")
      ) {
        return false;
      }
      if (
        filter === "YAOUNDE" &&
        !org.region_public.toLowerCase().includes("yaound")
      ) {
        return false;
      }
      if (
        (filter === "CHILD_SAFEGUARDING_FOOD" ||
          filter === "EVENT_SPONSORSHIP" ||
          filter === "COMMUNITY_MILESTONE") &&
        (org.policy_pack ?? "CHILD_SAFEGUARDING_FOOD") !== filter
      ) {
        return false;
      }
      if (q) {
        const hay = `${org.name} ${org.region_public} ${org.org_type}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === "URGENT") {
        return b.stats.totalOpenXaf - a.stats.totalOpenXaf;
      }
      if (sortBy === "NEWEST") {
        return Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? "");
      }
      // RECOMMENDED: highest Trust Ops responsiveness + fastest proof turnaround
      const scoreA = a.responsiveness?.rankingScore ?? 0;
      const scoreB = b.responsiveness?.rankingScore ?? 0;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.stats.verifiedCount - a.stats.verifiedCount;
    });
  }, [organizations, search, filter, sortBy]);

  async function handleLogPledge(e: React.FormEvent) {
    e.preventDefault();
    if (!fundOrg || !selectedNeedId) return;
    setSubmitting(true);
    setError(null);
    try {
      let authHeaders: Record<string, string> = {};
      try {
        const { data } = await getBrowserBackend().auth.getSession();
        const token = data?.session?.access_token;
        if (token) authHeaders = { authorization: `Bearer ${token}` };
      } catch {
        // Fall back to HTTP-only session cookies
      }
      const res = await fetch("/api/pledges", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...authHeaders,
        },
        credentials: "include",
        body: JSON.stringify({
          needRequestId: selectedNeedId,
          donorOrgName: donorOrgName.trim(),
          donorType,
          amountXaf: Number(amountXaf),
          paymentRail,
          supplierNameOptional:
            paymentRail === "DIRECT_SUPPLIER"
              ? supplierNameOptional.trim() || null
              : null,
          proofDueDays,
          externalRefId: externalRefId.trim() || undefined,
          sanitizedPaymentReceiptS3Key:
            transferReceipt?.sanitizedS3Key ?? null,
          visibilityMode,
          publicAlias: visibilityMode === "ALIAS" ? publicAlias.trim() : null,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setError(err.error || "Failed to log pledge.");
        return;
      }
      const created = (await res.json().catch(() => ({}))) as {
        pledge?: { attestation_code?: string };
      };
      if (created.pledge?.attestation_code) {
        setLatestAttestationCode(created.pledge.attestation_code);
      }
      setExternalRefId("");
      setSupplierNameOptional("");
      setTransferReceipt(null);
      setPublicAlias("");
      setVisibilityMode("ANONYMOUS");
      setFundOrg(null);
      invalidateCache("donor:");
      invalidateCache("org-profile:");
      switchDonorTab("donations");
      await loadData(true);
    } finally {
      setSubmitting(false);
    }
  }

  const totalPledgedXaf = pledges.reduce((s, p) => s + p.amount_xaf, 0);
  const totalPledgedUsd = pledges.reduce(
    (s, p) => s + Number(p.amount_usd ?? p.amount_xaf / 600),
    0
  );
  const verifiedCount = pledges.filter((p) =>
    p.need_requests?.delivery_proofs?.some((d) => d.audit_status === "VERIFIED")
  ).length;
  const totalMeals = pledges.reduce(
    (s, p) => s + (p.need_requests?.estimated_meals ?? 0),
    0
  );
  const filteredPledges = useMemo(() => {
    return pledges.filter((p) => {
      const isVerified = Boolean(
        p.need_requests?.delivery_proofs?.some(
          (d) => d.audit_status === "VERIFIED"
        )
      );
      if (donationFilter === "VERIFIED") return isVerified;
      if (donationFilter === "AWAITING") return !isVerified;
      return true;
    });
  }, [pledges, donationFilter]);

  const fundableNeedsForModal = fundOrg
    ? [...fundOrg.openNeeds, ...fundOrg.fundedNeeds]
    : [];

  return (
    <div className="flex flex-1 flex-col">
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-10 px-4 py-10 sm:px-6">
        {/* Clean Editorial Header */}
        <section className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <h1 className="text-3xl font-extrabold tracking-[-0.02em] text-ink-900 dark:text-white sm:text-4xl">
              {isFr ? (
                <>
                  Soutenir un <span className="highlight-brush">foyer vérifié</span>
                </>
              ) : (
                <>
                  Support a <span className="highlight-brush">vetted home</span>
                </>
              )}
            </h1>
            <p className="text-sm leading-relaxed text-ink-500 dark:text-zinc-400">
              {isFr
                ? "Choisissez une organisation, consultez ses besoins et donnez directement sans intermédiaire."
                : "Choose an organization, view its current needs, and send support directly with zero fees."}
            </p>
          </div>

          {/* Show personal impact summary + clean 2-tab switcher when signed in as a Donor/Admin */}
          {isDonorOrAdmin && (
            <>
              <div className="grid grid-cols-3 gap-3 sm:gap-4">
                <button
                  type="button"
                  onClick={() => switchDonorTab("donations")}
                  className="rounded-2xl border border-border bg-surface p-4 text-left transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface cursor-pointer"
                >
                  <p className="text-xs text-ink-500 dark:text-zinc-400">
                    {isFr ? "Total donné" : "Total Given"}
                  </p>
                  <p className="tabular-mono mt-1.5 text-xl font-bold text-ink-900 dark:text-white">
                    {formatXaf(totalPledgedXaf)}
                  </p>
                  <p className="tabular-mono text-[11px] text-ink-500">
                    {formatUsd(totalPledgedUsd)}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => switchDonorTab("donations")}
                  className="rounded-2xl border border-border bg-surface p-4 text-left transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface cursor-pointer"
                >
                  <p className="text-xs text-ink-500 dark:text-zinc-400">
                    {isFr ? "Livraisons vérifiées" : "Verified Deliveries"}
                  </p>
                  <p className="tabular-mono mt-1.5 text-xl font-bold text-status-verified">
                    {verifiedCount}
                    <span className="text-sm font-normal text-ink-500">
                      /{pledges.length}
                    </span>
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => switchDonorTab("donations")}
                  className="rounded-2xl border border-border bg-surface p-4 text-left transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface cursor-pointer"
                >
                  <p className="text-xs text-ink-500 dark:text-zinc-400">
                    {isFr ? "Repas financés" : "Meals Funded"}
                  </p>
                  <p className="tabular-mono mt-1.5 text-xl font-bold text-ink-900 dark:text-white">
                    {new Intl.NumberFormat("en-US").format(totalMeals)}
                  </p>
                </button>
              </div>

              {/* Clean Segmented Tab Switcher: Vetted Homes vs My Donations */}
              <div
                role="tablist"
                aria-label={isFr ? "Navigation Donateur" : "Donor Workspace"}
                className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-surface-sub p-1.5 dark:border-dark-border dark:bg-dark-surface"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "homes"}
                  onClick={() => switchDonorTab("homes")}
                  className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 cursor-pointer ${
                    activeTab === "homes"
                      ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                      : "text-ink-600 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-canvas dark:hover:text-white"
                  }`}
                >
                  <Building2 className="h-4 w-4 shrink-0" />
                  <span>{isFr ? "Foyers vérifiés" : "Vetted Homes"}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      activeTab === "homes"
                        ? "bg-white/15 text-white dark:bg-forest-900/15 dark:text-forest-900"
                        : "bg-border/60 text-ink-700 dark:bg-white/10 dark:text-zinc-300"
                    }`}
                  >
                    {organizations.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "donations"}
                  onClick={() => switchDonorTab("donations")}
                  className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 cursor-pointer ${
                    activeTab === "donations"
                      ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                      : "text-ink-600 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-canvas dark:hover:text-white"
                  }`}
                >
                  <ReceiptText className="h-4 w-4 shrink-0" />
                  <span>
                    {isFr
                      ? "Mes dons & reçus"
                      : "My Donations & Receipts"}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      activeTab === "donations"
                        ? "bg-white/15 text-white dark:bg-forest-900/15 dark:text-forest-900"
                        : "bg-border/60 text-ink-700 dark:bg-white/10 dark:text-zinc-300"
                    }`}
                  >
                    {pledges.length}
                  </span>
                </button>
              </div>
            </>
          )}
        </section>

        {/* Organization-First Vetted Directory */}
        {(!isDonorOrAdmin || activeTab === "homes") && (
        <section className="space-y-6">
          <div className="flex flex-col gap-3 border-b border-border pb-3 dark:border-dark-border lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "ALL", label: t.ledger.tabAll },
                  {
                    id: "CHILD_SAFEGUARDING_FOOD",
                    label: t.categories.CHILD_SAFEGUARDING_FOOD,
                  },
                  {
                    id: "EVENT_SPONSORSHIP",
                    label: t.categories.EVENT_SPONSORSHIP,
                  },
                  {
                    id: "COMMUNITY_MILESTONE",
                    label: t.categories.COMMUNITY_MILESTONE,
                  },
                  { id: "DOUALA", label: "Douala" },
                  { id: "YAOUNDE", label: "Yaoundé" },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 cursor-pointer ${
                      active
                        ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                        : "text-ink-500 hover:bg-surface-sub hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-surface dark:hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={isFr ? "Trier les foyers" : "Sort vetted homes"}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink-900 outline-none focus:border-forest-900 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-100 cursor-pointer"
              >
                <option value="RECOMMENDED">
                  {isFr
                    ? "Tri : Recommandés (Preuves rapides)"
                    : "Sort: Recommended (Fastest Proof)"}
                </option>
                <option value="URGENT">
                  {isFr ? "Tri : Besoins urgents" : "Sort: Most Urgent Needs"}
                </option>
                <option value="NEWEST">
                  {isFr ? "Tri : Plus récents" : "Sort: Newly Vetted"}
                </option>
              </select>

              <div className="relative flex-1 sm:w-52 sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-500" />
                <input
                  type="search"
                  placeholder={isFr ? "Rechercher..." : "Search home or city..."}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-full border border-border bg-surface py-1.5 pl-9 pr-4 text-xs outline-none focus:border-forest-900 dark:border-dark-border dark:bg-dark-surface"
                />
              </div>
            </div>
          </div>

          {/* 1 Clean Card per Organization */}
          {orgsLoading ? (
            <div className="space-y-4">
              <LoadingBanner
                label={
                  isFr
                    ? "Chargement des foyers vérifiés…"
                    : "Loading vetted homes…"
                }
              />
              <DonorOrgSkeletonGrid count={3} />
            </div>
          ) : filteredOrgs.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-10 text-center dark:border-dark-border dark:bg-dark-surface">
              <p className="text-sm font-bold text-ink-900 dark:text-white">
                {organizations.length === 0
                  ? isFr
                    ? "Aucune organisation vérifiée n'est encore publiée"
                    : "No vetted organizations are listed yet"
                  : isFr
                    ? "Aucun foyer ne correspond à votre recherche."
                    : "No vetted homes match your search."}
              </p>
              {organizations.length === 0 && (
                <>
                  <p className="mx-auto mt-1.5 max-w-md text-xs text-ink-500 dark:text-zinc-400">
                    {isFr
                      ? "Nous accueillons nos premiers orphelinats et causes partenaires vérifiés. Vous dirigez un foyer ? Inscrivez-vous gratuitement."
                      : "We are onboarding our first verified orphanages and charitable causes. Run a children's home or NGO? Apply for free verification."}
                  </p>
                  <div className="mt-4 flex justify-center">
                    <Link
                      href="/apply"
                      className="pressable inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-forest-950 dark:bg-sunburst dark:text-forest-900"
                    >
                      {isFr ? "Inscrire une organisation" : "Register Organization"}
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filteredOrgs.map((org) => {
              const canFund = org.openNeeds.length > 0;
              const topNeed = org.openNeeds[0];
              const turnaroundText = formatTurnaroundDuration(
                org.responsiveness?.avgProofHours ?? null,
                lang
              );
              const verifiedLabel = isFr
                ? org.stats.verifiedCount === 1
                  ? "1 livraison vérifiée"
                  : `${org.stats.verifiedCount} livraisons vérifiées`
                : org.stats.verifiedCount === 1
                  ? "1 verified delivery"
                  : `${org.stats.verifiedCount} verified deliveries`;
              const openNeedsLabel = isFr
                ? org.stats.openCount === 1
                  ? "1 besoin ouvert"
                  : `${org.stats.openCount} besoins ouverts`
                : org.stats.openCount === 1
                  ? "1 open need"
                  : `${org.stats.openCount} open needs`;

              return (
                <article
                  key={org.id}
                  className="card-elevated flex flex-col rounded-2xl bg-surface p-5 dark:bg-dark-surface"
                >
                  {/* 1. Quiet Eyebrow: Location on left, crisp numeric rating on right */}
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-500 dark:text-zinc-400">
                    <span className="inline-flex min-w-0 items-center gap-1 truncate">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-tangerine/85" />
                      <span className="truncate">{org.region_public}</span>
                    </span>
                    {org.responsiveness_rating != null && (
                      <span
                        title={
                          org.responsiveness?.tier === "FAST_RESPONDER"
                            ? isFr
                              ? "Preuve rapide · Note Trust Ops"
                              : "Fast Responder · Trust Ops Rating"
                            : isFr
                              ? "Note Trust Ops"
                              : "Trust Ops Rating"
                        }
                        className="tabular-mono inline-flex shrink-0 items-center gap-1 font-semibold text-ink-900 dark:text-zinc-100"
                      >
                        <Star className="h-3.5 w-3.5 fill-sunburst text-amber-500" />
                        {Number(org.responsiveness_rating).toFixed(1)}
                      </span>
                    )}
                  </div>

                  {/* 2. Primary Subject: Organization Name + Single Restrained Trust Tier */}
                  <div className="mt-2.5 flex items-start justify-between gap-2.5">
                    <h3 className="text-[17px] font-bold leading-snug tracking-[-0.015em] text-ink-900 dark:text-white">
                      <Link
                        href={`/organizations/${org.slug}`}
                        className="transition-colors duration-150 hover:text-forest-800 dark:hover:text-sunburst"
                      >
                        {org.name}
                      </Link>
                    </h3>
                  </div>

                  {/* 3. Trust Provenance Line (single restrained badge + policy pack + peer vouches) */}
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <PolicyPackBadge
                      policyPack={org.policy_pack}
                      lang={lang}
                    />
                    <TrustTierBadge tier={org.trust_tier} lang={lang} />
                    {org.responsiveness?.tier === "FAST_RESPONDER" && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                        <Zap className="h-3 w-3 text-tangerine" />
                        {turnaroundText ??
                          (isFr ? "Preuve rapide" : "Fast responder")}
                      </span>
                    )}
                    {(org.peerVouches?.length ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                        <Handshake className="h-3 w-3 text-status-verified" />
                        {t.localConfirmation}
                      </span>
                    )}
                    {(org.stats.overdueCount ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-status-flagged dark:bg-rose-950/50 dark:text-rose-300">
                        <Clock className="h-3 w-3" />
                        {t.badges.UNVERIFIED_OVERDUE}
                      </span>
                    )}
                  </div>

                  {org.vouched_by_org_name && (
                    <div className="mt-2.5">
                      <VouchedByBadge
                        voucherOrgName={org.vouched_by_org_name}
                        lang={lang}
                        compact
                      />
                    </div>
                  )}

                  {/* 4. Clean Key Metrics (zero dangling dots, proper singular/plural) */}
                  <dl className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500 dark:text-zinc-400">
                    <div className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 opacity-70" />
                      <dd className="tabular-nums">
                        {org.beneficiary_count ?? "—"}{" "}
                        {isFr ? "bénéficiaires" : "beneficiaries"}
                      </dd>
                    </div>
                    <span aria-hidden="true" className="text-border dark:text-dark-border">
                      •
                    </span>
                    <dd className="tabular-nums">{verifiedLabel}</dd>
                    {org.responsiveness?.tier !== "FAST_RESPONDER" &&
                      turnaroundText && (
                        <>
                          <span aria-hidden="true" className="text-border dark:text-dark-border">
                            •
                          </span>
                          <dd className="inline-flex items-center gap-0.5 font-medium text-ink-900 dark:text-zinc-200">
                            <Zap className="h-3 w-3 text-tangerine" />
                            {turnaroundText}
                          </dd>
                        </>
                      )}
                  </dl>

                  {/* 5. Focused Funding Callout Surface */}
                  <div className="mt-4 rounded-xl bg-surface-sub/85 px-3.5 py-3 ring-1 ring-inset ring-forest-900/[0.05] dark:bg-dark-canvas dark:ring-white/[0.06]">
                    {org.stats.totalOpenXaf > 0 ? (
                      <>
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-1.5">
                            <span className="tabular-mono text-[15px] font-bold text-ink-900 dark:text-white">
                              {formatXaf(org.stats.totalOpenXaf)}
                            </span>
                            <span className="tabular-mono text-[11px] text-ink-500">
                              {formatUsd(org.stats.totalOpenUsd)}
                            </span>
                          </div>
                          <span className="text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                            {openNeedsLabel}
                          </span>
                        </div>
                        {topNeed && (
                          <p className="mt-1 truncate text-xs text-ink-500 dark:text-zinc-400">
                            {isFr ? topNeed.title_fr : topNeed.title_en}
                          </p>
                        )}
                      </>
                    ) : (
                      <div className="flex items-center gap-2 text-xs font-medium text-status-verified">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {isFr
                            ? "Tous les besoins actuels sont financés"
                            : "All current needs funded"}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* 6. Intentional Tactile Actions (no dead disabled Fund button when funded!) */}
                  <div className="mt-auto flex items-center gap-2 pt-4">
                    {canFund &&
                    actor &&
                    (actor.role === "DONOR" || actor.role === "ADMIN") ? (
                      <button
                        type="button"
                        onClick={() => openFundOrganization(org)}
                        className="pressable flex flex-1 items-center justify-center gap-1.5 rounded-full bg-forest-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-forest-950 cursor-pointer"
                      >
                        <HeartHandshake className="h-3.5 w-3.5 text-sunburst" />
                        {isFr ? "Soutenir" : "Support"}
                      </button>
                    ) : canFund && !actor ? (
                      <Link
                        href={`/login?next=${encodeURIComponent(`/organizations/${org.slug}`)}`}
                        className="pressable flex flex-1 items-center justify-center gap-1.5 rounded-full bg-forest-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-forest-950"
                      >
                        <HeartHandshake className="h-3.5 w-3.5 text-sunburst" />
                        {isFr ? "Soutenir" : "Support"}
                      </Link>
                    ) : null}

                    <Link
                      href={`/organizations/${org.slug}`}
                      className={`pressable flex flex-1 items-center justify-center gap-1 rounded-full px-4 py-2.5 text-xs font-semibold ${
                        canFund
                          ? "bg-surface text-ink-900 ring-1 ring-inset ring-forest-900/15 hover:bg-surface-sub dark:bg-dark-canvas dark:text-zinc-200 dark:ring-white/15"
                          : "bg-surface-sub text-ink-900 ring-1 ring-inset ring-forest-900/10 hover:bg-border/60 dark:bg-dark-canvas dark:text-zinc-100 dark:ring-white/15"
                      }`}
                    >
                      {canFund
                        ? isFr
                          ? "Voir détails"
                          : "View Details"
                        : isFr
                          ? "Voir le dossier & preuves"
                          : "View Dossier & Proofs"}
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </article>
              );
            })}
            </div>
          )}
        </section>
        )}

        {/* Private Donor Pledges */}
        {(!isDonorOrAdmin || activeTab === "donations") && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-ink-900 dark:text-white">
                {t.donor.myPledges}
              </h2>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-500">
                <Lock className="h-3.5 w-3.5" />
                {isFr
                  ? "Votre identité reste privée · Suivez chaque livraison et reçu"
                  : "Your identity stays private · Track every delivery & receipt"}
              </p>
            </div>
            {isDonorOrAdmin && pledges.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-surface-sub p-1 dark:border-dark-border dark:bg-dark-surface">
                {(
                  [
                    {
                      id: "ALL",
                      label: isFr ? `Tous (${pledges.length})` : `All (${pledges.length})`,
                    },
                    {
                      id: "VERIFIED",
                      label: isFr
                        ? `Vérifiés (${verifiedCount})`
                        : `Verified (${verifiedCount})`,
                    },
                    {
                      id: "AWAITING",
                      label: isFr
                        ? `En attente (${pledges.length - verifiedCount})`
                        : `Awaiting Proof (${pledges.length - verifiedCount})`,
                    },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setDonationFilter(pill.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                      donationFilter === pill.id
                        ? "bg-forest-900 text-white dark:bg-sunburst dark:text-forest-900"
                        : "text-ink-500 hover:text-ink-900 dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {latestAttestationCode && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs dark:border-emerald-900 dark:bg-emerald-950/50">
              <div className="space-y-1">
                <p className="font-bold text-emerald-950 dark:text-emerald-200">
                  {isFr
                    ? "Code d'attestation anonyme généré !"
                    : "Blinded Attestation Code Issued!"}
                </p>
                <p className="text-emerald-900/80 dark:text-emerald-300/85">
                  {isFr
                    ? "Gardez ce code privé pour vérifier le reçu et la livraison à tout moment sur le registre public sans révéler votre nom :"
                    : "Save this code privately to verify the market receipt & delivery photo publicly anytime without revealing your name:"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <code className="tabular-mono rounded-xl bg-forest-900 px-3 py-1.5 text-sm font-extrabold tracking-wider text-sunburst">
                  {latestAttestationCode}
                </code>
                <button
                  type="button"
                  onClick={() => copyValue("latest-code", latestAttestationCode)}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-3 py-1.5 font-bold text-forest-900 hover:bg-emerald-100 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedField === "latest-code" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}

          {authLoading || pledgesLoading ? (
            <div className="space-y-3">
              <LoadingBanner
                label={
                  isFr
                    ? "Chargement de vos dons…"
                    : "Loading your donations…"
                }
              />
              <div className="h-32 animate-pulse rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface" />
            </div>
          ) : !actor ? (
            <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-ink-500 dark:border-dark-border dark:bg-dark-surface">
              {t.donor.authRequired}{" "}
              <Link
                href="/login"
                className="font-bold text-forest-900 underline dark:text-emerald-400"
              >
                {t.nav.signIn}
              </Link>
            </div>
          ) : pledges.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-10 text-center text-sm text-ink-500 dark:border-dark-border dark:bg-dark-surface space-y-4">
              <p>
                {isFr
                  ? "Vous n'avez pas encore enregistré de don. Choisissez un foyer vérifié pour envoyer votre aide directement et suivre sa livraison."
                  : "No donations recorded yet. Choose any vetted home to send support directly and track its verified delivery."}
              </p>
              <button
                type="button"
                onClick={() => switchDonorTab("homes")}
                className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-forest-950 cursor-pointer"
              >
                <HeartHandshake className="h-3.5 w-3.5 text-sunburst" />
                {isFr ? "Parcourir les foyers vérifiés" : "Browse Vetted Homes"}
              </button>
            </div>
          ) : filteredPledges.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-ink-500 dark:border-dark-border dark:bg-dark-surface">
              {isFr
                ? "Aucun don dans cette catégorie."
                : "No donations match this status filter."}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-sub text-[11px] uppercase tracking-wider text-ink-500 dark:bg-dark-canvas dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-3">{isFr ? "Date & Foyer" : "Date & Organization"}</th>
                    <th className="px-4 py-3">{isFr ? "Code & Confidentialité" : "Attestation Code & Privacy"}</th>
                    <th className="px-4 py-3">{isFr ? "Paiement & Reçu" : "Payment & Receipt"}</th>
                    <th className="px-4 py-3 text-right">{isFr ? "Montant" : "Amount"}</th>
                    <th className="px-4 py-3">{isFr ? "Statut de livraison" : "Delivery Audit"}</th>
                    <th className="px-4 py-3 text-right">{isFr ? "Certificat" : "Certificate"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border dark:divide-dark-border">
                  {filteredPledges.map((p) => {
                    const proof = p.need_requests?.delivery_proofs?.[0];
                    const mode = p.visibility_mode ?? "ANONYMOUS";
                    const orgSlug = p.need_requests?.organizations?.slug;
                    const createdLabel = new Date(p.created_at).toLocaleDateString(
                      isFr ? "fr-FR" : "en-US",
                      { month: "short", day: "numeric", year: "numeric" }
                    );
                    return (
                      <tr key={p.id}>
                        <td className="px-4 py-3">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-500">
                            {createdLabel}
                          </p>
                          <p className="mt-0.5 font-bold text-ink-900 dark:text-white">
                            {orgSlug ? (
                              <Link
                                href={`/organizations/${orgSlug}`}
                                className="hover:text-forest-900 hover:underline dark:hover:text-sunburst"
                              >
                                {p.need_requests?.organizations?.name}
                              </Link>
                            ) : (
                              p.need_requests?.organizations?.name
                            )}
                          </p>
                          <p className="text-[11px] text-ink-500">
                            {isFr
                              ? p.need_requests?.title_fr
                              : p.need_requests?.title_en}{" "}
                            · {p.need_requests?.organizations?.region_public}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          {p.attestation_code ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <code className="tabular-mono rounded-md bg-forest-900/10 px-2 py-0.5 text-[11px] font-bold text-forest-900 dark:bg-sunburst/15 dark:text-sunburst">
                                  {p.attestation_code}
                                </code>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyValue(`att-${p.id}`, p.attestation_code!)
                                  }
                                  className="text-[10px] font-semibold text-ink-500 hover:text-forest-900 dark:hover:text-sunburst cursor-pointer"
                                >
                                  {copiedField === `att-${p.id}` ? "Copied" : "Copy"}
                                </button>
                              </div>
                              <select
                                aria-label="Public visibility preference"
                                disabled={updatingVisibilityId === p.id}
                                value={mode}
                                onChange={async (e) => {
                                  const nextMode = e.target.value as
                                    | "ANONYMOUS"
                                    | "ALIAS"
                                    | "PUBLIC";
                                  let nextAlias = p.public_alias ?? null;
                                  if (nextMode === "ALIAS" && !nextAlias) {
                                    const prompted = window.prompt(
                                      isFr
                                        ? "Nom du groupe ou pseudonyme (ex. Amis de Douala) :"
                                        : "Group or alias label (e.g. Douala Running Crew):"
                                    );
                                    if (!prompted?.trim()) return;
                                    nextAlias = prompted.trim();
                                  }
                                  setUpdatingVisibilityId(p.id);
                                  try {
                                    let authHeaders: Record<string, string> = {};
                                    try {
                                      const { data: s } =
                                        await getBrowserBackend().auth.getSession();
                                      const token = s?.session?.access_token;
                                      if (token)
                                        authHeaders = {
                                          authorization: `Bearer ${token}`,
                                        };
                                    } catch {
                                      // Fall back to HTTP-only session cookies
                                    }
                                    const res = await fetch("/api/pledges", {
                                      method: "PATCH",
                                      headers: {
                                        "content-type": "application/json",
                                        ...authHeaders,
                                      },
                                      credentials: "include",
                                      body: JSON.stringify({
                                        pledgeId: p.id,
                                        visibilityMode: nextMode,
                                        publicAlias: nextAlias,
                                      }),
                                    });
                                    if (res.ok) {
                                      invalidateCache("donor:");
                                      await loadData(true);
                                    }
                                  } finally {
                                    setUpdatingVisibilityId(null);
                                  }
                                }}
                                className="rounded-lg border border-border bg-canvas px-2 py-1 text-[11px] font-medium dark:border-dark-border dark:bg-dark-canvas"
                              >
                                <option value="ANONYMOUS">
                                  {isFr ? "Anonyme (défaut)" : "Anonymous (Default)"}
                                </option>
                                <option value="ALIAS">
                                  {p.public_alias
                                    ? `Alias: ${p.public_alias}`
                                    : isFr
                                      ? "Alias / Groupe"
                                      : "Alias / Group"}
                                </option>
                                <option value="PUBLIC">
                                  {isFr ? "Public / Organisation" : "Public / Org"}
                                </option>
                              </select>
                            </div>
                          ) : (
                            <span className="text-ink-500">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-semibold">
                            {formatPaymentRailLabel(p.payment_rail)}
                          </span>
                          <p className="tabular-mono text-[11px] text-ink-500">
                            Ref: {p.external_ref_id}
                          </p>
                          {p.paymentReceiptUrl && (
                            <a
                              href={p.paymentReceiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-forest-900 hover:underline dark:text-sunburst"
                            >
                              {isFr ? "Voir reçu masqué" : "View transfer slip"}
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          )}
                        </td>
                        <td className="tabular-mono px-4 py-3 text-right font-bold">
                          <p>{formatXaf(p.amount_xaf)}</p>
                          <p className="text-[10px] font-normal text-ink-500">
                            {formatUsd(Number(p.amount_usd ?? p.amount_xaf / 600))}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          {proof ? (
                            <div className="flex flex-wrap gap-1">
                              <StatusPill status={proof.audit_status} />
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <StatusPill
                                status="PENDING"
                                label={
                                  isFr
                                    ? "En attente de livraison"
                                    : "Waiting for delivery"
                                }
                              />
                              <p className="text-[10px] text-ink-500">
                                {isFr ? "Reçu attendu avant le " : "Receipt expected by "}
                                {new Date(
                                  new Date(p.created_at).getTime() +
                                    14 * 24 * 60 * 60 * 1000
                                ).toLocaleDateString(isFr ? "fr-FR" : "en-US", {
                                  month: "short",
                                  day: "numeric",
                                })}
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {proof?.certificate_hash ? (
                            <Link
                              href={`/verify/${proof.certificate_hash}`}
                              className="inline-flex items-center gap-1 font-bold text-forest-900 hover:underline dark:text-emerald-400"
                            >
                              {t.ledger.viewCertificate}
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          ) : (
                            <span className="text-ink-500">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        )}
      </main>

      {/* Native <dialog> Modal to Fund an Organization Directly */}
      <dialog
        ref={fundDialogRef}
        onClose={() => setFundOrg(null)}
        aria-labelledby={fundTitleId}
        className="m-auto w-[min(94vw,34rem)] rounded-2xl border border-border bg-surface p-0 text-ink-900 shadow-2xl dark:border-dark-border dark:bg-dark-surface dark:text-zinc-100"
      >
        <div className="flex items-center justify-between border-b border-border bg-receipt-bg px-5 py-4 text-white dark:border-dark-border">
          <div>
            <h1 id={fundTitleId} className="text-sm font-bold">
              {fundOrg
                ? `${isFr ? "Soutenir" : "Support"} ${fundOrg.name}`
                : t.donor.logPledge}
            </h1>
            {fundOrg && (
              <p className="text-[11px] text-zinc-400">
                {fundOrg.region_public} ·{" "}
                {isFr
                  ? "100 % envoyé directement · 0 % frais"
                  : "100% sent directly · 0% fees"}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFundOrg(null)}
            aria-label="Close modal"
            className="rounded-full p-1 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleLogPledge} className="space-y-4 p-5">
          {/* Verified Direct Receiving Details (Mobile Money & Bank) — Signed-In Donors Only */}
          {fundOrg?.payoutRails ? (
            <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/40">
              <div className="flex items-center gap-1.5 font-bold text-forest-900 dark:text-emerald-300">
                <Landmark className="h-4 w-4" />
                <span>
                  {isFr
                    ? "Envoyez directement vers ces coordonnées vérifiées :"
                    : "Send your direct transfer to these verified details:"}
                </span>
              </div>

              {fundOrg.payoutRails.momo_number && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 dark:bg-dark-surface">
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-ink-500">
                      {fundOrg.payoutRails.momo_provider?.replaceAll("_", " ") ??
                        "Mobile Money"}{" "}
                      {fundOrg.payoutRails.momo_account_name
                        ? `· ${fundOrg.payoutRails.momo_account_name}`
                        : ""}
                    </span>
                    <span className="tabular-mono text-xs font-bold text-ink-900 dark:text-white">
                      {fundOrg.payoutRails.momo_number}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyValue("momo", fundOrg.payoutRails!.momo_number!)
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[10px] font-bold hover:bg-surface-sub dark:border-dark-border cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedField === "momo" ? "Copied" : "Copy"}
                  </button>
                </div>
              )}

              {fundOrg.payoutRails.bank_account_number && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 dark:bg-dark-surface">
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-ink-500">
                      {fundOrg.payoutRails.bank_name ?? "Bank Transfer"}
                      {fundOrg.payoutRails.bank_account_holder
                        ? ` · ${fundOrg.payoutRails.bank_account_holder}`
                        : ""}
                    </span>
                    <span className="tabular-mono text-xs font-bold text-ink-900 dark:text-white">
                      {fundOrg.payoutRails.bank_account_number}
                    </span>
                    {fundOrg.payoutRails.bank_swift_code && (
                      <span className="tabular-mono ml-2 text-[10px] text-ink-500">
                        SWIFT: {fundOrg.payoutRails.bank_swift_code}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyValue("bank", fundOrg.payoutRails!.bank_account_number!)
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[10px] font-bold hover:bg-surface-sub dark:border-dark-border cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedField === "bank" ? "Copied" : "Copy"}
                  </button>
                </div>
              )}

              {fundOrg.payoutRails.payment_instructions && (
                <p className="text-[11px] text-ink-500 dark:text-zinc-300">
                  Note: {fundOrg.payoutRails.payment_instructions}
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-surface-sub p-3 text-xs text-ink-500 dark:bg-dark-canvas">
              This organization has not added Mobile Money or Bank details yet — coordinate via direct supplier payment and log your receipt reference below.
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold">
              {isFr
                ? "Affecter à un besoin prioritaire de l'organisation"
                : "Allocate toward organization priority need"}
            </label>
            <select
              required
              value={selectedNeedId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedNeedId(nextId);
                const found = fundableNeedsForModal.find((n) => n.id === nextId);
                if (found) setAmountXaf(String(found.target_amount_xaf));
              }}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-medium dark:border-dark-border dark:bg-dark-canvas"
            >
              {fundableNeedsForModal.map((n) => (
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
                <option value="SPONSOR">Event / Project Sponsor</option>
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
                <option value="DIRECT_SUPPLIER">
                  {t.paymentRails.DIRECT_SUPPLIER}
                </option>
                <option value="MOBILE_MONEY">
                  {t.paymentRails.MOBILE_MONEY}
                </option>
                <option value="BANK_TRANSFER">
                  {t.paymentRails.BANK_TRANSFER}
                </option>
                <option value="CASH_HANDOFF">
                  {t.paymentRails.CASH_HANDOFF}
                </option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {paymentRail === "DIRECT_SUPPLIER" && (
              <div>
                <label className="block text-xs font-semibold">
                  {isFr
                    ? "Nom du fournisseur payé (Optionnel)"
                    : "Vetted Supplier Paid (Optional)"}
                </label>
                <input
                  type="text"
                  value={supplierNameOptional}
                  onChange={(e) => setSupplierNameOptional(e.target.value)}
                  placeholder="e.g. Éts Mbarga & Fils — Marché Mboppi"
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>
            )}
            <div className={paymentRail === "DIRECT_SUPPLIER" ? "" : "sm:col-span-2"}>
              <label className="block text-xs font-semibold">
                {isFr
                  ? `Reçu attendu avant le ${formatExpectedDate(proofDueDays)}`
                  : `Receipt expected by ${formatExpectedDate(proofDueDays)}`}
              </label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {([7, 14] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setProofDueDays(days)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      proofDueDays === days
                        ? "border-forest-900 bg-sunburst-soft text-forest-900 dark:border-sunburst dark:bg-amber-950/50 dark:text-sunburst"
                        : "border-border bg-canvas text-ink-500 dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-300"
                    }`}
                  >
                    {days} {isFr ? "jours" : "days"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Payment Confirmation Screenshot Upload with Automatic PII Redaction */}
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
                ? "Votre nom, votre e-mail et votre référence bancaire restent strictement privés. Vous recevrez un code MLG-XXXX-XXXX pour suivre votre livraison à tout moment."
                : "Your real name, email, and transfer reference stay strictly private. You will get a private MLG-XXXX-XXXX code to check the delivery receipt anytime."}
            </p>
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 p-2.5 text-xs font-semibold text-rose-700">
              {error}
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
