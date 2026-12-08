import { describe, expect, it } from "vitest";
import { moveTo } from "./reorder";

describe("moveTo", () => {
  const ids = ["a", "b", "c"];

  it("moves a row up and down", () => {
    expect(moveTo(ids, "c", 1)).toEqual(["a", "c", "b"]);
    expect(moveTo(ids, "a", 2)).toEqual(["b", "c", "a"]);
    expect(ids).toEqual(["a", "b", "c"]);
  });

  it("stays inside the list", () => {
    expect(moveTo(ids, "b", -4)).toEqual(["b", "a", "c"]);
    expect(moveTo(ids, "b", 9)).toEqual(["a", "c", "b"]);
  });

  it("returns the same list when nothing moves", () => {
    expect(moveTo(ids, "a", -1)).toBe(ids);
    expect(moveTo(ids, "c", 3)).toBe(ids);
    expect(moveTo(ids, "b", 1)).toBe(ids);
    expect(moveTo(ids, "x", 0)).toBe(ids);
  });
});
