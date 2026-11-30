import { describe, expect, it } from "vitest";
import { htmlToLines, parseEmail } from "./email";
import { readSample } from "./explain";
import type { CapturePattern } from "./patterns";

const SENTENCE = "You transferred ₱500.00 to Sample Person.";
const live = (html: string, patterns: CapturePattern[] = [], subject = "Maya") => parseEmail("maya", { subject, text: htmlToLines(html) }, patterns);

describe("live email reading matches the Rules tester", () => {
  it("reads an email carrying alert wording, as the tester does for pasted text", () => {
    expect(readSample("maya", SENTENCE, [])!.parsed).toMatchObject({ direction: "out", amount: 50_000 });
    expect(live(`<div>${SENTENCE}</div><div>Sample footer text.</div>`)).toMatchObject({ direction: "out", amount: 50_000, counterparty: "Sample Person" });
  });
  it("reads it when the email's layout breaks the sentence across lines", () => {
    expect(live("<p>You transferred\n   ₱500.00 to\n   Sample Person.</p><p>Sample footer.</p>")).toMatchObject({ amount: 50_000, counterparty: "Sample Person" });
  });
  it("uses your pattern across broken lines too", () => {
    const mine: CapturePattern[] = [{ id: "p", source: "maya", template: "You paid {amount} at {name} using card ending in {last4}", direction: "out" }];
    const pasted = "You paid PHP100.00 at SAMPLE STORE using card ending in 1234. Ref. No. abc123.";
    expect(readSample("maya", pasted, mine)!.parsed.amount).toBe(10_000);
    expect(live("<div>You paid PHP100.00 at SAMPLE STORE\nusing card<br>ending in 1234. Ref. No. abc123.</div>", mine)).toMatchObject({ amount: 10_000, counterparty: "SAMPLE STORE", accountHint: "1234" });
  });
  it("still reads nothing from an email with no money wording", () => {
    expect(live("<div>Your monthly statement is ready.</div><div>Win up to ₱500.00 this month!</div>")).toBeNull();
  });
});
