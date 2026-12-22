import { NextResponse } from "next/server";
import { getAnonClient } from "@/lib/amplify-server";
import {
  verifyLedgerChainSlice,
  type LedgerEventRow,
} from "@/lib/ledger/chain";
import { getPublicKeyPem } from "@/lib/ledger/signer";

/**
 * GET /api/v1/ledger/verify
 *
 * Public cryptographic ledger verifier.
 * - Optional `?certificateHash=<sha256>`: returns the matching append-only
 *   ledger event, full entity event timeline (PLEDGE_LOGGED -> PROOF_SUBMITTED
 *   -> PROOF_VERIFIED / ADMIN_OVERRIDE), and Sigstore Rekor anchor checkpoint.
 * - Optional `?limit=<1..200>`: verifies the latest N events in the hash chain.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const certificateHash = searchParams.get("certificateHash")?.trim() || null;
  const limitRaw = Number(searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(200, Math.floor(limitRaw)))
    : 50;

  const anon = getAnonClient();

  let publicKeyPem: string | null = null;
  let activeSigningKeyId: string | null = null;
  try {
    const keyInfo = await getPublicKeyPem();
    publicKeyPem = keyInfo.publicKeyPem;
    activeSigningKeyId = keyInfo.signingKeyId;
  } catch {
    // Still verify hash-chain continuity even if KMS key isn't configured
  }

  const [countRes, latestEventsRes, latestAnchorsRes] = await Promise.all([
    anon
      .from("ledger_events")
      .select("seq", { count: "exact", head: true }),
    anon
      .from("ledger_events")
      .select("*")
      .order("seq", { ascending: false })
      .limit(limit),
    anon
      .from("ledger_anchors")
      .select("*")
      .order("to_seq", { ascending: false })
      .limit(10),
  ]);

  if (latestEventsRes.error) {
    return NextResponse.json(
      { error: `Failed to read cryptographic ledger: ${latestEventsRes.error.message}` },
      { status: 500 }
    );
  }

  const recentEvents = ((latestEventsRes.data ?? []) as LedgerEventRow[]).sort(
    (a, b) => Number(a.seq) - Number(b.seq)
  );
  const totalEvents = countRes.count ?? recentEvents.length;
  const headEvent =
    recentEvents.length > 0 ? recentEvents[recentEvents.length - 1] : null;
  const anchors = latestAnchorsRes.data ?? [];
  const latestAnchor = anchors[0] ?? null;

  // Check if we need the predecessor row of recentEvents[0] for boundary continuity
  let expectedInitialPrevHash: string | undefined;
  if (recentEvents.length > 0 && Number(recentEvents[0].seq) > 1) {
    const { data: prevRow } = await anon
      .from("ledger_events")
      .select("entry_hash")
      .eq("seq", Number(recentEvents[0].seq) - 1)
      .maybeSingle();
    if (prevRow?.entry_hash) {
      expectedInitialPrevHash = prevRow.entry_hash;
    }
  }

  const chainCheck = verifyLedgerChainSlice({
    events: recentEvents,
    publicKeyPem,
    expectedInitialPrevHash,
  });

  // Certificate-specific lookup & full append-only timeline
  let targetEvent: LedgerEventRow | null = null;
  let timeline: LedgerEventRow[] = [];
  let matchingAnchor: (typeof anchors)[number] | null = null;
  let targetVerification: ReturnType<typeof verifyLedgerChainSlice> | null =
    null;

  if (certificateHash) {
    const { data: certEvents } = await anon
      .from("ledger_events")
      .select("*")
      .eq("certificate_hash", certificateHash)
      .order("seq", { ascending: true });

    const matches = (certEvents ?? []) as LedgerEventRow[];
    targetEvent = matches.length > 0 ? matches[matches.length - 1] : null;

    if (targetEvent) {
      const entityId = targetEvent.entity_id;
      const needRequestId =
        typeof targetEvent.payload?.needRequestId === "string"
          ? targetEvent.payload.needRequestId
          : null;

      const [entityEventsRes, pledgeEventsRes, anchorRes] = await Promise.all([
        anon
          .from("ledger_events")
          .select("*")
          .eq("entity_id", entityId)
          .order("seq", { ascending: true }),
        needRequestId
          ? anon
              .from("ledger_events")
              .select("*")
              .eq("event_type", "PLEDGE_LOGGED")
              .contains("payload", { needRequestId })
              .order("seq", { ascending: true })
          : Promise.resolve({ data: [] }),
        anon
          .from("ledger_anchors")
          .select("*")
          .gte("to_seq", targetEvent.seq)
          .order("to_seq", { ascending: true })
          .limit(1)
          .maybeSingle(),
      ]);

      const combinedMap = new Map<number, LedgerEventRow>();
      for (const e of [
        ...((pledgeEventsRes.data ?? []) as LedgerEventRow[]),
        ...((entityEventsRes.data ?? []) as LedgerEventRow[]),
      ]) {
        combinedMap.set(Number(e.seq), e);
      }
      timeline = Array.from(combinedMap.values()).sort(
        (a, b) => Number(a.seq) - Number(b.seq)
      );
      matchingAnchor = anchorRes.data ?? null;

      targetVerification = verifyLedgerChainSlice({
        events: [targetEvent],
        publicKeyPem,
      });
    }
  }

  return NextResponse.json({
    ok: chainCheck.ok && (targetVerification ? targetVerification.ok : true),
    totalEvents,
    checkedCount: chainCheck.checkedCount,
    brokenLinks: chainCheck.brokenLinks,
    invalidSignatures: chainCheck.invalidSignatures,
    payloadMismatches: chainCheck.payloadMismatches,
    failures: chainCheck.failures,
    headSeq: headEvent ? Number(headEvent.seq) : 0,
    headHash: headEvent?.entry_hash ?? null,
    signingKeyId: headEvent?.signing_key_id ?? activeSigningKeyId,
    publicKeyUrl: "/.well-known/trust-key.pem",
    latestAnchor: latestAnchor
      ? {
          id: latestAnchor.id,
          fromSeq: Number(latestAnchor.from_seq),
          toSeq: Number(latestAnchor.to_seq),
          headHash: latestAnchor.head_hash,
          anchorProvider: latestAnchor.anchor_provider,
          externalLogIndex:
            latestAnchor.external_log_index !== null
              ? Number(latestAnchor.external_log_index)
              : null,
          externalEntryUuid: latestAnchor.external_entry_uuid,
          externalVerifyUrl: latestAnchor.external_verify_url,
          anchoredAt: latestAnchor.anchored_at,
        }
      : null,
    certificateLedger: certificateHash
      ? {
          found: Boolean(targetEvent),
          event: targetEvent,
          verification: targetVerification,
          anchor: matchingAnchor
            ? {
                id: matchingAnchor.id,
                fromSeq: Number(matchingAnchor.from_seq),
                toSeq: Number(matchingAnchor.to_seq),
                headHash: matchingAnchor.head_hash,
                anchorProvider: matchingAnchor.anchor_provider,
                externalLogIndex:
                  matchingAnchor.external_log_index !== null
                    ? Number(matchingAnchor.external_log_index)
                    : null,
                externalEntryUuid: matchingAnchor.external_entry_uuid,
                externalVerifyUrl: matchingAnchor.external_verify_url,
                anchoredAt: matchingAnchor.anchored_at,
              }
            : null,
          timeline,
        }
      : undefined,
    checkedAt: new Date().toISOString(),
  });
}
