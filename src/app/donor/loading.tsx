import React from "react";
import { DonorOrgSkeletonGrid, LoadingBanner } from "@/components/loading-ui";

/**
 * Screen-matched loading state for `/donor` (Donor & CSR Portal).
 */
export default function DonorLoading() {
  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-10 px-4 py-10 sm:px-6">
        {/* Editorial Header */}
        <div className="space-y-3 animate-pulse">
          <div className="h-10 w-80 max-w-full rounded-xl bg-surface-sub dark:bg-dark-surface" />
          <div className="h-4 w-[28rem] max-w-full rounded bg-surface-sub dark:bg-dark-surface" />
        </div>

        {/* Filter Tabs + Search Input */}
        <div className="space-y-6">
          <div className="flex flex-col gap-3 border-b border-border pb-3 dark:border-dark-border sm:flex-row sm:items-center sm:justify-between animate-pulse">
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-7 w-20 rounded-full bg-surface-sub dark:bg-dark-surface"
                />
              ))}
            </div>
            <div className="h-8 w-full rounded-full bg-surface border border-border dark:border-dark-border dark:bg-dark-surface sm:w-60" />
          </div>

          <LoadingBanner label="Loading vetted homes…" />
          <DonorOrgSkeletonGrid count={3} />
        </div>

        {/* My Donations Table Skeleton */}
        <div className="space-y-4">
          <div className="flex items-center justify-between animate-pulse">
            <div className="h-6 w-44 rounded bg-surface-sub dark:bg-dark-surface" />
            <div className="h-4 w-32 rounded bg-surface-sub dark:bg-dark-surface" />
          </div>
          <div className="overflow-hidden rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface animate-pulse">
            <div className="h-10 bg-surface-sub dark:bg-dark-canvas" />
            <div className="space-y-3 p-5">
              <div className="h-6 w-full rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-6 w-5/6 rounded bg-surface-sub dark:bg-dark-canvas" />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
