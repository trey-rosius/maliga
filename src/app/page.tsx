"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ShieldCheck,
  Sparkles,
  MapPin,
  ArrowUpRight,
  Lock,
  ReceiptText,
  Utensils,
  Building2,
  Camera,
  HeartHandshake,
  ShieldAlert,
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
      Loading Public Trust Map…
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
  const { lang, t, actor } = useApp();
  const isFr = lang === "fr";

  const [trustView, setTrustView] = useState<TrustViewTab>("FEED");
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
    lastRekorLogIndex: number | null;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadChainChip() {
      try {
        const res = await fetch("/api/v1/ledger/verify?limit=25", {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const d = (await res.json()) as {
          ok?: boolean;
          totalEvents?: number;
          latestAnchor?: { externalLogIndex?: number | null } | null;
        };
        if (!cancelled) {
          setChainChip({
            ok: Boolean(d.ok),
            totalEvents: Number(d.totalEvents ?? 0),
            lastRekorLogIndex: d.latestAnchor?.externalLogIndex ?? null,
          });
        }
      } catch {
        // Non-blocking status chip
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
        // Automatic 1x silent retry if Amplify Basic Postgres is waking from cold start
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
      label: isFr ? "Protection & Vivres" : "Child Safety & Food",
    },
    {
      id: "EVENT_SPONSORSHIP",
      label: isFr ? "Événements & Sponsors" : "Events & Sponsors",
    },
    {
      id: "COMMUNITY_MILESTONE",
      label: isFr ? "Projets Communautaires" : "Community Projects",
    },
    { id: "DOUALA", label: t.ledger.tabDouala },
    { id: "YAOUNDE", label: t.ledger.tabYaounde },
  ];

  const isOrgStaff = actor?.role === "ORG_STAFF";
  const orgStatus = actor?.organizationVettingStatus ?? null;

  const portals = isOrgStaff
    ? [
        {
          href: "/org?tab=profile",
          icon: UserCircle2,
          tint:
            orgStatus === "VERIFIED"
              ? "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400"
              : "bg-amber-50 text-tangerine dark:bg-amber-950/50 dark:text-sunburst",
          title: isFr ? "Profil & Vérification" : "Profile & Verification",
          desc:
            orgStatus === "VERIFIED"
              ? isFr
                ? "Statut : Vérifié ✓"
                : "Status: Verified ✓"
              : isFr
                ? "Statut : En attente de validation"
                : "Status: Pending approval",
        },
        {
          href: "/org?tab=need",
          icon: ClipboardPlus,
          tint: "bg-sunburst-soft text-forest-900 dark:bg-amber-950/60 dark:text-sunburst",
          title: isFr ? "Gérer mes besoins" : "Manage Needs",
          desc: isFr ? "Publier ou modifier vos besoins" : "Add or edit supply requests",
        },
        {
          href: "/org?tab=payout",
          icon: Landmark,
          tint: "bg-orange-50 text-tangerine dark:bg-orange-950/50 dark:text-orange-400",
          title: isFr ? "Paiements & Fournisseur" : "Payout Details",
          desc: isFr ? "Mobile Money, banque ou grossiste" : "MoMo, bank, or supplier",
        },
        {
          href: "#verify-integrity",
          icon: ShieldCheck,
          tint: "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400",
          title: isFr ? "Vérifier l'intégrité" : "Verify Ledger & Seal",
          desc: isFr ? "Audit SHA-256 & sceau" : "0 broken links · SVG badge",
        },
      ]
    : [
        {
          href: "/donor",
          icon: HeartHandshake,
          tint: "bg-sunburst-soft text-forest-900 dark:bg-amber-950/60 dark:text-sunburst",
          title: isFr ? "Soutenir un foyer" : "Support a Home",
          desc: isFr ? "Voir les foyers vérifiés" : "Browse vetted homes",
        },
        actor?.role === "DONOR"
          ? {
              href: "/donor?tab=donations",
              icon: ReceiptText,
              tint: "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400",
              title: isFr ? "Mes dons & reçus" : "My Donations",
              desc: isFr
                ? "Historique, codes MLG & preuves"
                : "History, MLG codes & receipts",
            }
          : {
              href: "/apply",
              icon: Building2,
              tint: "bg-orange-50 text-tangerine dark:bg-orange-950/50 dark:text-orange-400",
              title: isFr ? "Inscrire un foyer" : "Register Home",
              desc: isFr ? "Demander la vérification" : "Apply to get vetted",
            },
        actor?.role === "DONOR"
          ? {
              href: "#attestation-lookup",
              icon: Lock,
              tint: "bg-orange-50 text-tangerine dark:bg-orange-950/50 dark:text-orange-400",
              title: isFr ? "Vérifier un code MLG" : "Verify MLG Code",
              desc: isFr
                ? "Suivi anonyme de votre don"
                : "Anonymous receipt lookup",
            }
          : {
              href: "/org",
              icon: Camera,
              tint: "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400",
              title: isFr ? "Espace Foyer" : "Organization Portal",
              desc: isFr ? "Besoins & preuves terrain" : "Post needs & proof",
            },
        actor?.role === "ADMIN"
          ? {
              href: "/admin",
              icon: ShieldAlert,
              tint: "bg-surface-sub text-forest-900 dark:bg-dark-canvas dark:text-amber-300",
              title: "Trust Ops",
              desc: isFr ? "Vérification & modération" : "Review & vet homes",
            }
          : {
              href: "#verify-integrity",
              icon: ShieldCheck,
              tint: "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400",
              title: isFr ? "Vérifier l'intégrité" : "Verify Ledger & Seal",
              desc: isFr ? "Audit SHA-256 & sceau" : "0 broken links · SVG badge",
            },
      ];

  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      {/* Warm Espresso Topographic Hero Section (Role-Aware for Signed-In Organizations) */}
      <section className="topo-espresso text-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          {isOrgStaff ? (
            <div className="mx-auto max-w-3xl text-center space-y-5">
              {orgStatus === "VERIFIED" ? (
                <p className="inline-flex items-center gap-2 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  {isFr
                    ? "ORGANISATION VÉRIFIÉE · EN LIGNE SUR MALIGA"
                    : "VERIFIED ORGANIZATION · LIVE ON MALIGA"}
                </p>
              ) : (
                <p className="inline-flex items-center gap-2 rounded-full border-2 border-sunburst bg-sunburst/20 px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-sunburst">
                  <AlertTriangle className="h-4 w-4" />
                  {orgStatus === "SUSPENDED"
                    ? isFr
                      ? "ORGANISATION SUSPENDUE"
                      : "ORGANIZATION SUSPENDED"
                    : isFr
                      ? "NON VÉRIFIÉE · EN ATTENTE DE VALIDATION TRUST OPS"
                      : "NOT VERIFIED YET · PENDING TRUST OPS APPROVAL"}
                </p>
              )}

              <h1 className="text-3xl font-extrabold tracking-[-0.03em] leading-[1.1] sm:text-5xl">
                {actor.organizationName ||
                  (isFr ? "Votre Espace Organisation" : "Your Organization Workspace")}
              </h1>

              <p className="mx-auto max-w-xl text-sm leading-relaxed text-amber-100/85 sm:text-base">
                {orgStatus === "VERIFIED"
                  ? isFr
                    ? "Votre foyer est visible par les donateurs. Publiez vos besoins, téléversez vos preuves de livraison et partagez votre sceau vérifié."
                    : "Your home is verified and visible to donors. Post supply needs, submit delivery proofs, and share your Verified Seal."
                  : isFr
                    ? "Vous consultez le Registre Public. Votre organisation est encore en cours de vérification et n'est pas encore visible aux donateurs — ouvrez votre espace pour gérer votre profil, vos documents et vos besoins."
                    : "You are viewing the Public Ledger. Your organization is still pending Trust Ops verification and is hidden from donors — open your workspace to view your profile, legal docs, and needs."}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link
                  href="/org"
                  className="inline-flex items-center gap-2 rounded-full bg-sunburst px-6 py-3 text-sm font-extrabold text-forest-900 shadow-sm transition hover:bg-white"
                >
                  {isFr ? "Ouvrir mon espace foyer" : "Open My Organization Workspace"}
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/org?tab=profile"
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
                >
                  <UserCircle2 className="h-4 w-4 text-sunburst" />
                  {isFr ? "Mon Profil & Statut" : "My Profile & Status"}
                </Link>
                {orgStatus === "VERIFIED" && actor.organizationSlug && (
                  <Link
                    href={`/organizations/${actor.organizationSlug}`}
                    className="inline-flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-5 py-3 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                  >
                    {isFr ? "Ma page publique" : "View Public Page"}
                    <ArrowUpRight className="h-4 w-4" />
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl text-center space-y-5">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1 text-xs font-semibold text-sunburst backdrop-blur-xs">
                <ShieldCheck className="h-3.5 w-3.5" />
                {isFr
                  ? "Confidentialité de l'enfant · Anonymat du donateur"
                  : "Privacy for the child · Anonymity for the donor"}
              </p>

              <h1 className="text-4xl font-extrabold tracking-[-0.03em] leading-[1.08] sm:text-5xl lg:text-6xl">
                {isFr ? (
                  <>
                    Chaque <span className="text-sunburst">1 $</span> vérifié,
                    <br className="hidden sm:inline" /> livraison par livraison
                  </>
                ) : (
                  <>
                    Every <span className="text-sunburst">$1</span> verified,
                    <br className="hidden sm:inline" /> delivery by delivery
                  </>
                )}
              </h1>

              <p className="mx-auto max-w-lg text-sm leading-relaxed text-amber-100/80 sm:text-base">
                {isFr
                  ? "Reçus audités par IA, prix locaux contrôlés et livraisons vérifiées."
                  : "AI-audited receipts, local price checks, and direct verified deliveries."}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => openSandbox("SIMULATE_DOLLAR_PLATE")}
                  className="pressable inline-flex items-center gap-2 rounded-full bg-sunburst px-6 py-3.5 text-sm font-extrabold text-forest-900 shadow-sm hover:bg-amber-300 cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" />
                  {isFr
                    ? "Essayer la démo gratuite (repas à 1 $)"
                    : "Try Free $1 Meal Demo (No Login)"}
                </button>
                <button
                  type="button"
                  onClick={() => setIntegrityOpen(true)}
                  className="pressable inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-3.5 text-sm font-semibold text-amber-50 backdrop-blur-xs hover:bg-white/20 hover:text-white cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  {isFr
                    ? "Vérifier l'intégrité (0 lien brisé)"
                    : "Verify Ledger Integrity (0 broken links)"}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-14 px-4 py-12 sm:px-6">
        {/* Clear Two-Path Entry Section for Visitors/Donors vs Signed-In Organizations */}
        {isOrgStaff ? (
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {portals.map((portal) => {
              const Icon = portal.icon;
              if (portal.href === "#verify-integrity") {
                return (
                  <button
                    key={portal.href}
                    type="button"
                    onClick={() => setIntegrityOpen(true)}
                    className="group flex items-center gap-3.5 rounded-full border border-border bg-surface px-4 py-3 text-left shadow-xs transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface cursor-pointer"
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${portal.tint}`}
                    >
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0 flex-1 pr-1">
                      <p className="flex items-center justify-between text-sm font-bold text-ink-900 dark:text-white">
                        <span className="truncate">{portal.title}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-tangerine transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </p>
                      <p className="truncate text-xs text-ink-500 dark:text-zinc-400">
                        {portal.desc}
                      </p>
                    </div>
                  </button>
                );
              }
              return (
                <Link
                  key={portal.href}
                  href={portal.href}
                  className="group flex items-center gap-3.5 rounded-full border border-border bg-surface px-4 py-3 shadow-xs transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface"
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${portal.tint}`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0 flex-1 pr-1">
                    <p className="flex items-center justify-between text-sm font-bold text-ink-900 dark:text-white">
                      <span className="truncate">{portal.title}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-tangerine transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </p>
                    <p className="truncate text-xs text-ink-500 dark:text-zinc-400">
                      {portal.desc}
                    </p>
                  </div>
                </Link>
              );
            })}
          </section>
        ) : (
          <section className="space-y-4">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {/* Path 1: For Donors, Foundations & CSR */}
              <div className="card-elevated flex flex-col justify-between rounded-3xl bg-surface p-6 dark:bg-dark-surface sm:p-7">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2 rounded-full bg-sunburst-soft px-3 py-1 text-xs font-bold text-forest-900 dark:bg-amber-950/60 dark:text-sunburst">
                    <HeartHandshake className="h-3.5 w-3.5 text-tangerine" />
                    {isFr
                      ? "Pour donateurs, fondations & RSE"
                      : "For Donors, Foundations & CSR"}
                  </div>
                  <h2 className="text-xl font-extrabold tracking-tight text-ink-900 dark:text-white sm:text-2xl">
                    {isFr
                      ? "Je veux financer une cause vérifiée"
                      : "I want to fund a vetted cause"}
                  </h2>
                  <p className="text-sm leading-relaxed text-ink-500 dark:text-zinc-400">
                    {isFr
                      ? "Choisissez une organisation vérifiée, payez directement un grossiste local ou un compte vérifié, et inspectez le reçu audité par IA et la preuve de livraison."
                      : "Pick a vetted organization, pay a local wholesaler or verified account directly, and inspect AI-audited receipt and delivery proof."}
                  </p>
                </div>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Link
                    href="/donor"
                    className="pressable inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-3 text-sm font-bold text-white shadow-xs hover:bg-forest-950"
                  >
                    {isFr
                      ? "Parcourir les causes vérifiées"
                      : "Browse Verified Causes"}
                    <ArrowUpRight className="h-4 w-4 text-sunburst" />
                  </Link>
                </div>
              </div>

              {/* Path 2: For Charities, NGOs & Orphanages */}
              <div className="card-elevated flex flex-col justify-between rounded-3xl border-2 border-sunburst bg-[#FFFDF5] p-6 dark:border-amber-500/60 dark:bg-amber-950/20 sm:p-7">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2 rounded-full bg-sunburst px-3 py-1 text-xs font-extrabold text-forest-900">
                    <Building2 className="h-3.5 w-3.5" />
                    {isFr
                      ? "Pour associations, ONG & orphelinats"
                      : "For Charities, NGOs & Orphanages"}
                  </div>
                  <h2 className="text-xl font-extrabold tracking-tight text-ink-900 dark:text-white sm:text-2xl">
                    {isFr
                      ? "Je dirige une organisation caritative"
                      : "I run a charitable organization"}
                  </h2>
                  <p className="text-sm leading-relaxed text-ink-600 dark:text-zinc-300">
                    {isFr
                      ? "Faites vérifier votre organisation en 3 étapes, publiez vos besoins via web ou WhatsApp, et bâtissez un historique auditable qui inspire confiance aux donateurs."
                      : "Verify your organization in 3 steps, publish supply needs via web or WhatsApp, and build an auditable track record donors trust."}
                  </p>
                </div>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Link
                    href="/apply"
                    className="pressable inline-flex items-center gap-2 rounded-full bg-tangerine px-5 py-3 text-sm font-extrabold text-white shadow-xs hover:bg-forest-900"
                  >
                    {isFr
                      ? "Inscrire mon organisation (Gratuit)"
                      : "Register Organization (Free)"}
                    <ArrowUpRight className="h-4 w-4" />
                  </Link>
                  {!actor && (
                    <Link
                      href="/login"
                      className="text-xs font-bold text-forest-900 underline underline-offset-4 hover:text-tangerine dark:text-sunburst"
                    >
                      {isFr
                        ? "Déjà inscrit ? Se connecter"
                        : "Already registered? Sign in"}
                    </Link>
                  )}
                </div>
              </div>
            </div>

            {/* Admin-only shortcut (demo & integrity controls now live cleanly in the Hero) */}
            {actor?.role === "ADMIN" && (
              <div className="flex justify-center pt-1">
                <Link
                  href="/admin"
                  className="pressable inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-xs font-semibold text-ink-900 shadow-xs hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200"
                >
                  <ShieldAlert className="h-4 w-4 text-forest-900 dark:text-sunburst" />
                  Trust Ops Console →
                </Link>
              </div>
            )}
          </section>
        )}

        {/* Editorial "Live Ledger Totals" Impact Strip */}
        <section className="card-elevated grid grid-cols-1 items-center gap-8 rounded-3xl bg-surface p-7 dark:bg-dark-surface lg:grid-cols-12 sm:p-9">
          <div className="space-y-2 lg:col-span-4">
            <h2 className="text-2xl font-extrabold tracking-tight text-ink-900 dark:text-white">
              <span className="highlight-brush">
                {isFr ? "Totaux du registre en direct" : "Live Ledger Totals"}
              </span>
            </h2>
            <p className="text-sm text-ink-500 dark:text-zinc-400">
              {isFr
                ? "Impact réel vérifié sur le terrain pour les causes auditées."
                : "Real-time AI-audited procurement & delivery impact."}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:col-span-8">
            <div>
              <p className="tabular-mono text-2xl font-extrabold text-ink-900 dark:text-white sm:text-3xl">
                {loading ? "—" : data?.kpis.verifiedDeliveries ?? 0}
              </p>
              <p className="mt-1 text-xs font-medium text-ink-500 dark:text-zinc-400">
                {isFr ? "Livraisons vérifiées" : "Verified deliveries"}
              </p>
            </div>
            <div>
              <p className="tabular-mono text-2xl font-extrabold text-ink-900 dark:text-white sm:text-3xl">
                {loading
                  ? "—"
                  : new Intl.NumberFormat("en-US").format(
                      data?.kpis.estimatedMeals ?? 0
                    )}
              </p>
              <p className="mt-1 text-xs font-medium text-ink-500 dark:text-zinc-400">
                {isFr ? "Repas financés" : "Meals funded"}
              </p>
            </div>
            <div>
              <p className="tabular-mono text-2xl font-extrabold text-ink-900 dark:text-white sm:text-3xl">
                {loading ? "—" : data?.kpis.activeVettedOrgs ?? 0}
              </p>
              <p className="mt-1 text-xs font-medium text-ink-500 dark:text-zinc-400">
                {isFr ? "Organisations vérifiées" : "Vetted organizations"}
              </p>
            </div>
            <div>
              <p className="tabular-mono text-2xl font-extrabold text-ink-900 dark:text-white sm:text-3xl">
                {loading ? "—" : formatUsd(data?.kpis.totalVerifiedUsd)}
              </p>
              <p className="mt-1 text-xs font-medium text-ink-500 dark:text-zinc-400">
                {isFr ? "Aide directe prouvée" : "Direct aid proven"}
              </p>
            </div>
          </div>

          {/* Transparent Audit Funnel Telemetry */}
          {!loading && data?.funnel && (
            <div className="lg:col-span-12 flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4 text-xs dark:border-dark-border">
              <span className="font-semibold text-ink-500 dark:text-zinc-400">
                {isFr
                  ? "Entonnoir d'audit transparent :"
                  : "Transparent Audit Funnel:"}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="tabular-mono inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  {data.funnel.verified} {isFr ? "Vérifiés" : "Verified"}
                </span>
                <span className="tabular-mono inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-status-review dark:bg-amber-950/50 dark:text-amber-300">
                  <AlertTriangle className="h-3 w-3" />
                  {data.funnel.needsReview} {isFr ? "En révision" : "Review"}
                </span>
                <span className="tabular-mono inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 font-semibold text-status-flagged dark:bg-rose-950/50 dark:text-rose-300">
                  <ShieldAlert className="h-3 w-3" />
                  {data.funnel.flagged} {isFr ? "Bloqués" : "Blocked / Flagged"}
                </span>
                <button
                  type="button"
                  onClick={() => setTrustView("ACCOUNTABILITY")}
                  className="tabular-mono inline-flex items-center gap-1.5 rounded-full bg-surface-sub px-2.5 py-1 font-semibold text-ink-900 hover:bg-rose-50 hover:text-status-flagged dark:bg-dark-canvas dark:text-zinc-200 cursor-pointer"
                >
                  <Clock className="h-3 w-3 text-tangerine" />
                  {data.funnel.overdue} {isFr ? "En retard" : "Overdue"}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Public Anonymous Attestation Code Verifier */}
        <section id="attestation-lookup">
          <AttestationLookup />
        </section>

        {/* Public Trust Center: Verified Feed | Public Trust Map | Overdue & Flagged Log | Sandbox */}
        <section className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink-900 dark:text-white sm:text-3xl">
                {isFr ? "Centre de Confiance Public" : "Public Trust Center"}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {chainChip && (
                <a
                  href="/api/v1/ledger/verify"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pressable inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100/80 dark:border-emerald-800/60 dark:bg-emerald-950/45 dark:text-emerald-300"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-status-verified" />
                  <span className="tabular-mono">
                    {isFr ? "Intégrité chaîne :" : "Chain Integrity:"}{" "}
                    {chainChip.ok
                      ? isFr
                        ? "Vérifiée"
                        : "Verified"
                      : isFr
                        ? "Alerte"
                        : "Alert"}{" "}
                    ({chainChip.totalEvents}{" "}
                    {isFr
                      ? chainChip.totalEvents === 1
                        ? "événement"
                        : "événements"
                      : chainChip.totalEvents === 1
                        ? "event"
                        : "events"}
                    {chainChip.lastRekorLogIndex !== null
                      ? ` · Rekor #${chainChip.lastRekorLogIndex}`
                      : ""}
                    )
                  </span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setIntegrityOpen(true)}
                className="pressable inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink-900 shadow-xs transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-status-verified" />
                {isFr
                  ? "Vérifier l'intégrité & Sceau"
                  : "Verify Integrity & Seal"}
              </button>
            </div>
          </div>

          {/* Primary Trust Center Surface Tabs */}
          <div
            role="tablist"
            aria-label="Trust Center Views"
            className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-surface-sub p-1.5 dark:bg-dark-surface"
          >
            <button
              type="button"
              role="tab"
              aria-selected={trustView === "FEED"}
              onClick={() => setTrustView("FEED")}
              className={`pressable inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                trustView === "FEED"
                  ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                  : "text-ink-500 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-canvas dark:hover:text-white"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {isFr ? "Preuves vérifiées" : "Verified Feed"}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={trustView === "MAP"}
              onClick={() => setTrustView("MAP")}
              className={`pressable inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                trustView === "MAP"
                  ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                  : "text-ink-500 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-canvas dark:hover:text-white"
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              {isFr ? "Carte de Confiance" : "Public Trust Map"}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={trustView === "ACCOUNTABILITY"}
              onClick={() => setTrustView("ACCOUNTABILITY")}
              className={`pressable inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                trustView === "ACCOUNTABILITY"
                  ? "bg-forest-900 text-white shadow-xs dark:bg-sunburst dark:text-forest-900"
                  : "text-ink-500 hover:bg-surface hover:text-ink-900 dark:text-zinc-400 dark:hover:bg-dark-canvas dark:hover:text-white"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {isFr ? "Retards & Alertes" : "Overdue & Flagged Log"}
              {(data?.accountabilityLog?.length ?? 0) > 0 && (
                <span className="tabular-mono rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-status-flagged">
                  {data?.accountabilityLog?.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openSandbox("DUPLICATE_RECEIPT")}
              className="pressable ml-auto inline-flex items-center gap-1.5 rounded-xl border border-sunburst/60 bg-sunburst-soft px-3.5 py-2 text-xs font-bold text-forest-900 hover:bg-sunburst/60 dark:border-sunburst/30 dark:bg-amber-950/50 dark:text-sunburst cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-tangerine dark:text-sunburst" />
              {isFr ? "Bac à sable IA (Démo)" : "Fraud & Privacy Sandbox"}
            </button>
          </div>

          {trustView === "MAP" ? (
            <PublicTrustMap />
          ) : trustView === "ACCOUNTABILITY" ? (
            <div className="space-y-3">
              <p className="text-xs text-ink-500 dark:text-zinc-400">
                {isFr
                  ? "Transparence complète : chaque financement sans preuve après échéance et chaque reçu dupliqué bloqué apparaît ici (sans photos privées ni PII)."
                  : "Honest accountability: funded items past their proof-due clock and blocked/flagged submissions appear here automatically — zero raw photos or personal PII."}
              </p>
              {(data?.accountabilityLog?.length ?? 0) === 0 ? (
                <div className="rounded-2xl border border-border bg-surface p-10 text-center dark:border-dark-border dark:bg-dark-surface">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-status-verified" />
                  <p className="mt-2 text-sm font-bold text-ink-900 dark:text-white">
                    {isFr
                      ? "Aucun retard ni anomalie ouverte"
                      : "Zero overdue proofs or open anomalies"}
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
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            entry.kind === "OVERDUE" || entry.kind === "FLAGGED"
                              ? "bg-rose-50 text-status-flagged dark:bg-rose-950/50 dark:text-rose-300"
                              : "bg-amber-50 text-status-review dark:bg-amber-950/50 dark:text-amber-300"
                          }`}
                        >
                          {entry.kind === "OVERDUE" ? (
                            <Clock className="h-3 w-3" />
                          ) : (
                            <ShieldAlert className="h-3 w-3" />
                          )}
                          {entry.kind === "OVERDUE"
                            ? isFr
                              ? `EN RETARD · +${entry.overdueDays ?? 1}j`
                              : `UNVERIFIED OVERDUE · +${entry.overdueDays ?? 1}d`
                            : entry.kind === "FLAGGED"
                              ? isFr
                                ? "BLOQUÉ · ANOMALIE"
                                : "BLOCKED · FLAGGED"
                              : isFr
                                ? "EN RÉVISION TRUST OPS"
                                : "HELD FOR REVIEW"}
                        </span>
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
                        {isFr ? entry.reasonFr : entry.reasonEn}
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
                    ? "Maliga est en ligne et accueille ses premiers orphelinats et organisations partenaires. Inscrivez votre foyer ou essayez la démo interactive."
                    : "Maliga is live and onboarding its first verified orphanages and community organizations. Register your organization or try the live verification demo."
                  : isFr
                    ? "Essayez un autre filtre ci-dessus pour voir toutes les livraisons."
                    : "Try another filter above to view all published deliveries."}
              </p>
              {(data?.items?.length ?? 0) === 0 && (
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <Link
                    href="/apply"
                    className="pressable inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-forest-950 dark:bg-sunburst dark:text-forest-900"
                  >
                    {isFr ? "Inscrire une organisation" : "Register Organization"}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => openSandbox("SIMULATE_DOLLAR_PLATE")}
                    className="pressable inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-4 py-2.5 text-xs font-semibold text-ink-700 transition hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-tangerine" />
                    {isFr ? "Essayer la démo" : "Try Verification Demo"}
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
                const cityShort = item.organization.regionPublic.split(",")[0];

                return (
                  <article
                    key={item.proofId}
                    className="card-elevated group flex flex-col overflow-hidden rounded-2xl bg-surface dark:bg-dark-surface"
                  >
                    {/* Visual Header with Signature White Location Pin Pill */}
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
                              ? "Photo protégée · Reçu vérifié"
                              : "Photo hidden · Receipt verified"}
                          </p>
                        </div>
                      ) : (
                        <div className="topo-espresso flex h-full flex-col items-center justify-center p-6 text-center text-white">
                          <ReceiptText className="h-7 w-7 text-sunburst" />
                          <p className="mt-2 text-xs font-semibold text-amber-100">
                            {isFr ? "Livraison vérifiée" : "Verified Delivery"}
                          </p>
                        </div>
                      )}

                      <div className="absolute left-3 top-3 flex items-center gap-1.5">
                        {item.isDemo ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-sunburst/50 bg-forest-900/90 px-2.5 py-0.5 text-xs font-bold text-sunburst backdrop-blur-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-sunburst" />
                            {isFr ? "DÉMO" : "DEMO"}
                          </span>
                        ) : (
                          <StatusPill
                            status={
                              isQuarantined ? "SAFEGUARDING" : item.auditStatus
                            }
                            label={
                              isQuarantined
                                ? isFr
                                  ? "Protégé"
                                  : "Privacy Protected"
                                : isFr
                                  ? "Vérifié"
                                  : "Verified"
                            }
                          />
                        )}
                      </div>

                      <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-ink-900 shadow-xs">
                        <MapPin className="h-3 w-3 text-tangerine" />
                        {cityShort}
                      </span>
                    </div>

                    {/* Clean Card Body */}
                    <div className="flex flex-1 flex-col p-5">
                      <Link
                        href={`/organizations/${item.organization.slug}`}
                        className="truncate text-xs font-semibold text-ink-500 hover:text-forest-900 hover:underline dark:text-zinc-400 dark:hover:text-sunburst"
                      >
                        {item.organization.name}
                      </Link>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <PolicyPackBadge
                          policyPack={
                            item.policyPack ?? item.organization.policyPack
                          }
                          lang={lang}
                        />
                        <TrustTierBadge
                          tier={item.organization.trustTier}
                          lang={lang}
                        />
                        {(item.organization.peerVouchCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-500 dark:text-zinc-400">
                            <Handshake className="h-3 w-3 text-status-verified" />
                            {item.organization.peerVouchCount}{" "}
                            {isFr ? "témoin(s)" : "vouch(es)"}
                          </span>
                        )}
                      </div>
                      {item.organization.vouchedByOrgName && (
                        <div className="mt-1">
                          <VouchedByBadge
                            voucherOrgName={item.organization.vouchedByOrgName}
                            lang={lang}
                            compact
                          />
                        </div>
                      )}

                      <h3 className="mt-1 line-clamp-2 text-base font-bold tracking-tight text-ink-900 dark:text-white">
                        {isFr ? item.need.titleFr : item.need.titleEn}
                      </h3>

                      <div className="mt-4 flex items-baseline justify-between gap-2 text-sm">
                        <span className="tabular-mono font-bold text-ink-900 dark:text-white">
                          {formatXaf(receiptTotal)}
                        </span>
                        {(item.need.estimatedMeals ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs text-ink-500 dark:text-zinc-400">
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
                            { month: "short", day: "numeric", year: "numeric" }
                          )}
                        </span>
                        <Link
                          href={`/verify/${item.certificateHash}`}
                          className="inline-flex items-center gap-1 text-xs font-bold text-forest-900 hover:text-tangerine dark:text-sunburst"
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
          </>
          )}
        </section>

        {/* Signature Sunburst Gold CTA Banner (matching "Reach out and say hello") */}
        <section className="topo-sunburst rounded-3xl border-2 border-forest-900 p-7 text-forest-900 shadow-xs sm:p-10">
          <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-lg space-y-2">
              <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                {isFr
                  ? "Testez la vérification ou inscrivez votre foyer"
                  : "See verification live or register your home"}
              </h2>
              <p className="text-sm font-medium text-forest-900/80">
                {isFr
                  ? "Essayez comment Maliga bloque les doublons de reçus et protège les visages des enfants — ou inscrivez gratuitement votre orphelinat."
                  : "Test how Maliga blocks duplicate receipts and protects children's privacy — or register your orphanage for free."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => openSandbox("DUPLICATE_RECEIPT")}
                className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-6 py-3 text-sm font-bold text-white transition hover:bg-forest-950 cursor-pointer"
              >
                {isFr ? "Tester blocage fraude" : "Test Fraud Block"}
                <ArrowUpRight className="h-4 w-4 text-sunburst" />
              </button>
              {isOrgStaff ? (
                <Link
                  href="/org?tab=profile"
                  className="inline-flex items-center gap-2 rounded-full border-2 border-forest-900 bg-white/80 px-5 py-2.5 text-sm font-bold text-forest-900 transition hover:bg-white"
                >
                  {isFr ? "Mon Profil & Statut" : "My Profile & Status"}
                </Link>
              ) : (
                <Link
                  href="/apply"
                  className="inline-flex items-center gap-2 rounded-full border-2 border-forest-900 bg-white/80 px-5 py-2.5 text-sm font-bold text-forest-900 transition hover:bg-white"
                >
                  {isFr ? "Inscrire un foyer" : "Register Organization"}
                </Link>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Warm Espresso Footer */}
      <footer className="topo-espresso mt-10 text-amber-100/80">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-10 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10">
              <ShieldCheck className="h-4.5 w-4.5 text-sunburst" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Maliga</p>
              <p className="text-xs text-amber-100/70">
                {isFr
                  ? "Confiance & preuve de livraison pour l'aide locale."
                  : "Direct grassroots giving, verified delivery by delivery."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-medium">
            <Link href="/donor" className="hover:text-sunburst">
              {isFr ? "Foyers vérifiés" : "Vetted Homes"}
            </Link>
            <Link href="/apply" className="hover:text-sunburst">
              {isFr ? "Inscrire un foyer" : "Register Home"}
            </Link>
            <Link href="/org" className="hover:text-sunburst">
              {isFr ? "Espace Foyer" : "Organization Portal"}
            </Link>
            <Link href="/developers" className="hover:text-sunburst">
              API & Webhooks
            </Link>
            <Link href="/admin" className="hover:text-sunburst">
              Trust Ops
            </Link>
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
