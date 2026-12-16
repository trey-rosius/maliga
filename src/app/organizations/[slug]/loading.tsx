import React from "react";
import { LoadingBanner } from "@/components/loading-ui";

/**
 * Screen-matched loading state for `/organizations/[slug]` (Organization Profile Page).
 */
export default function OrganizationProfileLoading() {
  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between">
          <div className="h-4 w-44 animate-pulse rounded bg-surface-sub dark:bg-dark-surface" />
          <LoadingBanner label="Loading organization details…" />
        </div>

        {/* Organization Hero Card + Bottom Trust Bar */}
        <section className="overflow-hidden rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface animate-pulse">
          <div className="flex flex-col justify-between gap-5 p-6 lg:flex-row lg:items-start">
            <div className="space-y-3">
              <div className="flex gap-2">
                <div className="h-5 w-28 rounded-full bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-5 w-28 rounded-full bg-surface-sub dark:bg-dark-canvas" />
              </div>
              <div className="h-9 w-80 max-w-full rounded-xl bg-surface-sub dark:bg-dark-canvas" />
              <div className="flex gap-4">
                <div className="h-4 w-28 rounded bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-4 w-40 rounded bg-surface-sub dark:bg-dark-canvas" />
              </div>
            </div>
            <div className="h-10 w-44 rounded-full bg-forest-900/20 dark:bg-dark-canvas" />
          </div>
          <div className="flex gap-6 border-t border-border bg-surface-sub px-6 py-3.5 dark:border-dark-border dark:bg-dark-canvas">
            <div className="h-4 w-24 rounded bg-surface dark:bg-dark-surface" />
            <div className="h-4 w-44 rounded bg-surface dark:bg-dark-surface" />
            <div className="h-4 w-32 rounded bg-surface dark:bg-dark-surface" />
          </div>
        </section>

        {/* 4-Card Org Impact KPI Strip */}
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="space-y-2 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface"
            >
              <div className="h-3.5 w-24 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-7 w-28 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-3 w-20 rounded bg-surface-sub dark:bg-dark-canvas" />
            </div>
          ))}
        </section>

        {/* Direct Receiving Details Card */}
        <section className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface animate-pulse">
          <div className="h-5 w-52 rounded bg-surface-sub dark:bg-dark-canvas" />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="h-20 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-20 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
          </div>
        </section>

        {/* Requirements Grid */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 animate-pulse">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-52 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface"
            />
          ))}
        </section>
      </main>
    </div>
  );
}
