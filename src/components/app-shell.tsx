"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  Sun,
  Moon,
  LogOut,
  LogIn,
  HeartHandshake,
  ShieldAlert,
  Home,
  Building2,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  UserCircle2,
  ReceiptText,
  Code2,
} from "lucide-react";
import { useApp } from "@/components/providers";
import { TopNavProgress } from "@/components/loading-ui";

export function StatusPill({
  status,
  label,
}: {
  status:
    | "VERIFIED"
    | "NEEDS_REVIEW"
    | "FLAGGED"
    | "UNVERIFIED_OVERDUE"
    | "PENDING"
    | "SAFEGUARDING"
    | "CLEAN"
    | "REDACTED_FACES"
    | "QUARANTINED_MINORS";
  label?: string;
}) {
  const { t } = useApp();

  const styles: Record<string, string> = {
    VERIFIED:
      "bg-emerald-50 text-status-verified border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800/60",
    CLEAN:
      "bg-emerald-50 text-status-verified border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800/60",
    NEEDS_REVIEW:
      "bg-amber-50 text-status-review border-amber-200 dark:bg-amber-950/60 dark:text-amber-400 dark:border-amber-800/60",
    PENDING:
      "bg-surface-sub text-ink-500 border-border dark:bg-dark-surface dark:text-zinc-400 dark:border-dark-border",
    FLAGGED:
      "bg-rose-50 text-status-flagged border-rose-200 dark:bg-rose-950/60 dark:text-rose-400 dark:border-rose-800/60",
    UNVERIFIED_OVERDUE:
      "bg-rose-50 text-status-flagged border-rose-200 dark:bg-rose-950/60 dark:text-rose-400 dark:border-rose-800/60",
    SAFEGUARDING:
      "bg-indigo-50 text-status-safeguarding border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60",
    REDACTED_FACES:
      "bg-indigo-50 text-status-safeguarding border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60",
    QUARANTINED_MINORS:
      "bg-indigo-50 text-status-safeguarding border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60",
  };

  const text =
    label ??
    (status in t.badges
      ? t.badges[status as keyof typeof t.badges]
      : status);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-tight ${styles[status] ?? styles.PENDING}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {text}
    </span>
  );
}

export function AppHeader() {
  return (
    <Suspense fallback={null}>
      <AppHeaderInner />
    </Suspense>
  );
}

function AppHeaderInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentTab = searchParams.get("tab");
  const { lang, setLang, theme, toggleTheme, actor, authLoading, signOut, t } =
    useApp();

  const isFr = lang === "fr";
  const isOrgStaff = actor?.role === "ORG_STAFF";
  const orgStatus = actor?.organizationVettingStatus ?? null;
  const isOrgUnverified = isOrgStaff && orgStatus !== "VERIFIED";
  const isOrgProfileActive =
    pathname.startsWith("/org") &&
    (currentTab === "profile" ||
      (!currentTab && isOrgStaff && orgStatus === "PENDING"));
  const isDonorDonationsActive =
    pathname.startsWith("/donor") && currentTab === "donations";

  const navItems = isOrgStaff
    ? [
        {
          href: orgStatus === "PENDING" ? "/org?tab=need" : "/org?tab=capture",
          label: isFr ? "Mon Organisation" : "My Organization",
          shortLabel: isFr ? "Mon Foyer" : "My Home",
          icon: Building2,
          show: true,
        },
        {
          href: "/org?tab=profile",
          label: isFr ? "Profil & Statut" : "Profile & Status",
          shortLabel: isFr ? "Profil" : "Profile",
          icon: UserCircle2,
          show: true,
        },
        {
          href: "/",
          label: t.nav.home,
          shortLabel: t.nav.home,
          icon: Home,
          show: true,
        },
      ]
    : [
        {
          href: "/",
          label: t.nav.home,
          shortLabel: t.nav.home,
          icon: Home,
          show: true,
        },
        {
          href: "/org",
          label: isFr ? "Organisation" : "Organization",
          shortLabel: isFr ? "Foyer" : "Org",
          icon: Building2,
          show: actor?.role === "ADMIN",
        },
        {
          href: "/donor",
          label: t.nav.donor,
          shortLabel: isFr ? "Donner" : "Donors",
          icon: HeartHandshake,
          show:
            (!actor && !authLoading) ||
            actor?.role === "DONOR" ||
            actor?.role === "ADMIN",
        },
        {
          href: "/donor?tab=donations",
          label: isFr ? "Mes dons" : "My Donations",
          shortLabel: isFr ? "Mes dons" : "My Gifts",
          icon: ReceiptText,
          show: actor?.role === "DONOR" || actor?.role === "ADMIN",
        },
        {
          href: "/apply",
          label: t.nav.apply,
          shortLabel: t.nav.apply,
          icon: Building2,
          show: !actor && !authLoading,
        },
        {
          href: "/developers",
          label: "API",
          shortLabel: "API",
          icon: Code2,
          show: actor?.role === "ADMIN",
        },
        {
          href: "/admin",
          label: t.nav.admin,
          shortLabel: "Trust Ops",
          icon: ShieldAlert,
          show: actor?.role === "ADMIN",
        },
      ];
  const visibleNavItems = navItems.filter((item) => item.show);

  return (
    <>
      <TopNavProgress />
      <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur dark:border-dark-border dark:bg-dark-surface/95 print:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link
            href={isOrgStaff ? "/org" : "/"}
            className="flex items-center gap-2.5 group"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-forest-900 text-white shadow-xs transition-transform group-hover:scale-105">
              <ShieldCheck className="h-4.5 w-4.5 text-sunburst" />
            </div>
            <span className="text-base font-bold tracking-tight text-ink-900 dark:text-white">
              Maliga
            </span>
          </Link>

          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-1 rounded-full border border-border bg-surface-sub p-1 dark:border-dark-border dark:bg-dark-canvas"
          >
            {visibleNavItems
              .filter(
                (item) => !(isOrgStaff && item.href.includes("tab=profile"))
              )
              .map((item) => {
                const baseHref = item.href.split("?")[0];
                const isProfileLink = item.href.includes("tab=profile");
                const isDonationsLink = item.href.includes("tab=donations");
                const active = isProfileLink
                  ? isOrgProfileActive
                  : isDonationsLink
                    ? isDonorDonationsActive
                    : baseHref === "/donor"
                      ? pathname.startsWith("/donor") &&
                        !isDonorDonationsActive
                      : baseHref === "/org" && isOrgStaff
                        ? pathname.startsWith("/org")
                        : baseHref === "/"
                          ? pathname === "/"
                          : pathname.startsWith(baseHref);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "bg-forest-900 text-white shadow-xs"
                        : "text-ink-500 hover:text-ink-900 dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </Link>
                );
              })}
          </nav>

          <div className="flex items-center gap-2">
            {/* Bilingual EN / FR Switcher */}
            <div
              role="group"
              aria-label="Language Switcher"
              className="flex items-center rounded-full border border-border bg-surface-sub p-0.5 text-xs font-semibold dark:border-dark-border dark:bg-dark-canvas"
            >
              <button
                type="button"
                onClick={() => setLang("en")}
                className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                  lang === "en"
                    ? "bg-forest-900 text-white"
                    : "text-ink-500 hover:text-ink-900 dark:text-zinc-400"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang("fr")}
                className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                  lang === "fr"
                    ? "bg-forest-900 text-white"
                    : "text-ink-500 hover:text-ink-900 dark:text-zinc-400"
                }`}
              >
                FR
              </button>
            </div>

            {/* Light / Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === "light"
                  ? "Switch to dark mode"
                  : "Switch to light mode"
              }
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface text-ink-500 hover:text-ink-900 dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-300 cursor-pointer"
            >
              {theme === "light" ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>

            {/* Auth Action */}
            {authLoading && !actor ? (
              <div className="h-8 w-20 animate-pulse rounded-full bg-surface-sub dark:bg-dark-canvas" />
            ) : actor ? (
              <div className="flex items-center gap-2">
                {isOrgStaff ? (
                  <Link
                    href="/org?tab=profile"
                    title={
                      isFr
                        ? "Voir mon profil et statut"
                        : "View Profile & Status"
                    }
                    className={`hidden sm:inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition hover:opacity-90 ${
                      isOrgProfileActive
                        ? "ring-2 ring-forest-900/40 dark:ring-sunburst/70 "
                        : ""
                    }${
                      orgStatus === "VERIFIED"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : orgStatus === "SUSPENDED"
                          ? "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                          : "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                    }`}
                  >
                    {orgStatus === "VERIFIED" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-status-verified" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-tangerine" />
                    )}
                    <span className="max-w-[140px] truncate">
                      {actor.organizationName ?? actor.name ?? actor.email}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        orgStatus === "VERIFIED"
                          ? "bg-status-verified text-white"
                          : orgStatus === "SUSPENDED"
                            ? "bg-rose-600 text-white"
                            : "bg-tangerine text-white"
                      }`}
                    >
                      {orgStatus === "VERIFIED"
                        ? isFr
                          ? "Vérifié"
                          : "Verified"
                        : orgStatus === "SUSPENDED"
                          ? isFr
                            ? "Suspendu"
                            : "Suspended"
                          : isFr
                            ? "En attente"
                            : "Reviewing"}
                    </span>
                  </Link>
                ) : (
                  <div className="hidden lg:flex flex-col text-right">
                    <span className="text-xs font-semibold text-ink-900 dark:text-white leading-none">
                      {actor.name ?? actor.email}
                    </span>
                    <span className="text-[10px] font-semibold text-forest-800 dark:text-emerald-400">
                      {actor.role === "ADMIN"
                        ? "Admin"
                        : isFr
                          ? "Donateur"
                          : "Supporter"}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t.nav.signOut}</span>
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-950 transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" />
                {t.nav.signIn}
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Clear Verification Banner for Unverified Organizations */}
      {isOrgUnverified && (
        <div
          role="status"
          className={`border-b px-4 py-3 print:hidden ${
            orgStatus === "SUSPENDED"
              ? "border-rose-700 bg-rose-700 text-white"
              : "border-amber-400/60 bg-gradient-to-r from-[#592607] via-[#7A3408] to-[#592607] text-white"
          }`}
        >
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2.5 sm:flex-row sm:items-center sm:px-2">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sunburst text-forest-900 shadow-xs">
                <AlertTriangle className="h-4.5 w-4.5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-sunburst px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-forest-900">
                    {orgStatus === "SUSPENDED"
                      ? isFr
                        ? "COMPTE EN PAUSE"
                        : "ACCOUNT PAUSED"
                      : isFr
                        ? "EN COURS DE VÉRIFICATION"
                        : "BEING REVIEWED"}
                  </span>
                  <p className="text-sm font-bold leading-snug text-white">
                    {actor.organizationName
                      ? `${actor.organizationName} — `
                      : ""}
                    {orgStatus === "SUSPENDED"
                      ? isFr
                        ? "Votre organisation est actuellement en pause."
                        : "Your organization is currently paused."
                      : isFr
                        ? "Notre équipe vérifie votre profil avant publication"
                        : "Our team is checking your details before your page goes live"}
                  </p>
                </div>
                <p className="mt-0.5 text-xs text-amber-100/90">
                  {orgStatus === "SUSPENDED"
                    ? isFr
                      ? "Contactez notre équipe pour réactiver votre page publique."
                      : "Reach out to our team to restore your public page."
                    : isFr
                      ? "Votre page reste cachée aux donateurs jusqu'à validation. Vous pouvez déjà compléter vos infos et vos besoins."
                      : "Your page stays hidden from donors until approved. You can still update your details and list what you need while waiting."}
                </p>
              </div>
            </div>
            <Link
              href="/org?tab=profile"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-forest-900 shadow-xs transition hover:bg-sunburst"
            >
              {isFr ? "Voir mon profil & statut" : "View Profile & Status"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* Sleek Floating Mobile Bottom Navigation Dock */}
      {visibleNavItems.length > 0 && (
        <nav
          aria-label="Mobile Navigation"
          className="fixed inset-x-0 bottom-3 z-40 mx-auto flex w-[min(94vw,26rem)] items-center justify-around rounded-full border border-white/10 bg-receipt-bg/95 p-1.5 text-white shadow-2xl backdrop-blur-md md:hidden print:hidden"
        >
          {visibleNavItems.map((item) => {
            const baseHref = item.href.split("?")[0];
            const isProfileLink = item.href.includes("tab=profile");
            const isDonationsLink = item.href.includes("tab=donations");
            const active = isProfileLink
              ? isOrgProfileActive
              : isDonationsLink
                ? isDonorDonationsActive
                : baseHref === "/donor"
                  ? pathname.startsWith("/donor") && !isDonorDonationsActive
                  : baseHref === "/org" && isOrgStaff
                    ? pathname.startsWith("/org") && !isOrgProfileActive
                    : baseHref === "/"
                      ? pathname === "/"
                      : pathname.startsWith(baseHref);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1.5 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? "bg-sunburst text-forest-900 shadow-xs"
                    : "text-amber-100/75 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.shortLabel}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
}
