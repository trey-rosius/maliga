import React from "react";
import { LoadingBanner } from "@/components/loading-ui";

/**
 * Screen-matched loading state for `/verify/[certificateHash]` (Shareable Proof Receipt).
 * Mirrors the dark espresso serrated receipt with QR code + 3 stat tiles + 2-column photo/checks + itemized table.
 */
export default function VerifyCertificateLoading() {
  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="h-4 w-32 animate-pulse rounded bg-surface-sub dark:bg-dark-surface" />
          <LoadingBanner label="Loading verified delivery proof…" />
        </div>

        {/* Signature Dark Espresso Tactile Receipt Hero */}
        <section className="receipt-serrated rounded-t-2xl bg-receipt-bg p-6 text-white shadow-lg sm:p-8 animate-pulse">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex-1 space-y-3">
              <div className="h-5 w-40 rounded-full bg-white/15" />
              <div className="h-9 w-4/5 rounded-xl bg-white/20" />
              <div className="h-4 w-56 rounded bg-white/15" />
              <div className="flex gap-2 pt-1">
                <div className="h-6 w-20 rounded-full bg-white/15" />
                <div className="h-6 w-28 rounded-full bg-white/15" />
              </div>
            </div>
            {/* Square QR Placeholder */}
            <div className="h-32 w-32 shrink-0 rounded-xl bg-white/90" />
          </div>

          <div className="my-6 border-t-2 border-dashed border-white/15" />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="space-y-2 rounded-xl bg-receipt-sub p-4">
                <div className="h-3 w-24 rounded bg-white/15" />
                <div className="h-7 w-28 rounded bg-white/20" />
                <div className="h-3 w-20 rounded bg-white/10" />
              </div>
            ))}
          </div>
        </section>

        {/* 2-Column Sanitized Photo + Checks Skeleton */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-2 animate-pulse">
          <div className="space-y-3 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
            <div className="h-4 w-36 rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-52 rounded-xl bg-surface-sub dark:bg-dark-canvas" />
          </div>
          <div className="space-y-4 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
            <div className="h-4 w-32 rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="space-y-2">
              <div className="h-3.5 w-full rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-3.5 w-5/6 rounded bg-surface-sub dark:bg-dark-canvas" />
            </div>
            <div className="space-y-2.5 pt-2">
              {[1, 2, 3, 4].map((r) => (
                <div
                  key={r}
                  className="h-4 w-4/5 rounded bg-surface-sub dark:bg-dark-canvas"
                />
              ))}
            </div>
          </div>
        </section>

        {/* Itemized Receipt Table Skeleton */}
        <section className="overflow-hidden rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface animate-pulse">
          <div className="flex items-center justify-between border-b border-border px-5 py-4 dark:border-dark-border">
            <div className="space-y-1.5">
              <div className="h-4 w-40 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-3 w-28 rounded bg-surface-sub dark:bg-dark-canvas" />
            </div>
            <div className="h-6 w-24 rounded-full bg-surface-sub dark:bg-dark-canvas" />
          </div>
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-5 w-full rounded bg-surface-sub dark:bg-dark-canvas"
              />
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
