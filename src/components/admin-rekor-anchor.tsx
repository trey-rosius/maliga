"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Anchor,
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldAlert,
} from "lucide-react";

interface AnchorRow {
  id: string;
  from_seq: number;
  to_seq: number;
  head_hash: string;
  anchor_provider: string;
  external_log_index: number | null;
  external_entry_uuid: string | null;
  external_verify_url: string | null;
  anchored_at: string;
}

interface AnchorStatusPayload {
  headSeq: number;
  headHash: string | null;
  signingKeyId: string | null;
  lastAnchoredSeq: number;
  unanchoredCount: number;
  anchors: AnchorRow[];
}

export function AdminRekorAnchorPanel({
  getHeaders,
  refreshNonce = 0,
}: {
  getHeaders: () => Promise<Record<string, string>>;
  refreshNonce?: number;
}) {
  const [status, setStatus] = useState<AnchorStatusPayload | null>(null);
  const [anchoring, setAnchoring] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadStatus = useCallback(async () => {
    const headers = await getHeaders();
    const res = await fetch("/api/admin/ledger/anchor", {
      headers,
      credentials: "include",
      cache: "no-store",
    });
    if (res.ok) {
      setStatus((await res.json()) as AnchorStatusPayload);
    }
  }, [getHeaders]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      await Promise.resolve();
      if (!cancelled) await loadStatus();
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [loadStatus, refreshNonce]);

  async function handleAnchorNow() {
    setAnchoring(true);
    setFeedback(null);
    try {
      const headers = await getHeaders();
      const res = await fetch("/api/admin/ledger/anchor", {
        method: "POST",
        headers,
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as {
        anchored?: boolean;
        reason?: string;
        error?: string;
        anchor?: { externalLogIndex?: number | null; toSeq?: number };
      };
      if (data.anchored) {
        setFeedback({
          type: "ok",
          text: `Anchored head seq #${data.anchor?.toSeq} to Sigstore Rekor (Log Index #${data.anchor?.externalLogIndex ?? "—"}).`,
        });
        await loadStatus();
      } else if (data.reason === "NO_NEW_EVENTS" || data.reason === "LEDGER_EMPTY") {
        setFeedback({
          type: "ok",
          text: "All current ledger events are already anchored.",
        });
      } else {
        setFeedback({
          type: "err",
          text: data.error || "Failed to anchor ledger head to Sigstore Rekor.",
        });
      }
    } finally {
      setAnchoring(false);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white">
            <Anchor className="h-4 w-4 text-tangerine" />
            Tamper-Evident Hash Chain & Sigstore Rekor Anchoring
          </h2>
          <p className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
            Head seq <span className="tabular-mono font-bold">#{status?.headSeq ?? 0}</span> ·{" "}
            <span className="tabular-mono font-bold text-ink-900 dark:text-sunburst">
              {status?.unanchoredCount ?? 0}
            </span>{" "}
            unanchored event(s)
            {status?.signingKeyId ? ` · Key: ${status.signingKeyId}` : ""}
            {(status?.headSeq ?? 0) === 0 &&
              " · Review a queued proof, log a pledge, or call /api/v1 to seal event #1 with AWS KMS."}
          </p>
        </div>

        <button
          type="button"
          disabled={anchoring || (status?.unanchoredCount ?? 0) === 0}
          onClick={() => void handleAnchorNow()}
          className="pressable inline-flex items-center justify-center gap-1.5 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white hover:bg-forest-950 disabled:opacity-50 dark:bg-sunburst dark:text-forest-900 cursor-pointer"
        >
          {anchoring ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sunburst dark:text-forest-900" />
          ) : (
            <Anchor className="h-3.5 w-3.5 text-sunburst dark:text-forest-900" />
          )}
          {anchoring ? "Anchoring to Rekor…" : "Anchor Chain to Sigstore Rekor Now"}
        </button>
      </div>

      {feedback && (
        <div
          className={`mt-3 flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            feedback.type === "ok"
              ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-status-verified" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0 text-status-flagged" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {status && status.anchors.length > 0 && (
        <div className="mt-4 divide-y divide-border text-xs dark:divide-dark-border">
          {status.anchors.slice(0, 5).map((a) => (
            <div
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="tabular-mono rounded-full bg-sunburst-soft px-2 py-0.5 text-[10px] font-bold text-forest-900 dark:bg-amber-950/60 dark:text-sunburst">
                  Seq #{a.from_seq}–#{a.to_seq}
                </span>
                <span className="tabular-mono font-semibold text-ink-900 dark:text-white">
                  Rekor #{a.external_log_index ?? "—"}
                </span>
                <code className="tabular-mono text-[10px] text-ink-500 dark:text-zinc-400">
                  {a.head_hash.slice(0, 16)}…
                </code>
              </div>
              <div className="flex items-center gap-3">
                <span className="tabular-mono text-[11px] text-ink-500 dark:text-zinc-400">
                  {new Date(a.anchored_at).toLocaleString()}
                </span>
                {a.external_verify_url && (
                  <a
                    href={a.external_verify_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-forest-900 hover:text-tangerine dark:text-sunburst"
                  >
                    Inspect
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
