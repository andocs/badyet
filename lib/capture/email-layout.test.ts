import { describe, expect, it } from "vitest";
import { htmlToLines, parseEmail } from "./email";
import { compileTemplate } from "./template";

// Made-up receipts laid out the ways an email's HTML can differ from what you see and paste.
const filler = "<div>5.0 stars</div><div>Compliments</div><table><tr><td>Fare</td><td>105.00</td></tr><tr><td>Total Paid</td><td>100.00</td></tr></table><div>Passenger</div>";
const receipt = (top: string, paid: string) => htmlToLines(`<div>Hope you enjoyed your ride!</div><div>Booking ID: A-SAMPLE12345</div>${top}${filler}${paid}`);
const layouts: Record<string, string> = {
  "table cells": receipt("<table><tr><td>Total Paid</td><td>₱100.00</td></tr></table>", "<table><tr><td>Paid by</td></tr><tr><td>Visa</td><td>1234</td><td>100.00</td></tr></table>"),
  "no real spaces": receipt("<span>Total</span><span>Paid</span><div>₱100.00</div>", "<span>Paid by</span><span>Visa</span><span>1234</span>"),
  "invisible characters": receipt("<div>Total&zwnj; Paid\u200b</div><div>₱\u200b100.00</div>", "<div>Paid&shy; by</div><div>Visa 1234</div>"),
  "hidden comments": receipt("<div>Total Paid</div><!-- <b>x</b> --><div>₱100.00</div>", "<div>Paid by</div><div>Visa 1234</div>"),
  "masked card": receipt("<div>Total Paid</div><div>₱100.00</div>", "<div>Paid by</div><div>Visa •••• 1234</div>"),
};

describe("a Grab ride receipt", () => {
  it.each(Object.entries(layouts))("is read however it is laid out: %s", (_name, text) => {
    expect(parseEmail("grab", { subject: "Your Grab E-Receipt", text })).toMatchObject({ direction: "out", amount: 10_000, accountHint: "1234", ref: "A-SAMPLE12345" });
  });
  it("is left alone when paid in cash", () => {
    expect(parseEmail("grab", { subject: "r", text: receipt("<div>Total Paid</div><div>₱100.00</div>", "<div>Paid by</div><div>Cash</div>") })).toBeNull();
  });
});

describe("{any} in your own patterns", () => {
  const match = (template: string, body: string) => {
    const c = compileTemplate(template);
    return c.ok ? (c.value.regex.exec(body)?.[1] ?? null) : "bad";
  };
  it("matches with just one space or line break around it, with much more, and at the very start", () => {
    expect(match("{any} Total Paid {amount} {any} Paid By Visa", "Total Paid ₱100.00\nPaid by Visa")).toBe("100.00");
    expect(match("{any} Total Paid {amount} {any} Paid By Visa", "x Total Paid ₱100.00 many other words Paid by Visa")).toBe("100.00");
  });
  it("still needs the words around it to be separate words", () => {
    expect(match("Paid {amount} {any} to Shop", "Paid ₱100.00to Shop")).toBeNull();
  });
});
