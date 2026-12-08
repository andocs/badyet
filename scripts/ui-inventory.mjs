#!/usr/bin/env node
/*
 * Screenshots every screen and pop-up of a local app filled with sample data into docs/ui/inventory/.
 *   node scripts/ui-inventory.mjs http://localhost:3100
 * A separate browser window opens. From the moment the app shows, every request that could write is aborted.
 * The temporary browser profile (and so the sign-in) is deleted at the end.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const OUT = path.resolve("docs/ui/inventory");
// Made-up data only (docs/ui/README.md): the app must be a local instance filled with samples.
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(process.argv[2] ?? "")) {
  console.error("Give the address of a local app running on sample data, like http://localhost:3100. Production is never captured.");
  process.exit(1);
}
const PORT = 9333;
const BROWSERS = [
  "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
];
const ROUTES = ["/", "/inbox", "/accounts", "/budget", "/pay", "/pay-checklist", "/installments", "/bonuses", "/funds", "/forecast", "/lending", "/rules", "/settings", "/history"];
const SIZES = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } };
const log = (m) => console.log(`${new Date().toTimeString().slice(0, 8)} ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const exe = BROWSERS.find((b) => fs.existsSync(b));
if (!exe) throw new Error("No Brave, Edge or Chrome found.");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ui-inventory-"));
const child = spawn(exe, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--new-window", process.argv[2] ?? "about:blank"], { detached: false, stdio: "ignore" });

let browser;
for (let i = 0; i < 40 && !browser; i += 1) browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => sleep(500).then(() => undefined));
if (!browser) throw new Error("Could not reach the browser.");
const context = browser.contexts()[0];
log("waiting for you to open your app and sign in (20 minutes)");
let page;
for (let i = 0; i < 600 && !page; i += 1) {
  for (const p of context.pages()) if (p.url().startsWith("http") && (await p.locator(".v13 .v-app").count().catch(() => 0)) > 0) page = p;
  if (!page) await sleep(2000);
}
if (!page) { log("nobody signed in"); child.kill(); process.exit(2); }
const origin = new URL(page.url()).origin;
log(`signed in at ${origin}: writes are now blocked`);

let blocked = 0;
await context.route("**/*", (r) => (["GET", "HEAD", "OPTIONS"].includes(r.request().method()) ? r.continue() : ((blocked += 1), r.abort())));
page.on("dialog", (d) => d.dismiss().catch(() => {}));
for (const p of context.pages()) if (p !== page) await p.close().catch(() => {});

const index = [];
const shot = async (file, target = page) => {
  fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  await page.bringToFront();
  return target.screenshot({ path: path.join(OUT, file), timeout: 12000, animations: "disabled", ...(target === page ? { fullPage: true } : {}) }).then(() => true).catch(() => false);
};
const go = (route) => page.goto(origin + route, { waitUntil: "networkidle", timeout: 30000 }).catch(() => null);
const press = async (name) => {
  await go("/accounts");
  for (let i = 0; i < 3; i += 1) {
    const isOn = await page.evaluate((n) => (n === "dark" ? document.documentElement.dataset.theme === "dark" : false), name);
    if (isOn) return;
    await page.locator("button", { hasText: "Theme" }).first().click().catch(() => {});
  }
};

await page.setViewportSize(SIZES.desktop);
await press("dark");
// Amounts stay masked in the pictures.
await page.locator("button", { hasText: /^\s*Hide amounts\s*$/ }).first().click({ timeout: 2000 }).catch(() => {});

for (const [size, viewport] of Object.entries(SIZES)) {
  await page.setViewportSize(viewport);
  for (const route of ROUTES) {
    const res = await go(route);
    if (!res || res.status() >= 400) continue;
    const file = `screens/${size}${route === "/" ? "-now" : route.replace(/\//g, "-")}.png`;
    if (await shot(file)) { index.push([file, `${route} (${size})`]); log(file); }
  }
}

// Pop-ups: how to open each one.
const btn = (text) => page.locator("main button:visible", { hasText: text }).first();
const inDialog = (text) => page.locator("dialog[open] button:visible", { hasText: text }).first();
const inboxRow = () => page.locator("main li button:visible, main button.v-row:visible, main .v-list button:visible").first();
const budgetRow = () => page.locator("main .v-bl:visible, main tbody tr:visible").first();
const POPUPS = [
  ["quick-add", "/", ["key:n"]],
  ["inbox-item", "/inbox", [inboxRow]],
  ["inbox-edit", "/inbox", [inboxRow, () => inDialog(/^Edit$/)]],
  ["move-money", "/accounts", [() => btn("Move money")]],
  ["reconcile", "/accounts", [() => btn("Reconcile with real balance")]],
  ["add-account", "/accounts", [() => btn("+ Add account")]],
  ["edit-account", "/accounts", [() => btn("Edit account")]],
  ["qr-upload", "/accounts", [() => btn("Add a QR image")]],
  ["budget-line", "/budget", [budgetRow]],
  ["confirm-delete", "/budget", [budgetRow, () => inDialog(/^Delete$/)]],
  ["category", "/budget", [() => btn("+ Category")]],
  ["pool", "/budget", [() => btn("New pool")]],
  ["bonus-edit", "/bonuses", [() => page.locator('main button[aria-label^="Edit"]:visible').first()]],
  ["bonus-received", "/bonuses", [() => btn("Mark received")]],
  ["loan-plan", "/installments", [() => btn("Add a plan")]],
  ["pick-apps", "/rules", [() => btn("+ App")]],
  ["pick-senders", "/rules", [() => btn("+ Sender")]],
];
const open = page.locator("dialog[open]");
for (const [size, viewport] of Object.entries(SIZES)) {
  await page.setViewportSize(viewport);
  for (const [name, route, steps] of POPUPS) {
    await go(route);
    let ok = true;
    for (const step of steps) {
      if (step === "key:n") await page.keyboard.press("n");
      else ok = await step().click({ timeout: 3500 }).then(() => true).catch(() => false);
      if (!ok) break;
      await page.waitForTimeout(500);
    }
    const file = `popups/${size}-${name}.png`;
    ok = ok && (await open.count()) > 0 && (await shot(file, open.last()));
    if (ok) index.push([file, `${name} on ${route} (${size})`]);
    log(`${file}: ${ok ? "ok" : "not found"}`);
  }
}

fs.writeFileSync(path.join(OUT, "INDEX.md"), `# UI inventory, ${new Date().toISOString().slice(0, 10)}\nSample data only. Phone app screenshots go in phone/ by hand.\n\n${index.map(([f, w]) => `- ${f}: ${w}`).join("\n")}\n`);
fs.mkdirSync(path.join(OUT, "phone"), { recursive: true });
log(`done: ${index.length} pictures, ${blocked} writes blocked`);
await browser.close().catch(() => {});
child.kill();
await sleep(2000);
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
log("sign-in removed");
process.exit(0);
