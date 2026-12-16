import React from "react";

/**
 * Screen-matched loading state for `/login` (Centered Sign-In / Sign-Up Card).
 */
export default function LoginLoading() {
  return (
    <div className="flex flex-1 flex-col bg-canvas dark:bg-dark-canvas">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <div className="space-y-5 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface sm:p-8 animate-pulse">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-forest-900/20 dark:bg-dark-canvas" />
            <div className="space-y-1.5">
              <div className="h-5 w-36 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-3 w-20 rounded bg-surface-sub dark:bg-dark-canvas" />
            </div>
          </div>

          <div className="h-3.5 w-5/6 rounded bg-surface-sub dark:bg-dark-canvas" />

          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <div className="h-3.5 w-20 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-11 w-full rounded-xl bg-canvas border border-border dark:border-dark-border dark:bg-dark-canvas" />
            </div>
            <div className="space-y-1.5">
              <div className="h-3.5 w-24 rounded bg-surface-sub dark:bg-dark-canvas" />
              <div className="h-11 w-full rounded-xl bg-canvas border border-border dark:border-dark-border dark:bg-dark-canvas" />
            </div>
            <div className="h-11 w-full rounded-full bg-forest-900/20 dark:bg-dark-canvas" />
          </div>
        </div>
      </main>
    </div>
  );
}
