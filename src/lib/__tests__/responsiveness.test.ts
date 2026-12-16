import { describe, expect, it } from "vitest";
import {
  computeAvgProofHoursByOrg,
  computeResponsivenessMetrics,
  formatTurnaroundDuration,
} from "../responsiveness";

describe("Hybrid Responsiveness Rating & Proof-Turnaround Ranking", () => {
  it("computes objective average turnaround hours from pledge to verified proof", () => {
    const map = computeAvgProofHoursByOrg(
      [
        { need_request_id: "n1", created_at: "2026-12-10T08:00:00Z" },
        { need_request_id: "n2", created_at: "2026-12-10T08:00:00Z" },
      ],
      [
        {
          organization_id: "org-fast",
          need_request_id: "n1",
          audit_status: "VERIFIED",
          verified_at: "2026-12-10T20:00:00Z", // 12h
          created_at: "2026-12-10T20:00:00Z",
        },
        {
          organization_id: "org-fast",
          need_request_id: "n2",
          audit_status: "VERIFIED",
          verified_at: "2026-12-11T08:00:00Z", // 24h
          created_at: "2026-12-11T08:00:00Z",
        },
      ]
    );

    const fast = map.get("org-fast");
    expect(fast?.verifiedProofCount).toBe(2);
    expect(fast?.avgProofHours).toBe(18);
  });

  it("ranks fast-responding rated homes above newly vetted homes without shaming newcomers", () => {
    const fast = computeResponsivenessMetrics({
      responsivenessRating: 4.9,
      avgProofHours: 16,
      verifiedProofCount: 3,
    });
    const newlyVetted = computeResponsivenessMetrics({
      responsivenessRating: null,
      avgProofHours: null,
      verifiedProofCount: 0,
    });
    const slow = computeResponsivenessMetrics({
      responsivenessRating: 2.0,
      avgProofHours: 120,
      verifiedProofCount: 1,
    });

    expect(fast.tier).toBe("FAST_RESPONDER");
    expect(newlyVetted.tier).toBe("NEWLY_VETTED");
    expect(fast.rankingScore).toBeGreaterThan(newlyVetted.rankingScore);
    expect(newlyVetted.rankingScore).toBeGreaterThan(slow.rankingScore);
  });

  it("formats turnaround duration cleanly in EN and FR", () => {
    expect(formatTurnaroundDuration(18, "en")).toBe("Avg 18h proof");
    expect(formatTurnaroundDuration(72, "en")).toBe("Avg 3d proof");
    expect(formatTurnaroundDuration(18, "fr")).toBe("~18 h en moy.");
    expect(formatTurnaroundDuration(null, "en")).toBeNull();
  });
});
