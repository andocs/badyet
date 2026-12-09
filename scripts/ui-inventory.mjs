#!/usr/bin/env node
/*
 * Screenshots every screen and pop-up into docs/ui/inventory/, from the web app running on MADE-UP data
 * (scripts/sample-server.mjs). No sign-in and no real account are ever involved.
 *   node scripts/ui-inventory.mjs
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { SAMPLE_EMAIL, sample, sessionCookie, startSampleServer, USER } from "./sample-server.mjs";

const OUT = path.resolve("docs/ui/inventory");
const API = 54399;
const WEB = 3111;
const origin = `http://localhost:${WEB}`;
const SIZES = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } };
const ROUTES = ["/", "/inbox", "/accounts", "/history", "/budget", "/pay", "/pay-checklist", "/installments", "/bonuses", "/funds", "/forecast", "/lending", "/rules", "/settings", "/pay?tab=payslip", "/pay/new", "/setup", "/forecast/override"];
const log = (m) => console.log(m);

const server = await startSampleServer(API);
// These override anything in .env.local, so the app can only reach the sample server.
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${API}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sample", ALLOWED_EMAIL: SAMPLE_EMAIL, NEXT_PUBLIC_SITE_URL: origin };
const app = spawn("npx", ["next", "dev", "-p", String(WEB)], { env, shell: true, stdio: ["ignore", "pipe", "pipe"] });
const appLog = [];
for (const stream of [app.stdout, app.stderr]) stream.on("data", (d) => appLog.push(String(d)));
const stop = () => {
  server.close();
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(app.pid), "/t", "/f"]);
  else app.kill();
};

const problems = [];
try {
  for (let i = 0; ; i += 1) {
    const ok = await fetch(`${origin}/login`).then((r) => r.status < 500).catch(() => false);
    if (ok) break;
    if (i > 120) throw new Error(`the app did not start:\n${appLog.slice(-20).join("")}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  const browser = await chromium.launch();
  const context = await browser.newContext({ colorScheme: "dark" });
  await context.addCookies([{ ...sessionCookie(), url: origin }]);
  const page = await context.newPage();
  // The dev server badge is not part of the app.
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>nextjs-portal{display:none}</style>")));
  page.on("pageerror", (e) => problems.push(`${page.url()}: ${e.message.split("\n")[0]}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`${page.url()}: ${m.text().split("\n")[0].slice(0, 200)}`));

  const index = [];
  const go = (route) => page.goto(origin + route, { waitUntil: "networkidle", timeout: 120_000 }).catch(() => null);
  const shot = async (file, target) => {
    fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
    const options = { path: path.join(OUT, file), timeout: 15_000, animations: "disabled" };
    return (target ? target.screenshot(options) : page.screenshot({ ...options, fullPage: true })).then(() => true).catch(() => false);
  };
  const closeReminder = () => page.locator("dialog[open] button", { hasText: /tomorrow/i }).first().click({ timeout: 800 }).catch(() => {});

  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    for (const route of ROUTES) {
      const res = await go(route);
      if (!res || res.status() >= 400) { problems.push(`${route}: status ${res?.status() ?? "no answer"}`); continue; }
      await closeReminder();
      const file = `screens/${size}${route === "/" ? "-now" : route.replace(/\?tab=/, "-").replace(/\//g, "-")}.png`;
      if (await shot(file)) index.push([file, `${route} (${size})`]);
      log(file);
    }
    // The sample credit card has its own page.
    const card = await go("/accounts/10000000-0000-4000-8000-000000000006");
    await closeReminder();
    if (card && card.status() < 400 && (await shot(`screens/${size}-card.png`))) index.push([`screens/${size}-card.png`, `card billing (${size})`]);
  }

  const btn = (text) => page.locator("main button:visible", { hasText: text }).first();
  const inDialog = (text) => page.locator("dialog[open] button:visible", { hasText: text }).first();
  const inboxRow = () => page.locator("main li button:visible, main button.v-row:visible, main .v-list button:visible").first();
  const budgetRow = () => page.locator("main .v-bl:visible, main tbody tr:visible").first();
  const accountCard = () => page.locator("main .v-acard:visible").first();
  const anyBtn = (text) => page.locator("dialog[open] button:visible", { hasText: text }).or(page.locator("main button:visible", { hasText: text })).last();
  const POPUPS = [
    ["quick-add", "/", ["key:n"]],
    ["inbox-item", "/inbox", [inboxRow]],
    ["inbox-edit", "/inbox", [inboxRow, () => page.locator('dialog[open] [aria-label="Edit"]')]],
    // Below the widest size the details of a card open as a sheet, so the card is tapped first.
    ["move-money", "/accounts", [accountCard, () => anyBtn("Move money")]],
    ["reconcile", "/accounts", [accountCard, () => anyBtn("Reconcile")]],
    ["add-account", "/accounts", [() => btn("Add account")]],
    ["edit-account", "/accounts", [accountCard, () => anyBtn("Edit account")]],
    ["budget-line", "/budget", [budgetRow]],
    ["category", "/budget", [() => btn("+ Category")]],
    ["pool", "/budget", [() => btn("New pool")]],
    ["loan", "/installments", [() => btn(/Add a loan/)]],
  ];
  const open = page.locator("dialog[open]");
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    for (const [name, route, steps] of POPUPS) {
      await go(route);
      await closeReminder();
      let ok = true;
      for (const step of steps) {
        if (step === "key:n") await page.keyboard.press("n");
        else ok = await step().click({ timeout: 4000 }).then(() => true).catch(() => false);
        if (!ok) break;
        await page.waitForTimeout(500);
      }
      const file = `popups/${size}-${name}.png`;
      ok = ok && (await open.count()) > 0 && (await shot(file, open.last()));
      if (ok) index.push([file, `${name} on ${route} (${size})`]);
      log(`${file}: ${ok ? "ok" : "not found"}`);
    }
  }
  /* States: things only seen after a click, a wait or on a certain day. */
  const click = (locator) => locator.first().click({ timeout: 4000 });
  const text = (t) => page.locator("button:visible", { hasText: t });
  const dialog = () => open.last();
  const card = "/accounts/10000000-0000-4000-8000-000000000006";
  const quickAdd = async () => { await go("/"); await closeReminder(); await page.keyboard.press("n"); await dialog().waitFor(); await page.waitForTimeout(600); };
  const saveExpense = () => click(page.locator("dialog[open] button:visible", { hasText: /save expense/i }));
  const typeAmount = () => page.locator("dialog[open]").getByLabel(/amount/i).first().fill("250");
  const patchSettings = (values) => fetch(`http://localhost:${API}/rest/v1/user_settings?user_id=eq.${USER.id}`, { method: "PATCH", body: JSON.stringify(values) });
  const openReminders = async () => {
    await go("/");
    await page.evaluate(() => localStorage.setItem("card-reminders", JSON.stringify({ popped: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date()) })));
    await go("/");
    await click(page.locator(".v-bell"));
  };
  const rest = (path, options) => fetch(`http://localhost:${API}/rest/v1/${path}`, options).then((r) => (options ? r : r.json()));
  // Made-up extras for the list pages: a budget plan, and enough purchases in one category to need a second page.
  const PLAN = "90000000-0000-4000-8000-000000000001";
  const seedPlan = async () => {
    if ((await rest(`budget_plans?id=eq.${PLAN}`)).length) return;
    await rest("budget_plans", { method: "POST", body: JSON.stringify({ id: PLAN, name: "Japan trip", start_month: "2027-04-01", start_cutoff: "first", end_month: "2027-04-01", end_cutoff: "second" }) });
  };
  const seedPurchases = async () => {
    if ((await rest("transactions?note=eq.pager")).length) return;
    const groceries = (await rest("categories?name=eq.Groceries"))[0];
    const [like] = await rest(`transactions?category_id=eq.${groceries.id}&order=occurred_at.desc&limit=1`);
    await rest("transactions", { method: "POST", body: JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ ...like, id: undefined, note: "pager", merchant: `Market stall ${i + 1}`, amount: -(12000 + i * 1500), occurred_at: like.occurred_at }))) });
  };
  const budgetMenu = async () => { await seedPlan(); await go("/budget"); await click(page.locator(".v-planbtn")); };
  // Each returns what to photograph: a locator, or nothing for the whole window.
  const STATES = {
    "reminders-list": async () => { await go("/"); await page.evaluate(() => localStorage.setItem("card-reminders", JSON.stringify({ popped: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date()) }))); await go("/"); await click(page.locator(".v-bell")); },
    "reminder-popup": async () => { await go("/"); await page.evaluate(() => localStorage.removeItem("card-reminders")); await go("/"); await dialog().waitFor(); return dialog(); },
    "card-settings": async () => { await go(card); await closeReminder(); await click(text("Card settings")); return dialog(); },
    "card-stack-open": async () => { await quickAdd(); await click(page.locator("dialog[open] .v-csbox button")); return dialog(); },
    "lend-money": async () => { await go("/lending"); await click(text("Lend money")); },
    "dropdown-open": async () => { await go("/lending"); await click(text("Lend money")); await page.waitForTimeout(500); await click(page.locator("main .v-pk:visible").first()); },
    "new-fund": async () => { await go("/funds"); await click(text("New fund")); return (await open.count()) ? dialog() : undefined; },
    "new-bonus": async () => { await go("/bonuses"); await click(text("+ Yearly")); return (await open.count()) ? dialog() : undefined; },
    "new-rule": async () => { await go("/rules"); await click(text("New rule")); return (await open.count()) ? dialog() : undefined; },
    "field-error": async () => { await quickAdd(); await saveExpense(); return dialog(); },
    "confirm-delete": async () => { await go("/lending"); await click(page.getByRole("button", { name: /remove/i })); return dialog(); },
    "more-menu": async () => { await go("/"); await closeReminder(); await click(page.getByRole("button", { name: "More" }).or(page.getByRole("link", { name: "More" }))); },
    "loading-skeleton": async () => { await go("/"); await closeReminder(); sample.delayMs = 4000; await click(page.locator('a[href="/accounts"]:visible')); await page.waitForTimeout(900); },
    "saving": async () => { await quickAdd(); await typeAmount(); sample.delayMs = 4000; await saveExpense(); await page.waitForTimeout(900); },
    "toast-saved": async () => { await quickAdd(); await typeAmount(); await saveExpense(); await page.waitForTimeout(1500); },
    "reminder-sheet": async () => { await openReminders(); await click(page.locator(".v-remline", { hasText: /Ben/ })); return dialog(); },
    "reminder-sheet-step2": async () => { await openReminders(); await click(page.locator(".v-remline", { hasText: /Ben/ })); await click(page.locator("dialog[open] .v-rounds button")); await page.waitForTimeout(500); return dialog(); },
    "account-details": async () => { await go("/accounts"); await click(page.locator("main .v-acard:visible")); await page.waitForTimeout(600); return (await open.count()) ? dialog() : undefined; },
    "inbox-filter": async () => { await go("/inbox"); await click(page.locator(".v-find button")); },
    "inbox-filter-dates": async () => { await go("/inbox"); await click(page.locator(".v-find button")); await click(text("Pick dates")); },
    "inbox-filtered": async () => { await go("/inbox"); await click(page.locator(".v-find button")); await click(text("This month")); await page.waitForTimeout(1500); },
    "export-data": async () => { await go("/settings"); await click(text("Export your data")); return dialog(); },
    "tab-loading": async () => { await go("/pay"); sample.delayMs = 4000; await click(page.locator('a[href="/pay?tab=payslip"]:visible')); await page.waitForTimeout(900); },
    "budget-plans": budgetMenu,
    "budget-info": async () => { await seedPlan(); await go(`/budget?p=${PLAN}`); await click(page.locator(".v-binfo")); },
    "budget-new-plan": async () => { await budgetMenu(); await click(page.locator(".v-plannew")); return dialog(); },
    "budget-edit-plan": async () => { await budgetMenu(); await click(page.getByRole("button", { name: "Edit Japan trip" })); return dialog(); },
    "budget-delete-plan": async () => { await budgetMenu(); await click(page.getByRole("button", { name: "Delete Japan trip" })); return dialog(); },
    "donut-hover": async () => { await go("/history"); await page.locator(".v-hlegend button").first().hover(); },
    "planned-pager": async () => { await seedPurchases(); await go("/"); await closeReminder(); await click(page.locator("details.v-env").first().locator(".v-pager button").last()); return page.locator("details.v-env").first(); },
    "inbox-page-2": async () => { await seedPurchases(); await go("/inbox"); await click(page.getByRole("button", { name: "Next page" })); await page.waitForURL(/p=2/); await page.waitForTimeout(800); return page.locator(".v-colR"); },
    "bills-ask-account": async () => {
      await patchSettings({ pay_account_id: null });
      await go("/"); await closeReminder();
      await click(page.locator('section[aria-labelledby="bt"] .v-chk'));
      return page.locator('section[aria-labelledby="bt"]');
    },
  };
  const slow = ["loading-skeleton", "saving", "tab-loading"];
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    for (const [name, run] of Object.entries(STATES)) {
      if (name === "more-menu" && size === "desktop") continue;
      const file = `states/${size}-${name}.png`;
      const ok = await run().then(async (target) => {
        if (!slow.includes(name)) await page.waitForTimeout(500);
        fs.mkdirSync(path.join(OUT, "states"), { recursive: true });
        await (target ?? page).screenshot({ path: path.join(OUT, file), timeout: 15_000 });
        return true;
      }).catch((e) => e.message.split("\n")[0]);
      sample.delayMs = 0;
      if (ok === true) index.push([file, `${name} (${size})`]);
      log(`${file}: ${ok === true ? "ok" : ok}`);
    }
    await patchSettings({ first_payday_day: 10, second_payday_day: 25, pay_account_id: "10000000-0000-4000-8000-000000000004" });
  }
  // The money-flow pictures are taken by scripts/ui-flows.mjs; list them here too.
  const flows = path.join(OUT, "flows");
  for (const f of fs.existsSync(flows) ? fs.readdirSync(flows).sort() : []) index.push([`flows/${f}`, `${f.replace(/\.png$/, "")} (desktop, from ui-flows)`]);
  const android = path.join(OUT, "android");
  for (const f of fs.existsSync(android) ? fs.readdirSync(android, { recursive: true }).map((x) => x.replaceAll("\\", "/")).filter((x) => x.endsWith(".png")).sort() : []) index.push([`android/${f}`, `${f.replace(/.png$/, "")} (Android app, from mobile-inventory)`]);
  await browser.close();
  fs.writeFileSync(path.join(OUT, "INDEX.md"), `# UI inventory, ${new Date().toISOString().slice(0, 10)}\nMade-up data only. The Android app is captured by scripts/mobile-inventory.mjs (android/).\n\n${index.map(([f, w]) => `- ${f}: ${w}`).join("\n")}\n`);
  log(`done: ${index.length} pictures`);
} finally {
  stop();
}
log(problems.length ? `PROBLEMS (${problems.length}):\n${[...new Set(problems)].slice(0, 30).join("\n")}` : "no page errors");
process.exit(0);
