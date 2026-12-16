import { NextResponse } from "next/server";
import {
  getAnonClient,
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import { createSanitizedReadUrl } from "@/lib/s3";
import {
  computeAvgProofHoursByOrg,
  computeResponsivenessMetrics,
} from "@/lib/responsiveness";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const cleanSlug = decodeURIComponent(slug ?? "").trim().toLowerCase();

  if (!cleanSlug || !/^[a-z0-9-]{2,120}$/.test(cleanSlug)) {
    return NextResponse.json(
      { error: "Invalid organization identifier." },
      { status: 400 }
    );
  }

  const anon = getAnonClient();
  const actor = await getAuthenticatedActor(request);
  const service = getServiceClient();

  // Public visitors and donors only see VERIFIED organizations.
  // Admins or the organization's own staff may also inspect their PENDING profile.
  const orgLookup = await service
    .from("organizations")
    .select(
      "id, slug, name, org_type, region_public, beneficiary_count, vetting_status, trust_tier, vouched_by_org_id, responsiveness_rating, responsiveness_note, responsiveness_rated_at, created_at"
    )
    .eq("slug", cleanSlug)
    .maybeSingle();

  if (orgLookup.error) {
    return NextResponse.json(
      { error: `Failed to load organization: ${orgLookup.error.message}` },
      { status: 500 }
    );
  }

  const org = orgLookup.data;
  if (!org) {
    return NextResponse.json(
      { error: "Organization not found." },
      { status: 404 }
    );
  }

  const canViewUnverified =
    actor?.role === "ADMIN" ||
    (actor?.role === "ORG_STAFF" && actor.organizationId === org.id);

  if (org.vetting_status !== "VERIFIED" && !canViewUnverified) {
    return NextResponse.json(
      { error: "Organization is pending Trust Ops verification." },
      { status: 404 }
    );
  }

  const [
    needsRes,
    ledgerRes,
    payoutRes,
    contactExistsRes,
    pledgesTimingRes,
    voucherRes,
  ] = await Promise.all([
      service
        .from("need_requests")
        .select(
          "id, organization_id, title_en, title_fr, category, expected_items, target_amount_xaf, target_amount_usd, estimated_meals, notes, evidence_photo_s3_key, status, created_at"
        )
        .eq("organization_id", org.id)
        .order("created_at", { ascending: false }),
      anon
        .from("public_verified_ledger")
        .select("*")
        .eq("organization_id", org.id)
        .order("verified_at", { ascending: false })
        .limit(30),
      // Payout details (Mobile Money / Bank RIB) are ONLY exposed to authenticated users
      actor
        ? service
            .from("organization_payout_rails")
            .select(
              "momo_provider, momo_number, momo_account_name, bank_name, bank_account_holder, bank_account_number, bank_swift_code, payment_instructions, updated_at"
            )
            .eq("organization_id", org.id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      // Only check boolean existence of private vetting record — NEVER return phone/address to donors or anon
      service
        .from("organization_private_contacts")
        .select("organization_id")
        .eq("organization_id", org.id)
        .maybeSingle(),
      // Timestamps only (zero PII) for objective turnaround calculation
      service
        .from("funding_pledges")
        .select("need_request_id, created_at")
        .limit(200),
      org.vouched_by_org_id
        ? service
            .from("organizations")
            .select("id, name, slug")
            .eq("id", org.vouched_by_org_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

  if (needsRes.error || ledgerRes.error) {
    return NextResponse.json(
      {
        error: `Failed to load organization dossier: ${needsRes.error?.message ?? ledgerRes.error?.message}`,
      },
      { status: 500 }
    );
  }

  const allNeeds = await Promise.all(
    (needsRes.data ?? []).map(async (n) => ({
      ...n,
      evidencePhotoUrl: n.evidence_photo_s3_key
        ? await createSanitizedReadUrl(n.evidence_photo_s3_key, 1800)
        : null,
    }))
  );
  const openNeeds = allNeeds.filter((n) => n.status === "OPEN");
  const fundedNeeds = allNeeds.filter(
    (n) => n.status === "FUNDED" || n.status === "SUBMITTED"
  );
  const verifiedNeeds = allNeeds.filter((n) => n.status === "VERIFIED");

  const ledgerRows = ledgerRes.data ?? [];
  const verifiedProofs = await Promise.all(
    ledgerRows.map(async (row) => {
      // Child safeguarding double-guard: never sign a supply photo when quarantined
      const supplyKey =
        row.safeguarding_status === "QUARANTINED_MINORS"
          ? null
          : row.sanitized_supply_s3_key;

      const [sanitizedSupplyUrl, sanitizedReceiptUrl] = await Promise.all([
        createSanitizedReadUrl(supplyKey, 900),
        createSanitizedReadUrl(row.sanitized_receipt_s3_key, 900),
      ]);

      return {
        proofId: row.proof_id,
        certificateHash: row.certificate_hash,
        verifiedAt: row.verified_at,
        createdAt: row.created_at,
        isDemo: Boolean(row.is_demo),
        needRequestId: row.need_request_id,
        needTitleEn: row.need_title_en,
        needTitleFr: row.need_title_fr,
        category: row.category,
        targetAmountXaf: row.target_amount_xaf,
        targetAmountUsd: row.target_amount_usd,
        estimatedMeals: row.estimated_meals,
        safeguardingStatus: row.safeguarding_status,
        visualMatchScore: row.visual_match_score,
        extractedReceipt: row.extracted_receipt,
        aiReasoningEn: row.ai_reasoning_en,
        aiReasoningFr: row.ai_reasoning_fr,
        supplySha256: row.supply_sha256,
        receiptSha256: row.receipt_sha256,
        sanitizedSupplyUrl,
        sanitizedReceiptUrl,
        checklist: {
          uniqueImage: Boolean(row.check_unique_image),
          exifStripped: Boolean(row.check_exif_stripped),
          safeguardingPassed: Boolean(row.check_safeguarding_passed),
          receiptMatched: Boolean(row.check_receipt_matched),
          priceNormal: Boolean(row.check_price_normal),
        },
      };
    })
  );

  // Exclude judge demo simulations from the organization's real impact KPI totals
  const realProofs = verifiedProofs.filter((p) => !p.isDemo);
  const totalVerifiedXaf = realProofs.reduce((sum, p) => {
    const rec = p.extractedReceipt as {
      grand_total_xaf?: number;
      total_xaf?: number;
    } | null;
    return (
      sum + Number(rec?.grand_total_xaf ?? rec?.total_xaf ?? p.targetAmountXaf ?? 0)
    );
  }, 0);
  const totalVerifiedMeals = realProofs.reduce(
    (sum, p) => sum + Number(p.estimatedMeals ?? 0),
    0
  );
  const scoredProofs = realProofs.filter(
    (p) => typeof p.visualMatchScore === "number"
  );
  const avgVisualMatchScore =
    scoredProofs.length > 0
      ? Number(
          (
            scoredProofs.reduce(
              (s, p) => s + Number(p.visualMatchScore ?? 0),
              0
            ) / scoredProofs.length
          ).toFixed(3)
        )
      : null;

  const payoutRails = actor ? (payoutRes.data ?? null) : null;

  const turnaroundMap = computeAvgProofHoursByOrg(
    pledgesTimingRes.data ?? [],
    ledgerRows.map((r) => ({
      organization_id: org.id,
      need_request_id: r.need_request_id ?? "",
      audit_status: "VERIFIED",
      verified_at: r.verified_at,
      created_at: r.created_at ?? r.verified_at ?? new Date().toISOString(),
    }))
  );
  const turn = turnaroundMap.get(org.id) ?? {
    avgProofHours: null,
    verifiedProofCount: realProofs.length,
  };
  const responsiveness = computeResponsivenessMetrics({
    responsivenessRating: org.responsiveness_rating,
    avgProofHours: turn.avgProofHours,
    verifiedProofCount: Math.max(turn.verifiedProofCount, realProofs.length),
  });

  return NextResponse.json({
    organization: {
      ...org,
      vouched_by_org_name: voucherRes.data?.name ?? null,
      vouched_by_org_slug: voucherRes.data?.slug ?? null,
    },
    responsiveness,
    viewerAuthenticated: Boolean(actor),
    viewerRole: actor?.role ?? null,
    safeguardingDossier: {
      vettingStatus: org.vetting_status,
      directorIdentityOnFile: Boolean(contactExistsRes.data),
      exactAddressShieldedByRls: true,
      nonCustodialDirectTransfer: true,
      hasConfiguredPayoutRails: Boolean(
        payoutRails?.momo_number || payoutRails?.bank_account_number
      ),
    },
    payoutRails,
    kpis: {
      verifiedDeliveries: realProofs.length,
      totalVerifiedXaf,
      totalVerifiedUsd: Number((totalVerifiedXaf / 600).toFixed(2)),
      totalVerifiedMeals,
      avgVisualMatchScore,
      openNeedsCount: openNeeds.length,
      fundedNeedsCount: fundedNeeds.length,
      verifiedNeedsCount: verifiedNeeds.length,
      totalOpenXaf: openNeeds.reduce((s, n) => s + n.target_amount_xaf, 0),
      totalOpenUsd: Number(
        openNeeds
          .reduce((s, n) => s + Number(n.target_amount_usd ?? 0), 0)
          .toFixed(2)
      ),
      totalOpenMeals: openNeeds.reduce(
        (s, n) => s + (n.estimated_meals ?? 0),
        0
      ),
    },
    needs: {
      open: openNeeds,
      funded: fundedNeeds,
      verified: verifiedNeeds,
    },
    verifiedProofs,
  });
}
