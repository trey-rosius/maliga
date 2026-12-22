"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Code2,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Webhook,
} from "lucide-react";
import { useApp } from "@/components/providers";
import { PolicyPackBadge } from "@/components/trust-badges";

interface WorkspaceOption {
  id: string;
  name: string;
  slug: string;
  policy_pack: string;
  region_public: string;
  vetting_status: string;
}

interface WorkspaceApiKeyRow {
  id: string;
  organization_id: string;
  label: string;
  key_prefix: string;
  webhook_url: string | null;
  webhook_secret: string | null;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
  organizations?:
    | WorkspaceOption
    | WorkspaceOption[]
    | null;
}

interface WebhookDeliveryRow {
  id: string;
  api_key_id: string | null;
  organization_id: string;
  proof_id: string | null;
  event_type: string;
  target_url: string;
  status_code: number | null;
  delivered: boolean;
  response_snippet: string | null;
  created_at: string;
}

export default function DevelopersConsolePage() {
  const { lang, actor, authLoading } = useApp();
  const isFr = lang === "fr";
  const canManage = actor?.role === "ADMIN" || actor?.role === "ORG_STAFF";

  const [keys, setKeys] = useState<WorkspaceApiKeyRow[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRow[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [label, setLabel] = useState("Event & WhatsApp Bot Key");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{
    rawKey: string;
    webhookSecret: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://usemaliga.com";

  const loadConsole = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/developers/keys", {
        credentials: "include",
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as {
        keys?: WorkspaceApiKeyRow[];
        deliveries?: WebhookDeliveryRow[];
        workspaces?: WorkspaceOption[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Failed to load developer keys.");
        return;
      }
      setKeys(data.keys ?? []);
      setDeliveries(data.deliveries ?? []);
      const ws = data.workspaces ?? [];
      setWorkspaces(ws);
      if (ws.length > 0) {
        setSelectedOrgId((prev) => prev || ws[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    async function init() {
      await Promise.resolve();
      if (!cancelled) await loadConsole();
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [canManage, loadConsole]);

  async function copyText(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  async function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNewlyCreatedKey(null);
    try {
      const res = await fetch("/api/developers/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          organizationId: selectedOrgId || undefined,
          label: label.trim() || "Production API Key",
          webhookUrl: webhookUrl.trim() || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        rawKey?: string;
        webhookSecret?: string;
        error?: string;
      };
      if (!res.ok || !data.rawKey) {
        setError(data.error || "Could not create API key.");
        return;
      }
      setNewlyCreatedKey({
        rawKey: data.rawKey,
        webhookSecret: data.webhookSecret ?? "",
      });
      setWebhookUrl("");
      await loadConsole();
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(row: WorkspaceApiKeyRow) {
    await fetch("/api/developers/keys", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ keyId: row.id, isActive: !row.is_active }),
    });
    await loadConsole();
  }

  async function handleRevoke(keyId: string) {
    if (
      !window.confirm(
        isFr
          ? "Révoquer définitivement cette clé API ?"
          : "Permanently revoke this API key?"
      )
    ) {
      return;
    }
    await fetch(`/api/developers/keys?id=${encodeURIComponent(keyId)}`, {
      method: "DELETE",
      credentials: "include",
    });
    await loadConsole();
  }

  const activeWorkspace =
    workspaces.find((w) => w.id === selectedOrgId) ?? workspaces[0] ?? null;

  const samplePolicyPack =
    activeWorkspace?.policy_pack ?? "EVENT_SPONSORSHIP";
  const sampleKeyPlaceholder =
    newlyCreatedKey?.rawKey ?? "mlg_live_YOUR_WORKSPACE_API_KEY";

  const curlSnippet = `curl -X POST ${origin}/api/v1/verifications \\
  -H "Authorization: Bearer ${sampleKeyPlaceholder}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "policyPack": "${samplePolicyPack}",
    "title": "Community Summit Catering & AV Setup",
    "declaredAmountXaf": 450000,
    "evidenceUrls": [
      "https://example.org/photos/event-setup.jpg",
      "https://example.org/receipts/vendor-invoice.jpg"
    ],
    "metadata": { "eventId": "summit-2026" }
  }'`;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <section className="topo-espresso rounded-3xl p-6 text-white sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sunburst/40 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sunburst">
              <Code2 className="h-3.5 w-3.5" />
              {isFr ? "API de Confiance & Webhooks" : "Headless Trust API & Webhooks"}
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              {isFr
                ? "Connectez n'importe quelle app à Maliga"
                : "Plug any event, bot, or NGO app into Maliga"}
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-amber-100/80 sm:text-sm">
              {isFr
                ? "Envoyez vos photos et reçus sur POST /api/v1/verifications avec une clé d'espace, recevez un webhook signé HMAC-SHA256 et un certificat public /verify/[hash]."
                : "Submit evidence to POST /api/v1/verifications with a scoped workspace key, receive signed HMAC-SHA256 webhooks, and embed verifiable /verify/[hash] certificates."}
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => void loadConsole()}
              className="pressable inline-flex items-center gap-1.5 self-start rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {isFr ? "Actualiser" : "Refresh"}
            </button>
          )}
        </div>
      </section>

      {/* Copyable Quickstart cURL (Always visible for judges & external developers) */}
      <section className="card-elevated rounded-2xl bg-surface p-5 dark:bg-dark-surface">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink-900 dark:text-white">
              {isFr
                ? "Appel rapide — POST /api/v1/verifications"
                : "Quickstart — POST /api/v1/verifications"}
            </h2>
            <p className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
              {isFr
                ? "Exécute les 5 étapes IA (EXIF, doublons pgvector, protection, reçu Bedrock, certificat SHA-256) et signe votre webhook via X-Maliga-Signature."
                : "Runs all 5 AI gates (EXIF strip, pgvector dedup, safeguarding, Bedrock receipt audit, SHA-256 certificate) and dispatches X-Maliga-Signature webhooks."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void copyText("curl", curlSnippet)}
            className="pressable inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-1.5 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200 cursor-pointer"
          >
            {copiedId === "curl" ? (
              <Check className="h-3.5 w-3.5 text-status-verified" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedId === "curl"
              ? isFr
                ? "Copié"
                : "Copied"
              : isFr
                ? "Copier cURL"
                : "Copy cURL"}
          </button>
        </div>

        <pre className="tabular-mono mt-3 overflow-x-auto rounded-xl bg-receipt-bg p-4 text-[11px] leading-relaxed text-amber-100">
          <code>{curlSnippet}</code>
        </pre>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-ink-500 dark:text-zinc-400">
          <span className="font-semibold text-ink-900 dark:text-zinc-200">
            {isFr ? "Événements webhook :" : "Webhook events:"}
          </span>
          <code className="rounded bg-surface-sub px-1.5 py-0.5 dark:bg-dark-canvas">
            verification.verified
          </code>
          <code className="rounded bg-surface-sub px-1.5 py-0.5 dark:bg-dark-canvas">
            verification.needs_review
          </code>
          <code className="rounded bg-surface-sub px-1.5 py-0.5 dark:bg-dark-canvas">
            verification.flagged
          </code>
          <span>·</span>
          <span>
            GET <code className="tabular-mono">/api/v1/verifications/[hash]</code>
          </span>
        </div>
      </section>

      {/* Auth Gate for Key Generation & Logs */}
      {!authLoading && !canManage ? (
        <section className="rounded-2xl border border-border bg-surface p-8 text-center dark:border-dark-border dark:bg-dark-surface">
          <KeyRound className="mx-auto h-7 w-7 text-tangerine" />
          <h2 className="mt-3 text-base font-bold text-ink-900 dark:text-white">
            {isFr
              ? "Connectez-vous en tant qu'Organisation ou Admin"
              : "Sign in as an Organization or Admin to generate API keys"}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-ink-500 dark:text-zinc-400">
            {isFr
              ? "Chaque clé API est liée à un espace vérifié et à son pack de règles (Protection Enfant, Événements ou Projets)."
              : "Every mlg_live_ key is scoped to a workspace and inherits its selected Policy Pack and webhook signing secret."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Link
              href="/login"
              className="pressable inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-forest-950 dark:bg-sunburst dark:text-forest-900"
            >
              {isFr ? "Se connecter" : "Sign In"}
            </Link>
            <Link
              href="/apply"
              className="pressable inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-4 py-2.5 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200"
            >
              {isFr ? "Inscrire une organisation" : "Register Organization"}
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* Create Key Form */}
          <section className="card-elevated rounded-2xl bg-surface p-5 dark:bg-dark-surface">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white">
              <KeyRound className="h-4 w-4 text-tangerine" />
              {isFr ? "Générer une clé API d'espace" : "Create Scoped Workspace API Key"}
            </h2>

            {error && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {error}
              </div>
            )}

            {newlyCreatedKey && (
              <div className="mt-4 space-y-2.5 rounded-2xl border border-emerald-300 bg-emerald-50/80 p-4 dark:border-emerald-800 dark:bg-emerald-950/35">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-300">
                  <ShieldCheck className="h-4 w-4" />
                  {isFr
                    ? "Clé créée — copiez-la maintenant (elle ne sera plus affichée)"
                    : "Key created — copy it now (this secret is shown only once)"}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="tabular-mono flex-1 rounded-lg bg-surface px-3 py-2 text-xs font-bold text-ink-900 dark:bg-dark-canvas dark:text-sunburst">
                    {newlyCreatedKey.rawKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyText("rawKey", newlyCreatedKey.rawKey)}
                    className="pressable inline-flex items-center gap-1 rounded-full bg-forest-900 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    {copiedId === "rawKey" ? (
                      <Check className="h-3.5 w-3.5 text-sunburst" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === "rawKey" ? "Copied" : "Copy Key"}
                  </button>
                </div>
                {newlyCreatedKey.webhookSecret && (
                  <p className="tabular-mono text-[11px] text-ink-500 dark:text-zinc-300">
                    Webhook Signing Secret:{" "}
                    <strong>{newlyCreatedKey.webhookSecret}</strong>
                  </p>
                )}
              </div>
            )}

            <form
              onSubmit={handleCreateKey}
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              {workspaces.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-ink-500 dark:text-zinc-400">
                    {isFr ? "Espace / Organisation" : "Workspace"}
                  </label>
                  <select
                    value={selectedOrgId}
                    onChange={(e) => setSelectedOrgId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-medium text-ink-900 dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                  >
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.policy_pack})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-ink-500 dark:text-zinc-400">
                  {isFr ? "Nom de la clé" : "Key Label"}
                </label>
                <input
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="WhatsApp Bot / Event App"
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-ink-900 dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-ink-500 dark:text-zinc-400">
                  {isFr ? "URL Webhook HTTPS (optionnel)" : "HTTPS Webhook URL (optional)"}
                </label>
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://yourapp.org/webhooks/maliga"
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-ink-900 dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                />
              </div>

              <div className="sm:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={creating || !selectedOrgId}
                  className="pressable inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-5 py-2 text-xs font-bold text-white hover:bg-forest-950 disabled:opacity-50 dark:bg-sunburst dark:text-forest-900 cursor-pointer"
                >
                  {creating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sunburst dark:text-forest-900" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  {creating
                    ? isFr
                      ? "Création…"
                      : "Generating…"
                    : isFr
                      ? "Générer la clé API"
                      : "Generate API Key"}
                </button>
              </div>
            </form>
          </section>

          {/* Active Keys List */}
          <section className="card-elevated rounded-2xl bg-surface p-5 dark:bg-dark-surface">
            <h2 className="text-sm font-bold text-ink-900 dark:text-white">
              {isFr ? "Clés API actives" : "Workspace API Keys"} ({keys.length})
            </h2>

            {keys.length === 0 ? (
              <p className="mt-3 text-xs text-ink-500 dark:text-zinc-400">
                {isFr
                  ? "Aucune clé générée pour cet espace."
                  : "No API keys created yet. Generate one above to integrate your app or bot."}
              </p>
            ) : (
              <div className="mt-3 divide-y divide-border dark:divide-dark-border">
                {keys.map((row) => {
                  const org = Array.isArray(row.organizations)
                    ? row.organizations[0]
                    : row.organizations;
                  return (
                    <div
                      key={row.id}
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-ink-900 dark:text-white">
                            {row.label}
                          </span>
                          <code className="tabular-mono rounded bg-surface-sub px-2 py-0.5 text-[11px] font-semibold text-ink-900 dark:bg-dark-canvas dark:text-sunburst">
                            {row.key_prefix}••••••••
                          </code>
                          {org && (
                            <PolicyPackBadge
                              policyPack={org.policy_pack}
                              lang={lang}
                            />
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              row.is_active
                                ? "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400"
                                : "bg-surface-sub text-ink-500 dark:bg-dark-canvas"
                            }`}
                          >
                            {row.is_active ? "ACTIVE" : "PAUSED"}
                          </span>
                        </div>
                        <p className="text-[11px] text-ink-500 dark:text-zinc-400">
                          {org?.name ? `${org.name} · ` : ""}
                          {row.webhook_url
                            ? `Webhook: ${row.webhook_url}`
                            : isFr
                              ? "Aucun webhook configuré"
                              : "No webhook URL configured"}
                          {row.last_used_at
                            ? ` · Last used ${new Date(row.last_used_at).toLocaleDateString()}`
                            : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {row.webhook_secret && (
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(`sec-${row.id}`, row.webhook_secret!)
                            }
                            className="rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-ink-500 hover:text-ink-900 dark:border-dark-border dark:text-zinc-300 cursor-pointer"
                          >
                            {copiedId === `sec-${row.id}`
                              ? "Secret Copied"
                              : "Copy Secret"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(row)}
                          className="rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-surface-sub dark:border-dark-border dark:text-zinc-200 cursor-pointer"
                        >
                          {row.is_active ? "Pause" : "Resume"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevoke(row.id)}
                          aria-label="Revoke key"
                          className="rounded-full p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recent Webhook Delivery Logs */}
          <section className="card-elevated rounded-2xl bg-surface p-5 dark:bg-dark-surface">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white">
              <Webhook className="h-4 w-4 text-tangerine" />
              {isFr ? "Historique récent des webhooks" : "Recent Webhook Deliveries"} (
              {deliveries.length})
            </h2>

            {deliveries.length === 0 ? (
              <p className="mt-3 text-xs text-ink-500 dark:text-zinc-400">
                {isFr
                  ? "Les livraisons signées HMAC-SHA256 apparaîtront ici dès votre premier appel POST /api/v1/verifications."
                  : "Signed HMAC-SHA256 webhook deliveries will appear here after your first POST /api/v1/verifications call."}
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] text-ink-500 dark:border-dark-border dark:text-zinc-400">
                      <th className="py-2 pr-3 font-semibold">Event</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 pr-3 font-semibold">Target URL</th>
                      <th className="py-2 font-semibold">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 dark:divide-dark-border">
                    {deliveries.map((d) => (
                      <tr key={d.id}>
                        <td className="tabular-mono py-2.5 pr-3 font-semibold text-ink-900 dark:text-zinc-100">
                          {d.event_type}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`tabular-mono rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              d.delivered
                                ? "bg-emerald-50 text-status-verified dark:bg-emerald-950/50 dark:text-emerald-400"
                                : "bg-rose-50 text-status-flagged dark:bg-rose-950/50 dark:text-rose-400"
                            }`}
                          >
                            {d.status_code ?? "ERR"}
                          </span>
                        </td>
                        <td className="max-w-xs truncate py-2.5 pr-3 text-ink-500 dark:text-zinc-400">
                          {d.target_url}
                        </td>
                        <td className="tabular-mono py-2.5 text-ink-500 dark:text-zinc-400">
                          {new Date(d.created_at).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
