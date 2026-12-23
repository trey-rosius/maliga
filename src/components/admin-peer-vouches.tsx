"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Handshake, Loader2, Plus, Trash2 } from "lucide-react";

interface AdminOrgOption {
  id: string;
  name: string;
  region_public: string;
}

interface PeerVouchRow {
  id: string;
  organization_id: string;
  voucher_name: string;
  voucher_role: "LOCAL_SUPPLIER" | "COMMUNITY_LEAD" | "PARTNER_ORG";
  vouch_note: string;
  verified_by_admin: boolean;
  created_at: string;
  organizations?:
    | { name: string; slug: string; region_public: string }
    | Array<{ name: string; slug: string; region_public: string }>
    | null;
}

export function AdminPeerVouchesPanel({
  orgs,
  getHeaders,
}: {
  orgs: AdminOrgOption[];
  getHeaders: () => Promise<Record<string, string>>;
}) {
  const [vouches, setVouches] = useState<PeerVouchRow[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const orgId = selectedOrgId || orgs[0]?.id || "";
  const [voucherName, setVoucherName] = useState("");
  const [voucherRole, setVoucherRole] = useState<
    "LOCAL_SUPPLIER" | "COMMUNITY_LEAD" | "PARTNER_ORG"
  >("LOCAL_SUPPLIER");
  const [vouchNote, setVouchNote] = useState("");
  const [saving, setSaving] = useState(false);

  const loadVouches = useCallback(async () => {
    const headers = await getHeaders();
    const res = await fetch("/api/admin/vouches", {
      headers,
      credentials: "include",
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { vouches?: PeerVouchRow[] };
      setVouches(data.vouches ?? []);
    }
  }, [getHeaders]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      await Promise.resolve();
      if (!cancelled) await loadVouches();
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [loadVouches]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId || !voucherName.trim() || !vouchNote.trim()) return;
    setSaving(true);
    try {
      const headers = await getHeaders();
      const res = await fetch("/api/admin/vouches", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        credentials: "include",
        body: JSON.stringify({
          organizationId: orgId,
          voucherName: voucherName.trim(),
          voucherRole,
          vouchNote: vouchNote.trim(),
          verifiedByAdmin: true,
        }),
      });
      if (res.ok) {
        setVoucherName("");
        setVouchNote("");
        await loadVouches();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const headers = await getHeaders();
    await fetch(`/api/admin/vouches?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers,
      credentials: "include",
    });
    await loadVouches();
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
      <div className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white">
        <Handshake className="h-4 w-4 text-status-verified" />
        Verified Local Peer & Supplier Vouches ({vouches.length})
      </div>
      <p className="mt-0.5 text-xs text-ink-500 dark:text-zinc-400">
        Record verified wholesaler, community elder, or partner endorsements shown publicly on certificates & the Trust Map.
      </p>

      <form
        onSubmit={handleCreate}
        className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        <select
          value={orgId}
          onChange={(e) => setSelectedOrgId(e.target.value)}
          className="rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
        >
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} ({o.region_public})
            </option>
          ))}
        </select>

        <input
          type="text"
          required
          value={voucherName}
          onChange={(e) => setVoucherName(e.target.value)}
          placeholder="Voucher name (e.g. Éts Mbarga & Fils)"
          className="rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
        />

        <select
          value={voucherRole}
          onChange={(e) =>
            setVoucherRole(e.target.value as typeof voucherRole)
          }
          className="rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
        >
          <option value="LOCAL_SUPPLIER">Local Supplier / Wholesaler</option>
          <option value="COMMUNITY_LEAD">Community Lead / Elder</option>
          <option value="PARTNER_ORG">Partner Organization</option>
        </select>

        <div className="sm:col-span-2">
          <input
            type="text"
            required
            minLength={6}
            value={vouchNote}
            onChange={(e) => setVouchNote(e.target.value)}
            placeholder="Attestation note (e.g. Confirmed 10+ monthly rice pickups matching direct transfers)"
            className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-canvas"
          />
        </div>

        <button
          type="submit"
          disabled={saving || !orgId}
          className="pressable inline-flex items-center justify-center gap-1.5 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white hover:bg-forest-950 disabled:opacity-50 dark:bg-sunburst dark:text-forest-900 cursor-pointer"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          Add Verified Vouch
        </button>
      </form>

      {vouches.length > 0 && (
        <div className="mt-4 divide-y divide-border dark:divide-dark-border">
          {vouches.map((v) => {
            const org = Array.isArray(v.organizations)
              ? v.organizations[0]
              : v.organizations;
            return (
              <div
                key={v.id}
                className="flex items-start justify-between gap-3 py-2.5 text-xs"
              >
                <div>
                  <span className="font-bold text-ink-900 dark:text-white">
                    {v.voucher_name}
                  </span>{" "}
                  <span className="rounded-full bg-surface-sub px-2 py-0.5 text-[10px] font-semibold text-ink-500 dark:bg-dark-canvas">
                    {v.voucher_role === "LOCAL_SUPPLIER"
                      ? "Local Supplier"
                      : v.voucher_role === "COMMUNITY_LEAD"
                        ? "Community Lead"
                        : "Partner Org"}
                  </span>{" "}
                  {org && (
                    <span className="text-ink-500 dark:text-zinc-400">
                      → {org.name}
                    </span>
                  )}
                  <p className="mt-0.5 text-ink-500 dark:text-zinc-400">
                    {v.vouch_note}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(v.id)}
                  aria-label="Delete vouch"
                  className="rounded-full p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
