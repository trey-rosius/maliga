"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useApp } from "@/components/providers";
import { AttestationLookup } from "@/components/attestation-lookup";

interface IntegrityReport {
  function: string;
  ok: boolean;
  brokenLinks: number;
  totalVerifiedProofs: number;
  realProofsCount: number;
  demoProofsCount: number;
  exactRecomputedCount: number;
  pilotDigestCount: number;
  vettedOrganizationsCount: number;
  liveRootHash: string;
  checkedAt: string;
}

export function IntegrityDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { lang } = useApp();
  const isFr = lang === "fr";
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"html" | "md" | "hash" | null>(null);

  const runVerification = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ledger/integrity", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as IntegrityReport;
      setReport(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not verify ledger integrity."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      void Promise.resolve().then(() => void runVerification());
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, runVerification]);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://usemaliga.com";

  const htmlSnippet = `<a href="${origin}" target="_blank" rel="noopener"><img src="${origin}/api/seal" alt="Maliga Verified — Non-Custodial Child-Safe Proof" width="292" height="44" /></a>`;
  const mdSnippet = `[![Maliga Verified](${origin}/api/seal)](${origin})`;

  function copyText(kind: "html" | "md" | "hash", text: string) {
    void navigator.clipboard.writeText(text);
    setCopied(kind);
    setTimeout(() => setCopied(null), 1800);
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={titleId}
      className="m-auto w-[min(94vw,40rem)] max-h-[88vh] overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-ink-900 shadow-2xl dark:border-dark-border dark:bg-dark-surface dark:text-zinc-100"
    >
      <div className="topo-espresso flex items-center justify-between px-6 py-4 text-white">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-sunburst" />
          <div>
            <h1 id={titleId} className="text-sm font-bold">
              {isFr
                ? "Intégrité cryptographique & Sceau Vérifié"
                : "Ledger Integrity Audit & Verified Seal"}
            </h1>
            <p className="tabular-mono text-[11px] text-amber-100/75">
              verify_ledger_integrity() · Live SHA-256 Chain
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close integrity audit"
          className="rounded-full p-1 text-amber-100/70 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-6 p-6">
        {loading && !report ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs font-semibold text-ink-500">
            <Loader2 className="h-4 w-4 animate-spin text-tangerine" />
            <span>
              {isFr
                ? "Vérification en direct de la chaîne SHA-256…"
                : "Running live verify_ledger_integrity() check…"}
            </span>
          </div>
        ) : error ? (
          <p className="rounded-xl bg-rose-50 p-4 text-xs font-semibold text-rose-700">
            {error}
          </p>
        ) : report ? (
          <>
            {/* Live Audit Result Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/40">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-status-verified shrink-0" />
                <div>
                  <p className="text-sm font-bold text-ink-900 dark:text-white">
                    {report.brokenLinks === 0
                      ? isFr
                        ? "0 lien rompu — Registre intègre"
                        : "0 broken links — Ledger verified"
                      : `${report.brokenLinks} broken link(s) detected`}
                  </p>
                  <p className="text-xs text-ink-500 dark:text-zinc-400">
                    {report.totalVerifiedProofs}{" "}
                    {isFr ? "preuves vérifiées" : "proofs audited"} (
                    {report.realProofsCount} live · {report.demoProofsCount}{" "}
                    demo) ·{" "}
                    {new Date(report.checkedAt).toLocaleTimeString()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void runVerification()}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface dark:text-white cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                {isFr ? "Re-vérifier" : "Re-verify"}
              </button>
            </div>

            {/* Live Root Hash */}
            <div className="space-y-2 rounded-xl border border-border bg-canvas p-4 dark:border-dark-border dark:bg-dark-canvas">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                  {isFr ? "Racine SHA-256 en direct" : "Live Ledger Root Hash"}
                </span>
                <button
                  type="button"
                  onClick={() => copyText("hash", report.liveRootHash)}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-semibold hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                  {copied === "hash" ? "Copied" : "Copy"}
                </button>
              </div>
              <code className="tabular-mono block break-all text-xs font-semibold text-ink-900 dark:text-zinc-200">
                {report.liveRootHash}
              </code>
            </div>

            {/* Embeddable Verified Seal Badge */}
            <div className="space-y-3 rounded-2xl border border-border bg-surface-sub p-4 dark:border-dark-border dark:bg-dark-canvas">
              <div>
                <h2 className="text-xs font-bold text-ink-900 dark:text-white">
                  {isFr
                    ? "Sceau Vérifié intégrable (Sites ONG & Rapports RSE)"
                    : "Embeddable Verified Seal Badge (NGO Sites & Grant Reports)"}
                </h2>
                <p className="mt-0.5 text-[11px] text-ink-500 dark:text-zinc-400">
                  {isFr
                    ? "Intégrez ce sceau SVG en direct pour prouver la transparence sans photos d'enfants."
                    : "Embed this live SVG seal on any partner site or CSR report to link straight to the audited ledger."}
                </p>
              </div>

              <div className="flex items-center justify-center rounded-xl border border-border bg-surface p-4 dark:border-dark-border dark:bg-dark-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/api/seal"
                  alt="Maliga Verified — Non-Custodial Child-Safe Proof"
                  width={292}
                  height={44}
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => copyText("html", htmlSnippet)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-950 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5 text-sunburst" />
                  {copied === "html" ? "HTML Copied" : "Copy HTML Embed"}
                </button>
                <button
                  type="button"
                  onClick={() => copyText("md", mdSnippet)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied === "md" ? "Markdown Copied" : "Copy Markdown"}
                </button>
              </div>
            </div>

            {/* Public Zero-PII Attestation Code Lookup */}
            <AttestationLookup compact />
          </>
        ) : null}
      </div>
    </dialog>
  );
}
