import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";

export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  return NextResponse.json({ actor });
}

const UpdateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  preferredLang: z.enum(["en", "fr"]).optional(),
});

export async function PATCH(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = UpdateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid profile update." }, { status: 400 });
  }

  const updates: { full_name?: string; preferred_lang?: "en" | "fr" } = {};
  if (parsed.data.fullName) updates.full_name = parsed.data.fullName;
  if (parsed.data.preferredLang) updates.preferred_lang = parsed.data.preferredLang;

  const service = getServiceClient();
  const { data, error } = await service
    .from("profiles")
    .update(updates)
    .eq("id", actor.userId)
    .select("id, role, full_name, organization_id, preferred_lang")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    actor: {
      userId: actor.userId,
      email: actor.email,
      name: data?.full_name ?? actor.name,
      role: data?.role ?? actor.role,
      organizationId: data?.organization_id ?? actor.organizationId,
      organizationName: actor.organizationName,
      organizationSlug: actor.organizationSlug,
      organizationVettingStatus: actor.organizationVettingStatus,
      preferredLang: data?.preferred_lang ?? actor.preferredLang,
    },
  });
}
