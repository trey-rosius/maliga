import React from "react";
import { LoadingBanner } from "@/components/loading-ui";

/**
 * Screen-matched loading state for `/admin` (Trust Ops Console).
 * Mirrors the header card with 4 Trust Ops tabs + 2-column inspection cards.
 */
export default function AdminLoading() {
  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        {/* Trust Ops Header & 4 Tabs */}
        <section className="rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface animate-pulse">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="h-3 w-28 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-8 w-64 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-4 w-96 max-w-full rounded bg-surface-sub dark:bg-dark-canvas" />
            </div>
            <div className="h-9 w-28 rounded-full bg-surface-sub dark:bg-dark-canvas" />
          </div>

          <div className="mt-6 flex flex-wrap gap-3 border-b border-border pb-3 dark:border-dark-border">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-6 w-36 rounded bg-surface-sub dark:bg-dark-canvas"
              />
            ))}
          </div>
        </section>

        <LoadingBanner label="Loading Trust Ops console…" />

        {/* Structured Review / Organization Queue Skeletons */}
        <div className="space-y-4 animate-pulse">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2">
                  <div className="h-6 w-56 rounded bg-surface-sub dark:bg-dark-canvas" />
                  <div className="h-4 w-72 rounded bg-surface-sub dark:bg-dark-canvas" />
                </div>
                <div className="h-6 w-20 rounded-full bg-surface-sub dark:bg-dark-canvas" />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="h-28 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-28 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
