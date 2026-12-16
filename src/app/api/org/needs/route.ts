import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import { NEED_CATEGORY_VALUES } from "@/lib/need-categories";

const ExpectedItemSchema = z.object({
  item: z.string().min(1).max(80),
  qty: z.number().int().positive().max(10000),
});

const NeedEvidenceKeySchema = z
  .string()
  .regex(/^public\/sanitized\/needs\/[a-zA-Z0-9._-]{3,64}$/)
  .nullable()
  .optional();

const CreateNeedSchema = z.object({
  titleEn: z.string().min(4).max(180),
  titleFr: z.string().min(4).max(180),
  category: z.enum(NEED_CATEGORY_VALUES),
  targetAmountXaf: z.number().int().min(5000).max(50_000_000),
  estimatedMeals: z.number().int().min(0).max(100_000).default(0),
  expectedItems: z.array(ExpectedItemSchema).max(50).default([]),
  notes: z.string().max(600).nullable().optional(),
  evidencePhotoS3Key: NeedEvidenceKeySchema,
  organizationId: z.string().uuid().optional(),
});

const UpdateNeedSchema = z.object({
  id: z.string().uuid(),
  titleEn: z.string().min(4).max(180),
  titleFr: z.string().min(4).max(180),
  category: z.enum(NEED_CATEGORY_VALUES),
  targetAmountXaf: z.number().int().min(5000).max(50_000_000),
  estimatedMeals: z.number().int().min(0).max(100_000).default(0),
  expectedItems: z.array(ExpectedItemSchema).max(50).default([]),
  notes: z.string().max(600).nullable().optional(),
  evidencePhotoS3Key: NeedEvidenceKeySchema,
});

/**
 * POST /api/org/needs — Add a new Need Request with itemized expected_items.
 */
export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "ORG_STAFF or ADMIN role required to create Need Requests." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = CreateNeedSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid Need Request payload.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const targetOrgId =
    actor.role === "ADMIN" && parsed.data.organizationId
      ? parsed.data.organizationId
      : actor.organizationId;

  if (!targetOrgId) {
    return NextResponse.json(
      { error: "No organization linked to your account." },
      { status: 400 }
    );
  }

  if (
    actor.role === "ORG_STAFF" &&
    parsed.data.organizationId &&
    parsed.data.organizationId !== actor.organizationId
  ) {
    return NextResponse.json(
      { error: "Cannot create a Need Request for another organization." },
      { status: 403 }
    );
  }

  const service = getServiceClient();
  const targetAmountUsd = Number((parsed.data.targetAmountXaf / 600).toFixed(2));

  const { data: need, error } = await service
    .from("need_requests")
    .insert({
      organization_id: targetOrgId,
      title_en: parsed.data.titleEn.trim(),
      title_fr: parsed.data.titleFr.trim(),
      category: parsed.data.category,
      expected_items: parsed.data.expectedItems,
      target_amount_xaf: parsed.data.targetAmountXaf,
      target_amount_usd: targetAmountUsd,
      estimated_meals: parsed.data.estimatedMeals,
      notes: parsed.data.notes?.trim() || null,
      evidence_photo_s3_key: parsed.data.evidencePhotoS3Key || null,
      status: "OPEN",
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ need }, { status: 201 });
}

/**
 * PATCH /api/org/needs — Update an OPEN Need Request & its itemized expected_items.
 * Refuses edits once a need is FUNDED, SUBMITTED, or VERIFIED to protect audit integrity.
 */
export async function PATCH(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  if (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "ORG_STAFF or ADMIN role required." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = UpdateNeedSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid Need Request update payload.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const service = getServiceClient();
  const { data: existing, error: fetchErr } = await service
    .from("need_requests")
    .select("id, organization_id, status")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Need Request not found." }, { status: 404 });
  }

  if (
    actor.role === "ORG_STAFF" &&
    existing.organization_id !== actor.organizationId
  ) {
    return NextResponse.json(
      { error: "Forbidden: cannot edit another organization's Need Request." },
      { status: 403 }
    );
  }

  if (existing.status !== "OPEN") {
    return NextResponse.json(
      {
        error: `Cannot edit a Need Request with status '${existing.status}'. Only OPEN requests can be modified.`,
      },
      { status: 409 }
    );
  }

  const targetAmountUsd = Number((parsed.data.targetAmountXaf / 600).toFixed(2));
  const { data: need, error: updateErr } = await service
    .from("need_requests")
    .update({
      title_en: parsed.data.titleEn.trim(),
      title_fr: parsed.data.titleFr.trim(),
      category: parsed.data.category,
      expected_items: parsed.data.expectedItems,
      target_amount_xaf: parsed.data.targetAmountXaf,
      target_amount_usd: targetAmountUsd,
      estimated_meals: parsed.data.estimatedMeals,
      notes: parsed.data.notes?.trim() || null,
      ...(parsed.data.evidencePhotoS3Key !== undefined
        ? { evidence_photo_s3_key: parsed.data.evidencePhotoS3Key || null }
        : {}),
    })
    .eq("id", existing.id)
    .select("*")
    .single();

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  return NextResponse.json({ need });
}

/**
 * DELETE /api/org/needs?id=<uuid> — Delete an un-funded OPEN Need Request.
 * Refuses deletion if status !== 'OPEN' or if funding pledges / proofs already exist.
 */
export async function DELETE(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  if (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "ORG_STAFF or ADMIN role required." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Valid need id is required." }, { status: 400 });
  }

  const service = getServiceClient();
  const { data: existing, error: fetchErr } = await service
    .from("need_requests")
    .select("id, organization_id, status")
    .eq("id", id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Need Request not found." }, { status: 404 });
  }

  if (
    actor.role === "ORG_STAFF" &&
    existing.organization_id !== actor.organizationId
  ) {
    return NextResponse.json(
      { error: "Forbidden: cannot delete another organization's Need Request." },
      { status: 403 }
    );
  }

  if (existing.status !== "OPEN") {
    return NextResponse.json(
      {
        error: `Cannot delete a Need Request with status '${existing.status}'. Only un-funded OPEN requests can be deleted.`,
      },
      { status: 409 }
    );
  }

  const [pledgesRes, proofsRes] = await Promise.all([
    service
      .from("funding_pledges")
      .select("id", { count: "exact", head: true })
      .eq("need_request_id", id),
    service
      .from("delivery_proofs")
      .select("id", { count: "exact", head: true })
      .eq("need_request_id", id),
  ]);

  if ((pledgesRes.count ?? 0) > 0 || (proofsRes.count ?? 0) > 0) {
    return NextResponse.json(
      {
        error:
          "Cannot delete a Need Request that already has funding pledges or delivery proofs.",
      },
      { status: 409 }
    );
  }

  const { error: delErr } = await service
    .from("need_requests")
    .delete()
    .eq("id", id);

  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  return NextResponse.json({ deletedId: id });
}
