import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import { anchorLatestLedgerHead } from "@/lib/ledger/anchor";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.ANCHOR_CRON_SECRET?.trim();
  if (!secret) return false;
  const auth = request.headers.get("authorization") ?? "";
  if (!auth.toLowerCase().startsWith("bearer ")) return false;
  const token = auth.slice(7).trim();
  if (token.length !== secret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(secret));
}

export async function GET(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor || actor.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const service = getServiceClient();
  const [headRes, anchorsRes] = await Promise.all([
    service
      .from("ledger_events")
      .select("seq, entry_hash, signing_key_id, event_timestamp")
      .order("seq", { ascending: false })
      .limit(1)
      .maybeSingle(),
    service
      .from("ledger_anchors")
      .select("*")
      .order("to_seq", { ascending: false })
      .limit(15),
  ]);

  const headSeq = Number(headRes.data?.seq ?? 0);
  const anchors = anchorsRes.data ?? [];
  const lastAnchoredSeq = Number(anchors[0]?.to_seq ?? 0);

  return NextResponse.json({
    headSeq,
    headHash: headRes.data?.entry_hash ?? null,
    signingKeyId: headRes.data?.signing_key_id ?? null,
    lastAnchoredSeq,
    unanchoredCount: Math.max(0, headSeq - lastAnchoredSeq),
    anchors,
  });
}

export async function POST(request: Request) {
  const cronOk = isAuthorizedCron(request);
  if (!cronOk) {
    const actor = await getAuthenticatedActor(request);
    if (!actor || actor.role !== "ADMIN") {
      return NextResponse.json(
        {
          error:
            "Trust Ops ADMIN session or valid ANCHOR_CRON_SECRET bearer token required.",
        },
        { status: 403 }
      );
    }
  }

  const result = await anchorLatestLedgerHead();
  if (!result.anchored && result.error) {
    return NextResponse.json(result, { status: 502 });
  }
  return NextResponse.json(result, { status: result.anchored ? 201 : 200 });
}
