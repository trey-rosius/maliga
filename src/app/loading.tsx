import React from "react";
import { LedgerCardSkeletonGrid } from "@/components/loading-ui";

/**
 * Screen-matched loading state for Home `/` (Public Verification Ledger).
 */
export default function HomeLoading() {
  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      {/* Warm Espresso Hero Skeleton */}
      <section className="topo-espresso">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="mx-auto flex max-w-3xl flex-col items-center space-y-5 animate-pulse">
            <div className="h-6 w-64 rounded-full bg-white/15" />
            <div className="h-12 w-4/5 rounded-2xl bg-white/15 sm:h-14" />
            <div className="h-12 w-2/3 rounded-2xl bg-white/10 sm:h-14" />
            <div className="h-4 w-96 max-w-full rounded bg-white/10" />
            <div className="flex gap-3 pt-2">
              <div className="h-11 w-44 rounded-full bg-white/25" />
              <div className="h-11 w-40 rounded-full bg-white/10" />
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-12 px-4 py-12 sm:px-6">
        {/* 4 Portal Pill Links */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3.5 rounded-full border border-border bg-surface px-4 py-3 dark:border-dark-border dark:bg-dark-surface"
            >
              <div className="h-10 w-10 shrink-0 rounded-full bg-surface-sub dark:bg-dark-canvas" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 w-24 rounded bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-3 w-28 rounded bg-surface-sub dark:bg-dark-canvas" />
              </div>
            </div>
          ))}
        </div>

        {/* Numbers Say Impact Strip */}
        <div className="grid grid-cols-1 items-center gap-8 rounded-3xl border border-border bg-surface p-7 dark:border-dark-border dark:bg-dark-surface lg:grid-cols-12 sm:p-9 animate-pulse">
          <div className="space-y-2 lg:col-span-4">
            <div className="h-7 w-40 rounded-lg bg-sunburst/60" />
            <div className="h-4 w-56 rounded bg-surface-sub dark:bg-dark-canvas" />
          </div>
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:col-span-8">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-2">
                <div className="h-8 w-20 rounded-lg bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-3 w-24 rounded bg-surface-sub dark:bg-dark-canvas" />
              </div>
            ))}
          </div>
        </div>

        {/* Explore Verified Deliveries */}
        <div className="space-y-5">
          <div className="h-8 w-64 animate-pulse rounded-xl bg-surface-sub dark:bg-dark-surface" />
          <div className="flex gap-2 border-b border-border pb-3 dark:border-dark-border animate-pulse">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-7 w-20 rounded-full bg-surface-sub dark:bg-dark-surface"
              />
            ))}
          </div>
          <LedgerCardSkeletonGrid count={3} />
        </div>
      </main>
    </div>
  );
}
