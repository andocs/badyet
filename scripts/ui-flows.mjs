#!/usr/bin/env node
/* Drives the money flows of the web app against the made-up data and checks what gets recorded.  node scripts/ui-flows.mjs */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { chromium } from "playwright";
import { SAMPLE_EMAIL, sessionCookie, startSampleServer } from "./sample-server.mjs";

const API = 54399, WEB = 3111, origin = `http://localhost:${WEB}`;
const server = await startSampleServer(API);
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${API}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sample", ALLOWED_EMAIL: SAMPLE_EMAIL, NEXT_PUBLIC_SITE_URL: origin };
const app = spawn("npx", ["next", "dev", "-p", String(WEB)], { env, shell: true, stdio: "ignore" });
const rows = (table, query = "") => fetch(`http://localhost:${API}/rest/v1/${table}?${query}`).then((r) => r.json());
const out = "docs/ui/inventory/flows";
fs.mkdirSync(out, { recursive: true });
const results = [];
const problems = [];
try {
  for (let i = 0; i < 120 && !(await fetch(`${origin}/login`).then((r) => r.status < 500).catch(() => false)); i += 1) await new Promise((r) => setTimeout(r, 1000));
  const browser = await chromium.launch();
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  await context.addCookies([{ ...sessionCookie(), url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => problems.push(e.message.split("\n")[0]));
  const dlg = page.locator("dialog[open]").last();
  const go = async (route) => { await page.goto(origin + route, { waitUntil: "networkidle", timeout: 120_000 }); await page.locator("dialog[open] button", { hasText: /tomorrow/i }).first().click({ timeout: 800 }).catch(() => {}); };
  const shot = (name) => dlg.screenshot({ path: `${out}/${name}.png`, animations: "disabled" }).catch(() => {});
  const flow = async (name, run) => {
    try { results.push(`${name}: ${await run()}`); }
    catch (e) { results.push(`${name}: FAILED ${e.message.split("\n")[0]}`); await page.screenshot({ path: `${out}/failed-${name.replace(/\W+/g, "-")}.png` }).catch(() => {}); }
  };
  const quickAdd = async () => { await go("/"); await page.keyboard.press("n"); await dlg.waitFor(); await page.waitForTimeout(800); };
  const type = (label) => dlg.getByRole("button", { name: label, exact: false }).or(dlg.getByRole("radio", { name: label })).or(dlg.getByRole("tab", { name: label })).first().click();
  const amount = () => dlg.getByLabel(/amount/i).first();

  await flow("equal split", async () => {
    const before = (await rows("transactions")).length;
    await quickAdd();
    await amount().fill("3000");
    await dlg.getByRole("switch", { name: /split/i }).or(dlg.getByRole("button", { name: /split this bill/i })).first().click();
    await page.waitForTimeout(500);
    await shot("split-people");
    const names = dlg.getByLabel(/^name$/i);
    await names.nth(0).fill("Ana");
    await dlg.getByRole("button", { name: /add person/i }).click();
    await dlg.getByLabel(/^name$/i).nth(1).fill("Ben");
    await dlg.getByRole("button", { name: /next|summary/i }).first().click();
    await page.waitForTimeout(500);
    await shot("split-summary");
    await dlg.getByRole("button", { name: /save expense/i }).click();
    await page.waitForTimeout(2500);
    const all = await rows("transactions");
    const added = all.slice(before);
    const loans = (await rows("loans")).filter((l) => ["Ana", "Ben"].includes(l.borrower) && l.amount === 100000);
    return `added ${added.length} rows [${added.map((t) => `${t.kind}:${t.amount}`).join(", ")}], new shares owed ${loans.length}`;
  });
  await flow("itemised split view", async () => {
    await quickAdd();
    await amount().fill("1400");
    await dlg.getByRole("switch", { name: /split/i }).or(dlg.getByRole("button", { name: /split this bill/i })).first().click();
    await dlg.getByRole("button", { name: /by item/i }).first().click();
    await dlg.getByRole("button", { name: /next: items|^items/i }).first().click();
    await page.waitForTimeout(500);
    await shot("split-items");
    await dlg.getByRole("button", { name: /charges/i }).first().click();
    await page.waitForTimeout(400);
    await shot("split-charges");
    return "opened";
  });
  await flow("transfer", async () => {
    const before = (await rows("transactions")).length;
    await quickAdd();
    await type("Transfer");
    await amount().fill("500");
    await page.waitForTimeout(500);
    await shot("quick-transfer");
    await dlg.getByRole("button", { name: /move money|save transfer|save/i }).last().click();
    await page.waitForTimeout(2500);
    const added = (await rows("transactions")).slice(before);
    return added.length ? `added [${added.map((t) => `${t.kind}:${t.amount}`).join(", ")}]` : `nothing added; ${(await dlg.locator('[role="alert"]').allTextContents().catch(() => [])).join(" ")}`;
  });
  await flow("payback tab", async () => { await quickAdd(); await type("Payback"); await page.waitForTimeout(600); await shot("quick-payback"); return "opened"; });
  await flow("refund tab", async () => { await quickAdd(); await type("Refund"); await page.waitForTimeout(600); await shot("quick-refund"); return "opened"; });
  await flow("inbox confirm", async () => {
    await go("/inbox");
    await page.locator("main").getByText("Coffee shop").first().click();
    await page.waitForTimeout(600);
    await shot("inbox-item");
    await dlg.getByRole("button", { name: /^wants$/i }).first().click();
    await dlg.getByRole("button", { name: /^confirm/i }).first().click();
    await page.waitForTimeout(2500);
    const [t] = await rows("transactions", "merchant=eq.Coffee shop&amount=eq.-14500&source=eq.notification");
    return t ? `now ${t.status}, category set: ${!!t.category_id}` : "row not found";
  });
  await flow("loan add", async () => {
    const before = (await rows("installment_plans")).length;
    await go("/installments");
    await page.getByRole("button", { name: /add a loan/i }).click();
    await dlg.getByLabel(/^name$/i).fill("Chair");
    await dlg.getByLabel(/price|loan amount/i).fill("12000");
    await dlg.getByRole("button", { name: /save loan/i }).click();
    await page.waitForTimeout(2500);
    return `${(await rows("installment_plans")).length - before} added, category ${(await rows("categories", "name=eq.Loans")).length === 1 ? "Loans (one)" : "duplicated or missing"}`;
  });
  await flow("itemised split save", async () => {
    const before = (await rows("transactions")).length;
    await quickAdd();
    await amount().fill("1000");
    await dlg.getByRole("switch", { name: /split/i }).or(dlg.getByRole("button", { name: /split this bill/i })).first().click();
    await dlg.getByRole("button", { name: /by item/i }).first().click();
    await dlg.getByLabel(/^name$/i).first().fill("Cara");
    await dlg.getByRole("button", { name: /next: items|^items/i }).first().click();
    await dlg.getByLabel(/^item$/i).first().fill("Meal");
    await dlg.getByLabel(/^each$/i).first().fill("1000");
    await dlg.getByRole("button", { name: /everyone/i }).first().click();
    await dlg.getByRole("button", { name: /save expense/i }).click();
    await page.waitForTimeout(2500);
    const added = (await rows("transactions")).slice(before);
    return added.length ? `added [${added.map((t) => `${t.kind}:${t.amount}`).join(", ")}]` : `nothing added; ${(await dlg.locator('[role="alert"]').allTextContents().catch(() => [])).join(" ")}`;
  });
  for (const [tab, value] of [["Payback", "400"], ["Refund", "150"]]) {
    await flow(`${tab.toLowerCase()} save`, async () => {
      const before = (await rows("transactions")).length;
      const events = (await rows("loan_events")).length;
      await quickAdd();
      await type(tab);
      await page.waitForTimeout(600);
      await amount().fill(value);
      if (tab === "Refund") await dlg.getByRole("button", { name: /^wants$/i }).or(dlg.getByRole("radio", { name: /^wants$/i })).first().click({ timeout: 3000 }).catch(() => {});
      await dlg.getByRole("button", { name: /^save/i }).last().click();
      await page.waitForTimeout(2500);
      const added = (await rows("transactions")).slice(before);
      const alerts = (await dlg.locator('[role="alert"]').allTextContents().catch(() => [])).join(" ");
      return `added [${added.map((t) => `${t.kind}:${t.amount}`).join(", ")}], loan events +${(await rows("loan_events")).length - events}${alerts ? `; message: ${alerts}` : ""}`;
    });
  }
  await browser.close();
} finally {
  server.close();
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(app.pid), "/t", "/f"]);
  else app.kill();
}
console.log(results.join("\n"));
console.log(problems.length ? `PAGE ERRORS: ${[...new Set(problems)].join(" | ")}` : "no page errors");
process.exit(0);
