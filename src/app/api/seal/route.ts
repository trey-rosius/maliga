import { NextResponse } from "next/server";
import { getAnonClient } from "@/lib/amplify-server";

/**
 * GET /api/seal?org=<slug>
 *
 * Returns a clean, embeddable SVG "Maliga Verified" seal badge that vetted
 * orphanages, partner NGOs, or CSR reports can embed on their own websites.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const orgSlug = searchParams.get("org")?.trim().toLowerCase() || null;

  let label = "Maliga Verified · 0 Broken Links";
  if (orgSlug && /^[a-z0-9-]{2,120}$/.test(orgSlug)) {
    const anon = getAnonClient();
    const { data } = await anon
      .from("organizations")
      .select("name, vetting_status")
      .eq("slug", orgSlug)
      .eq("vetting_status", "VERIFIED")
      .maybeSingle();
    if (data?.name) {
      const safeName = data.name
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .slice(0, 32);
      label = `${safeName} · Vetted`;
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="292" height="44" viewBox="0 0 292 44" role="img" aria-label="${label}">
  <rect x="0.75" y="0.75" width="290.5" height="42.5" rx="21.25" fill="#3B2618" stroke="#FFD147" stroke-width="1.5"/>
  <circle cx="24" cy="22" r="11" fill="#FFD147"/>
  <path d="M19.5 22.2L22.5 25.2L28.8 18.8" fill="none" stroke="#3B2618" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="44" y="19" fill="#FFFFFF" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11.5" font-weight="700">${label}</text>
  <text x="44" y="33" fill="#FFD147" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" font-weight="600">NON-CUSTODIAL · CHILD-SAFE PROOF</text>
</svg>`;

  return new NextResponse(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=300, stale-while-revalidate=600",
    },
  });
}
