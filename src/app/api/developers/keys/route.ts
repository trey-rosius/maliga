import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import {
  generateWorkspaceApiKey,
  isSafeOutboundUrl,
} from "@/lib/webhooks";

const CreateKeySchema = z.object({
  organizationId: z.string().uuid().optional(),
  label: z.string().min(2).max(80).default("Production API Key"),
  webhookUrl: z.string().url().max(400).nullable().optional(),
});

const UpdateKeySchema = z.object({
  keyId: z.string().uuid(),
  webhookUrl: z.string().url().max(400).nullable().optional(),
  isActive: z.boolean().optional(),
  label: z.string().min(2).max(80).optional(),
});

export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ADMIN" && actor.role !== "ORG_STAFF") {
    return NextResponse.json(
      {
        error:
          "Organization Staff or Admin access required to manage workspace API keys.",
      },
      { status: 403 }
    );
  }

  const service = getServiceClient();
  const { searchParams } = new URL(request.url);
  const requestedOrgId = searchParams.get("organizationId");

  const targetOrgId =
    actor.role === "ADMIN" ? requestedOrgId : actor.organizationId;

  let keysQuery = service
    .from("workspace_api_keys")
    .select(
      "id, organization_id, label, key_prefix, webhook_url, webhook_secret, is_active, last_used_at, created_at, organizations(id, name, slug, policy_pack, region_public)"
    )
    .order("created_at", { ascending: false });

  let logsQuery = service
    .from("webhook_deliveries")
    .select(
      "id, api_key_id, organization_id, proof_id, event_type, target_url, status_code, delivered, response_snippet, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(30);

  if (targetOrgId) {
    keysQuery = keysQuery.eq("organization_id", targetOrgId);
    logsQuery = logsQuery.eq("organization_id", targetOrgId);
  }

  const orgsQuery =
    actor.role === "ADMIN"
      ? service
          .from("organizations")
          .select("id, name, slug, policy_pack, region_public, vetting_status")
          .order("name", { ascending: true })
      : actor.organizationId
        ? service
            .from("organizations")
            .select(
              "id, name, slug, policy_pack, region_public, vetting_status"
            )
            .eq("id", actor.organizationId)
        : Promise.resolve({ data: [], error: null });

  const [keysRes, logsRes, orgsRes] = await Promise.all([
    keysQuery,
    logsQuery,
    orgsQuery,
  ]);

  if (keysRes.error) {
    return NextResponse.json({ error: keysRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    keys: keysRes.data ?? [],
    deliveries: logsRes.data ?? [],
    workspaces: orgsRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ADMIN" && actor.role !== "ORG_STAFF") {
    return NextResponse.json(
      { error: "Organization Staff or Admin access required." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = CreateKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid API key request.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const organizationId =
    actor.role === "ADMIN"
      ? (parsed.data.organizationId ?? actor.organizationId)
      : actor.organizationId;

  if (!organizationId) {
    return NextResponse.json(
      { error: "Select a workspace organization first." },
      { status: 400 }
    );
  }

  const webhookUrl = parsed.data.webhookUrl?.trim() || null;
  if (webhookUrl && !isSafeOutboundUrl(webhookUrl)) {
    return NextResponse.json(
      {
        error:
          "Webhook URL must be a public HTTPS endpoint (private/link-local IPs are blocked).",
      },
      { status: 400 }
    );
  }

  const generated = generateWorkspaceApiKey();
  const service = getServiceClient();

  const { data: created, error } = await service
    .from("workspace_api_keys")
    .insert({
      organization_id: organizationId,
      label: parsed.data.label.trim(),
      key_prefix: generated.keyPrefix,
      key_hash: generated.keyHash,
      webhook_url: webhookUrl,
      webhook_secret: generated.webhookSecret,
      is_active: true,
      created_by: actor.userId,
    })
    .select(
      "id, organization_id, label, key_prefix, webhook_url, webhook_secret, is_active, created_at"
    )
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Return `rawKey` ONCE — never retrievable again after this response.
  return NextResponse.json(
    {
      apiKey: created,
      rawKey: generated.rawKey,
      webhookSecret: generated.webhookSecret,
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ADMIN" && actor.role !== "ORG_STAFF") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = UpdateKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload." },
      { status: 400 }
    );
  }

  const updates: {
    webhook_url?: string | null;
    is_active?: boolean;
    label?: string;
  } = {};
  if (parsed.data.webhookUrl !== undefined) {
    const cleanUrl = parsed.data.webhookUrl?.trim() || null;
    if (cleanUrl && !isSafeOutboundUrl(cleanUrl)) {
      return NextResponse.json(
        { error: "Webhook URL must be a public HTTPS endpoint." },
        { status: 400 }
      );
    }
    updates.webhook_url = cleanUrl;
  }
  if (parsed.data.isActive !== undefined) {
    updates.is_active = parsed.data.isActive;
  }
  if (parsed.data.label !== undefined) {
    updates.label = parsed.data.label.trim();
  }

  const service = getServiceClient();
  let query = service
    .from("workspace_api_keys")
    .update(updates)
    .eq("id", parsed.data.keyId);

  if (actor.role !== "ADMIN" && actor.organizationId) {
    query = query.eq("organization_id", actor.organizationId);
  }

  const { data, error } = await query
    .select(
      "id, organization_id, label, key_prefix, webhook_url, webhook_secret, is_active, last_used_at, created_at"
    )
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "API key not found." }, { status: 404 });
  }

  return NextResponse.json({ apiKey: data });
}

export async function DELETE(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ADMIN" && actor.role !== "ORG_STAFF") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const keyId = searchParams.get("id");
  if (!keyId || !/^[0-9a-f-]{36}$/i.test(keyId)) {
    return NextResponse.json({ error: "Invalid key id." }, { status: 400 });
  }

  const service = getServiceClient();
  let query = service.from("workspace_api_keys").delete().eq("id", keyId);
  if (actor.role !== "ADMIN" && actor.organizationId) {
    query = query.eq("organization_id", actor.organizationId);
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id: keyId });
}
