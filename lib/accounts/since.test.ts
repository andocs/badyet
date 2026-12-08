import { describe, expect, it } from "vitest";
import { sinceCheck } from "./since";

const row = (occurred_at: string, amount: number, status: "pending" | "confirmed" | "ignored" = "confirmed") => ({ occurred_at, amount, status });

describe("sinceCheck", () => {
  const rows = [
    row("2026-01-01T00:00:00Z", -500),
    row("2026-02-02T00:00:00Z", -300),
    row("2026-02-04T00:00:00Z", 1000),
    row("2026-02-03T00:00:00Z", -200),
    row("2026-02-05T00:00:00Z", -50, "pending"),
    row("2026-02-06T00:00:00Z", -70, "ignored"),
  ];

  it("lists confirmed rows after the check, newest first, and totals money out and in", () => {
    const s = sinceCheck(rows, "2026-02-01T00:00:00Z");
    expect(s.rows.map((r) => r.amount)).toEqual([1000, -200, -300]);
    expect(s.out).toBe(-500);
    expect(s.in).toBe(1000);
    expect(s.pending).toBe(-50);
  });

  it("counts every confirmed row when no balance was ever confirmed", () => {
    expect(sinceCheck(rows, null).out).toBe(-1000);
  });

  it("gives zeros and no pending figure when there is nothing", () => {
    expect(sinceCheck([], null)).toEqual({ rows: [], out: 0, in: 0, pending: null });
  });
});
