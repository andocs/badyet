#!/usr/bin/env node
/*
 * Runs the impeccable design checker on every screen of the web app running on MADE-UP data.
 * The checker cannot sign in (and its own browser may not start), so each screen is saved as a file with its styles and scanned.
 *   node scripts/ui-design-check.mjs [out-folder]     (THEME=light for the light theme; screenshots go to the folder too)
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { SAMPLE_EMAIL, sessionCookie, startSampleServer } from "./sample-server.mjs";

const API = 54399, WEB = 3114, origin = `http://localhost:${WEB}`;
const ROUTES = ["/", "/inbox", "/accounts", "/accounts/10000000-0000-4000-8000-000000000006", "/history", "/budget", "/budget?v=fut", "/pay", "/pay?tab=payslip", "/pay/new", "/pay-checklist", "/installments", "/lending", "/bonuses", "/funds", "/forecast", "/forecast/override", "/rules", "/settings", "/setup", "/login"];
const THEME = process.env.THEME === "light" ? "light" : "dark";
const OUT = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), "badyet-design-check"));
const bin = path.resolve(".claude/skills/impeccable/scripts/impeccable").replaceAll("\\", "/");
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const server = await startSampleServer(API);
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${API}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sample", ALLOWED_EMAIL: SAMPLE_EMAIL, NEXT_PUBLIC_SITE_URL: origin };
const app = spawn("npx", ["next", "dev", "-p", String(WEB)], { env, shell: true, stdio: "ignore" });
const files = [];
try {
  for (let i = 0; i < 120 && !(await fetch(`${origin}/login`).then((r) => r.status < 500).catch(() => false)); i += 1) await new Promise((r) => setTimeout(r, 1000));
  const browser = await chromium.launch();
  for (const route of ROUTES) {
    const context = await browser.newContext({ colorScheme: THEME, viewport: { width: 1280, height: 900 } });
    if (route !== "/login") await context.addCookies([{ ...sessionCookie(), url: origin }]);
    const page = await context.newPage();
    // The app keeps its own theme choice (dark unless changed).
    await page.addInitScript((theme) => localStorage.setItem("theme", theme), THEME);
    await page.goto(origin + route, { waitUntil: "networkidle", timeout: 120_000 });
    const doc = await page.evaluate(async () => {
      let css = "";
      for (const link of document.querySelectorAll('link[rel="stylesheet"]')) css += `${await (await fetch(link.href)).text()}\n`;
      for (const style of document.querySelectorAll("style")) css += `${style.textContent}\n`;
      const body = document.body.cloneNode(true);
      body.querySelectorAll("script, style, nextjs-portal, next-route-announcer").forEach((n) => n.remove());
      const attrs = (el) => [...el.attributes].map((a) => `${a.name}="${a.value.replaceAll('"', "&quot;")}"`).join(" ");
      return `<!doctype html><html ${attrs(document.documentElement)}><head><meta charset="utf-8"><title>${document.title}</title><style>${css}</style></head><body ${attrs(document.body)}>${body.innerHTML}</body></html>`;
    });
    const name = route === "/" ? "now" : route.slice(1).replace(/[^a-z0-9]+/gi, "-");
    // Pictures for looking over: desktop and phone width.
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${name}-narrow.png`), fullPage: true });
    const file = path.join(OUT, `${route === "/" ? "now" : route.slice(1).replace(/[^a-z0-9]+/gi, "-")}.html`);
    fs.writeFileSync(file, doc);
    files.push({ route, file });
    await context.close();
  }
  await browser.close();
} finally {
  server.close();
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(app.pid), "/t", "/f"]);
  else app.kill();
}

const results = files.map(({ route, file }) => {
  const r = spawnSync("bash", [bin, "detect", "--json", file.replaceAll("\\", "/")], { encoding: "utf8", maxBuffer: 20e6 });
  let found = null;
  try { found = JSON.parse(r.stdout); } catch { console.log(`${route}: FAILED ${(r.stderr || "").slice(0, 200)}`); }
  return { route, found };
});
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
// Looked at and found false. Each needs its reason.
const KNOWN = [
  // Sheets measure 18px (desktop) and 22px (phone) of bottom padding in a browser; the checker cannot read env(safe-area-inset-bottom).
  (f) => f.antipattern === "cramped-padding" && f.snippet.includes('"v-qa"') && f.snippet.includes("on bottom"),
  // The sliding switch draws its green highlight as a separate element behind the chosen label, so the dark text sits on green.
  (f) => f.antipattern === "low-contrast" && f.snippet.includes("#04281c on #17263b"),
  // The sample budget names a group, a line and a category all "Wants"; it is the owner's naming, not repeated copy.
  (f) => f.antipattern === "repeated-container-text" && f.snippet.startsWith('"Wants"'),
];
// The same finding on several screens is listed once, with the screens it is on. Advisory notes are counted apart.
const seen = new Map();
let advisory = 0;
for (const { route, found } of results) for (const f of found ?? []) {
  if (f.severity === "advisory" || f.advisory) { advisory += 1; continue; }
  if (KNOWN.some((known) => known(f))) continue;
  const key = `[${f.antipattern}] ${f.snippet}`;
  seen.set(key, (seen.get(key) ?? new Set()).add(route));
}
for (const [key, routes] of [...seen].sort()) console.log(`${key}  <= ${[...routes].join(" ")}`);
console.log(`${seen.size} distinct findings on ${results.length} screens (${advisory} advisory notes not listed)`);
process.exit(0);
