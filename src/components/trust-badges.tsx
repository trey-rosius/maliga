"use client";

import React from "react";
import {
  Award,
  ShieldCheck,
  Sparkles,
  Handshake,
  CalendarCheck2,
  Hammer,
  UtensilsCrossed,
  Layers,
} from "lucide-react";
import type { TrustTier } from "@/lib/web-of-trust";
import type { LadderTier, PolicyPack } from "@/lib/policy-packs";

export function PolicyPackBadge({
  policyPack,
  lang = "en",
}: {
  policyPack: PolicyPack | string | null | undefined;
  lang?: "en" | "fr";
}) {
  const isFr = lang === "fr";
  if (policyPack === "EVENT_SPONSORSHIP") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-amber-950 ring-1 ring-inset ring-amber-600/25 dark:bg-amber-950/50 dark:text-sunburst dark:ring-sunburst/30">
        <CalendarCheck2 className="h-3 w-3 shrink-0 text-tangerine dark:text-sunburst" />
        {isFr ? "Événements & Sponsors" : "Event Sponsorship"}
      </span>
    );
  }
  if (policyPack === "COMMUNITY_MILESTONE") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-orange-950 ring-1 ring-inset ring-orange-600/20 dark:bg-orange-950/50 dark:text-orange-200 dark:ring-orange-500/25">
        <Hammer className="h-3 w-3 shrink-0 text-tangerine" />
        {isFr ? "Projet Communautaire" : "Community Milestone"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-surface-sub px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-ink-900 ring-1 ring-inset ring-forest-900/12 dark:bg-dark-canvas dark:text-zinc-200 dark:ring-white/10">
      <UtensilsCrossed className="h-3 w-3 shrink-0 text-status-verified" />
      {isFr ? "Protection & Vivres" : "Child Safety & Food"}
    </span>
  );
}

export function LadderTierBadge({
  tier,
  lang = "en",
}: {
  tier: LadderTier | string | null | undefined;
  lang?: "en" | "fr";
}) {
  const isFr = lang === "fr";
  if (tier === "TIER_3_ESTABLISHED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50/90 px-2 py-0.5 text-[10px] font-semibold text-amber-950 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/40 dark:text-sunburst dark:ring-sunburst/25">
        <Layers className="h-2.5 w-2.5 shrink-0" />
        {isFr ? "Niveau 3 · Établi" : "Tier 3 · Established"}
      </span>
    );
  }
  if (tier === "TIER_2_VERIFIED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-500/25">
        <Layers className="h-2.5 w-2.5 shrink-0" />
        {isFr ? "Niveau 2 · Vérifié" : "Tier 2 · Verified"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-surface-sub px-2 py-0.5 text-[10px] font-medium text-ink-500 ring-1 ring-inset ring-forest-900/10 dark:bg-dark-canvas dark:text-zinc-400 dark:ring-white/10">
      <Layers className="h-2.5 w-2.5 shrink-0" />
      {isFr ? "Niveau 1 · Départ" : "Tier 1 · Starter"}
    </span>
  );
}

export function TrustTierBadge({
  tier,
  lang = "en",
}: {
  tier: TrustTier | string | null | undefined;
  lang?: "en" | "fr";
}) {
  const isFr = lang === "fr";
  if (tier === "TRUSTED_VOUCHER") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-amber-950 ring-1 ring-inset ring-amber-600/25 dark:bg-amber-950/50 dark:text-sunburst dark:ring-sunburst/30">
        <Award className="h-3 w-3 shrink-0 text-amber-700 dark:text-sunburst" />
        {isFr ? "Parrain de Confiance" : "Trusted Voucher"}
      </span>
    );
  }
  if (tier === "VERIFIED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50/90 px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-emerald-900 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-500/25">
        <ShieldCheck className="h-3 w-3 shrink-0 text-status-verified" />
        {isFr ? "Vérifié" : "Verified"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-surface-sub px-2.5 py-0.5 text-[11px] font-medium tracking-tight text-ink-500 ring-1 ring-inset ring-forest-900/10 dark:bg-dark-canvas dark:text-zinc-300 dark:ring-white/10">
      <Sparkles className="h-3 w-3 shrink-0 text-tangerine" />
      {isFr ? "Pilote" : "Pilot"}
    </span>
  );
}

export function VouchedByBadge({
  voucherOrgName,
  lang = "en",
  compact = false,
}: {
  voucherOrgName: string | null | undefined;
  lang?: "en" | "fr";
  compact?: boolean;
}) {
  if (!voucherOrgName) return null;
  const isFr = lang === "fr";
  const tooltip = isFr
    ? `Parrainé par ${voucherOrgName} · Réputation engagée (rétrogradation automatique en cas de fraude confirmée)`
    : `Vouched by ${voucherOrgName} · Reputation Staked (voucher is downgraded if fraud is confirmed)`;

  if (compact) {
    return (
      <p
        title={tooltip}
        className="flex min-w-0 items-center gap-1.5 text-[11px] leading-snug text-ink-500 dark:text-zinc-400"
      >
        <Handshake className="h-3.5 w-3.5 shrink-0 text-status-safeguarding" />
        <span className="truncate">
          {isFr ? "Parrainé par " : "Vouched by "}
          <span className="font-semibold text-ink-900 dark:text-zinc-200">
            {voucherOrgName}
          </span>
        </span>
        <span className="shrink-0 text-[10px] font-medium text-status-safeguarding dark:text-indigo-300">
          · {isFr ? "Réputation engagée" : "Reputation Staked"}
        </span>
      </p>
    );
  }

  return (
    <span
      title={tooltip}
      className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50/75 px-3 py-1 text-[11px] font-medium text-indigo-950 ring-1 ring-inset ring-indigo-600/20 dark:bg-indigo-950/45 dark:text-indigo-200 dark:ring-indigo-400/25"
    >
      <Handshake className="h-3.5 w-3.5 shrink-0 text-status-safeguarding" />
      <span>
        {isFr ? "Parrainé par " : "Vouched by "}
        <strong className="font-semibold">{voucherOrgName}</strong>
        <span className="text-indigo-700/80 dark:text-indigo-300/80">
          {" "}
          · {isFr ? "Réputation engagée" : "Reputation Staked"}
        </span>
      </span>
    </span>
  );
}
