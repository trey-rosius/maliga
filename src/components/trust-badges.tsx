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
