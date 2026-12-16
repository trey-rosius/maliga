"use client";

import React from "react";
import { Award, ShieldCheck, Sparkles, Handshake } from "lucide-react";
import type { TrustTier } from "@/lib/web-of-trust";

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
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-sunburst/90 px-2.5 py-0.5 text-[11px] font-extrabold text-forest-900 shadow-2xs">
        <Award className="h-3 w-3 shrink-0" />
        {isFr ? "Parrain de Confiance" : "Trusted Voucher"}
      </span>
    );
  }
  if (tier === "VERIFIED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
        <ShieldCheck className="h-3 w-3 shrink-0 text-status-verified" />
        {isFr ? "Vérifié" : "Verified"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-sub px-2.5 py-0.5 text-[11px] font-semibold text-ink-600 dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-300">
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
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50/90 font-semibold text-indigo-900 dark:border-indigo-800/80 dark:bg-indigo-950/50 dark:text-indigo-200 ${
        compact ? "px-2.5 py-0.5 text-[10px]" : "px-3 py-1 text-[11px]"
      }`}
    >
      <Handshake className="h-3 w-3 shrink-0 text-status-safeguarding" />
      <span>
        {isFr
          ? `Parrainé par ${voucherOrgName} · Réputation engagée`
          : `Vouched by ${voucherOrgName} · Reputation Staked`}
      </span>
    </span>
  );
}
