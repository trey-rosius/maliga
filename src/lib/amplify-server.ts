import { cookies } from "next/headers";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import type { Database } from "@/db.types";
import type { UserRole } from "@/lib/schemas";

export function getBackendUrl(): string {
  const url =
    process.env.AMPLIFY_BACKEND_URL ||
    (process.env.NODE_ENV !== "production" ? "http://localhost:3001" : "");
  if (!url) {
    throw new Error("AMPLIFY_BACKEND_URL environment variable is not configured.");
  }
  return url;
}

export function getPublishableKey(): string {
  const key =
    process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ||
    (process.env.NODE_ENV !== "production" ? "hpk_v1.local" : "");
  if (!key) {
    throw new Error(
      "AMPLIFY_BACKEND_PUBLISHABLE_KEY environment variable is not configured."
    );
  }
  return key;
}

/**
 * Server-only service_role client (bypasses RLS via AWS SigV4 or local loopback signing).
 * NEVER import or expose this in browser/client components.
 */
export function getServiceClient() {
  return createClient<Database>(getBackendUrl(), {
    awsCredentialsProvider: fromNodeProviderChain(),
  });
}

/**
 * Public anon client (enforces anon RLS & column-level grants).
 */
export function getAnonClient() {
  return createClient<Database>(getBackendUrl(), getPublishableKey());
}

/**
 * User-scoped client carrying a Better Auth JWT (enforces authenticated RLS).
 */
export function getUserScopedClient(jwt: string) {
  return createClient<Database>(getBackendUrl(), getPublishableKey(), {
    webTokenProvider: () => jwt,
  });
}

export interface AuthenticatedActor {
  userId: string;
  email: string | null;
  name: string | null;
  role: UserRole;
  organizationId: string | null;
  organizationName: string | null;
  organizationSlug: string | null;
  organizationVettingStatus: "PENDING" | "VERIFIED" | "SUSPENDED" | null;
  preferredLang: "en" | "fr";
}

/**
 * Resolves the signed-in user from Amplify Gen 3 Better Auth session cookies
 * (or a Bearer JWT for programmatic clients) and loads their profile role from Postgres.
 */
export async function getAuthenticatedActor(
  request?: Request
): Promise<AuthenticatedActor | null> {
  const backendUrl = getBackendUrl();
  const publishableKey = getPublishableKey();

  let userId: string | null = null;
  let email: string | null = null;
  let name: string | null = null;

  // 1. Check Authorization: Bearer <jwt> if supplied (Token mode / API clients)
  const authHeader = request?.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && !token.startsWith("hpk_") && token.split(".").length === 3) {
      // Cryptographically verify JWT signature, expiry, and revocation through the Amplify Gen 3 gateway
      const verifyRes = await fetch(`${backendUrl}/rest/profiles?select=id&limit=1`, {
        method: "GET",
        headers: {
          apikey: publishableKey,
          authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      }).catch(() => null);

      if (verifyRes?.ok) {
        try {
          const payloadB64 = token.split(".")[1];
          const decoded = JSON.parse(
            Buffer.from(payloadB64, "base64url").toString("utf8")
          ) as { sub?: string; email?: string; name?: string };
          if (decoded.sub) {
            userId = decoded.sub;
            email = decoded.email ?? null;
            name = decoded.name ?? null;
          }
        } catch {
          // Malformed JWT payload
        }
      }
    }
  }

  // 2. Fall back to Better Auth server session cookies
  if (!userId) {
    try {
      const cookieStore = await cookies();
      const serverAuth = createServerAuth({
        baseUrl: `${backendUrl}/auth`,
        publishableKey,
        cookies: cookieStore,
      });
      const { data } = await serverAuth.getUser();
      if (data?.user?.id) {
        userId = data.user.id;
        email = data.user.email ?? null;
        name = data.user.name ?? null;
      }
    } catch {
      // Request context may have no cookies (e.g. unit test or stateless call)
    }
  }

  if (!userId) return null;

  const service = getServiceClient();
  const { data: profile } = await service
    .from("profiles")
    .select("id, role, full_name, organization_id, preferred_lang")
    .eq("id", userId)
    .maybeSingle();

  if (!profile) {
    // Auto-provision default DONOR profile for newly signed-up Better Auth users
    const fullName = name || email?.split("@")[0] || "Maliga Member";
    const { data: inserted } = await service
      .from("profiles")
      .upsert(
        {
          id: userId,
          role: "DONOR",
          full_name: fullName,
          preferred_lang: "en",
        },
        { onConflict: "id" }
      )
      .select("id, role, full_name, organization_id, preferred_lang")
      .maybeSingle();

    return {
      userId,
      email,
      name: inserted?.full_name ?? fullName,
      role: (inserted?.role as UserRole) ?? "DONOR",
      organizationId: inserted?.organization_id ?? null,
      organizationName: null,
      organizationSlug: null,
      organizationVettingStatus: null,
      preferredLang: (inserted?.preferred_lang as "en" | "fr") ?? "en",
    };
  }

  let organizationName: string | null = null;
  let organizationSlug: string | null = null;
  let organizationVettingStatus: "PENDING" | "VERIFIED" | "SUSPENDED" | null = null;

  if (profile.organization_id) {
    const { data: org } = await service
      .from("organizations")
      .select("name, slug, vetting_status")
      .eq("id", profile.organization_id)
      .maybeSingle();
    if (org) {
      organizationName = org.name;
      organizationSlug = org.slug;
      organizationVettingStatus = org.vetting_status as
        | "PENDING"
        | "VERIFIED"
        | "SUSPENDED";
    }
  }

  return {
    userId,
    email,
    name: profile.full_name,
    role: profile.role as UserRole,
    organizationId: profile.organization_id,
    organizationName,
    organizationSlug,
    organizationVettingStatus,
    preferredLang: (profile.preferred_lang as "en" | "fr") ?? "en",
  };
}
