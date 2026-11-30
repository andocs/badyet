import { describe, expect, it } from "vitest";
import { eachLineOnce, linesOfBudget, type PoolLine } from "./pools";

const line = (id: string, name: string, planId: string | null): PoolLine => ({ id, name, planId, categoryId: "c", kind: "rto" });
// A second budget is a copy of the lines, so every name is there twice; it also has one line of its own.
const lines = [line("a", "Office - Ride", null), line("a2", "Office - Ride", "p"), line("b2", "Only here", "p"), line("b3", "Only here", "q")];

describe("lines with a second budget", () => {
  it("lists one budget's lines", () => {
    expect(linesOfBudget(lines, null).map((l) => l.id)).toEqual(["a"]);
    expect(linesOfBudget(lines, "p").map((l) => l.id)).toEqual(["a2", "b2"]);
  });
  it("offers each line once", () => {
    expect(eachLineOnce(lines).map((l) => l.id)).toEqual(["a", "b2"]);
  });
});
