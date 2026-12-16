"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";

/**
 * Instant top-of-viewport progress bar when navigating between routes.
 */
export function TopNavProgress() {
  const pathname = usePathname();
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setNavigating(false), 0);
    return () => window.clearTimeout(id);
  }, [pathname]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//")) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (href === pathname || href.split("?")[0] === pathname) return;
      setNavigating(true);
    }

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [pathname]);

  if (!navigating) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Loading page"
      className="fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-forest-900/15"
    >
      <div className="h-full w-2/3 animate-pulse rounded-r-full bg-gradient-to-r from-sunburst via-tangerine to-sunburst" />
    </div>
  );
}

/**
 * Shared top navbar shell used inside route-specific loading.tsx screens.
 */
export function LoadingHeaderShell() {
  return (
    <>
      <div className="fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-forest-900/15">
        <div className="h-full w-2/3 animate-pulse rounded-r-full bg-gradient-to-r from-sunburst via-tangerine to-sunburst" />
      </div>
      <div className="border-b border-border bg-surface/95 px-4 py-3 dark:border-dark-border dark:bg-dark-surface/95 sm:px-6">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-forest-900 text-sunburst">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <span className="text-base font-bold tracking-tight text-ink-900 dark:text-white">
              Maliga
            </span>
          </div>
          <div className="hidden h-9 w-72 animate-pulse rounded-full bg-surface-sub dark:bg-dark-canvas md:block" />
          <div className="flex items-center gap-2">
            <div className="h-8 w-16 animate-pulse rounded-full bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-8 w-8 animate-pulse rounded-full bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-8 w-20 animate-pulse rounded-full bg-surface-sub dark:bg-dark-canvas" />
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Calm, warm inline loading indicator shown above screen-specific skeletons.
 */
export function LoadingBanner({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink-500 shadow-xs dark:border-dark-border dark:bg-dark-surface dark:text-zinc-300"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin text-tangerine" />
      <span>{label}</span>
    </div>
  );
}

/**
 * Proof card skeleton matching Home `/` 3-column photo cards.
 */
export function LedgerCardSkeletonGrid({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="overflow-hidden rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface"
        >
          <div className="relative h-48 animate-pulse bg-surface-sub dark:bg-dark-canvas">
            <div className="absolute left-3 top-3 h-5 w-16 rounded-full bg-surface/80 dark:bg-dark-surface" />
            <div className="absolute right-3 top-3 h-6 w-20 rounded-full bg-surface/90 dark:bg-dark-surface" />
          </div>
          <div className="space-y-3 p-5 animate-pulse">
            <div className="h-3.5 w-32 rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-5 w-4/5 rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="flex items-center justify-between pt-1">
              <div className="h-4 w-24 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-3.5 w-16 rounded bg-surface-sub dark:bg-dark-canvas" />
            </div>
            <div className="flex items-center justify-between border-t border-border/70 pt-3.5 dark:border-dark-border">
              <div className="h-3 w-20 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-3.5 w-20 rounded bg-surface-sub dark:bg-dark-canvas" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Organization directory card skeleton matching `/donor`.
 */
export function DonorOrgSkeletonGrid({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex flex-col rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface"
        >
          <div className="space-y-3 animate-pulse">
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-28 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-5 w-16 rounded-full bg-surface-sub dark:bg-dark-canvas" />
            </div>
            <div className="h-6 w-3/4 rounded-lg bg-surface-sub dark:bg-dark-canvas" />
            <div className="h-3.5 w-1/2 rounded bg-surface-sub dark:bg-dark-canvas" />
            <div className="mt-2 rounded-xl bg-surface-sub p-4 dark:bg-dark-canvas">
              <div className="flex justify-between">
                <div className="h-5 w-28 rounded bg-surface dark:bg-dark-surface" />
                <div className="h-4 w-16 rounded bg-surface dark:bg-dark-surface" />
              </div>
              <div className="mt-2 h-3.5 w-3/4 rounded bg-surface dark:bg-dark-surface" />
            </div>
          </div>
          <div className="mt-5 flex gap-2 animate-pulse">
            <div className="h-10 flex-1 rounded-full bg-forest-900/20 dark:bg-dark-canvas" />
            <div className="h-10 flex-1 rounded-full bg-surface-sub dark:bg-dark-canvas" />
          </div>
        </div>
      ))}
    </div>
  );
}
