import { NextResponse } from "next/server";
import { getAuthenticatedActor } from "@/lib/amplify-server";
import { loadOrgDashboardForActor } from "@/lib/org-dashboard-data";

export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "ORG_STAFF or ADMIN role required." },
      { status: 403 }
    );
  }

  try {
    const payload = await loadOrgDashboardForActor(actor);
    return NextResponse.json(payload);
  } catch (err) {
    console.error("[Maliga][OrgDashboard] Load failed:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to load organization dashboard.",
      },
      { status: 503 }
    );
  }
}
