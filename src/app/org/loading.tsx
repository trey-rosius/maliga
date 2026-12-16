import React from "react";
import { LoadingBanner } from "@/components/loading-ui";

/**
 * Screen-matched loading state for `/org` (Mobile-First Organization Field Capture PWA).
 * Mirrors the dark espresso serrated receipt header + 3-stat strip + 3 portal tabs + capture card.
 */
export default function OrgLoading() {
  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-6 pb-28 sm:px-6">
        <LoadingBanner label="Loading organization workspace…" />

        {/* Signature Dark Espresso Tactile Receipt Header */}
        <section className="receipt-serrated rounded-t-2xl bg-receipt-bg p-5 text-white shadow-md animate-pulse">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <div className="h-3 w-36 rounded bg-white/15" />
              <div className="h-6 w-56 rounded-lg bg-white/20" />
            </div>
            <div className="h-6 w-20 rounded-full bg-white/15" />
          </div>

          <div className="my-4 border-t-2 border-dashed border-white/15" />

          <div className="grid grid-cols-3 gap-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="space-y-2 rounded-xl bg-receipt-sub p-3">
                <div className="h-2.5 w-16 rounded bg-white/15" />
                <div className="h-6 w-10 rounded bg-white/20" />
              </div>
            ))}
          </div>
        </section>

        {/* 3 Portal Underline Tabs */}
        <div className="flex items-center gap-4 border-b border-border pb-2.5 dark:border-dark-border animate-pulse">
          <div className="h-5 w-32 rounded bg-surface-sub dark:bg-dark-surface" />
          <div className="h-5 w-36 rounded bg-surface-sub dark:bg-dark-surface" />
          <div className="h-5 w-28 rounded bg-surface-sub dark:bg-dark-surface" />
        </div>

        {/* Field Capture / Need Form Skeleton */}
        <section className="space-y-4 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface animate-pulse">
          <div className="space-y-2">
            <div className="h-3.5 w-40 rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-11 w-full rounded-xl bg-canvas border border-border dark:border-dark-border dark:bg-dark-canvas" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="h-36 rounded-xl border border-dashed border-border bg-canvas dark:border-dark-border dark:bg-dark-canvas" />
            <div className="h-36 rounded-xl border border-dashed border-border bg-canvas dark:border-dark-border dark:bg-dark-canvas" />
          </div>
          <div className="h-11 w-full rounded-full bg-forest-900/20 dark:bg-dark-canvas" />
        </section>
      </main>
    </div>
  );
}
