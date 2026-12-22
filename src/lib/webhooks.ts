import crypto from "node:crypto";
import { getServiceClient } from "@/lib/amplify-server";
import { normalizePolicyPack, type PolicyPack } from "@/lib/policy-packs";
import type { AuditStatus } from "@/lib/schemas";

export type WebhookEventType =
  | "verification.verified"
  | "verification.flagged"
  | "verification.needs_review";

export interface GeneratedWorkspaceApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
  webhookSecret: string;
}

export interface AuthenticatedApiKeyContext {
  apiKeyId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  orgRegionPublic: string;
  policyPack: PolicyPack;
  vettingStatus: string;
  webhookUrl: string | null;
  webhookSecret: string | null;
}

/**
 * Generates a cryptographically strong workspace API key (`mlg_live_...`)
 * and HMAC webhook signing secret (`whsec_...`).
 * Plaintext `rawKey` is returned ONCE to the caller and NEVER stored in PostgreSQL.
 */
export function generateWorkspaceApiKey(): GeneratedWorkspaceApiKey {
  const tokenBytes = crypto.randomBytes(24).toString("hex");
  const rawKey = `mlg_live_${tokenBytes}`;
  const keyPrefix = rawKey.slice(0, 17); // e.g., mlg_live_a1b2c3d4
  const keyHash = hashApiKey(rawKey);
  const webhookSecret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
  return { rawKey, keyPrefix, keyHash, webhookSecret };
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey.trim()).digest("hex");
}

export function verifyApiKeyHash(rawKey: string, storedHash: string): boolean {
  const candidate = hashApiKey(rawKey);
  if (candidate.length !== storedHash.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(candidate, "hex"),
    Buffer.from(storedHash, "hex")
  );
}

export function auditStatusToWebhookEvent(
  status: AuditStatus
): WebhookEventType {
  if (status === "VERIFIED") return "verification.verified";
  if (status === "FLAGGED") return "verification.flagged";
  return "verification.needs_review";
}

/**
 * Signs a webhook JSON payload with HMAC-SHA256 (`sha256=<hex>`).
 */
export function signWebhookPayload(
  rawBody: string,
  webhookSecret: string
): string {
  const digest = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");
  return `sha256=${digest}`;
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  webhookSecret: string
): boolean {
  const expected = signWebhookPayload(rawBody, webhookSecret);
  if (expected.length !== signatureHeader.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(expected, "utf8"),
    Buffer.from(signatureHeader, "utf8")
  );
}

/**
 * SSRF guard for outbound webhook and external evidence URLs.
 * Allows public https:// URLs (and http://localhost in local dev only);
 * blocks cloud metadata IPs (169.254.169.254), private RFC1918 ranges, and non-HTTP schemes.
 */
export function isSafeOutboundUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  const isDev = process.env.NODE_ENV !== "production";

  if (parsed.protocol !== "https:") {
    if (
      isDev &&
      parsed.protocol === "http:" &&
      (host === "localhost" || host === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  }

  // Block link-local / AWS IMDS / private network ranges
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^169\.254\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return false;
  }

  return true;
}

/**
 * Authenticates an incoming `/api/v1/*` request using `Authorization: Bearer mlg_live_...`
 * or `x-api-key: mlg_live_...`.
 */
export async function authenticateWorkspaceApiKey(
  request: Request
): Promise<AuthenticatedApiKeyContext | null> {
  const authHeader = request.headers.get("authorization") ?? "";
  const xApiKey = request.headers.get("x-api-key") ?? "";
  let rawKey = "";

  if (authHeader.toLowerCase().startsWith("bearer ")) {
    rawKey = authHeader.slice(7).trim();
  } else if (xApiKey.trim()) {
    rawKey = xApiKey.trim();
  }

  if (!rawKey || !rawKey.startsWith("mlg_live_") || rawKey.length < 24) {
    return null;
  }

  const keyHash = hashApiKey(rawKey);
  const service = getServiceClient();

  const { data: row, error } = await service
    .from("workspace_api_keys")
    .select(
      `
      id, organization_id, webhook_url, webhook_secret, is_active,
      organizations!inner(id, name, slug, region_public, policy_pack, vetting_status)
    `
    )
    .eq("key_hash", keyHash)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !row) return null;

  const org = Array.isArray(row.organizations)
    ? row.organizations[0]
    : row.organizations;
  if (!org) return null;

  // Fire-and-forget last_used_at update
  void service
    .from("workspace_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", row.id);

  return {
    apiKeyId: row.id,
    organizationId: row.organization_id,
    organizationName: org.name,
    organizationSlug: org.slug,
    orgRegionPublic: org.region_public,
    policyPack: normalizePolicyPack(org.policy_pack),
    vettingStatus: org.vetting_status,
    webhookUrl: row.webhook_url ?? null,
    webhookSecret: row.webhook_secret ?? null,
  };
}

/**
 * Dispatches signed HMAC-SHA256 webhooks for any active workspace key with a
 * configured `webhook_url`, and persists each delivery log to `webhook_deliveries`.
 */
export async function dispatchVerificationWebhook(params: {
  organizationId: string;
  apiKeyId?: string | null;
  proofId: string;
  auditStatus: AuditStatus;
  payload: Record<string, unknown>;
}): Promise<{ attempted: number; delivered: number }> {
  const service = getServiceClient();
  const eventType = auditStatusToWebhookEvent(params.auditStatus);

  let query = service
    .from("workspace_api_keys")
    .select("id, webhook_url, webhook_secret")
    .eq("organization_id", params.organizationId)
    .eq("is_active", true)
    .not("webhook_url", "is", null);

  if (params.apiKeyId) {
    query = query.eq("id", params.apiKeyId);
  }

  const { data: keys } = await query;
  const targets = (keys ?? []).filter(
    (k) => k.webhook_url && isSafeOutboundUrl(k.webhook_url)
  );

  if (targets.length === 0) {
    return { attempted: 0, delivered: 0 };
  }

  const envelope = {
    event: eventType,
    timestamp: new Date().toISOString(),
    data: params.payload,
  };
  const rawBody = JSON.stringify(envelope);

  let delivered = 0;

  await Promise.all(
    targets.map(async (target) => {
      const targetUrl = target.webhook_url!;
      const secret = target.webhook_secret || "maliga-default-signing-secret";
      const signature = signWebhookPayload(rawBody, secret);
      const deliveryId = crypto.randomUUID();

      let statusCode: number | null = null;
      let ok = false;
      let snippet = "";

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(targetUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "user-agent": "Maliga-Trust-Webhooks/1.0",
            "x-maliga-event": eventType,
            "x-maliga-delivery": deliveryId,
            "x-maliga-signature": signature,
          },
          body: rawBody,
          signal: controller.signal,
        });
        clearTimeout(timer);
        statusCode = res.status;
        ok = res.ok;
        snippet = (await res.text().catch(() => "")).slice(0, 240);
      } catch (err) {
        snippet =
          err instanceof Error
            ? err.message.slice(0, 240)
            : "Webhook dispatch failed";
      }

      if (ok) delivered += 1;

      await service.from("webhook_deliveries").insert({
        id: deliveryId,
        api_key_id: target.id,
        organization_id: params.organizationId,
        proof_id: params.proofId,
        event_type: eventType,
        target_url: targetUrl,
        status_code: statusCode,
        delivered: ok,
        response_snippet: snippet || null,
      });
    })
  );

  return { attempted: targets.length, delivered };
}
