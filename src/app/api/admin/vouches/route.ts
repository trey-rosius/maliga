import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";

const CreateVouchSchema = z.object({
  organizationId: z.string().uuid(),
  voucherName: z.string().min(2).max(160),
  voucherRole: z.enum(["LOCAL_SUPPLIER", "COMMUNITY_LEAD", "PARTNER_ORG"]),
  vouchNote: z.string().min(6).max(500),
  verifiedByAdmin: z.boolean().default(true),
});

export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor || actor.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const service = getServiceClient();
  const { data, error } = await service
    .from("peer_vouches")
    .select(
      "id, organization_id, voucher_name, voucher_role, vouch_note, verified_by_admin, created_at, organizations(name, slug, region_public)"
    )
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ vouches: data ?? [] });
}

export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor || actor.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = CreateVouchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid peer vouch data.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const service = getServiceClient();
  const { data, error } = await service
    .from("peer_vouches")
    .insert({
      organization_id: parsed.data.organizationId,
      voucher_name: parsed.data.voucherName.trim(),
      voucher_role: parsed.data.voucherRole,
      vouch_note: parsed.data.vouchNote.trim(),
      verified_by_admin: parsed.data.verifiedByAdmin,
      created_by: actor.userId,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ vouch: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor || actor.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid vouch id." }, { status: 400 });
  }

  const service = getServiceClient();
  const { error } = await service.from("peer_vouches").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id });
}
