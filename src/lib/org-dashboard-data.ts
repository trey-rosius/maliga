import {
  getServiceClient,
  type AuthenticatedActor,
} from "@/lib/amplify-server";
import { createSanitizedReadUrl } from "@/lib/s3";

export interface OrgDashboardPayload {
  organization: {
    id: string;
    slug: string;
    name: string;
    region_public: string;
    org_type: string;
    policy_pack?: string | null;
    geo_precision?: string | null;
    ladder_tier?: string | null;
    beneficiary_count: number | null;
    vetting_status: "PENDING" | "VERIFIED" | "SUSPENDED";
    created_at: string;
  } | null;
  privateContact: {
    director_name_private: string;
    director_phone_private: string;
    director_email_private: string | null;
    street_address_private: string | null;
    legal_doc_type: string | null;
    legal_registration_number: string | null;
    legal_doc_s3_key: string | null;
  } | null;
  payoutRails: {
    preferred_payout_route?: string | null;
    preferred_supplier_name?: string | null;
    preferred_supplier_phone?: string | null;
    momo_provider: "MTN_MOMO" | "ORANGE_MONEY" | "BOTH" | "OTHER" | null;
    momo_number: string | null;
    momo_account_name: string | null;
    bank_name: string | null;
    bank_account_holder: string | null;
    bank_account_number: string | null;
    bank_swift_code: string | null;
    payment_instructions: string | null;
  } | null;
  needs: Array<{
    id: string;
    organization_id: string;
    title_en: string;
    title_fr: string;
    category: string;
    expected_items: unknown;
    target_amount_xaf: number;
    target_amount_usd: number;
    estimated_meals: number | null;
    notes: string | null;
    evidence_photo_s3_key: string | null;
    evidencePhotoUrl: string | null;
    status: string;
    created_at: string;
    organizations?: { name: string; region_public: string } | null;
  }>;
  proofs: Array<{
    id: string;
    need_request_id: string;
    organization_id: string;
    audit_status: "PENDING" | "VERIFIED" | "NEEDS_REVIEW" | "FLAGGED";
    safeguarding_status:
      | "PENDING"
      | "CLEAN"
      | "REDACTED_FACES"
      | "QUARANTINED_MINORS";
    exif_stripped: boolean;
    duplicate_max_similarity: number | null;
    visual_match_score: number | null;
    certificate_hash: string | null;
    ai_reasoning_en: string | null;
    ai_reasoning_fr: string | null;
    reviewed_notes: string | null;
    verified_at: string | null;
    created_at: string;
    need_requests?: { title_en: string; title_fr: string } | null;
  }>;
}

export async function loadOrgDashboardForActor(
  actor: AuthenticatedActor
): Promise<OrgDashboardPayload> {
  const service = getServiceClient();

  let needsQuery = service
    .from("need_requests")
    .select(
      "id, organization_id, title_en, title_fr, category, expected_items, target_amount_xaf, target_amount_usd, estimated_meals, notes, evidence_photo_s3_key, status, created_at, organizations(name, region_public)"
    )
    .order("created_at", { ascending: false });

  let proofsQuery = service
    .from("delivery_proofs")
    .select(
      "id, need_request_id, organization_id, audit_status, safeguarding_status, exif_stripped, duplicate_max_similarity, visual_match_score, certificate_hash, ai_reasoning_en, ai_reasoning_fr, reviewed_notes, verified_at, created_at, need_requests(title_en, title_fr)"
    )
    .order("created_at", { ascending: false })
    .limit(20);

  if (actor.role === "ORG_STAFF") {
    if (!actor.organizationId) {
      return {
        organization: null,
        privateContact: null,
        payoutRails: null,
        needs: [],
        proofs: [],
      };
    }
    needsQuery = needsQuery.eq("organization_id", actor.organizationId);
    proofsQuery = proofsQuery.eq("organization_id", actor.organizationId);
  }

  const [orgRes, privateContactRes, payoutRes, needsRes, proofsRes] =
    await Promise.all([
      actor.organizationId
        ? service
            .from("organizations")
            .select(
              "id, slug, name, region_public, org_type, policy_pack, geo_precision, ladder_tier, beneficiary_count, vetting_status, created_at"
            )
            .eq("id", actor.organizationId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      actor.organizationId
        ? service
            .from("organization_private_contacts")
            .select(
              "director_name_private, director_phone_private, director_email_private, street_address_private, legal_doc_type, legal_registration_number, legal_doc_s3_key"
            )
            .eq("organization_id", actor.organizationId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      actor.organizationId
        ? service
            .from("organization_payout_rails")
            .select("*")
            .eq("organization_id", actor.organizationId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      needsQuery,
      proofsQuery,
    ]);

  if (orgRes.error) {
    throw new Error(`Failed to load organization: ${orgRes.error.message}`);
  }
  if (privateContactRes.error) {
    throw new Error(
      `Failed to load private contact: ${privateContactRes.error.message}`
    );
  }

  const needsWithPhotos = await Promise.all(
    (needsRes.data ?? []).map(async (n) => ({
      ...n,
      organizations: Array.isArray(n.organizations)
        ? (n.organizations[0] ?? null)
        : (n.organizations ?? null),
      evidencePhotoUrl: n.evidence_photo_s3_key
        ? await createSanitizedReadUrl(n.evidence_photo_s3_key, 1800)
        : null,
    }))
  );

  const proofsNormalized = (proofsRes.data ?? []).map((p) => ({
    ...p,
    audit_status: p.audit_status as
      | "PENDING"
      | "VERIFIED"
      | "NEEDS_REVIEW"
      | "FLAGGED",
    safeguarding_status: p.safeguarding_status as
      | "PENDING"
      | "CLEAN"
      | "REDACTED_FACES"
      | "QUARANTINED_MINORS",
    need_requests: Array.isArray(p.need_requests)
      ? (p.need_requests[0] ?? null)
      : (p.need_requests ?? null),
  }));

  return {
    organization: orgRes.data
      ? {
          ...orgRes.data,
          vetting_status: orgRes.data.vetting_status as
            | "PENDING"
            | "VERIFIED"
            | "SUSPENDED",
        }
      : null,
    privateContact: privateContactRes.data ?? null,
    payoutRails: payoutRes.data
      ? {
          ...payoutRes.data,
          momo_provider: payoutRes.data.momo_provider as
            | "MTN_MOMO"
            | "ORANGE_MONEY"
            | "BOTH"
            | "OTHER"
            | null,
        }
      : null,
    needs: needsWithPhotos,
    proofs: proofsNormalized,
  };
}
