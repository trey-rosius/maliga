"use client";

import { createClient } from "@aws-amplifygen3/backend-client-js";
import type { Database } from "@/db.types";

let browserClient: ReturnType<typeof createClient<Database>> | undefined;

export function getBrowserBackend() {
  if (!browserClient) {
    const url =
      process.env.AMPLIFY_BACKEND_URL ||
      (typeof window !== "undefined" &&
      (window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1")
        ? "http://localhost:3001"
        : "");
    const key =
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ||
      (url.startsWith("http://localhost") ? "hpk_v1.local" : "");

    browserClient = createClient<Database>(url, key, {
      auth: {
        sessionStore: "cookie",
      },
    });
  }
  return browserClient;
}
