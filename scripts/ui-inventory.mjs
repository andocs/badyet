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
import { SAMPLE_EMAIL, sessionCookie, startSampleServer } from "./sample-server.mjs";

const OUT = path.resolve("docs/ui/inventory");
const API = 54399;
const WEB = 3111;
const origin = `http://localhost:${WEB}`;
const SIZES = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } };
const ROUTES = ["/", "/inbox", "/accounts", "/history", "/budget", "/pay", "/pay-checklist", "/installments", "/bonuses", "/funds", "/forecast", "/lending", "/rules", "/settings"];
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
      const file = `screens/${size}${route === "/" ? "-now" : route.replace(/\//g, "-")}.png`;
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
  const POPUPS = [
    ["quick-add", "/", ["key:n"]],
    ["inbox-item", "/inbox", [inboxRow]],
    ["inbox-edit", "/inbox", [inboxRow, () => inDialog(/^Edit$/)]],
    ["move-money", "/accounts", [() => btn("Move money")]],
    ["reconcile", "/accounts", [() => btn("Reconcile")]],
    ["add-account", "/accounts", [() => btn("Add account")]],
    ["edit-account", "/accounts", [() => btn("Edit account")]],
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
  await browser.close();
  fs.writeFileSync(path.join(OUT, "INDEX.md"), `# UI inventory, ${new Date().toISOString().slice(0, 10)}\nMade-up data only. The phone app cannot be captured this way.\n\n${index.map(([f, w]) => `- ${f}: ${w}`).join("\n")}\n`);
  log(`done: ${index.length} pictures`);
} finally {
  stop();
}
log(problems.length ? `PROBLEMS (${problems.length}):\n${[...new Set(problems)].slice(0, 30).join("\n")}` : "no page errors");
process.exit(0);
