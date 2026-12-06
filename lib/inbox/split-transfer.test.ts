import { describe, expect, it } from "vitest";
import { fakeDb } from "@/lib/test/fake-db";
import { splitIds, splitTransfer } from "./split-transfer";
import { pairRecent } from "@/lib/capture/pairing";
import { canSplit, mergeTransfers, type Mergeable } from "./transfer-rows";

const OUT = "11111111-1111-1111-1111-111111111111";
const IN = "22222222-2222-2222-2222-222222222222";

const side = (id: string, amount: number, peer: string, over: Record<string, unknown> = {}) => ({
  id, amount, kind: "transfer", status: "confirmed", source: "notification", merchant: "Sample sender", dedupe_hash: `h-${id}`, transfer_peer_id: peer, category_id: "t", budget_line_id: null, confirmed_at: "x", pair_skip: false, occurred_at: "2026-11-30T01:00:00Z", ...over,
});
const db = (inOver: Record<string, unknown> = {}) => ({ transactions: [side(OUT, -500, IN), side(IN, 500, OUT, inOver)] as Record<string, unknown>[] });

describe("splitting a transfer", () => {
  it("sends both sides back to check as money out and money in, never to be matched again", async () => {
    const t = db();
    expect(await splitTransfer(fakeDb(t), IN)).toEqual({ ok: true, removed: false });
    expect(t.transactions[0]).toMatchObject({ kind: "expense", status: "pending", transfer_peer_id: null, category_id: null, confirmed_at: null, pair_skip: true });
    expect(t.transactions[1]).toMatchObject({ kind: "income", status: "pending", transfer_peer_id: null, pair_skip: true });
    expect(await splitIds(fakeDb(t), "2026-11-30T00:00:00Z")).toEqual(new Set([OUT, IN]));
  });
  it("is not joined again by the matching that runs after capture", async () => {
    const sent = (id: string, account_id: string, amount: number, merchant: string) => ({ id, account_id, amount, merchant, source: "notification", kind: amount < 0 ? "expense" : "income", status: "pending", pair_skip: true, occurred_at: "2026-11-30T01:00:00Z" });
    const t = {
      accounts: [{ id: "a", name: "Maya", institution: null, last4: null }, { id: "b", name: "GCash", institution: null, last4: null }],
      transactions: [sent(OUT, "a", -500, "GCash"), sent(IN, "b", 500, "Maya")] as Record<string, unknown>[],
    };
    expect(await pairRecent(fakeDb(t), Date.parse("2026-11-30T02:00:00Z"))).toBe(0);
    expect(t.transactions.map((x) => x.kind)).toEqual(["expense", "income"]);
  });
  it("removes a side the app added itself instead of leaving a transaction that never happened", async () => {
    const t = db({ merchant: null, dedupe_hash: null });
    expect(await splitTransfer(fakeDb(t), OUT)).toEqual({ ok: true, removed: true });
    expect(t.transactions[0]).toMatchObject({ kind: "expense", status: "pending" });
    expect(t.transactions[1]).toMatchObject({ status: "ignored", transfer_peer_id: null });
  });
  it("leaves alone a move you entered yourself, and anything that is not a transfer", async () => {
    const mine = db({ source: "manual" });
    expect(await splitTransfer(fakeDb(mine), OUT)).toHaveProperty("error");
    expect(mine.transactions[0]).toMatchObject({ kind: "transfer", status: "confirmed" });
    expect(await splitTransfer(fakeDb(db()), "33333333-3333-3333-3333-333333333333")).toHaveProperty("error");
  });
});

describe("one row for a transfer", () => {
  const item = (id: string, amount: number, over: Partial<Mergeable> = {}): Mergeable => ({ id, amount, kind: "transfer", status: "confirmed", account: id, source: "Notification", ...over });

  it("joins both sides, led by the side the money left, where the first one was", () => {
    const list = [item("coffee", -100, { kind: "expense" }), item("in", 500, { peerId: "out" }), item("lunch", -200, { kind: "expense" }), item("out", -500, { peerId: "in" })];
    expect(mergeTransfers(list).map((r) => [r.t.id, r.into?.id ?? null])).toEqual([["coffee", null], ["out", "in"], ["lunch", null]]);
  });
  it("joins two sides that are both still to check, so the pair is one card", () => {
    const both = [item("in", 500, { peerId: "out", status: "pending" }), item("out", -500, { peerId: "in", status: "pending" })];
    expect(mergeTransfers(both).map((r) => [r.t.id, r.into?.id ?? null])).toEqual([["out", "in"]]);
  });
  it("keeps them apart while only one is still to check, or when the other side is not listed", () => {
    const waiting = [item("in", 500, { peerId: "out", status: "pending" }), item("out", -500, { peerId: "in" })];
    expect(mergeTransfers(waiting)).toHaveLength(2);
    expect(mergeTransfers([item("out", -500, { peerId: "gone" })])).toEqual([{ t: expect.objectContaining({ id: "out" }), into: null }]);
  });
  it("offers to split only what came from messages", () => {
    const list = [item("in", 500, { peerId: "out", source: "Import" }), item("out", -500, { peerId: "in" })];
    expect(canSplit(list[1]!, list)).toBe(true);
    expect(canSplit(list[1]!, [{ ...list[0]!, source: "Added by hand" }, list[1]!])).toBe(false);
  });
});
