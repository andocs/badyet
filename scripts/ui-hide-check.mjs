#!/usr/bin/env node
/*
 * With "Hide amounts" on, looks on every web screen for a peso figure you can still read. MADE-UP data only.
 *   node scripts/ui-hide-check.mjs [screenshot-folder]
 */
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { chromium } from "playwright";
import { SAMPLE_EMAIL, sessionCookie, startSampleServer } from "./sample-server.mjs";

const API = 54399, WEB = 3116, origin = `http://localhost:${WEB}`;
const ROUTES = ["/", "/inbox", "/accounts", "/accounts/10000000-0000-4000-8000-000000000006", "/history", "/budget", "/budget?v=fut", "/pay", "/pay?tab=payslip", "/pay-checklist", "/installments", "/lending", "/bonuses", "/funds", "/forecast", "/rules", "/settings"];
const server = await startSampleServer(API);
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${API}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sample", ALLOWED_EMAIL: SAMPLE_EMAIL, NEXT_PUBLIC_SITE_URL: origin };
const app = spawn("npx", ["next", "dev", "-p", String(WEB)], { env, shell: true, stdio: "ignore" });
try {
  for (let i = 0; i < 120 && !(await fetch(`${origin}/login`).then((r) => r.status < 500).catch(() => false)); i += 1) await new Promise((r) => setTimeout(r, 1000));
  const browser = await chromium.launch();
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 900 } });
  await context.addCookies([{ ...sessionCookie(), url: origin }]);
  const page = await context.newPage();
  await page.goto(origin + "/", { waitUntil: "networkidle", timeout: 120_000 });
  await page.locator("dialog[open] button", { hasText: /tomorrow/i }).first().click({ timeout: 1500 }).catch(() => {});
  await page.getByRole("button", { name: "Hide amounts" }).first().click();
  for (const route of ROUTES) {
    await page.goto(origin + route, { waitUntil: "networkidle", timeout: 120_000 });
    await page.waitForTimeout(500);
    const leaks = await page.evaluate(() => {
      const money = /₱\s?[\d,]*\d|\b\d{1,3}(,\d{3})+(\.\d\d)?\b|\b\d+(\.\d+)?k\b/;
      const clear = (c) => c === "transparent" || /rgba\(.*,\s*0\)/.test(c);
      const found = new Set();
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) {
        const el = n.parentElement;
        if (!money.test(n.data) || el.closest("script,style,title") || !el.getClientRects().length) continue;
        const style = getComputedStyle(el);
        if (style.visibility === "hidden") continue;
        const paint = el instanceof SVGElement ? style.fill : style.webkitTextFillColor;
        if (!clear(paint)) found.add(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""}: ${n.data.trim().slice(0, 70)}`);
      }
      return [...found];
    });
    console.log(`${route}: ${leaks.length ? `\n  ${leaks.join("\n  ")}` : "nothing readable"}`);
    if (process.argv[2] && route === "/history") await page.screenshot({ path: path.join(process.argv[2], "hide-history.png") });
  }
  await browser.close();
} finally {
  server.close();
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(app.pid), "/t", "/f"]);
  else app.kill();
}
process.exit(0);
