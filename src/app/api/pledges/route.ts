import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import { generateAttestationCode } from "@/lib/attestation";
import { safeAppendLedgerEvent } from "@/lib/ledger/chain";
import { createSanitizedReadUrl } from "@/lib/s3";

const TRANSFER_RECEIPT_KEY_RE =
  /^public\/sanitized\/transfers\/[a-zA-Z0-9._-]+$/;

const CreatePledgeSchema = z.object({
  needRequestId: z.string().uuid(),
  donorOrgName: z.string().min(2).max(160).optional(),
  donorType: z.enum([
    "DIASPORA_GROUP",
    "CSR",
    "FOUNDATION",
    "SPONSOR",
    "INDIVIDUAL",
  ]),
  amountXaf: z.number().int().positive().max(100_000_000),
  paymentRail: z.enum([
    "BANK_TRANSFER",
    "MOBILE_MONEY",
    "DIRECT_SUPPLIER",
    "CASH_HANDOFF",
  ]),
  supplierNameOptional: z.string().max(160).nullable().optional(),
  proofDueDays: z.number().int().min(1).max(60).default(14),
  externalRefId: z.string().max(140).optional(),
  sanitizedPaymentReceiptS3Key: z
    .string()
    .regex(TRANSFER_RECEIPT_KEY_RE)
    .nullable()
    .optional(),
  // Opt-in 3-state visibility stored strictly OFF the immutable SHA-256 hash chain
  visibilityMode: z
    .enum(["ANONYMOUS", "ALIAS", "PUBLIC"])
    .default("ANONYMOUS"),
  publicAlias: z.string().max(120).nullable().optional(),
  isPublicDonor: z.boolean().optional(),
});

const UpdateVisibilitySchema = z.object({
  pledgeId: z.string().uuid(),
  visibilityMode: z.enum(["ANONYMOUS", "ALIAS", "PUBLIC"]),
  publicAlias: z.string().max(120).nullable().optional(),
});

export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "DONOR" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "DONOR or ADMIN role required to access donor pledges." },
      { status: 403 }
    );
  }

  const service = getServiceClient();
  let query = service
    .from("funding_pledges")
    .select(
      `
      id, need_request_id, donor_user_id, donor_org_name, donor_type,
      amount_xaf, amount_usd, payment_rail, supplier_name_optional, external_ref_id,
      proof_due_at, is_public_donor, attestation_code, visibility_mode, public_alias,
      sanitized_payment_receipt_s3_key, payment_receipt_pii_redacted, created_at,
      need_requests(
        id, title_en, title_fr, status, target_amount_xaf, target_amount_usd, estimated_meals,
        organizations(name, slug, region_public, org_type),
        delivery_proofs(id, audit_status, safeguarding_status, visual_match_score, certificate_hash, verified_at, extracted_receipt, ai_reasoning_en, ai_reasoning_fr)
      )
    `
    )
    .order("created_at", { ascending: false });

  if (actor.role !== "ADMIN") {
    query = query.eq("donor_user_id", actor.userId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const pledgesWithReceipts = await Promise.all(
    (data ?? []).map(async (p) => ({
      ...p,
      paymentReceiptUrl: p.sanitized_payment_receipt_s3_key
        ? await createSanitizedReadUrl(p.sanitized_payment_receipt_s3_key, 1800)
        : null,
    }))
  );

  return NextResponse.json({ pledges: pledgesWithReceipts });
}

export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "DONOR" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Only DONOR or ADMIN accounts can record funding pledges." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = CreatePledgeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid funding pledge data.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const {
    needRequestId,
    donorOrgName,
    donorType,
    amountXaf,
    paymentRail,
    supplierNameOptional,
    proofDueDays,
    externalRefId,
    sanitizedPaymentReceiptS3Key,
    visibilityMode: rawVisibilityMode,
    publicAlias,
    isPublicDonor,
  } = parsed.data;

  const cleanRefId = externalRefId?.trim() || "";
  if (!cleanRefId && !sanitizedPaymentReceiptS3Key) {
    return NextResponse.json(
      {
        error:
          "Please upload a payment confirmation screenshot OR enter the MoMo / Bank confirmation ID.",
      },
      { status: 400 }
    );
  }
  const resolvedRefId = cleanRefId || "RECEIPT-UPLOADED";

  // Enforce Anonymous-by-default unless donor explicitly opts in
  const visibilityMode =
    rawVisibilityMode !== "ANONYMOUS"
      ? rawVisibilityMode
      : isPublicDonor
        ? "PUBLIC"
        : "ANONYMOUS";

  const cleanAlias = publicAlias?.trim() || null;
  if (visibilityMode === "ALIAS" && !cleanAlias) {
    return NextResponse.json(
      {
        error:
          "Please enter a group or alias name when selecting Alias visibility.",
      },
      { status: 400 }
    );
  }

  const resolvedDonorName =
    donorOrgName?.trim() || actor.name?.trim() || "Private Supporter";

  const amountUsd = Number((amountXaf / 600).toFixed(2));
  const attestationCode = generateAttestationCode();
  const service = getServiceClient();

  const { data: need, error: needError } = await service
    .from("need_requests")
    .select("id, status")
    .eq("id", needRequestId)
    .maybeSingle();

  if (needError || !need) {
    return NextResponse.json(
      { error: "Need request not found." },
      { status: 404 }
    );
  }

  const proofDueAt = new Date(
    Date.now() + proofDueDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: pledge, error } = await service
    .from("funding_pledges")
    .insert({
      need_request_id: needRequestId,
      donor_user_id: actor.userId,
      donor_org_name: resolvedDonorName,
      donor_type: donorType,
      amount_xaf: amountXaf,
      amount_usd: amountUsd,
      payment_rail: paymentRail,
      supplier_name_optional: supplierNameOptional?.trim() || null,
      proof_due_at: proofDueAt,
      external_ref_id: resolvedRefId,
      is_public_donor: visibilityMode === "PUBLIC",
      attestation_code: attestationCode,
      visibility_mode: visibilityMode,
      public_alias: visibilityMode === "ALIAS" ? cleanAlias : null,
      sanitized_payment_receipt_s3_key: sanitizedPaymentReceiptS3Key ?? null,
      payment_receipt_pii_redacted: Boolean(sanitizedPaymentReceiptS3Key),
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (need.status === "OPEN") {
    await service
      .from("need_requests")
      .update({ status: "FUNDED" })
      .eq("id", needRequestId);
  }

  // Seal non-PII pledge commitment into the append-only cryptographic ledger
  await safeAppendLedgerEvent({
    eventType: "PLEDGE_LOGGED",
    entityType: "FUNDING_PLEDGE",
    entityId: pledge.id,
    payload: {
      needRequestId,
      attestationCode,
      donorType,
      amountXaf,
      amountUsd,
      paymentRail,
      supplierName: supplierNameOptional?.trim() || null,
      proofDueAt,
      visibilityMode,
    },
  });

  return NextResponse.json({ pledge }, { status: 201 });
}

/**
 * Off-chain visibility preference update — lets a donor switch between
 * ANONYMOUS, ALIAS, and PUBLIC at any time without breaking any SHA-256 chain.
 */
export async function PATCH(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "DONOR" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "DONOR or ADMIN role required." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = UpdateVisibilitySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid visibility update." },
      { status: 400 }
    );
  }

  const { pledgeId, visibilityMode, publicAlias } = parsed.data;
  const cleanAlias = publicAlias?.trim() || null;
  if (visibilityMode === "ALIAS" && !cleanAlias) {
    return NextResponse.json(
      { error: "Provide an alias or group name for Alias visibility." },
      { status: 400 }
    );
  }

  const service = getServiceClient();
  let updateQuery = service
    .from("funding_pledges")
    .update({
      visibility_mode: visibilityMode,
      public_alias: visibilityMode === "ALIAS" ? cleanAlias : null,
      is_public_donor: visibilityMode === "PUBLIC",
    })
    .eq("id", pledgeId);

  if (actor.role !== "ADMIN") {
    updateQuery = updateQuery.eq("donor_user_id", actor.userId);
  }

  const { data, error } = await updateQuery.select("*").maybeSingle();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Pledge not found." }, { status: 404 });
  }

  return NextResponse.json({ pledge: data });
}
