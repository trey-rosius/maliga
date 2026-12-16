import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";

const PayoutRailsSchema = z.object({
  organizationId: z.string().uuid().optional(),
  momoProvider: z
    .enum(["MTN_MOMO", "ORANGE_MONEY", "BOTH", "OTHER"])
    .nullable()
    .optional(),
  momoNumber: z.string().max(60).nullable().optional(),
  momoAccountName: z.string().max(140).nullable().optional(),
  bankName: z.string().max(140).nullable().optional(),
  bankAccountHolder: z.string().max(140).nullable().optional(),
  bankAccountNumber: z.string().max(100).nullable().optional(),
  bankSwiftCode: z.string().max(40).nullable().optional(),
  paymentInstructions: z.string().max(500).nullable().optional(),
});

function cleanStr(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  return s.length > 0 ? s : null;
}

export async function GET(request: Request) {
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
  const requestedOrgId = searchParams.get("organizationId");
  const targetOrgId =
    actor.role === "ADMIN" && requestedOrgId
      ? requestedOrgId
      : actor.organizationId;

  if (!targetOrgId) {
    return NextResponse.json({ payoutRails: null });
  }

  const service = getServiceClient();
  const { data, error } = await service
    .from("organization_payout_rails")
    .select("*")
    .eq("organization_id", targetOrgId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ payoutRails: data ?? null });
}

export async function PUT(request: Request) {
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
  const parsed = PayoutRailsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid payout details.",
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
      { error: "Forbidden: cannot update another organization's payout details." },
      { status: 403 }
    );
  }

  const momoNumber = cleanStr(parsed.data.momoNumber);
  const bankAccountNumber = cleanStr(parsed.data.bankAccountNumber);
  if (!momoNumber && !bankAccountNumber) {
    return NextResponse.json(
      {
        error:
          "Provide at least one receiving method: a Mobile Money number or a Bank Account / RIB.",
      },
      { status: 400 }
    );
  }

  const service = getServiceClient();
  const { data, error } = await service
    .from("organization_payout_rails")
    .upsert(
      {
        organization_id: targetOrgId,
        momo_provider: momoNumber ? (parsed.data.momoProvider ?? "MTN_MOMO") : null,
        momo_number: momoNumber,
        momo_account_name: cleanStr(parsed.data.momoAccountName),
        bank_name: cleanStr(parsed.data.bankName),
        bank_account_holder: cleanStr(parsed.data.bankAccountHolder),
        bank_account_number: bankAccountNumber,
        bank_swift_code: cleanStr(parsed.data.bankSwiftCode),
        payment_instructions: cleanStr(parsed.data.paymentInstructions),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "organization_id" }
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ payoutRails: data });
}
