"use client";

import React, { useEffect, useId, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  CheckCircle2,
  EyeOff,
  HeartHandshake,
  ShieldCheck,
  X,
} from "lucide-react";
import { useApp } from "@/components/providers";

const WELCOME_STORAGE_KEY = "maliga_welcome_seen_v1";

export function WelcomeAlertDialog() {
  const pathname = usePathname();
  const { lang, setLang } = useApp();
  const isFr = lang === "fr";
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    // Skip interrupting direct receipt links, sign-in, admin, or developer pages
    if (
      pathname.startsWith("/verify/") ||
      pathname.startsWith("/login") ||
      pathname.startsWith("/admin") ||
      pathname.startsWith("/developers")
    ) {
      return;
    }

    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;

    try {
      if (window.localStorage.getItem(WELCOME_STORAGE_KEY) === "1") {
        return;
      }
    } catch {
      return;
    }

    // Brief gentle delay so the page paints cleanly first
    const timer = window.setTimeout(() => {
      if (dialogRef.current && !dialogRef.current.open) {
        dialogRef.current.showModal();
      }
    }, 280);

    return () => window.clearTimeout(timer);
  }, [pathname]);

  function dismiss() {
    try {
      window.localStorage.setItem(WELCOME_STORAGE_KEY, "1");
    } catch {
      // Ignore storage quota / private-mode restrictions
    }
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
  }

  function handleBackdropClick(e: React.MouseEvent<HTMLDialogElement>) {
    if (e.target === dialogRef.current) {
      dismiss();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClose={dismiss}
      onClick={handleBackdropClick}
      className="m-auto w-[min(92vw,28rem)] overflow-hidden rounded-3xl bg-surface p-0 text-ink-900 shadow-2xl ring-1 ring-forest-900/15 dark:bg-dark-surface dark:text-zinc-100 dark:ring-white/10"
    >
      {/* Compact Warm Espresso Header with Bilingual Toggle */}
      <div className="topo-espresso flex items-center justify-between gap-3 px-5 py-4 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10">
            <ShieldCheck className="h-4.5 w-4.5 text-sunburst" />
          </div>
          <div className="leading-tight">
            <p className="text-xs font-extrabold tracking-tight text-white">
              Maliga
            </p>
            <p className="text-[10px] text-amber-100/80">
              Welcome · Bienvenue
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Language"
            className="flex items-center rounded-full border border-white/15 bg-white/10 p-0.5 text-[11px] font-bold"
          >
            <button
              type="button"
              onClick={() => setLang("en")}
              className={`rounded-full px-2.5 py-0.5 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-sunburst cursor-pointer ${
                lang === "en"
                  ? "bg-sunburst text-forest-900"
                  : "text-amber-100/80 hover:text-white"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang("fr")}
              className={`rounded-full px-2.5 py-0.5 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-sunburst cursor-pointer ${
                lang === "fr"
                  ? "bg-sunburst text-forest-900"
                  : "text-amber-100/80 hover:text-white"
              }`}
            >
              FR
            </button>
          </div>

          <button
            type="button"
            onClick={dismiss}
            aria-label={isFr ? "Fermer" : "Close"}
            className="rounded-full p-1 text-amber-100/70 transition hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Crisp Short Body */}
      <div className="space-y-4 p-5 sm:p-6">
        <div className="space-y-1">
          <h2
            id={titleId}
            className="text-lg font-extrabold tracking-tight text-ink-900 dark:text-white"
          >
            {isFr
              ? "La charité a besoin d'une couche de confiance."
              : "Charity needs a trust layer."}
          </h2>
          <p className="text-xs leading-relaxed text-ink-500 dark:text-zinc-400">
            {isFr
              ? "Maliga vous apporte la preuve réelle que votre don est bien arrivé."
              : "Maliga gives you real proof that your donation arrived."}
          </p>
        </div>

        <ul className="space-y-3 text-xs">
          <li className="flex items-start gap-2.5">
            <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0 text-tangerine" />
            <p className="leading-snug text-ink-700 dark:text-zinc-200">
              <strong className="font-bold text-ink-900 dark:text-white">
                {isFr ? "100 % direct : " : "100% direct: "}
              </strong>
              {isFr
                ? "Envoyez directement aux fournisseurs ou partenaires — Maliga ne détient jamais vos fonds."
                : "Send straight to local suppliers or partners — Maliga never holds your money."}
            </p>
          </li>

          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-status-verified" />
            <p className="leading-snug text-ink-700 dark:text-zinc-200">
              <strong className="font-bold text-ink-900 dark:text-white">
                {isFr ? "Reçus & photos vérifiés : " : "Checked receipts & photos: "}
              </strong>
              {isFr
                ? "Chaque livraison est comparée à son reçu et aux prix locaux."
                : "Every delivery is matched against its receipt and fair local prices."}
            </p>
          </li>

          <li className="flex items-start gap-2.5">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-status-safeguarding" />
            <p className="leading-snug text-ink-700 dark:text-zinc-200">
              <strong className="font-bold text-ink-900 dark:text-white">
                {isFr ? "Vie privée protégée : " : "Privacy first: "}
              </strong>
              {isFr
                ? "Les visages des enfants restent masqués et les donateurs peuvent rester anonymes."
                : "Children's faces stay hidden and donors can remain anonymous."}
            </p>
          </li>
        </ul>

        <button
          type="button"
          autoFocus
          onClick={dismiss}
          className="pressable w-full rounded-full bg-forest-900 px-5 py-3 text-xs font-extrabold text-white shadow-xs hover:bg-forest-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-sunburst dark:bg-sunburst dark:text-forest-900 cursor-pointer"
        >
          {isFr ? "Compris — Découvrir Maliga" : "Got it — Explore Maliga"}
        </button>
      </div>
    </dialog>
  );
}
