import React from "react";
import { LoadingBanner } from "@/components/loading-ui";

/**
 * Screen-matched loading state for `/apply` (Organization Registration Form).
 * Mirrors the exact 3-step intro card + multi-section form layout.
 */
export default function ApplyLoading() {
  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        <LoadingBanner label="Preparing organization application…" />

        {/* Intro Card + 3-Step Onboarding Strip */}
        <section className="space-y-5 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface sm:p-8 animate-pulse">
          <div className="h-6 w-72 max-w-full rounded-full bg-surface-sub dark:bg-dark-canvas" />
          <div className="h-9 w-4/5 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
          <div className="space-y-2">
            <div className="h-4 w-full rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-4 w-3/4 rounded bg-surface-sub dark:bg-dark-canvas" />
          </div>

          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
            {[1, 2, 3].map((step) => (
              <div
                key={step}
                className="space-y-2 rounded-xl border border-border bg-canvas p-4 dark:border-dark-border dark:bg-dark-canvas"
              >
                <div className="h-3 w-14 rounded bg-surface-sub dark:bg-dark-surface" />
                <div className="h-4 w-28 rounded bg-surface-sub dark:bg-dark-surface" />
                <div className="h-3 w-full rounded bg-surface-sub dark:bg-dark-surface" />
                <div className="h-3 w-4/5 rounded bg-surface-sub dark:bg-dark-surface" />
              </div>
            ))}
          </div>
        </section>

        {/* Form Section 1: Public Directory Profile */}
        <section className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface animate-pulse">
          <div className="h-5 w-72 rounded bg-surface-sub dark:bg-dark-canvas" />
          <div className="space-y-2">
            <div className="h-3.5 w-44 rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-11 w-full rounded-xl bg-canvas border border-border dark:border-dark-border dark:bg-dark-canvas" />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[1, 2].map((f) => (
              <div key={f} className="space-y-2">
                <div className="h-3.5 w-36 rounded bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-11 w-full rounded-xl bg-canvas border border-border dark:border-dark-border dark:bg-dark-canvas" />
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <div className="h-3.5 w-60 rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-11 w-full rounded-xl bg-canvas border border-border dark:border-dark-border dark:bg-dark-canvas" />
          </div>
        </section>

        {/* Form Section 2: Private Contact & Login */}
        <section className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface animate-pulse">
          <div className="h-5 w-64 rounded bg-surface-sub dark:bg-dark-canvas" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[1, 2, 3, 4].map((f) => (
              <div key={f} className="space-y-2">
                <div className="h-3.5 w-32 rounded bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-11 w-full rounded-xl bg-canvas border border-border dark:border-dark-border dark:bg-dark-canvas" />
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
