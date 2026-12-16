"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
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
} from "lucide-react";
import { StatusPill } from "@/components/app-shell";
import { TrustTierBadge, VouchedByBadge } from "@/components/trust-badges";
import { LedgerCardSkeletonGrid, LoadingBanner } from "@/components/loading-ui";
import { useApp } from "@/components/providers";
import { AttestationLookup } from "@/components/attestation-lookup";
import { IntegrityDialog } from "@/components/integrity-dialog";
import { SandboxDialog, type SandboxScenario } from "@/components/sandbox-dialog";
import { getCached, isCacheFresh, setCached } from "@/lib/client-cache";
import { formatUsd, formatXaf } from "@/lib/i18n";

interface LedgerItem {
  proofId: string;
  certificateHash: string;
  verifiedAt: string;
  isDemo: boolean;
  organization: {
    id: string;
    slug: string;
    name: string;
    orgType: string;
    regionPublic: string;
    beneficiaryCount: number | null;
    trustTier?: "PILOT" | "VERIFIED" | "TRUSTED_VOUCHER";
    vouchedByOrgId?: string | null;
    vouchedByOrgName?: string | null;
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

interface LedgerResponse {
  kpis: {
    verifiedDeliveries: number;
    estimatedMeals: number;
    activeVettedOrgs: number;
    safeguardingChecksPassed: number;
    totalVerifiedXaf: number;
    totalVerifiedUsd: number;
  };
  items: LedgerItem[];
}

type FilterTab =
  | "ALL"
  | "DOUALA"
  | "YAOUNDE"
  | "CHILDRENS_HOME"
  | "COMMUNITY_KITCHEN";

export default function PublicLedgerPage() {
  const { lang, t, actor } = useApp();
  const isFr = lang === "fr";

  const [activeTab, setActiveTab] = useState<FilterTab>("ALL");
  const [includeDemo, setIncludeDemo] = useState(true);
  const cacheKey = `ledger:${includeDemo ? "demo" : "pilot"}`;
  const [data, setData] = useState<LedgerResponse | null>(() =>
    getCached<LedgerResponse>("ledger:demo")
  );
  const [loading, setLoading] = useState(
    () => !getCached<LedgerResponse>("ledger:demo")
  );
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [integrityOpen, setIntegrityOpen] = useState(false);
  const [sandboxScenario, setSandboxScenario] =
    useState<SandboxScenario | null>(null);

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
        let res = await fetch(
          `/api/ledger?includeDemo=${includeDemo ? "true" : "false"}`,
          { cache: "no-store" }
        );
        if (!res.ok && res.status >= 500 && !cancelled) {
          await new Promise((r) => setTimeout(r, 1400));
          res = await fetch(
            `/api/ledger?includeDemo=${includeDemo ? "true" : "false"}`,
            { cache: "no-store" }
          );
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
  }, [includeDemo, cacheKey]);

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
    return items.filter((i) => i.organization.orgType === activeTab);
  }, [data, activeTab]);

  const tabs: Array<{ id: FilterTab; label: string }> = [
    { id: "ALL", label: t.ledger.tabAll },
    { id: "DOUALA", label: t.ledger.tabDouala },
    { id: "YAOUNDE", label: t.ledger.tabYaounde },
    { id: "CHILDRENS_HOME", label: t.ledger.tabChildrensHomes },
    { id: "COMMUNITY_KITCHEN", label: t.ledger.tabKitchens },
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
                  ? "Intimité pour l'enfant · Anonymat pour le donateur · Preuve publique pour chaque 1 $"
                  : "Privacy for the child · Anonymity for the donor · Public proof for every $1"}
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

              <p className="mx-auto max-w-xl text-sm leading-relaxed text-amber-100/80 sm:text-base">
                {isFr
                  ? "Pas une cagnotte : Maliga audite les reçus de marché, contrôle les prix locaux et scelle une preuve cryptographique de livraison pour des causes vérifiées."
                  : "Not a crowdfunding wallet—Maliga audits market receipts, checks local prices, and seals cryptographic proof of delivery for vetted causes."}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link
                  href="/donor"
                  className="pressable inline-flex items-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-extrabold text-forest-900 shadow-sm hover:bg-amber-50"
                >
                  <HeartHandshake className="h-4 w-4 text-tangerine" />
                  {isFr ? "Financer une cause vérifiée" : "Fund a Verified Cause"}
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/apply"
                  className="pressable inline-flex items-center gap-2 rounded-full bg-sunburst px-6 py-3.5 text-sm font-extrabold text-forest-900 shadow-sm hover:bg-amber-300"
                >
                  <Building2 className="h-4 w-4" />
                  {isFr ? "Inscrire mon organisation" : "Register Organization"}
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => openSandbox("SIMULATE_DOLLAR_PLATE")}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-amber-100 backdrop-blur-xs transition hover:bg-white/20 hover:text-white cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-sunburst" />
                  {isFr
                    ? "Essayer la démo gratuite (repas à 1 $)"
                    : "Try Free $1 Meal Demo (No Login)"}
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

            {/* Clean Audit & Admin Utility Strip */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIntegrityOpen(true)}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-xs font-semibold text-ink-900 shadow-xs transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4 text-status-verified" />
                {isFr
                  ? "Vérifier l'intégrité cryptographique & Sceau"
                  : "Verify Ledger Integrity & Seal (0 broken links)"}
              </button>
              <button
                type="button"
                onClick={() => openSandbox("DUPLICATE_RECEIPT")}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-xs font-semibold text-ink-900 shadow-xs transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer"
              >
                <Sparkles className="h-4 w-4 text-tangerine" />
                {isFr
                  ? "Tester le blocage de fraude & protection"
                  : "Test Fraud & Safeguarding Sandbox"}
              </button>
              {actor?.role === "ADMIN" && (
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-xs font-semibold text-ink-900 shadow-xs transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200"
                >
                  <ShieldAlert className="h-4 w-4 text-forest-900 dark:text-sunburst" />
                  Trust Ops Console →
                </Link>
              )}
            </div>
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
        </section>

        {/* Public Anonymous Attestation Code Verifier */}
        <section id="attestation-lookup">
          <AttestationLookup />
        </section>

        {/* Explore Verified Deliveries */}
        <section className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink-900 dark:text-white sm:text-3xl">
                {isFr ? "Livraisons vérifiées" : "Explore verified deliveries"}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setIntegrityOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink-900 shadow-xs transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-status-verified" />
                {isFr
                  ? "Vérifier l'intégrité & Sceau"
                  : "Verify Integrity & Seal"}
              </button>

              <label className="inline-flex items-center gap-2 text-xs text-ink-500 dark:text-zinc-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDemo}
                  onChange={(e) => setIncludeDemo(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-forest-900"
                />
                {isFr ? "Afficher les démos" : "Show sample demos"}
              </label>
            </div>
          </div>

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
            <div className="rounded-2xl border border-border bg-surface p-12 text-center text-sm text-ink-500 dark:border-dark-border dark:bg-dark-surface">
              {t.ledger.emptyState}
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
                        <TrustTierBadge
                          tier={item.organization.trustTier}
                          lang={lang}
                        />
                        {item.organization.vouchedByOrgName && (
                          <VouchedByBadge
                            voucherOrgName={item.organization.vouchedByOrgName}
                            lang={lang}
                            compact
                          />
                        )}
                      </div>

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
