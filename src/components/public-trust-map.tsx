"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  AlertTriangle,
  ArrowUpRight,
  Handshake,
  Loader2,
  Lock,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { useApp } from "@/components/providers";
import {
  LadderTierBadge,
  PolicyPackBadge,
  TrustTierBadge,
} from "@/components/trust-badges";
import { formatUsd, formatXaf } from "@/lib/i18n";
import type { GeoPrecision, LadderTier, PolicyPack } from "@/lib/policy-packs";

export interface TrustMapPin {
  organizationId: string;
  slug: string;
  name: string;
  orgType: string;
  policyPack: PolicyPack;
  geoPrecision: GeoPrecision;
  privacyRadiusMeters: number;
  lat: number;
  lng: number;
  regionPublic: string;
  beneficiaryCount: number | null;
  trustTier: string;
  ladderTier: LadderTier;
  responsivenessRating: number | null;
  verifiedProofsCount: number;
  totalVerifiedXaf: number;
  totalVerifiedUsd: number;
  openNeedsCount: number;
  overdueCount: number;
  peerVouchCount: number;
  topVoucherName: string | null;
  latestCertificateHash: string | null;
  latestVerifiedAt: string | null;
  latestTitleEn: string | null;
  latestTitleFr: string | null;
}

type PackFilter = "ALL" | PolicyPack;

export default function PublicTrustMap() {
  const { lang } = useApp();
  const isFr = lang === "fr";
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [pins, setPins] = useState<TrustMapPin[]>([]);
  const [loading, setLoading] = useState(true);
  const [packFilter, setPackFilter] = useState<PackFilter>("ALL");
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await fetch("/api/map", { cache: "no-store" });
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { pins?: TrustMapPin[] };
          const list = data.pins ?? [];
          setPins(list);
          if (list.length > 0) {
            setSelectedPinId((prev) => prev ?? list[0].organizationId);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const visiblePins = useMemo(() => {
    if (packFilter === "ALL") return pins;
    return pins.filter((p) => p.policyPack === packFilter);
  }, [pins, packFilter]);

  const selectedPin = useMemo(
    () =>
      visiblePins.find((p) => p.organizationId === selectedPinId) ??
      visiblePins[0] ??
      null,
    [visiblePins, selectedPinId]
  );

  // Initialize Leaflet map strictly in browser
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [4.0511, 10.3],
      zoom: 7,
      scrollWheelZoom: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 17,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Plot privacy-tiered markers & cluster circles whenever visiblePins change
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (visiblePins.length === 0) return;

    const bounds: L.LatLngExpression[] = [];

    for (const pin of visiblePins) {
      const isSelected = selectedPin?.organizationId === pin.organizationId;
      bounds.push([pin.lat, pin.lng]);

      if (pin.geoPrecision === "CITY_CLUSTER") {
        // Vulnerable sites (orphanages): shaded city-cluster privacy circle (NEVER exact pin)
        const circle = L.circle([pin.lat, pin.lng], {
          radius: Math.max(pin.privacyRadiusMeters, 2200),
          color: isSelected ? "#3b2618" : "#1f9d3a",
          weight: isSelected ? 2.5 : 1.5,
          dashArray: "6 5",
          fillColor: "#28b446",
          fillOpacity: isSelected ? 0.24 : 0.14,
        });
        circle.on("click", () => setSelectedPinId(pin.organizationId));
        circle.bindTooltip(
          `${pin.name} · ${pin.regionPublic} (City Cluster Privacy)`,
          { direction: "top" }
        );
        circle.addTo(group);

        const dot = L.circleMarker([pin.lat, pin.lng], {
          radius: isSelected ? 8 : 6,
          color: "#ffffff",
          weight: 2,
          fillColor: "#1f9d3a",
          fillOpacity: 0.95,
        });
        dot.on("click", () => setSelectedPinId(pin.organizationId));
        dot.addTo(group);
      } else if (pin.geoPrecision === "NEIGHBORHOOD") {
        const circle = L.circle([pin.lat, pin.lng], {
          radius: Math.max(pin.privacyRadiusMeters, 550),
          color: "#f47a20",
          weight: isSelected ? 2.5 : 1.5,
          fillColor: "#f47a20",
          fillOpacity: 0.18,
        });
        circle.on("click", () => setSelectedPinId(pin.organizationId));
        circle.addTo(group);

        const dot = L.circleMarker([pin.lat, pin.lng], {
          radius: isSelected ? 8 : 6,
          color: "#ffffff",
          weight: 2,
          fillColor: "#f47a20",
          fillOpacity: 0.95,
        });
        dot.on("click", () => setSelectedPinId(pin.organizationId));
        dot.bindTooltip(`${pin.name} · ${pin.regionPublic}`, {
          direction: "top",
        });
        dot.addTo(group);
      } else {
        // EXACT_VENUE (Public Community Events & Meetups)
        const marker = L.circleMarker([pin.lat, pin.lng], {
          radius: isSelected ? 10 : 8,
          color: "#3b2618",
          weight: 2.5,
          fillColor: "#ffd147",
          fillOpacity: 1,
        });
        marker.on("click", () => setSelectedPinId(pin.organizationId));
        marker.bindTooltip(`${pin.name} · Exact Venue Pin`, {
          direction: "top",
        });
        marker.addTo(group);
      }
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 11);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [44, 44], maxZoom: 12 });
    }
  }, [visiblePins, selectedPin]);

  const filters: Array<{ id: PackFilter; labelEn: string; labelFr: string }> = [
    { id: "ALL", labelEn: "All Verified", labelFr: "Tous" },
    {
      id: "CHILD_SAFEGUARDING_FOOD",
      labelEn: "Child Safety & Food",
      labelFr: "Protection & Vivres",
    },
    {
      id: "EVENT_SPONSORSHIP",
      labelEn: "Events & Sponsors",
      labelFr: "Événements & Sponsors",
    },
    {
      id: "COMMUNITY_MILESTONE",
      labelEn: "Community Projects",
      labelFr: "Projets Communautaires",
    },
  ];

  return (
    <div className="space-y-4">
      {/* Privacy Guarantee & Vertical Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4 dark:border-dark-border dark:bg-dark-surface sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {filters.map((f) => {
            const active = packFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setPackFilter(f.id)}
                className={`pressable rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  active
                    ? "bg-forest-900 text-white dark:bg-sunburst dark:text-forest-900"
                    : "bg-surface-sub text-ink-500 hover:text-ink-900 dark:bg-dark-canvas dark:text-zinc-300"
                }`}
              >
                {isFr ? f.labelFr : f.labelEn}
              </button>
            );
          })}
        </div>

        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-500 dark:text-zinc-400">
          <Lock className="h-3.5 w-3.5 shrink-0 text-status-safeguarding" />
          {isFr
            ? "Orphelinats : zone de ville uniquement · Événements : lieu exact"
            : "Children's homes: city-cluster privacy circle only · Public events: exact venue pin"}
        </div>
      </div>

      {/* Map + Selected Workspace Inspector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-xs dark:border-dark-border dark:bg-dark-surface lg:col-span-2">
          <div
            ref={mapContainerRef}
            className="h-[360px] w-full sm:h-[420px]"
            aria-label={isFr ? "Carte publique de confiance Maliga" : "Maliga Public Trust Map"}
          />
          {loading && (
            <div className="absolute inset-0 z-[500] flex items-center justify-center bg-canvas/80 backdrop-blur-xs dark:bg-dark-canvas/80">
              <div className="inline-flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-xs font-semibold text-ink-900 shadow-sm dark:bg-dark-surface dark:text-white">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-tangerine" />
                {isFr ? "Chargement de la carte…" : "Loading Trust Map…"}
              </div>
            </div>
          )}
          {!loading && visiblePins.length === 0 && (
            <div className="absolute inset-0 z-[450] flex items-center justify-center bg-canvas/75 p-6 text-center backdrop-blur-xs dark:bg-dark-canvas/75">
              <div className="max-w-sm rounded-2xl border border-border bg-surface p-5 shadow-sm dark:border-dark-border dark:bg-dark-surface">
                <MapPin className="mx-auto h-6 w-6 text-tangerine" />
                <p className="mt-2 text-sm font-bold text-ink-900 dark:text-white">
                  {isFr
                    ? "Aucun espace vérifié dans cette catégorie"
                    : "No verified workspaces in this category yet"}
                </p>
                <p className="mt-1 text-xs text-ink-500 dark:text-zinc-400">
                  {isFr
                    ? "Les organisations vérifiées apparaissent automatiquement ici selon leur règle de confidentialité."
                    : "Verified organizations, events, and community projects appear automatically here according to their policy pack."}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Selected Workspace Panel */}
        <div className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface">
          {selectedPin ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <PolicyPackBadge
                    policyPack={selectedPin.policyPack}
                    lang={lang}
                  />
                  <TrustTierBadge tier={selectedPin.trustTier} lang={lang} />
                </div>

                <h3 className="text-lg font-extrabold tracking-tight text-ink-900 dark:text-white">
                  {selectedPin.name}
                </h3>

                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-tangerine" />
                    {selectedPin.regionPublic}
                  </span>
                  <span>·</span>
                  <span className="font-semibold text-status-safeguarding dark:text-indigo-300">
                    {selectedPin.geoPrecision === "CITY_CLUSTER"
                      ? isFr
                        ? "Zone de ville (adresse protégée)"
                        : "City Cluster (address protected)"
                      : selectedPin.geoPrecision === "EXACT_VENUE"
                        ? isFr
                          ? "Lieu public exact"
                          : "Exact Public Venue"
                        : isFr
                          ? "Quartier"
                          : "Neighborhood"}
                  </span>
                </div>

                <div className="pt-0.5">
                  <LadderTierBadge tier={selectedPin.ladderTier} lang={lang} />
                </div>
              </div>

              {/* Verified Metrics */}
              <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-surface-sub p-3.5 dark:bg-dark-canvas">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                    {isFr ? "Preuves vérifiées" : "Verified Proofs"}
                  </p>
                  <p className="tabular-mono mt-0.5 text-base font-extrabold text-ink-900 dark:text-white">
                    {selectedPin.verifiedProofsCount}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                    {isFr ? "Montant prouvé" : "Verified Spend"}
                  </p>
                  <p className="tabular-mono mt-0.5 text-base font-extrabold text-status-verified">
                    {formatXaf(selectedPin.totalVerifiedXaf)}
                  </p>
                  <p className="tabular-mono text-[10px] text-ink-500 dark:text-zinc-400">
                    {formatUsd(selectedPin.totalVerifiedUsd)}
                  </p>
                </div>
              </div>

              {selectedPin.peerVouchCount > 0 && (
                <div className="flex items-start gap-2 rounded-xl bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <Handshake className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-verified" />
                  <span>
                    <strong>
                      {selectedPin.peerVouchCount}{" "}
                      {isFr ? "témoin(s) local(aux)" : "local peer vouch(es)"}
                    </strong>
                    {selectedPin.topVoucherName
                      ? ` · ${selectedPin.topVoucherName}`
                      : ""}
                  </span>
                </div>
              )}

              {selectedPin.overdueCount > 0 && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-flagged" />
                  <span>
                    {isFr
                      ? `${selectedPin.overdueCount} preuve(s) en retard de clôture`
                      : `${selectedPin.overdueCount} overdue proof item(s) flagged`}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href={`/organizations/${selectedPin.slug}`}
                  className="pressable inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white hover:bg-forest-950 dark:bg-sunburst dark:text-forest-900"
                >
                  {isFr ? "Voir le profil" : "Inspect Workspace"}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
                {selectedPin.latestCertificateHash && (
                  <Link
                    href={`/verify/${selectedPin.latestCertificateHash}`}
                    className="pressable inline-flex items-center justify-center gap-1 rounded-full border border-border bg-canvas px-3.5 py-2 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-status-verified" />
                    {isFr ? "Preuve" : "Latest Proof"}
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-8 text-center text-xs text-ink-500 dark:text-zinc-400">
              <MapPin className="h-6 w-6 text-tangerine/70" />
              <p className="mt-2">
                {isFr
                  ? "Cliquez sur un marqueur pour inspecter le dossier vérifié."
                  : "Click any pin or city cluster on the map to inspect its audited track record."}
              </p>
            </div>
          )}

          {/* Legend */}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border pt-3 text-[11px] text-ink-500 dark:border-dark-border dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-status-verified" />
              {isFr ? "Zone ville (Orphelinats)" : "City Cluster (Homes)"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border border-forest-900 bg-sunburst" />
              {isFr ? "Lieu exact (Événements)" : "Exact Venue (Events)"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-tangerine" />
              {isFr ? "Quartier (Projets)" : "Neighborhood (Projects)"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
