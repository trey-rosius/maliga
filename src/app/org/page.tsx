import React from "react";
import { getAuthenticatedActor } from "@/lib/amplify-server";
import {
  loadOrgDashboardForActor,
  type OrgDashboardPayload,
} from "@/lib/org-dashboard-data";
import OrgWorkspaceClient from "./org-workspace-client";

export const dynamic = "force-dynamic";

export default async function OrgWorkspacePage() {
  let initialDashboard: OrgDashboardPayload | null = null;
  try {
    const actor = await getAuthenticatedActor();
    if (actor && (actor.role === "ORG_STAFF" || actor.role === "ADMIN")) {
      initialDashboard = await loadOrgDashboardForActor(actor);
    }
  } catch (err) {
    console.warn("[Maliga][OrgPage] SSR preload skipped:", err);
  }

  return <OrgWorkspaceClient initialDashboard={initialDashboard} />;
}
