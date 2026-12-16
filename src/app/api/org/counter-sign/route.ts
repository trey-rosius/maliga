import { NextResponse } from "next/server";
import { z } from "zod";
import type { Json } from "@/db.types";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import type { AuditReport } from "@/lib/receipt-audit";

const CounterSignSchema = z.object({
  proofId: z.string().uuid(),
});

/**
 * POST /api/org/counter-sign
 *
 * Layer 4 Two-Party Counter-Sign: allows an independent orphanage manager
 * (`ORG_STAFF` belonging to that organization, or `ADMIN`) to counter-sign a
 * supplier-uploaded delivery proof confirming physical receipt of goods.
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
      { error: "Organization manager or Trust Ops role required." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = CounterSignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid proofId." }, { status: 400 });
  }

  const service = getServiceClient();
  const { data: proof, error } = await service
    .from("delivery_proofs")
    .select("id, organization_id, audit_report, counter_signed_at")
    .eq("id", parsed.data.proofId)
    .maybeSingle();

  if (error || !proof) {
    return NextResponse.json(
      { error: "Delivery proof not found." },
      { status: 404 }
    );
  }

  if (
    actor.role === "ORG_STAFF" &&
    actor.organizationId !== proof.organization_id
  ) {
    return NextResponse.json(
      { error: "Forbidden: proof belongs to a different organization." },
      { status: 403 }
    );
  }

  const nowIso = new Date().toISOString();
  const existingReport = (proof.audit_report ?? null) as AuditReport | null;
  const updatedReport = existingReport
    ? {
        ...existingReport,
        flags: existingReport.flags.filter(
          (f) => f !== "AWAITING_MANAGER_COUNTERSIGN"
        ),
        layer4_two_party_counter_sign: {
          ...existingReport.layer4_two_party_counter_sign,
          manager_counter_signed: true,
          counter_signed_by: actor.userId,
          counter_signed_at: nowIso,
          status: "COMPLETE" as const,
        },
      }
    : null;

  const { error: updateErr } = await service
    .from("delivery_proofs")
    .update({
      counter_signed_by: actor.userId,
      counter_signed_at: nowIso,
      ...(updatedReport
        ? { audit_report: updatedReport as unknown as Json }
        : {}),
    })
    .eq("id", proof.id);

  if (updateErr) {
    return NextResponse.json(
      { error: `Failed to counter-sign delivery: ${updateErr.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    proofId: proof.id,
    counterSignedBy: actor.userId,
    counterSignedAt: nowIso,
    auditReport: updatedReport,
  });
}
