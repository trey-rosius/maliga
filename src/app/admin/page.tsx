"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Building2,
  SlidersHorizontal,
  UserPlus,
  Users,
  Lock,
  AlertTriangle,
  X,
  Star,
  Zap,
} from "lucide-react";
import { StatusPill } from "@/components/app-shell";
import { AdminPeerVouchesPanel } from "@/components/admin-peer-vouches";
import { AdminRekorAnchorPanel } from "@/components/admin-rekor-anchor";
import { TrustTierBadge, VouchedByBadge } from "@/components/trust-badges";
import { LoadingBanner } from "@/components/loading-ui";
import { useApp } from "@/components/providers";
import { getBrowserBackend } from "@/lib/amplify-browser";
import {
  getCached,
  invalidateCache,
  isCacheFresh,
  setCached,
} from "@/lib/client-cache";
import { formatXaf } from "@/lib/i18n";
import type { AuditReport } from "@/lib/receipt-audit";
import { formatTurnaroundDuration } from "@/lib/responsiveness";

function formatOrgType(orgType: string): string {
  switch (orgType) {
    case "CHILDRENS_HOME":
      return "Children's Home";
    case "COMMUNITY_KITCHEN":
      return "Community Kitchen";
    case "EVENT_ORGANIZER":
      return "Community Event";
    case "COMMUNITY":
      return "Community Project";
    case "LOCAL_NGO":
      return "Local NGO";
    case "SCHOOL_PROGRAM":
      return "School Program";
    case "RURAL_SCHOOL":
      return "Rural School";
    default:
      return orgType.replaceAll("_", " ");
  }
}

function formatMomoProvider(provider: string | null): string {
  switch (provider) {
    case "MTN_MOMO":
      return "MTN Mobile Money";
    case "ORANGE_MONEY":
      return "Orange Money";
    case "BOTH":
      return "MTN MoMo & Orange Money";
    case "OTHER":
      return "Mobile Wallet";
    default:
      return "Mobile Money";
  }
}

interface QueueProof {
  id: string;
  auditStatus: "PENDING" | "NEEDS_REVIEW" | "FLAGGED";
  safeguardingStatus: "PENDING" | "CLEAN" | "REDACTED_FACES" | "QUARANTINED_MINORS";
  duplicateMaxSimilarity: number | null;
  visualMatchScore: number | null;
  priceVarianceFlags: Array<{
    commodity_key: string;
    raw_text?: string;
    observed_unit_price_xaf: number;
    benchmark_max_xaf: number;
    variance_pct?: number;
    standard_unit?: string;
    region?: string;
    notice_en?: string;
    notice_fr?: string;
    reason: string;
  }>;
  auditReport?: AuditReport | null;
  aiReasoningEn: string | null;
  aiReasoningFr: string | null;
  createdAt: string;
  organization: { name: string; region_public: string } | null;
  needRequest: { title_en: string; title_fr: string; target_amount_xaf: number } | null;
  media: {
    privateSupplyUrl: string | null;
    privateReceiptUrl: string | null;
    sanitizedSupplyUrl: string | null;
    sanitizedReceiptUrl: string | null;
  };
}

interface AdminOrg {
  id: string;
  slug: string;
  name: string;
  org_type: string;
  region_public: string;
  vetting_status: "PENDING" | "VERIFIED" | "SUSPENDED";
  trust_tier?: "PILOT" | "VERIFIED" | "TRUSTED_VOUCHER";
  vouched_by_org_id?: string | null;
  vouched_by_org_name?: string | null;
  beneficiary_count: number | null;
  responsiveness_rating?: number | null;
  responsiveness_note?: string | null;
  responsiveness_rated_at?: string | null;
  responsiveness?: {
    avgProofHours: number | null;
    verifiedProofCount: number;
    rankingScore: number;
    tier: "FAST_RESPONDER" | "RESPONSIVE" | "NEWLY_VETTED";
  };
  privateContact: {
    director_name_private: string;
    director_phone_private: string;
    director_email_private: string | null;
    street_address_private: string | null;
    legal_doc_type?: string | null;
    legal_registration_number?: string | null;
    legal_doc_s3_key?: string | null;
  } | null;
  payoutRails?: {
    preferred_payout_route?: string | null;
    preferred_supplier_name?: string | null;
    preferred_supplier_phone?: string | null;
    momo_provider: string | null;
    momo_number: string | null;
    momo_account_name: string | null;
    bank_name: string | null;
    bank_account_holder: string | null;
    bank_account_number: string | null;
    bank_swift_code: string | null;
  } | null;
}

interface AdminUserRow {
  id: string;
  email: string | null;
  fullName: string;
  role: "ADMIN" | "ORG_STAFF" | "DONOR";
  organizationId: string | null;
  organizationName: string | null;
  preferredLang: string;
  createdAt: string | null;
  pledgeCount: number;
  totalPledgedXaf: number;
  totalPledgedUsd: number;
}

interface AdminPledgeRow {
  id: string;
  donor_org_name: string;
  donor_type: string;
  amount_xaf: number;
  amount_usd: number | null;
  payment_rail: string;
  external_ref_id: string;
  is_public_donor: boolean;
  created_at: string;
  need_requests?: {
    title_en: string;
    title_fr: string;
    status: string;
    organizations?: { name: string; region_public: string } | null;
  } | null;
}

interface BenchmarkRow {
  id: string;
  region: string;
  commodity_key: string;
  display_name_en: string;
  display_name_fr: string;
  min_price_xaf: number;
  max_price_xaf: number;
}

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await getBrowserBackend().auth.getSession();
  const token = data?.session?.access_token;
  return token ? { authorization: `Bearer ${token}` } : {};
}

export default function AdminTrustOpsPage() {
  const { lang, t, actor, authLoading } = useApp();
  interface AdminCacheShape {
    queue: QueueProof[];
    orgs: AdminOrg[];
    users: AdminUserRow[];
    pledges: AdminPledgeRow[];
    benchmarks: BenchmarkRow[];
  }
  const adminCacheKey = `admin:console:${actor?.userId ?? "none"}`;
  const initialAdminCache = getCached<AdminCacheShape>(adminCacheKey);

  const [tab, setTab] = useState<"queue" | "orgs" | "donors" | "benchmarks">("queue");
  const [orgStatusFilter, setOrgStatusFilter] = useState<
    "ALL" | "UNVERIFIED" | "VERIFIED" | "SUSPENDED"
  >("ALL");
  const [orgSearch, setOrgSearch] = useState("");
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    org: AdminOrg;
    targetStatus: "VERIFIED" | "SUSPENDED";
  } | null>(null);
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const confirmTitleId = useId();

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (pendingStatusChange && !dialog.open) {
      dialog.showModal();
    } else if (!pendingStatusChange && dialog.open) {
      dialog.close();
    }
  }, [pendingStatusChange]);
  const [queue, setQueue] = useState<QueueProof[]>(() => initialAdminCache?.queue ?? []);
  const [orgs, setOrgs] = useState<AdminOrg[]>(() => initialAdminCache?.orgs ?? []);
  const [users, setUsers] = useState<AdminUserRow[]>(() => initialAdminCache?.users ?? []);
  const [pledges, setPledges] = useState<AdminPledgeRow[]>(() => initialAdminCache?.pledges ?? []);
  const [benchmarks, setBenchmarks] = useState<BenchmarkRow[]>(() => initialAdminCache?.benchmarks ?? []);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [ratingDrafts, setRatingDrafts] = useState<
    Record<string, { rating: number; note: string }>
  >({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [anchorRefreshNonce, setAnchorRefreshNonce] = useState(0);
  const [brokenImgKeys, setBrokenImgKeys] = useState<Record<string, boolean>>({});
  const [dataLoading, setDataLoading] = useState(() => !initialAdminCache);

  // New org form
  const [newOrg, setNewOrg] = useState({
    name: "",
    slug: "",
    orgType: "CHILDRENS_HOME",
    regionPublic: "Douala, Littoral",
    beneficiaryCount: "40",
    directorNamePrivate: "",
    directorPhonePrivate: "",
    directorEmailPrivate: "",
  });

  // New staff form (passwordless Email OTP)
  const [newStaff, setNewStaff] = useState({
    email: "",
    fullName: "",
    organizationId: "",
  });

  // Editable benchmark values
  const [benchEdits, setBenchEdits] = useState<
    Record<string, { min: string; max: string }>
  >({});

  const loadAll = useCallback(
    async (force = false) => {
      if (!actor || actor.role !== "ADMIN") {
        setDataLoading(false);
        return;
      }

      const cached = getCached<AdminCacheShape>(adminCacheKey);
      if (cached && !force) {
        setQueue(cached.queue);
        setOrgs(cached.orgs);
        setUsers(cached.users);
        setPledges(cached.pledges);
        setBenchmarks(cached.benchmarks);
        setDataLoading(false);
        if (isCacheFresh(adminCacheKey, 20_000)) return;
      } else if (!cached) {
        setDataLoading(true);
      }

      try {
        const headers = await authHeaders();

        const [qRes, opsRes] = await Promise.all([
          fetch("/api/admin/review", { headers, cache: "no-store" }),
          fetch("/api/admin/ops", { headers, cache: "no-store" }),
        ]);

        let nextQueue = cached?.queue ?? [];
        if (qRes.ok) {
          const payload = (await qRes.json()) as { queue: QueueProof[] };
          nextQueue = payload.queue ?? [];
          setQueue(nextQueue);
        }

        if (opsRes.ok) {
          const payload = (await opsRes.json()) as {
            organizations: AdminOrg[];
            benchmarks: BenchmarkRow[];
            users?: AdminUserRow[];
            pledges?: AdminPledgeRow[];
          };
          const nextOrgs = payload.organizations ?? [];
          const nextBenchmarks = payload.benchmarks ?? [];
          const nextUsers = payload.users ?? [];
          const nextPledges = payload.pledges ?? [];
          setOrgs(nextOrgs);
          setBenchmarks(nextBenchmarks);
          setUsers(nextUsers);
          setPledges(nextPledges);
          setCached<AdminCacheShape>(adminCacheKey, {
            queue: nextQueue,
            orgs: nextOrgs,
            users: nextUsers,
            pledges: nextPledges,
            benchmarks: nextBenchmarks,
          });
          if (!newStaff.organizationId && nextOrgs[0]?.id) {
            setNewStaff((s) => ({
              ...s,
              organizationId: nextOrgs[0].id,
            }));
          }
          const edits: Record<string, { min: string; max: string }> = {};
          for (const b of nextBenchmarks) {
            edits[b.id] = {
              min: String(b.min_price_xaf),
              max: String(b.max_price_xaf),
            };
          }
          setBenchEdits(edits);
        }
      } finally {
        setDataLoading(false);
      }
    },
    [actor, newStaff.organizationId, adminCacheKey]
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadAll();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  async function handleReviewDecision(
    proofId: string,
    decision: "APPROVE" | "REJECT" | "REQUEST_REUPLOAD"
  ) {
    const notes = (notesById[proofId] ?? "").trim();
    if (notes.length < 3) {
      setStatusMessage("Please enter at least 3 characters of Trust Ops audit notes.");
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/admin/review", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ proofId, decision, reviewedNotes: notes }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        auditStatus?: string;
      };
      if (!res.ok) {
        setStatusMessage(data.error || "Review action failed.");
      } else {
        setStatusMessage(`Proof updated -> ${data.auditStatus}`);
        setAnchorRefreshNonce((n) => n + 1);
        invalidateCache("admin:");
        invalidateCache("ledger:");
        await loadAll(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function postAdminOp(payload: Record<string, unknown>, successMsg: string) {
    setBusy(true);
    setStatusMessage(null);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/admin/ops", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setStatusMessage(data.error || "Trust Ops action failed.");
      } else {
        setStatusMessage(successMsg);
        invalidateCache("admin:");
        invalidateCache("donor:");
        invalidateCache("org-profile:");
        await loadAll(true);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        <section className="rounded-3xl border border-border bg-surface p-6 shadow-xs dark:border-dark-border dark:bg-dark-surface sm:p-7">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sunburst-soft px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-forest-900 dark:bg-amber-950/60 dark:text-sunburst">
                {t.admin.eyebrow}
              </span>
              <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-ink-900 dark:text-white sm:text-3xl">
                {t.admin.title}
              </h1>
            </div>
            {orgs.filter((o) => o.vetting_status === "PENDING").length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTab("orgs");
                  setOrgStatusFilter("UNVERIFIED");
                }}
                className="inline-flex items-center gap-2 self-start rounded-full border border-tangerine/40 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-950 transition hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 cursor-pointer"
              >
                <span className="h-2 w-2 rounded-full bg-tangerine animate-pulse" />
                {orgs.filter((o) => o.vetting_status === "PENDING").length}{" "}
                {lang === "fr"
                  ? "organisation(s) à vérifier"
                  : "organization(s) awaiting vetting"}
              </button>
            )}
          </div>

          {/* Modern Segmented Pill Navigation */}
          <div
            role="tablist"
            aria-label="Trust Ops Sections"
            className="mt-6 grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-surface-sub p-1.5 dark:border-dark-border dark:bg-dark-canvas lg:grid-cols-4"
          >
            {[
              {
                id: "queue" as const,
                label: lang === "fr" ? "File d'audit" : "Review Queue",
                sub: lang === "fr" ? "Fraude & sécurité" : "Fraud & safeguarding",
                count: queue.length,
                alertCount: queue.length,
                icon: ShieldAlert,
              },
              {
                id: "orgs" as const,
                label: lang === "fr" ? "Organisations" : "Organizations",
                sub: lang === "fr" ? "Vérification & foyers" : "Vetting & homes",
                count: orgs.length,
                alertCount: orgs.filter((o) => o.vetting_status === "PENDING").length,
                icon: Building2,
              },
              {
                id: "donors" as const,
                label: lang === "fr" ? "Donateurs & Rôles" : "Donors & Users",
                sub: lang === "fr" ? "Comptes & accès" : "Accounts & access",
                count: users.length,
                alertCount: 0,
                icon: Users,
              },
              {
                id: "benchmarks" as const,
                label: lang === "fr" ? "Prix Marché XAF" : "XAF Benchmarks",
                sub: lang === "fr" ? "Douala & Yaoundé" : "Douala & Yaoundé",
                count: benchmarks.length,
                alertCount: 0,
                icon: SlidersHorizontal,
              },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`group flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 dark:focus-visible:ring-sunburst/60 cursor-pointer ${
                    active
                      ? "bg-forest-900 text-white shadow-sm dark:bg-sunburst dark:text-forest-900"
                      : "text-ink-700 hover:bg-surface hover:text-ink-900 dark:text-zinc-300 dark:hover:bg-dark-surface dark:hover:text-white"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        active
                          ? "bg-white/15 text-sunburst dark:bg-forest-900/15 dark:text-forest-900"
                          : "bg-surface text-ink-500 group-hover:text-forest-900 dark:bg-dark-surface dark:text-zinc-400 dark:group-hover:text-sunburst"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold leading-tight">
                        {item.label}
                      </p>
                      <p
                        className={`truncate text-[10px] leading-tight mt-0.5 ${
                          active
                            ? "text-amber-100/80 dark:text-forest-900/75"
                            : "text-ink-500 dark:text-zinc-400"
                        }`}
                      >
                        {item.sub}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {item.alertCount > 0 && (
                      <span
                        title="Pending action"
                        className="h-2 w-2 rounded-full bg-tangerine"
                      />
                    )}
                    <span
                      className={`tabular-mono rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                        active
                          ? "bg-sunburst text-forest-900 dark:bg-forest-900 dark:text-sunburst"
                          : "bg-surface text-ink-700 border border-border dark:border-dark-border dark:bg-dark-surface dark:text-zinc-300"
                      }`}
                    >
                      {item.count}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <AdminRekorAnchorPanel
          getHeaders={authHeaders}
          refreshNonce={anchorRefreshNonce}
        />

        {statusMessage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
            {statusMessage}
          </div>
        )}

        {authLoading || (actor?.role === "ADMIN" && dataLoading) ? (
          <div className="space-y-4">
            <LoadingBanner label="Loading Trust Ops console…" />
            {[1, 2].map((i) => (
              <div
                key={i}
                className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface animate-pulse"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-2">
                    <div className="h-6 w-56 rounded bg-surface-sub dark:bg-dark-canvas" />
                    <div className="h-4 w-72 rounded bg-surface-sub dark:bg-dark-canvas" />
                  </div>
                  <div className="h-6 w-20 rounded-full bg-surface-sub dark:bg-dark-canvas" />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="h-28 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
                  <div className="h-28 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
                </div>
              </div>
            ))}
          </div>
        ) : !actor || actor.role !== "ADMIN" ? (
          <section className="rounded-2xl border border-border bg-surface p-8 text-center dark:border-dark-border dark:bg-dark-surface">
            <Lock className="mx-auto h-8 w-8 text-forest-800 dark:text-emerald-400" />
            <p className="mt-3 text-sm font-medium">{t.admin.authRequired}</p>
            <Link
              href="/login"
              className="mt-4 inline-flex rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white"
            >
              {t.nav.signIn}
            </Link>
          </section>
        ) : tab === "queue" ? (
          <section className="space-y-4">
            {queue.length === 0 ? (
              <div className="rounded-2xl border border-border bg-surface p-10 text-center dark:border-dark-border dark:bg-dark-surface">
                <CheckCircle2 className="mx-auto h-6 w-6 text-status-verified" />
                <p className="mt-2 text-sm font-semibold text-ink-900 dark:text-white">
                  {lang === "fr"
                    ? "Tout est à jour — aucune soumission en révision ou signalée."
                    : "All clear — no submissions awaiting review or flagged."}
                </p>
              </div>
            ) : (
              queue.map((item) => (
                <article
                  key={item.id}
                  className="space-y-4 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                        {item.organization?.name} ·{" "}
                        {lang === "fr"
                          ? item.needRequest?.title_fr
                          : item.needRequest?.title_en}
                      </h2>
                      <p className="tabular-mono text-[11px] text-ink-500">
                        Max pgvector similarity:{" "}
                        {Math.round((item.duplicateMaxSimilarity ?? 0) * 100)}% ·
                        Visual Match:{" "}
                        {Math.round((item.visualMatchScore ?? 0) * 100)}% ·
                        Target: {formatXaf(item.needRequest?.target_amount_xaf)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusPill status={item.auditStatus} />
                      <StatusPill status={item.safeguardingStatus} />
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-ink-500 dark:text-zinc-300">
                    {lang === "fr" ? item.aiReasoningFr : item.aiReasoningEn}
                  </p>

                  {/* Non-Accusatory Price Variance Notice & 4-Layer Audit Breakdown */}
                  {((item.auditReport?.price_band_variances?.length ?? 0) > 0 ||
                    (item.priceVarianceFlags?.length ?? 0) > 0) && (
                    <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 text-xs dark:border-amber-800 dark:bg-amber-950/35">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-950 dark:bg-amber-900 dark:text-amber-200">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          PRICE_VARIANCE_ALERT
                        </span>
                        {item.auditReport && (
                          <span className="tabular-mono text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                            4-Layer Score: {item.auditReport.overall_confidence_score}/100
                          </span>
                        )}
                      </div>
                      {(item.auditReport?.price_band_variances ?? []).map(
                        (v, idx) => (
                          <p
                            key={`${v.commodity_key}-${idx}`}
                            className="text-amber-950 dark:text-amber-200"
                          >
                            {lang === "fr" ? v.notice_fr : v.notice_en}
                          </p>
                        )
                      )}
                      {!(item.auditReport?.price_band_variances?.length) &&
                        item.priceVarianceFlags.map((f, idx) => (
                          <p
                            key={`${f.commodity_key}-${idx}`}
                            className="text-amber-950 dark:text-amber-200"
                          >
                            {f.notice_en ||
                              `Price Variance Notice: ${f.commodity_key} (${f.observed_unit_price_xaf} XAF vs max ${f.benchmark_max_xaf} XAF) — flagged for Trust Ops check`}
                          </p>
                        ))}
                    </div>
                  )}

                  {/* Side-by-side Private Raw vs Sanitized Comparison (Admin-only presigned URLs) */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-border bg-canvas p-3 dark:border-dark-border dark:bg-dark-canvas">
                      <p className="mb-2 text-[11px] font-bold uppercase text-status-flagged">
                        Private Raw Supply (Admin Only · 5m TTL)
                      </p>
                      {item.media.privateSupplyUrl &&
                      !brokenImgKeys[`supply-${item.id}`] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.media.privateSupplyUrl}
                          alt="Private raw supply"
                          onError={() =>
                            setBrokenImgKeys((prev) => ({
                              ...prev,
                              [`supply-${item.id}`]: true,
                            }))
                          }
                          className="h-44 w-full rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-44 items-center justify-center rounded-lg bg-surface-sub text-xs text-ink-500">
                          No S3 preview available
                        </div>
                      )}
                    </div>
                    <div className="rounded-xl border border-border bg-canvas p-3 dark:border-dark-border dark:bg-dark-canvas">
                      <p className="mb-2 text-[11px] font-bold uppercase text-forest-800 dark:text-emerald-400">
                        Private Raw Receipt (Admin Only · 5m TTL)
                      </p>
                      {item.media.privateReceiptUrl &&
                      !brokenImgKeys[`receipt-${item.id}`] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.media.privateReceiptUrl}
                          alt="Private raw receipt"
                          onError={() =>
                            setBrokenImgKeys((prev) => ({
                              ...prev,
                              [`receipt-${item.id}`]: true,
                            }))
                          }
                          className="h-44 w-full rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-44 items-center justify-center rounded-lg bg-surface-sub text-xs text-ink-500">
                          No S3 preview available
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      placeholder={t.admin.auditNotesPlaceholder}
                      value={notesById[item.id] ?? ""}
                      onChange={(e) =>
                        setNotesById((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      className="flex-1 rounded-xl border border-border bg-canvas px-3.5 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewDecision(item.id, "APPROVE")}
                        className="inline-flex items-center gap-1 rounded-full bg-forest-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-forest-950 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        {t.admin.approve}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleReviewDecision(item.id, "REQUEST_REUPLOAD")
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t.admin.requestReupload}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewDecision(item.id, "REJECT")}
                        className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        {t.admin.reject}
                      </button>
                    </div>
                  </div>
                </article>
              ))
            )}
          </section>
        ) : tab === "orgs" ? (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              {/* Filter Bar: All / Unverified / Verified / Suspended + Search */}
              {(() => {
                const unverifiedCount = orgs.filter(
                  (o) => o.vetting_status === "PENDING"
                ).length;
                const verifiedCount = orgs.filter(
                  (o) => o.vetting_status === "VERIFIED"
                ).length;
                const suspendedCount = orgs.filter(
                  (o) => o.vetting_status === "SUSPENDED"
                ).length;
                const q = orgSearch.trim().toLowerCase();
                const filteredOrgs = orgs.filter((o) => {
                  if (orgStatusFilter === "UNVERIFIED" && o.vetting_status !== "PENDING")
                    return false;
                  if (orgStatusFilter === "VERIFIED" && o.vetting_status !== "VERIFIED")
                    return false;
                  if (orgStatusFilter === "SUSPENDED" && o.vetting_status !== "SUSPENDED")
                    return false;
                  if (q) {
                    const haystack = [
                      o.name,
                      o.region_public,
                      o.privateContact?.director_name_private ?? "",
                      o.privateContact?.director_email_private ?? "",
                    ]
                      .join(" ")
                      .toLowerCase();
                    if (!haystack.includes(q)) return false;
                  }
                  return true;
                });

                return (
                  <>
                    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-xs dark:border-dark-border dark:bg-dark-surface sm:flex-row sm:items-center sm:justify-between">
                      <div
                        role="group"
                        aria-label="Filter organizations by verification status"
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        {[
                          {
                            id: "ALL" as const,
                            label: lang === "fr" ? "Toutes" : "All",
                            count: orgs.length,
                            dot: false,
                          },
                          {
                            id: "UNVERIFIED" as const,
                            label: lang === "fr" ? "Non vérifiées" : "Unverified",
                            count: unverifiedCount,
                            dot: unverifiedCount > 0,
                          },
                          {
                            id: "VERIFIED" as const,
                            label: lang === "fr" ? "Vérifiées" : "Verified",
                            count: verifiedCount,
                            dot: false,
                          },
                          {
                            id: "SUSPENDED" as const,
                            label: lang === "fr" ? "Suspendues" : "Suspended",
                            count: suspendedCount,
                            dot: false,
                          },
                        ].map((pill) => {
                          const active = orgStatusFilter === pill.id;
                          return (
                            <button
                              key={pill.id}
                              type="button"
                              onClick={() => setOrgStatusFilter(pill.id)}
                              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 cursor-pointer ${
                                active
                                  ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                                  : "bg-surface-sub text-ink-600 hover:bg-canvas hover:text-ink-900 dark:bg-dark-canvas dark:text-zinc-300 dark:hover:text-white"
                              }`}
                            >
                              {pill.dot && (
                                <span className="h-2 w-2 rounded-full bg-tangerine" />
                              )}
                              <span>{pill.label}</span>
                              <span
                                className={`tabular-mono rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                                  active
                                    ? "bg-white/20 text-sunburst dark:bg-forest-900/20 dark:text-forest-900"
                                    : "bg-surface text-ink-600 dark:bg-dark-surface dark:text-zinc-300"
                                }`}
                              >
                                {pill.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <input
                        type="search"
                        value={orgSearch}
                        onChange={(e) => setOrgSearch(e.target.value)}
                        placeholder={
                          lang === "fr"
                            ? "Rechercher foyer, ville, directeur…"
                            : "Search home, city, director…"
                        }
                        className="w-full rounded-full border border-border bg-canvas px-3.5 py-1.5 text-xs text-ink-900 placeholder:text-ink-500 focus:border-forest-900 focus:outline-none dark:border-dark-border dark:bg-dark-canvas dark:text-white sm:w-56"
                      />
                    </div>

                    {filteredOrgs.length === 0 ? (
                      <div className="rounded-2xl border border-border bg-surface p-10 text-center text-sm text-ink-500 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-400">
                        {orgStatusFilter === "UNVERIFIED" && !orgSearch.trim()
                          ? lang === "fr"
                            ? "Aucune organisation en attente — tout est vérifié !"
                            : "No unverified organizations awaiting review — you're all caught up!"
                          : lang === "fr"
                            ? "Aucune organisation ne correspond à ce filtre."
                            : "No organizations match this filter."}
                      </div>
                    ) : (
                      filteredOrgs.map((org) => (
                        <div
                          key={org.id}
                          className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-lg font-bold tracking-tight text-ink-900 dark:text-white">
                                  {org.name}
                                </h3>
                                <TrustTierBadge
                                  tier={org.trust_tier}
                                  lang={lang}
                                />
                              </div>
                              <p className="mt-1 text-sm text-ink-500 dark:text-zinc-400">
                                {org.region_public} · {formatOrgType(org.org_type)} ·{" "}
                                {org.beneficiary_count ?? "—"} beneficiaries
                              </p>
                              {org.vouched_by_org_name && (
                                <div className="mt-2">
                                  <VouchedByBadge
                                    voucherOrgName={org.vouched_by_org_name}
                                    lang={lang}
                                    compact
                                  />
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusPill
                                status={
                                  org.vetting_status === "VERIFIED"
                                    ? "VERIFIED"
                                    : org.vetting_status === "SUSPENDED"
                                      ? "FLAGGED"
                                      : "NEEDS_REVIEW"
                                }
                                label={
                                  org.vetting_status === "VERIFIED"
                                    ? "Verified"
                                    : org.vetting_status === "SUSPENDED"
                                      ? "Suspended"
                                      : "Pending Review"
                                }
                              />
                              {org.vetting_status !== "VERIFIED" ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setPendingStatusChange({
                                      org,
                                      targetStatus: "VERIFIED",
                                    })
                                  }
                                  className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-950 cursor-pointer"
                                >
                                  {lang === "fr" ? "Approuver" : "Approve"}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setPendingStatusChange({
                                      org,
                                      targetStatus: "SUSPENDED",
                                    })
                                  }
                                  className="rounded-full border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300 cursor-pointer"
                                >
                                  {lang === "fr" ? "Suspendre" : "Suspend"}
                                </button>
                              )}
                            </div>
                          </div>

                  {org.privateContact && (
                    <div className="rounded-xl bg-surface-sub p-4 dark:bg-dark-canvas">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-status-safeguarding">
                        Private Director Contact
                      </p>
                      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
                        <div>
                          <dt className="text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                            Director
                          </dt>
                          <dd className="mt-0.5 text-sm font-semibold text-ink-900 dark:text-zinc-100">
                            {org.privateContact.director_name_private}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                            Phone / WhatsApp
                          </dt>
                          <dd className="mt-0.5 text-sm font-medium tabular-nums text-ink-900 dark:text-zinc-100">
                            {org.privateContact.director_phone_private}
                          </dd>
                        </div>
                        {org.privateContact.director_email_private && (
                          <div className="min-w-0">
                            <dt className="text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                              Email
                            </dt>
                            <dd className="mt-0.5 truncate text-sm font-medium text-ink-900 dark:text-zinc-100">
                              {org.privateContact.director_email_private}
                            </dd>
                          </div>
                        )}
                        {org.privateContact.street_address_private && (
                          <div className="sm:col-span-3">
                            <dt className="text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                              Street Address (Private)
                            </dt>
                            <dd className="mt-0.5 text-sm text-ink-700 dark:text-zinc-300">
                              {org.privateContact.street_address_private}
                            </dd>
                          </div>
                        )}
                        {(org.privateContact.legal_doc_type ||
                          org.privateContact.legal_registration_number ||
                          org.privateContact.legal_doc_s3_key) && (
                          <div className="sm:col-span-3 border-t border-border/60 pt-2.5 dark:border-dark-border/60">
                            <dt className="text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                              Legal Vetting Document
                            </dt>
                            <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-sm font-medium text-ink-900 dark:text-zinc-100">
                              <span>
                                {(
                                  org.privateContact.legal_doc_type ??
                                  "Official Document"
                                ).replaceAll("_", " ")}
                              </span>
                              {org.privateContact.legal_registration_number && (
                                <span className="tabular-mono rounded bg-surface px-2 py-0.5 text-xs font-semibold dark:bg-dark-surface">
                                  {org.privateContact.legal_registration_number}
                                </span>
                              )}
                              {org.privateContact.legal_doc_s3_key && (
                                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-status-verified dark:bg-emerald-950/60">
                                  Private S3 File On Record
                                </span>
                              )}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  )}

                  {org.payoutRails &&
                    (org.payoutRails.momo_number ||
                      org.payoutRails.bank_account_number ||
                      org.payoutRails.preferred_supplier_name) && (
                      <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/25">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-forest-800 dark:text-emerald-400">
                            Direct Receiving Details
                          </p>
                          <span className="rounded-full bg-surface px-2.5 py-0.5 text-[10px] font-bold text-ink-900 dark:bg-dark-surface dark:text-sunburst">
                            {org.payoutRails.preferred_payout_route ===
                            "WHOLESALE_SUPPLIER"
                              ? "Preferred: Wholesale Supplier (Grossiste)"
                              : "Preferred: Direct Org MoMo / Bank"}
                          </span>
                        </div>
                        {org.payoutRails.preferred_supplier_name && (
                          <p className="mt-2 text-xs text-ink-700 dark:text-zinc-300">
                            <span className="font-semibold">Wholesale Supplier:</span>{" "}
                            {org.payoutRails.preferred_supplier_name}
                            {org.payoutRails.preferred_supplier_phone
                              ? ` · ${org.payoutRails.preferred_supplier_phone}`
                              : ""}
                          </p>
                        )}
                        <dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                          {org.payoutRails.momo_number && (
                            <div className="rounded-lg bg-surface/80 p-3 dark:bg-dark-surface/60">
                              <dt className="text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                                {formatMomoProvider(org.payoutRails.momo_provider)}
                              </dt>
                              <dd className="mt-0.5 text-sm font-bold tabular-nums text-ink-900 dark:text-white">
                                {org.payoutRails.momo_number}
                              </dd>
                              {org.payoutRails.momo_account_name && (
                                <dd className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
                                  {org.payoutRails.momo_account_name}
                                </dd>
                              )}
                            </div>
                          )}
                          {org.payoutRails.bank_account_number && (
                            <div className="rounded-lg bg-surface/80 p-3 dark:bg-dark-surface/60">
                              <dt className="text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                                {org.payoutRails.bank_name || "Bank Transfer"}
                              </dt>
                              <dd className="mt-0.5 break-all text-sm font-bold tabular-nums text-ink-900 dark:text-white">
                                {org.payoutRails.bank_account_number}
                              </dd>
                              {org.payoutRails.bank_account_holder && (
                                <dd className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
                                  {org.payoutRails.bank_account_holder}
                                </dd>
                              )}
                            </div>
                          )}
                        </dl>
                      </div>
                    )}

                    {/* Trust Ops Proof-Speed & Responsiveness Rating Control */}
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-4 dark:border-amber-900/60 dark:bg-amber-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-forest-900 dark:text-sunburst">
                          <Zap className="h-3.5 w-3.5 text-tangerine" />
                          {lang === "fr"
                            ? "Rapidité de preuve & Note Trust Ops"
                            : "Proof Turnaround & Trust Ops Rating"}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="tabular-mono rounded-full bg-surface px-2.5 py-0.5 font-semibold text-ink-700 border border-border dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200">
                            {formatTurnaroundDuration(
                              org.responsiveness?.avgProofHours ?? null,
                              lang
                            ) ??
                              (lang === "fr"
                                ? "Aucune preuve vérifiée"
                                : "No verified proofs yet")}
                          </span>
                          {org.responsiveness?.rankingScore != null && (
                            <span className="tabular-mono text-[10px] font-bold text-ink-500 dark:text-zinc-400">
                              Rank Score: {org.responsiveness.rankingScore}
                            </span>
                          )}
                        </div>
                      </div>

                      {(() => {
                        const draft = ratingDrafts[org.id] ?? {
                          rating:
                            org.responsiveness_rating != null
                              ? Number(org.responsiveness_rating)
                              : 0,
                          note: org.responsiveness_note ?? "",
                        };
                        return (
                          <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                            <div
                              role="group"
                              aria-label={`Rate responsiveness for ${org.name}`}
                              className="flex items-center gap-1"
                            >
                              {[1, 2, 3, 4, 5].map((star) => {
                                const filled = draft.rating >= star;
                                return (
                                  <button
                                    key={star}
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      setRatingDrafts((prev) => ({
                                        ...prev,
                                        [org.id]: { ...draft, rating: star },
                                      }))
                                    }
                                    title={`${star} / 5`}
                                    className="rounded-lg p-1 transition hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-tangerine cursor-pointer"
                                  >
                                    <Star
                                      className={`h-5 w-5 ${
                                        filled
                                          ? "fill-sunburst text-tangerine"
                                          : "text-ink-300 dark:text-zinc-600"
                                      }`}
                                    />
                                  </button>
                                );
                              })}
                              <span className="tabular-mono ml-1.5 text-xs font-extrabold text-ink-900 dark:text-white">
                                {draft.rating > 0
                                  ? `${draft.rating.toFixed(1)} / 5`
                                  : "Unrated"}
                              </span>
                            </div>

                            <input
                              type="text"
                              maxLength={240}
                              value={draft.note}
                              onChange={(e) =>
                                setRatingDrafts((prev) => ({
                                  ...prev,
                                  [org.id]: { ...draft, note: e.target.value },
                                }))
                              }
                              placeholder={
                                lang === "fr"
                                  ? "Note courte (ex. Reçus clairs sous 24h)…"
                                  : "Short note (e.g. Crisp receipts within 24h)…"
                              }
                              className="flex-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-ink-900 dark:border-dark-border dark:bg-dark-surface dark:text-white"
                            />

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={busy || draft.rating < 1}
                                onClick={() =>
                                  void postAdminOp(
                                    {
                                      action: "RATE_ORG_RESPONSIVENESS",
                                      organizationId: org.id,
                                      responsivenessRating: draft.rating,
                                      responsivenessNote:
                                        draft.note.trim() || null,
                                    },
                                    `Saved ${draft.rating.toFixed(1)}★ responsiveness rating for ${org.name}`
                                  )
                                }
                                className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-forest-950 disabled:opacity-40 cursor-pointer"
                              >
                                {lang === "fr" ? "Enregistrer" : "Save Rating"}
                              </button>
                              {org.responsiveness_rating != null && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setRatingDrafts((prev) => ({
                                      ...prev,
                                      [org.id]: { rating: 0, note: "" },
                                    }));
                                    void postAdminOp(
                                      {
                                        action: "RATE_ORG_RESPONSIVENESS",
                                        organizationId: org.id,
                                        responsivenessRating: null,
                                        responsivenessNote: null,
                                      },
                                      `Cleared rating for ${org.name}`
                                    );
                                  }}
                                  className="rounded-full border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink-600 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface dark:text-zinc-300 cursor-pointer"
                                >
                                  {lang === "fr" ? "Effacer" : "Clear"}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Web of Trust Tier & Peer Vouching Control */}
                    <div className="flex flex-col gap-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/20 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300">
                          {lang === "fr" ? "Réseau de Confiance" : "Web of Trust"}
                        </span>
                        <select
                          aria-label={`Trust tier for ${org.name}`}
                          disabled={busy}
                          value={org.trust_tier ?? "PILOT"}
                          onChange={(e) =>
                            void postAdminOp(
                              {
                                action: "UPDATE_ORG_TRUST_TIER",
                                organizationId: org.id,
                                trustTier: e.target.value,
                              },
                              `Updated ${org.name} trust tier to ${e.target.value}`
                            )
                          }
                          className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold dark:border-dark-border dark:bg-dark-surface"
                        >
                          <option value="PILOT">Pilot</option>
                          <option value="VERIFIED">Verified</option>
                          <option value="TRUSTED_VOUCHER">Trusted Voucher</option>
                        </select>
                      </div>

                      {(() => {
                        const eligibleVouchers = orgs.filter(
                          (v) =>
                            v.id !== org.id &&
                            v.vetting_status === "VERIFIED" &&
                            v.trust_tier === "TRUSTED_VOUCHER"
                        );
                        if (eligibleVouchers.length === 0) return null;
                        return (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] text-ink-500 dark:text-zinc-400">
                              {lang === "fr" ? "Parrain :" : "Voucher:"}
                            </span>
                            <select
                              aria-label={`Link Trusted Voucher for ${org.name}`}
                              disabled={busy}
                              value={org.vouched_by_org_id ?? ""}
                              onChange={(e) => {
                                const voucherOrgId = e.target.value;
                                if (!voucherOrgId) return;
                                void postAdminOp(
                                  {
                                    action: "VOUCH_ORGANIZATION",
                                    voucherOrgId,
                                    targetOrgId: org.id,
                                  },
                                  `Linked Trusted Voucher for ${org.name} (Reputation Staked)`
                                );
                              }}
                              className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium dark:border-dark-border dark:bg-dark-surface"
                            >
                              <option value="">
                                {lang === "fr"
                                  ? "Sélectionner un parrain…"
                                  : "Select Trusted Voucher…"}
                              </option>
                              {eligibleVouchers.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name} ({v.region_public})
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })()}
                    </div>
                        </div>
                      ))
                    )}
                  </>
                );
              })()}
            </div>

            {/* Onboard Organization & Create Staff Forms */}
            <div className="space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void postAdminOp(
                    {
                      action: "CREATE_ORG",
                      ...newOrg,
                      beneficiaryCount: Number(newOrg.beneficiaryCount) || 0,
                    },
                    `Onboarded ${newOrg.name}`
                  );
                }}
                className="space-y-3 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface"
              >
                <h3 className="text-sm font-bold">{t.admin.addOrg}</h3>
                <input
                  required
                  placeholder="Organization Name"
                  value={newOrg.name}
                  onChange={(e) => setNewOrg({ ...newOrg, name: e.target.value })}
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                />
                <input
                  required
                  placeholder="slug-name (lowercase-hyphens)"
                  value={newOrg.slug}
                  onChange={(e) => setNewOrg({ ...newOrg, slug: e.target.value })}
                  className="tabular-mono w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                />
                <input
                  required
                  placeholder="City, Region (public only)"
                  value={newOrg.regionPublic}
                  onChange={(e) =>
                    setNewOrg({ ...newOrg, regionPublic: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                />
                <input
                  required
                  placeholder="Director Full Name (Private)"
                  value={newOrg.directorNamePrivate}
                  onChange={(e) =>
                    setNewOrg({ ...newOrg, directorNamePrivate: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                />
                <input
                  required
                  placeholder="Director Phone +237... (Private)"
                  value={newOrg.directorPhonePrivate}
                  onChange={(e) =>
                    setNewOrg({ ...newOrg, directorPhonePrivate: e.target.value })
                  }
                  className="tabular-mono w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  {t.admin.addOrg}
                </button>
              </form>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void postAdminOp(
                    { action: "CREATE_STAFF_ACCOUNT", ...newStaff },
                    `Created ORG_STAFF account for ${newStaff.email}`
                  );
                }}
                className="space-y-3 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface"
              >
                <h3 className="flex items-center gap-1.5 text-sm font-bold">
                  <UserPlus className="h-4 w-4 text-forest-800 dark:text-emerald-400" />
                  {t.admin.createStaff}
                </h3>
                <select
                  value={newStaff.organizationId}
                  onChange={(e) =>
                    setNewStaff({ ...newStaff, organizationId: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                >
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Staff Full Name"
                  value={newStaff.fullName}
                  onChange={(e) =>
                    setNewStaff({ ...newStaff, fullName: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                />
                <input
                  required
                  type="email"
                  placeholder="staff@organization.org"
                  value={newStaff.email}
                  onChange={(e) =>
                    setNewStaff({ ...newStaff, email: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
                />
                <p className="text-[11px] text-ink-500 dark:text-zinc-400">
                  {lang === "fr"
                    ? "Sans mot de passe : ce membre recevra un code à 6 chiffres par e-mail pour se connecter."
                    : "Passwordless: staff sign in anytime with a 6-digit code sent to this email."}
                </p>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  {t.admin.createStaff}
                </button>
              </form>
            </div>

            <AdminPeerVouchesPanel orgs={orgs} getHeaders={authHeaders} />
          </section>
        ) : tab === "donors" ? (
          <section className="space-y-6">
            {/* Registered Users & Donors Directory */}
            <div className="overflow-x-auto rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface">
              <div className="border-b border-border px-5 py-4 dark:border-dark-border">
                <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                  {lang === "fr"
                    ? `Comptes Inscrits — Donateurs, Staff & Admins (${users.length})`
                    : `Registered Accounts — Donors, Org Staff & Admins (${users.length})`}
                </h2>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-sub text-[11px] uppercase tracking-wider text-ink-500 dark:bg-dark-canvas dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-3">Name & Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Organization</th>
                    <th className="px-4 py-3 text-right">Pledges</th>
                    <th className="px-4 py-3 text-right">Total Pledged</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border dark:divide-dark-border">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-ink-500">
                        No registered accounts yet.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3">
                          <p className="font-bold text-ink-900 dark:text-white">
                            {u.fullName}
                          </p>
                          <p className="tabular-mono text-[11px] text-ink-500">
                            {u.email ?? u.id}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill
                            status={
                              u.role === "ADMIN"
                                ? "SAFEGUARDING"
                                : u.role === "ORG_STAFF"
                                  ? "VERIFIED"
                                  : "PENDING"
                            }
                            label={u.role}
                          />
                        </td>
                        <td className="px-4 py-3 text-ink-500 dark:text-zinc-300">
                          {u.organizationName ?? "—"}
                        </td>
                        <td className="tabular-mono px-4 py-3 text-right">
                          {u.pledgeCount}
                        </td>
                        <td className="tabular-mono px-4 py-3 text-right font-semibold">
                          {formatXaf(u.totalPledgedXaf)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* All Non-Custodial Funding Pledges (Including External Ref IDs) */}
            <div className="overflow-x-auto rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface">
              <div className="border-b border-border px-5 py-4 dark:border-dark-border">
                <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                  {lang === "fr"
                    ? `Registre Complet des Financements Directs (${pledges.length})`
                    : `All Non-Custodial Funding Pledges (${pledges.length})`}
                </h2>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-sub text-[11px] uppercase tracking-wider text-ink-500 dark:bg-dark-canvas dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-3">Donor / Group</th>
                    <th className="px-4 py-3">Organization & Need</th>
                    <th className="px-4 py-3">Rail & External Ref (Private)</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border dark:divide-dark-border">
                  {pledges.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3">
                        <p className="font-bold text-ink-900 dark:text-white">
                          {p.donor_org_name}
                        </p>
                        <p className="text-[11px] text-ink-500">
                          {p.donor_type} · {p.is_public_donor ? "Public" : "Anonymous"}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">
                          {p.need_requests?.organizations?.name ?? "—"}
                        </p>
                        <p className="text-[11px] text-ink-500">
                          {lang === "fr"
                            ? p.need_requests?.title_fr
                            : p.need_requests?.title_en}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold">{p.payment_rail}</span>
                        <p className="tabular-mono text-[11px] text-ink-500">
                          REF: {p.external_ref_id}
                        </p>
                      </td>
                      <td className="tabular-mono px-4 py-3 text-right font-bold">
                        {formatXaf(p.amount_xaf)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          /* Commodity Benchmarks Editor */
          <section className="overflow-x-auto rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-sub text-[11px] uppercase tracking-wider text-ink-500 dark:bg-dark-canvas dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Region</th>
                  <th className="px-4 py-3">Commodity</th>
                  <th className="px-4 py-3">Min (XAF)</th>
                  <th className="px-4 py-3">Max (XAF)</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border dark:divide-dark-border">
                {benchmarks.map((b) => {
                  const edit = benchEdits[b.id] ?? {
                    min: String(b.min_price_xaf),
                    max: String(b.max_price_xaf),
                  };
                  return (
                    <tr key={b.id}>
                      <td className="px-4 py-2.5 font-semibold">{b.region}</td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium">
                          {lang === "fr" ? b.display_name_fr : b.display_name_en}
                        </span>
                        <span className="tabular-mono ml-2 text-[10px] text-ink-500">
                          {b.commodity_key}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          value={edit.min}
                          onChange={(e) =>
                            setBenchEdits((prev) => ({
                              ...prev,
                              [b.id]: { ...edit, min: e.target.value },
                            }))
                          }
                          className="tabular-mono w-28 rounded-lg border border-border bg-canvas px-2 py-1 text-xs dark:border-dark-border dark:bg-dark-canvas"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          value={edit.max}
                          onChange={(e) =>
                            setBenchEdits((prev) => ({
                              ...prev,
                              [b.id]: { ...edit, max: e.target.value },
                            }))
                          }
                          className="tabular-mono w-28 rounded-lg border border-border bg-canvas px-2 py-1 text-xs dark:border-dark-border dark:bg-dark-canvas"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void postAdminOp(
                              {
                                action: "UPDATE_BENCHMARK",
                                benchmarkId: b.id,
                                minPriceXaf: Number(edit.min),
                                maxPriceXaf: Number(edit.max),
                              },
                              `Updated ${b.region} ${b.commodity_key}`
                            )
                          }
                          className="rounded-full bg-forest-900 px-3 py-1 text-xs font-bold text-white cursor-pointer"
                        >
                          {t.admin.saveBenchmark}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </main>

      {/* Native <dialog> Confirmation Modal for Verify / Suspend Actions */}
      <dialog
        ref={confirmDialogRef}
        onClose={() => setPendingStatusChange(null)}
        aria-labelledby={confirmTitleId}
        className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-border bg-surface p-0 text-ink-900 shadow-2xl backdrop:bg-black/50 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-100"
      >
        {pendingStatusChange && (
          <div className="overflow-hidden">
            <div
              className={`flex items-center justify-between px-5 py-4 text-white ${
                pendingStatusChange.targetStatus === "SUSPENDED"
                  ? "bg-rose-700"
                  : "topo-espresso"
              }`}
            >
              <div className="flex items-center gap-2.5">
                {pendingStatusChange.targetStatus === "SUSPENDED" ? (
                  <AlertTriangle className="h-5 w-5 text-amber-200" />
                ) : (
                  <CheckCircle2 className="h-5 w-5 text-sunburst" />
                )}
                <h2 id={confirmTitleId} className="text-sm font-extrabold">
                  {pendingStatusChange.targetStatus === "SUSPENDED"
                    ? lang === "fr"
                      ? "Confirmer la suspension"
                      : "Confirm Organization Suspension"
                    : lang === "fr"
                      ? "Confirmer la vérification"
                      : "Confirm Organization Approval"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPendingStatusChange(null)}
                aria-label="Cancel"
                className="rounded-full p-1 text-white/75 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="rounded-xl border border-border bg-surface-sub p-3.5 dark:border-dark-border dark:bg-dark-canvas">
                <p className="text-sm font-bold text-ink-900 dark:text-white">
                  {pendingStatusChange.org.name}
                </p>
                <p className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
                  {pendingStatusChange.org.region_public} ·{" "}
                  {formatOrgType(pendingStatusChange.org.org_type)}
                </p>
              </div>

              <p className="text-xs leading-relaxed text-ink-700 dark:text-zinc-300">
                {pendingStatusChange.targetStatus === "SUSPENDED"
                  ? lang === "fr"
                    ? "Cette action suspendra immédiatement l'organisation, masquera sa fiche publique et ses besoins aux donateurs, et affichera un bandeau de suspension dans son espace."
                    : "This will immediately suspend the organization, hide their public profile and open needs from donors, and display a suspended alert inside their workspace."
                  : lang === "fr"
                    ? "Cette action marquera l'organisation comme VÉRIFIÉE, rendra sa fiche et ses besoins visibles aux donateurs, et activera la soumission de preuves de livraison."
                    : "This will mark the organization as VERIFIED, publish their profile and open needs to donors immediately, and unlock delivery proof submissions."}
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingStatusChange(null)}
                  className="rounded-full border border-border bg-surface px-4 py-2 text-xs font-semibold text-ink-700 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200 cursor-pointer"
                >
                  {lang === "fr" ? "Annuler" : "Cancel"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const { org, targetStatus } = pendingStatusChange;
                    setPendingStatusChange(null);
                    await postAdminOp(
                      {
                        action: "UPDATE_ORG_STATUS",
                        organizationId: org.id,
                        vettingStatus: targetStatus,
                      },
                      targetStatus === "VERIFIED"
                        ? `Verified ${org.name}`
                        : `Suspended ${org.name}`
                    );
                  }}
                  className={`rounded-full px-5 py-2 text-xs font-bold text-white shadow-xs transition disabled:opacity-50 cursor-pointer ${
                    pendingStatusChange.targetStatus === "SUSPENDED"
                      ? "bg-rose-600 hover:bg-rose-700"
                      : "bg-forest-900 hover:bg-forest-950"
                  }`}
                >
                  {pendingStatusChange.targetStatus === "SUSPENDED"
                    ? lang === "fr"
                      ? "Oui, suspendre"
                      : "Yes, Suspend"
                    : lang === "fr"
                      ? "Oui, approuver"
                      : "Yes, Verify & Approve"}
                </button>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
