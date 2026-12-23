"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  Sparkles,
  MapPin,
  ArrowUpRight,
  Lock,
  ReceiptText,
  Utensils,
  Building2,
  HeartHandshake,
  AlertTriangle,
  CheckCircle2,
  UserCircle2,
  Landmark,
  ClipboardPlus,
  Clock,
  Globe2,
  Handshake,
} from "lucide-react";
import { StatusPill } from "@/components/app-shell";
import {
  PolicyPackBadge,
  TrustTierBadge,
  VouchedByBadge,
} from "@/components/trust-badges";
import { LedgerCardSkeletonGrid, LoadingBanner } from "@/components/loading-ui";
import { useApp } from "@/components/providers";
import { AttestationLookup } from "@/components/attestation-lookup";
import { IntegrityDialog } from "@/components/integrity-dialog";
import { SandboxDialog, type SandboxScenario } from "@/components/sandbox-dialog";
import { getCached, isCacheFresh, setCached } from "@/lib/client-cache";
import { formatUsd, formatXaf } from "@/lib/i18n";

const PublicTrustMap = dynamic(() => import("@/components/public-trust-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[380px] items-center justify-center rounded-2xl border border-border bg-surface text-xs font-semibold text-ink-500 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-400">
      Loading Impact Map…
    </div>
  ),
});

interface LedgerItem {
  proofId: string;
  certificateHash: string;
  verifiedAt: string;
  isDemo: boolean;
  policyPack?: string;
  organization: {
    id: string;
    slug: string;
    name: string;
    orgType: string;
    policyPack?: string;
    geoPrecision?: string;
    ladderTier?: string;
    regionPublic: string;
    beneficiaryCount: number | null;
    trustTier?: "PILOT" | "VERIFIED" | "TRUSTED_VOUCHER";
    vouchedByOrgId?: string | null;
    vouchedByOrgName?: string | null;
    peerVouchCount?: number;
  };
  need: {
    id: string;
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
  visualMatchScore: number | null;
  extractedReceipt: {
    vendor_name?: string;
    grand_total_xaf?: number;
  } | null;
  sanitizedSupplyUrl: string | null;
}

interface AccountabilityEntry {
  kind: "OVERDUE" | "FLAGGED" | "NEEDS_REVIEW";
  id: string;
  organizationName: string;
  organizationSlug: string;
  regionPublic: string;
  policyPack: string;
  titleEn: string;
  titleFr: string;
  amountXaf: number;
  overdueDays?: number;
  dueAt?: string | null;
  duplicateMaxSimilarity?: number | null;
  reasonEn: string;
  reasonFr: string;
  timestamp: string;
}

interface LedgerResponse {
  kpis: {
    verifiedDeliveries: number;
    estimatedMeals: number;
    activeVettedOrgs: number;
    safeguardingChecksPassed: number;
    totalVerifiedXaf: number;
    totalVerifiedUsd: number;
  };
  funnel?: {
    verified: number;
    needsReview: number;
    flagged: number;
    overdue: number;
  };
  accountabilityLog?: AccountabilityEntry[];
  items: LedgerItem[];
}

type TrustViewTab = "FEED" | "MAP" | "ACCOUNTABILITY";

type FilterTab =
  | "ALL"
  | "CHILD_SAFEGUARDING_FOOD"
  | "EVENT_SPONSORSHIP"
  | "COMMUNITY_MILESTONE"
  | "DOUALA"
  | "YAOUNDE";

export default function PublicLedgerPage() {
  return (
    <Suspense fallback={null}>
      <PublicLedgerContent />
    </Suspense>
  );
}

function PublicLedgerContent() {
  const { lang, t, actor } = useApp();
  const isFr = lang === "fr";
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");

  const [trustView, setTrustView] = useState<TrustViewTab>(() =>
    tabParam === "map" ? "MAP" : "FEED"
  );
  const [activeTab, setActiveTab] = useState<FilterTab>("ALL");
  const cacheKey = "ledger:live";
  const [data, setData] = useState<LedgerResponse | null>(() =>
    getCached<LedgerResponse>("ledger:live")
  );
  const [loading, setLoading] = useState(
    () => !getCached<LedgerResponse>("ledger:live")
  );
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [integrityOpen, setIntegrityOpen] = useState(false);
  const [sandboxScenario, setSandboxScenario] =
    useState<SandboxScenario | null>(null);
  const [chainChip, setChainChip] = useState<{
    ok: boolean;
    totalEvents: number;
  } | null>(null);

  // Sync top-nav Map link (`/?tab=map`) without calling setState synchronously
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (tabParam === "map") {
        setTrustView("MAP");
      } else if (!tabParam) {
        setTrustView((prev) => (prev === "MAP" ? "FEED" : prev));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tabParam]);

  useEffect(() => {
    let cancelled = false;
    async function loadChainChip() {
      try {
        const res = await fetch("/api/v1/ledger/verify?limit=10", {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const d = (await res.json()) as {
          ok?: boolean;
          totalEvents?: number;
        };
        if (!cancelled) {
          setChainChip({
            ok: Boolean(d.ok),
            totalEvents: Number(d.totalEvents ?? 0),
          });
        }
      } catch {
        // Quiet footer check
      }
    }
    void loadChainChip();
    return () => {
      cancelled = true;
    };
  }, []);

  function openSandbox(scenario: SandboxScenario | null = null) {
    setSandboxScenario(scenario);
    setSandboxOpen(true);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      await Promise.resolve();
      if (cancelled) return;
      const cached = getCached<LedgerResponse>(cacheKey);
      if (cached) {
        setData(cached);
        setLoading(false);
        if (isCacheFresh(cacheKey, 20_000)) return;
      } else {
        setLoading(true);
      }

      try {
        let res = await fetch("/api/ledger", {
          cache: "no-store",
        });
        if (!res.ok && res.status >= 500 && !cancelled) {
          await new Promise((r) => setTimeout(r, 1400));
          res = await fetch("/api/ledger", {
            cache: "no-store",
          });
        }
        if (res.ok && !cancelled) {
          const fresh = (await res.json()) as LedgerResponse;
          setCached(cacheKey, fresh);
          setData(fresh);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [cacheKey]);

  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    if (activeTab === "ALL") return items;
    if (activeTab === "DOUALA") {
      return items.filter((i) =>
        i.organization.regionPublic.toLowerCase().includes("douala")
      );
    }
    if (activeTab === "YAOUNDE") {
      return items.filter((i) =>
        i.organization.regionPublic.toLowerCase().includes("yaound")
      );
    }
    return items.filter(
      (i) => (i.policyPack ?? i.organization.policyPack) === activeTab
    );
  }, [data, activeTab]);

  const tabs: Array<{ id: FilterTab; label: string }> = [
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
    { id: "DOUALA", label: t.ledger.tabDouala },
    { id: "YAOUNDE", label: t.ledger.tabYaounde },
  ];

  const isOrgStaff = actor?.role === "ORG_STAFF";
  const orgStatus = actor?.organizationVettingStatus ?? null;

  const orgShortcuts = [
    {
      href: "/org?tab=profile",
      icon: UserCircle2,
      tint:
        orgStatus === "VERIFIED"
          ? "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400"
          : "bg-amber-50 text-tangerine dark:bg-amber-950/50 dark:text-sunburst",
      title: isFr ? "Profil & Statut" : "Profile & Status",
      desc:
        orgStatus === "VERIFIED"
          ? isFr
            ? "Statut : Vérifié ✓"
            : "Status: Verified ✓"
          : isFr
            ? "En cours de vérification"
            : "Being reviewed",
    },
    {
      href: "/org?tab=need",
      icon: ClipboardPlus,
      tint:
        "bg-sunburst-soft text-forest-900 dark:bg-amber-950/60 dark:text-sunburst",
      title: isFr ? "Gérer mes besoins" : "Manage Needs",
      desc: isFr
        ? "Publier ou modifier vos besoins"
        : "Add or update what you need",
    },
    {
      href: "/org?tab=payout",
      icon: Landmark,
      tint:
        "bg-orange-50 text-tangerine dark:bg-orange-950/50 dark:text-orange-400",
      title: isFr ? "Coordonnées de paiement" : "Payment Details",
      desc: isFr
        ? "Fournisseur, Mobile Money ou banque"
        : "Supplier, Mobile Money, or bank",
    },
    {
      href: "/org?tab=capture",
      icon: ReceiptText,
      tint:
        "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400",
      title: isFr ? "Envoyer une preuve" : "Send Delivery Proof",
      desc: isFr ? "Photo des articles et reçu" : "Photo of items & receipt",
    },
  ];

  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      {/* Warm Espresso Topographic Hero Section */}
      <section className="topo-espresso text-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          {isOrgStaff ? (
            <div className="mx-auto max-w-3xl text-center space-y-5">
              {orgStatus === "VERIFIED" ? (
                <p className="inline-flex items-center gap-2 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  {isFr
                    ? "PARTENAIRE VÉRIFIÉ · EN LIGNE SUR MALIGA"
                    : "VERIFIED PARTNER · LIVE ON MALIGA"}
                </p>
              ) : (
                <p className="inline-flex items-center gap-2 rounded-full border-2 border-sunburst bg-sunburst/20 px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-sunburst">
                  <AlertTriangle className="h-4 w-4" />
                  {orgStatus === "SUSPENDED"
                    ? isFr
                      ? "COMPTE EN PAUSE"
                      : "ACCOUNT PAUSED"
                    : isFr
                      ? "EN COURS DE VÉRIFICATION"
                      : "BEING REVIEWED"}
                </p>
              )}

              <h1 className="text-3xl font-extrabold tracking-[-0.03em] leading-[1.1] sm:text-5xl">
                {actor.organizationName ||
                  (isFr ? "Votre Espace Partenaire" : "Your Partner Workspace")}
              </h1>

              <p className="mx-auto max-w-xl text-sm leading-relaxed text-amber-100/85 sm:text-base">
                {orgStatus === "VERIFIED"
                  ? isFr
                    ? "Votre page est en ligne. Partagez vos besoins et envoyez les photos et reçus dès qu'une livraison arrive."
                    : "Your page is live for donors. List what you need and send photos and receipts whenever a delivery arrives."
                  : isFr
                    ? "Notre équipe vérifie votre profil avant de le rendre public. Vous pouvez déjà compléter vos infos et vos besoins."
                    : "Our team is checking your details before your page goes live. You can already update your profile and list what you need."}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link
                  href="/org"
                  className="inline-flex items-center gap-2 rounded-full bg-sunburst px-6 py-3 text-sm font-extrabold text-forest-900 shadow-sm transition hover:bg-white"
                >
                  {isFr ? "Ouvrir mon espace" : "Open My Workspace"}
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/org?tab=profile"
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
                >
                  <UserCircle2 className="h-4 w-4 text-sunburst" />
                  {isFr ? "Mon Profil & Statut" : "My Profile & Status"}
                </Link>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl text-center space-y-5">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1 text-xs font-semibold text-sunburst backdrop-blur-xs">
                <ShieldCheck className="h-3.5 w-3.5" />
                {t.brandTagline}
              </p>

              <h1 className="text-4xl font-extrabold tracking-[-0.03em] leading-[1.08] sm:text-5xl lg:text-6xl">
                {t.ledger.title}
              </h1>

              <p className="mx-auto max-w-xl text-sm leading-relaxed text-amber-100/85 sm:text-base">
                {t.ledger.subtitle}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link
                  href="/donor"
                  className="pressable inline-flex items-center gap-2 rounded-full bg-sunburst px-6 py-3.5 text-sm font-extrabold text-forest-900 shadow-sm hover:bg-amber-300"
                >
                  <HeartHandshake className="h-4 w-4" />
                  {isFr ? "Soutenir une cause" : "Support a Cause"}
                </Link>
                <Link
                  href="/apply"
                  className="pressable inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-3.5 text-sm font-semibold text-amber-50 backdrop-blur-xs hover:bg-white/20 hover:text-white"
                >
                  <Building2 className="h-4 w-4 text-sunburst" />
                  {isFr ? "Inscrire mon groupe" : "Apply as a Partner"}
                </Link>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => openSandbox("SIMULATE_DOLLAR_PLATE")}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-200/85 underline decoration-amber-200/40 underline-offset-4 transition hover:text-sunburst cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-sunburst" />
                  {t.ledger.openSandbox}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-12 px-4 py-10 sm:px-6 sm:py-12">
        {/* Role-aware quick shortcuts for signed-in Org Staff */}
        {isOrgStaff && (
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {orgShortcuts.map((shortcut) => {
              const Icon = shortcut.icon;
              return (
                <Link
                  key={shortcut.href}
                  href={shortcut.href}
                  className="group flex items-center gap-3.5 rounded-full border border-border bg-surface px-4 py-3 shadow-xs transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface"
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${shortcut.tint}`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0 flex-1 pr-1">
                    <p className="flex items-center justify-between text-sm font-bold text-ink-900 dark:text-white">
                      <span className="truncate">{shortcut.title}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-tangerine transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </p>
                    <p className="truncate text-xs text-ink-500 dark:text-zinc-400">
                      {shortcut.desc}
                    </p>
                  </div>
                </Link>
              );
            })}
          </section>
        )}

        {/* 3 Big Human Numbers */}
        <section className="card-elevated grid grid-cols-1 gap-6 rounded-3xl bg-surface p-6 dark:bg-dark-surface sm:grid-cols-3 sm:p-8">
          <div className="space-y-1">
            <p className="tabular-mono text-3xl font-extrabold tracking-tight text-ink-900 dark:text-white sm:text-4xl">
              {loading ? "—" : data?.kpis.verifiedDeliveries ?? 0}
            </p>
            <p className="text-sm font-semibold text-ink-600 dark:text-zinc-300">
              {t.ledger.kpiDeliveries}
            </p>
          </div>
          <div className="space-y-1 sm:border-l sm:border-border/70 sm:pl-6 dark:sm:border-dark-border">
            <p className="tabular-mono text-3xl font-extrabold tracking-tight text-ink-900 dark:text-white sm:text-4xl">
              {loading
                ? "—"
                : new Intl.NumberFormat("en-US").format(
                    data?.kpis.estimatedMeals ?? 0
                  )}
            </p>
            <p className="text-sm font-semibold text-ink-600 dark:text-zinc-300">
              {t.ledger.kpiMeals}
            </p>
          </div>
          <div className="space-y-1 sm:border-l sm:border-border/70 sm:pl-6 dark:sm:border-dark-border">
            <p className="tabular-mono text-3xl font-extrabold tracking-tight text-ink-900 dark:text-white sm:text-4xl">
              {loading ? "—" : data?.kpis.activeVettedOrgs ?? 0}
            </p>
            <p className="text-sm font-semibold text-ink-600 dark:text-zinc-300">
              {t.ledger.kpiOrgs}
            </p>
          </div>
        </section>

        {/* Simple Two-Path Entry for Visitors */}
        {!isOrgStaff && (
          <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="card-elevated flex flex-col justify-between rounded-3xl bg-surface p-6 dark:bg-dark-surface sm:p-7">
              <div className="space-y-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sunburst-soft px-3 py-1 text-xs font-bold text-forest-900 dark:bg-amber-950/60 dark:text-sunburst">
                  <HeartHandshake className="h-3.5 w-3.5 text-tangerine" />
                  {isFr ? "Pour donateurs & sponsors" : "For Donors & Sponsors"}
                </span>
                <h2 className="text-xl font-extrabold tracking-tight text-ink-900 dark:text-white">
                  {isFr
                    ? "Je veux soutenir une cause vérifiée"
                    : "I want to support a local cause"}
                </h2>
                <p className="text-sm leading-relaxed text-ink-500 dark:text-zinc-400">
                  {isFr
                    ? "Choisissez un partenaire vérifié, payez directement le fournisseur ou son compte, puis voyez la photo et le reçu dès la livraison."
                    : "Pick a local partner, pay the supplier or partner directly, and see the delivery photo and checked receipt when items arrive."}
                </p>
              </div>
              <div className="mt-5">
                <Link
                  href="/donor"
                  className="pressable inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-forest-950"
                >
                  {isFr ? "Voir les partenaires" : "Browse Local Partners"}
                  <ArrowUpRight className="h-4 w-4 text-sunburst" />
                </Link>
              </div>
            </div>

            <div className="card-elevated flex flex-col justify-between rounded-3xl border-2 border-sunburst bg-[#FFFDF5] p-6 dark:border-amber-500/60 dark:bg-amber-950/20 sm:p-7">
              <div className="space-y-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sunburst px-3 py-1 text-xs font-extrabold text-forest-900">
                  <Building2 className="h-3.5 w-3.5" />
                  {isFr
                    ? "Orphelinats, associations & événements"
                    : "Homes, Charities & Events"}
                </span>
                <h2 className="text-xl font-extrabold tracking-tight text-ink-900 dark:text-white">
                  {isFr
                    ? "Je dirige un foyer ou un projet local"
                    : "I run a local home, charity, or event"}
                </h2>
                <p className="text-sm leading-relaxed text-ink-600 dark:text-zinc-300">
                  {isFr
                    ? "Créez votre page gratuite en 3 étapes simples, partagez vos besoins et montrez des preuves claires à vos donateurs."
                    : "Create your free page in 3 easy steps, share what you need, and send clear delivery proof donors can trust."}
                </p>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Link
                  href="/apply"
                  className="pressable inline-flex items-center gap-2 rounded-full bg-tangerine px-5 py-2.5 text-sm font-extrabold text-white shadow-xs hover:bg-forest-900"
                >
                  {isFr ? "Inscrire mon organisation" : "Apply Free"}
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                {!actor && (
                  <Link
                    href="/login"
                    className="text-xs font-bold text-forest-900 underline underline-offset-4 hover:text-tangerine dark:text-sunburst"
                  >
                    {isFr ? "Déjà inscrit ? Connexion" : "Already joined? Sign in"}
                  </Link>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Main Public Surface: Recent Deliveries | Impact Map | Transparency Log */}
        <section id="deliveries" className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="tablist"
              aria-label="Deliveries and Map Views"
              className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-surface-sub p-1.5 dark:bg-dark-surface"
            >
              <button
                type="button"
                role="tab"
                aria-selected={trustView === "FEED"}
                onClick={() => setTrustView("FEED")}
                className={`pressable inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                  trustView === "FEED"
                    ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                    : "text-ink-500 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-canvas dark:hover:text-white"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {isFr ? "Livraisons récentes" : "Recent Deliveries"}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={trustView === "MAP"}
                onClick={() => setTrustView("MAP")}
                className={`pressable inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                  trustView === "MAP"
                    ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                    : "text-ink-500 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-canvas dark:hover:text-white"
                }`}
              >
                <Globe2 className="h-3.5 w-3.5" />
                {isFr ? "Carte d'impact" : "Impact Map"}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={trustView === "ACCOUNTABILITY"}
                onClick={() => setTrustView("ACCOUNTABILITY")}
                className={`pressable inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer ${
                  trustView === "ACCOUNTABILITY"
                    ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                    : "text-ink-500 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-canvas dark:hover:text-white"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {isFr ? "Journal de transparence" : "Transparency Log"}
                {(data?.accountabilityLog?.length ?? 0) > 0 && (
                  <span className="tabular-mono rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-status-review dark:text-sunburst">
                    {data?.accountabilityLog?.length}
                  </span>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => openSandbox("SIMULATE_DOLLAR_PLATE")}
              className="pressable inline-flex items-center gap-1.5 self-start rounded-full border border-border bg-surface px-4 py-2 text-xs font-semibold text-ink-900 shadow-xs hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer sm:self-auto"
            >
              <Sparkles className="h-3.5 w-3.5 text-tangerine" />
              {t.ledger.openSandbox}
            </button>
          </div>

          {trustView === "MAP" ? (
            <PublicTrustMap />
          ) : trustView === "ACCOUNTABILITY" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-4 py-3 text-xs text-ink-500 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-400">
                <span>
                  {isFr
                    ? "Nous affichons aussi les reçus en retard ou en cours de contrôle, pour une transparence totale."
                    : "We also show overdue receipts and deliveries paused for extra checks, so nothing is swept under the rug."}
                </span>
                {!loading && data?.funnel && (
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    <span className="tabular-mono text-status-verified">
                      {data.funnel.verified} {t.badges.VERIFIED}
                    </span>
                    <span>·</span>
                    <span className="tabular-mono text-status-review">
                      {data.funnel.needsReview} {t.badges.NEEDS_REVIEW}
                    </span>
                    <span>·</span>
                    <span className="tabular-mono text-status-flagged">
                      {data.funnel.flagged} {t.badges.FLAGGED}
                    </span>
                    <span>·</span>
                    <span className="tabular-mono text-status-flagged">
                      {data.funnel.overdue}{" "}
                      {isFr ? "en retard" : "overdue"}
                    </span>
                  </div>
                )}
              </div>

              {(data?.accountabilityLog?.length ?? 0) === 0 ? (
                <div className="rounded-2xl border border-border bg-surface p-10 text-center dark:border-dark-border dark:bg-dark-surface">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-status-verified" />
                  <p className="mt-2 text-sm font-bold text-ink-900 dark:text-white">
                    {isFr
                      ? "Tout est à jour — aucun reçu en retard"
                      : "All caught up — no overdue receipts right now"}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data?.accountabilityLog?.map((entry) => (
                    <article
                      key={`${entry.kind}-${entry.id}`}
                      className="card-elevated rounded-2xl bg-surface p-5 dark:bg-dark-surface"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusPill
                          status={
                            entry.kind === "OVERDUE"
                              ? "UNVERIFIED_OVERDUE"
                              : entry.kind === "FLAGGED"
                                ? "FLAGGED"
                                : "NEEDS_REVIEW"
                          }
                          label={
                            entry.kind === "OVERDUE"
                              ? isFr
                                ? `Reçu en retard (+${entry.overdueDays ?? 1} j)`
                                : `Waiting for receipt (overdue ${entry.overdueDays ?? 1}d)`
                              : entry.kind === "FLAGGED"
                                ? t.badges.FLAGGED
                                : t.badges.NEEDS_REVIEW
                          }
                        />
                        <PolicyPackBadge
                          policyPack={entry.policyPack}
                          lang={lang}
                        />
                      </div>
                      <h3 className="mt-2.5 text-sm font-bold text-ink-900 dark:text-white">
                        {isFr ? entry.titleFr : entry.titleEn}
                      </h3>
                      <p className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
                        {entry.organizationSlug ? (
                          <Link
                            href={`/organizations/${entry.organizationSlug}`}
                            className="font-semibold hover:underline"
                          >
                            {entry.organizationName}
                          </Link>
                        ) : (
                          entry.organizationName
                        )}{" "}
                        · {entry.regionPublic}
                        {entry.amountXaf > 0
                          ? ` · ${formatXaf(entry.amountXaf)}`
                          : ""}
                      </p>
                      <p className="mt-2.5 rounded-xl bg-surface-sub p-3 text-xs leading-relaxed text-ink-700 dark:bg-dark-canvas dark:text-zinc-300">
                        {entry.kind === "OVERDUE"
                          ? isFr
                            ? "Les fonds ont été envoyés et nous attendons encore le reçu de livraison."
                            : "Funds were sent and we are still waiting for the delivery receipt."
                          : entry.kind === "FLAGGED"
                            ? isFr
                              ? "Cette livraison a été mise en pause pour un contrôle supplémentaire par notre équipe."
                              : "This delivery was paused so our team can double-check the receipt and photo."
                            : isFr
                              ? "Notre équipe vérifie les détails du reçu avant publication."
                              : "Our team is double-checking the receipt details before publishing."}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1 border-b border-border pb-3 dark:border-dark-border">
                {tabs.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? "bg-forest-900 text-white"
                          : "text-ink-500 hover:bg-surface-sub hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-surface dark:hover:text-white"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {loading ? (
                <div className="space-y-4">
                  <LoadingBanner
                    label={
                      isFr
                        ? "Chargement des livraisons vérifiées…"
                        : "Loading verified deliveries…"
                    }
                  />
                  <LedgerCardSkeletonGrid count={3} />
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="rounded-2xl border border-border bg-surface p-10 text-center dark:border-dark-border dark:bg-dark-surface sm:p-12">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-sunburst-soft text-forest-900 dark:bg-amber-950/60 dark:text-sunburst">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-base font-bold text-ink-900 dark:text-white">
                    {(data?.items?.length ?? 0) === 0
                      ? isFr
                        ? "Aucune livraison vérifiée publiée pour l'instant"
                        : "No verified deliveries published yet"
                      : t.ledger.emptyState}
                  </p>
                  <p className="mx-auto mt-1.5 max-w-md text-xs text-ink-500 dark:text-zinc-400">
                    {(data?.items?.length ?? 0) === 0
                      ? isFr
                        ? "Inscrivez votre organisation ou essayez une vérification en direct."
                        : "Register your group as a partner or try a live check to see how receipts are verified."
                      : isFr
                        ? "Essayez un autre filtre ci-dessus pour voir toutes les livraisons."
                        : "Try another filter above to see all recent deliveries."}
                  </p>
                  {(data?.items?.length ?? 0) === 0 && (
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                      <Link
                        href="/apply"
                        className="pressable inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-forest-950 dark:bg-sunburst dark:text-forest-900"
                      >
                        {isFr ? "Inscrire mon groupe" : "Apply as a Partner"}
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => openSandbox("SIMULATE_DOLLAR_PLATE")}
                        className="pressable inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-4 py-2.5 text-xs font-semibold text-ink-700 transition hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200 cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-tangerine" />
                        {t.ledger.openSandbox}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                  {filteredItems.map((item) => {
                    const isQuarantined =
                      item.safeguardingStatus === "QUARANTINED_MINORS";
                    const receiptTotal =
                      item.extractedReceipt?.grand_total_xaf ??
                      item.need.targetAmountXaf;
                    const approxUsd =
                      item.need.targetAmountUsd > 0
                        ? item.need.targetAmountUsd
                        : receiptTotal / 600;
                    const cityShort =
                      item.organization.regionPublic.split(",")[0];

                    return (
                      <article
                        key={item.proofId}
                        className="card-elevated group flex flex-col overflow-hidden rounded-2xl bg-surface dark:bg-dark-surface"
                      >
                        {/* Clean Supply Photo or Child-Safety Shield */}
                        <div className="relative h-48 w-full bg-surface-sub dark:bg-receipt-bg">
                          {!isQuarantined && item.sanitizedSupplyUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.sanitizedSupplyUrl}
                              alt={isFr ? item.need.titleFr : item.need.titleEn}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                            />
                          ) : isQuarantined ? (
                            <div className="flex h-full flex-col items-center justify-center bg-indigo-50/70 p-6 text-center dark:bg-indigo-950/40">
                              <Lock className="h-6 w-6 text-status-safeguarding" />
                              <p className="mt-2 text-xs font-semibold text-status-safeguarding">
                                {isFr
                                  ? "Photo masquée par sécurité · Reçu vérifié"
                                  : "Photo hidden for child safety · Receipt verified"}
                              </p>
                            </div>
                          ) : (
                            <div className="topo-espresso flex h-full flex-col items-center justify-center p-6 text-center text-white">
                              <ReceiptText className="h-7 w-7 text-sunburst" />
                              <p className="mt-2 text-xs font-semibold text-amber-100">
                                {isFr
                                  ? "Livraison vérifiée"
                                  : "Verified Delivery"}
                              </p>
                            </div>
                          )}

                          <div className="absolute left-3 top-3 flex items-center gap-1.5">
                            {item.isDemo ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-sunburst/50 bg-forest-900/90 px-2.5 py-0.5 text-xs font-bold text-sunburst backdrop-blur-xs">
                                <span className="h-1.5 w-1.5 rounded-full bg-sunburst" />
                                {isFr ? "EXEMPLE" : "DEMO"}
                              </span>
                            ) : (
                              <StatusPill
                                status={
                                  isQuarantined
                                    ? "SAFEGUARDING"
                                    : item.auditStatus
                                }
                                label={
                                  isQuarantined
                                    ? isFr
                                      ? "Protégé"
                                      : "Child-safe"
                                    : t.badges.VERIFIED
                                }
                              />
                            )}
                          </div>

                          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-ink-900 shadow-xs">
                            <MapPin className="h-3 w-3 text-tangerine" />
                            {cityShort}
                          </span>
                        </div>

                        {/* Clean, Scannable Delivery Card Body */}
                        <div className="flex flex-1 flex-col p-5">
                          <Link
                            href={`/organizations/${item.organization.slug}`}
                            className="truncate text-xs font-semibold text-ink-500 hover:text-forest-900 hover:underline dark:text-zinc-400 dark:hover:text-sunburst"
                          >
                            {item.organization.name} · {cityShort}
                          </Link>

                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <PolicyPackBadge
                              policyPack={
                                item.policyPack ?? item.organization.policyPack
                              }
                              lang={lang}
                            />
                            <TrustTierBadge
                              tier={
                                item.organization.ladderTier ??
                                item.organization.trustTier
                              }
                              lang={lang}
                            />
                          </div>

                          <h3 className="mt-2 line-clamp-2 text-base font-bold tracking-tight text-ink-900 dark:text-white">
                            {isFr ? item.need.titleFr : item.need.titleEn}
                          </h3>

                          {(item.organization.peerVouchCount ?? 0) > 0 && (
                            <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                              <Handshake className="h-3.5 w-3.5 shrink-0 text-status-verified" />
                              {t.localConfirmation}
                            </p>
                          )}
                          {item.organization.vouchedByOrgName && (
                            <div className="mt-1">
                              <VouchedByBadge
                                voucherOrgName={
                                  item.organization.vouchedByOrgName
                                }
                                lang={lang}
                                compact
                              />
                            </div>
                          )}

                          <div className="mt-4 flex items-baseline justify-between gap-2">
                            <div>
                              <p className="tabular-mono text-base font-extrabold text-ink-900 dark:text-white">
                                {formatXaf(receiptTotal)}
                              </p>
                              <p className="tabular-mono text-[11px] text-ink-500 dark:text-zinc-400">
                                ≈ {formatUsd(approxUsd)}
                              </p>
                            </div>
                            {(item.need.estimatedMeals ?? 0) > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-500 dark:text-zinc-400">
                                <Utensils className="h-3 w-3 text-tangerine" />
                                {item.need.estimatedMeals?.toLocaleString()}{" "}
                                {isFr
                                  ? "repas"
                                  : item.need.estimatedMeals === 1
                                    ? "meal"
                                    : "meals"}
                              </span>
                            )}
                          </div>

                          <div className="mt-auto flex items-center justify-between border-t border-border/70 pt-3.5 mt-4 dark:border-dark-border">
                            <span className="text-xs text-ink-500 dark:text-zinc-400">
                              {new Date(item.verifiedAt).toLocaleDateString(
                                isFr ? "fr-FR" : "en-US",
                                {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                }
                              )}
                            </span>
                            <Link
                              href={`/verify/${item.certificateHash}`}
                              className="pressable inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-forest-950 dark:bg-sunburst dark:text-forest-900"
                            >
                              {t.ledger.viewCertificate}
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>

        {/* Simple Private Donation Code Lookup */}
        <section id="attestation-lookup">
          <AttestationLookup />
        </section>
      </main>

      {/* Warm Espresso Footer — Quiet Home for Developers & Ledger Integrity */}
      <footer className="topo-espresso mt-10 text-amber-100/80">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-10 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10">
              <ShieldCheck className="h-4.5 w-4.5 text-sunburst" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Maliga</p>
              <p className="text-xs text-amber-100/70">{t.brandTagline}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium">
            <Link href="/donor" className="hover:text-sunburst">
              {t.nav.donor}
            </Link>
            <Link href="/apply" className="hover:text-sunburst">
              {t.nav.apply}
            </Link>
            <Link href="/org" className="hover:text-sunburst">
              {isFr ? "Espace partenaire" : "Partner Portal"}
            </Link>
            <Link href="/developers" className="hover:text-sunburst">
              {isFr ? "API / Développeurs" : "API / Developers"}
            </Link>
            <button
              type="button"
              onClick={() => setIntegrityOpen(true)}
              className="inline-flex items-center gap-1 hover:text-sunburst cursor-pointer"
            >
              <Lock className="h-3 w-3 text-sunburst" />
              {isFr ? "Intégrité du registre" : "Ledger Integrity"}
              {chainChip && chainChip.ok && (
                <span className="text-emerald-300">✓</span>
              )}
            </button>
          </div>
        </div>
      </footer>

      <SandboxDialog
        open={sandboxOpen}
        initialScenario={sandboxScenario}
        onClose={() => {
          setSandboxOpen(false);
          setSandboxScenario(null);
        }}
      />

      <IntegrityDialog
        open={integrityOpen}
        onClose={() => setIntegrityOpen(false)}
      />
    </div>
  );
}
