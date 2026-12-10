#!/usr/bin/env node
/*
 * Screenshots the Android app into docs/ui/inventory/android/, running in an emulator on MADE-UP data (scripts/sample-server.mjs).
 * No real account, server or phone is involved: the script stops if the real server address would be in the app.
 *
 * Needs once: an emulator named badyet_sample, and a debug build (mobile/android: gradlew assembleDebug). On Windows add
 * `-DCMAKE_MAKE_PROGRAM=<ninja 1.12 or newer>` to externalNativeBuild.cmake.arguments in android/app/build.gradle (long paths).
 *   node scripts/mobile-inventory.mjs [route ...]     (DEVICE=cover|open, THEME=light; --sheets for pop-ups, --keep leaves the emulator running; MSYS_NO_PATHCONV=1 in Git Bash)
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sessionCookie, startSampleServer } from "./sample-server.mjs";

const SDK = process.env.ANDROID_HOME ?? path.join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
const ADB = path.join(SDK, "platform-tools", "adb.exe");
const EMULATOR = path.join(SDK, "emulator", "emulator.exe");
const MOBILE = path.resolve("mobile");
const APK = path.join(MOBILE, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk");
// The owner's phone, a Galaxy Z Fold 3: the narrow cover screen and the unfolded main screen.
const DEVICE = { cover: "832x2268", open: "1768x2208" }[process.env.DEVICE ?? "cover"];
if (!DEVICE) throw new Error("DEVICE is cover or open");
const OUT = path.resolve(process.env.OUT ?? `docs/ui/inventory/android/${process.env.DEVICE ?? "cover"}`);
const NIGHT = process.env.THEME === "light" ? "no" : "yes";
// Pop-ups and second views: what to open, then what to tap (the text shown on the button).
const SHEETS = [
  ["account", "/accounts", "Pocket"], ["budget-line", "/plan/budget", "Groceries"], ["budget-plans", "/plan/budget", "Choose budget"], ["budget-info", "/plan/budget", "About this budget"],
  ["inbox-all", "/inbox", "All activity"], ["inbox-page-2", "/inbox", ["All activity", "Next page"]], ["planned-page-2", "/", "Next page"], ["inbox-edit", "/inbox", "Edit Coffee shop"],
  ["lend-money", "/plan/lending", "+ Lend money"], ["confirm-delete-plan", "/plan/budget", ["Choose budget", "Delete Japan trip"]], ["confirm-delete-line", "/plan/budget", ["Edit Groceries", "Delete"]], ["dropdown-open", "/plan/funds", ["+ New fund", "Linked account"]],
  ["amount-invalid", "/plan/budget", ["Edit Groceries", "1st cutoff", "type:x"]], ["date-picker", "/plan/lending", ["+ Lend money", "Lent on: 9 Dec 2026. Change"]], ["loan", "/plan/installments", "Car"], ["new-fund", "/plan/funds", "+ New fund"],
  ["forecast-years", "/plan/forecast", "Year by year"], ["new-rule", "/rules", "+ New rule"], ["paydays", "/settings", "10th and 25th"], ["bonus-edit", "/plan/bonuses", "Edit"],
  ["card-pay", "/accounts", ["Night card", "Record payment"]],
  ["holidays", "/settings", "Holidays"],
  ["night-card", "/accounts", "Night card"], ["line-dropdown", "/plan/budget", ["Groceries", "Category"]], ["dest-add", "/plan/bonuses", "+ Destination"],
  ["transfer", "/accounts", "Transfer"], ["month-picker", "/plan/budget", "November 2026"], ["payslip-tab", "/plan/salary", "Payslip builder"], ["payslip-second", "/plan/salary", ["Payslip builder", "2nd cutoff"]], ["payslip-tax", "/plan/salary", ["Payslip builder", "Change Income tax"]], ["payslip-add-line", "/plan/salary", ["Payslip builder", "+ Add line"]],
  ["allowance-edit", "/plan/salary", "Internet"], ["savings-plan-edit", "/plan/salary", ["Payslip builder", "Edit"]], ["inbox-item-sheet", "/inbox", "Change Coffee shop"], ["inbox-filter", "/inbox", ["All", "Filter"]], ["fund-edit", "/plan/funds", "Emergency"], ["bonus-line", "/plan/bonuses", "13th month"], ["raise-wizard", "/plan/salary", "+ Raise"], ["rule-new", "/rules", "+ Rule"], ["reminder-list", "/reminders", "Ben"],
];
const PKG = "com.docoats.badyet";
const API = 54399, METRO = 8081;
const ALL = ["/", "/inbox", "/add", "/accounts", "/more", "/plan/budget", "/plan/history", "/plan/salary", "/plan/checklist", "/plan/installments", "/plan/lending", "/plan/bonuses", "/plan/funds", "/plan/forecast", "/settings", "/rules"];
const keep = process.argv.includes("--keep");
// --live: open the emulator in a window with the app on made-up data and leave it running (Ctrl+C or closing the window stops it).
const live = process.argv.includes("--live");
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const routes = only.length ? only : ALL;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...args) => execFileSync(ADB, args, { encoding: "utf8", maxBuffer: 50e6, timeout: 180_000, stdio: ["ignore", "pipe", "pipe"] });
const screen = () => execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 50e6 });
const open = (url) => adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", `'${url}'`, PKG);
/** Waits until the screen has stopped loading: the server quiet for 2 seconds and two pictures one second apart the same. */
async function settled(max = 60_000, needAsk = false) {
  const started = Date.now();
  const until = started + max;
  await sleep(1500);
  let before = null;
  while (Date.now() < until) {
    // A page that has to fetch its data is not done until it has asked, and the server has then gone quiet.
    const quiet = Date.now() - lastAsk > 2000 && (!needAsk || lastAsk >= started);
    const now = screen();
    if (quiet && before && now.equals(before)) return;
    before = now;
    await sleep(1000);
  }
}
/** Taps the middle of the element that shows this text, if it is on screen. */
function tap(text) {
  adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
  const xml = adb("shell", "cat", "/sdcard/ui.xml");
  const node = xml.split("<node ").find((n) => n.includes(`text="${text}"`) || n.includes(`content-desc="${text}"`));
  const b = node && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
  if (!b) return false;
  adb("shell", "input", "tap", String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1));
  return true;
}
if (!fs.existsSync(APK)) throw new Error(`no debug build at ${APK}`);

const server = await startSampleServer(API);
// Made-up extras so the new lists have something to show: a budget plan, and enough purchases in one category for a second page.
const rest = (p, o) => fetch(`http://localhost:${API}/rest/v1/${p}`, o).then((r) => (o ? r : r.json()));
await rest("budget_plans", { method: "POST", body: JSON.stringify({ id: "90000000-0000-4000-8000-000000000001", name: "Japan trip", start_month: "2027-04-01", start_cutoff: "first", end_month: "2027-04-01", end_cutoff: "second" }) });
{
  const groceries = (await rest("categories?name=eq.Groceries"))[0];
  const [like] = await rest(`transactions?category_id=eq.${groceries.id}&order=occurred_at.desc&limit=1`);
  await rest("transactions", { method: "POST", body: JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ ...like, id: undefined, note: "pager", merchant: `Market stall ${i + 1}`, amount: -(12000 + i * 1500), occurred_at: like.occurred_at }))) });
}
// When did the app last ask the server for something? A screen is done loading once it has gone quiet.
let lastAsk = Date.now();
server.on("request", () => { lastAsk = Date.now(); });
const { access_token, refresh_token } = JSON.parse(Buffer.from(sessionCookie().value.slice("base64-".length), "base64url"));
// These win over mobile/.env, so the app can only reach the sample server (10.0.2.2 is this PC, seen from the emulator).
const env = {
  ...process.env,
  EXPO_PUBLIC_SUPABASE_URL: `http://10.0.2.2:${API}`,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: "sample",
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: "",
  EXPO_PUBLIC_SAMPLE_SESSION: JSON.stringify({ access_token, refresh_token }),
  CI: "1",
};
const metro = spawn("npx", ["expo", "start", "--dev-client", "--port", String(METRO), "--clear"], { cwd: MOBILE, env, shell: true, stdio: ["ignore", "pipe", "pipe"] });
const metroLog = [];
for (const s of [metro.stdout, metro.stderr]) s.on("data", (d) => metroLog.push(String(d)));
let emulator = null;

try {
  for (let i = 0; !(await fetch(`http://localhost:${METRO}/status`).then((r) => r.ok).catch(() => false)); i += 1) {
    if (i > 120) throw new Error(`Metro did not start:\n${metroLog.slice(-15).join("")}`);
    await sleep(1000);
  }
  // Safety check before the app ever runs: build the bundle once and look for the real server's address in it.
  const bundle = await fetch(`http://localhost:${METRO}/index.bundle?platform=android&dev=true&minify=false`).then(async (r) => {
    if (!r.ok) throw new Error(`the app did not bundle: ${(await r.text()).slice(0, 600)}`);
    return r.text();
  });
  const envFile = path.join(MOBILE, ".env");
  const real = fs.existsSync(envFile) ? /^EXPO_PUBLIC_SUPABASE_URL=["']?https?:\/\/([^/"'\r\n]+)/m.exec(fs.readFileSync(envFile, "utf8"))?.[1] : null;
  if (real && bundle.includes(real)) throw new Error("STOPPED: the real server address is in the app bundle");
  if (!bundle.includes(`10.0.2.2:${API}`)) throw new Error("STOPPED: the sample server address is not in the app bundle");
  console.log("bundle checked: made-up data server only");

  if (!/^emulator-\d+\s+device/m.test(adb("devices"))) {
    emulator = spawn(EMULATOR, ["-avd", "badyet_sample", ...(live ? [] : ["-no-window"]), "-no-audio", "-no-boot-anim", "-no-snapshot", "-gpu", "swiftshader_indirect"], { stdio: "ignore", detached: process.platform !== "win32", windowsHide: !live });
    emulator.unref();
  }
  adb("wait-for-device");
  for (let i = 0; adb("shell", "getprop", "sys.boot_completed").trim() !== "1"; i += 1) {
    if (i > 240) throw new Error("the emulator did not boot");
    await sleep(2000);
  }
  console.log("emulator ready");
  adb("shell", "cmd", "uimode", "night", NIGHT);
  adb("shell", "wm", "size", DEVICE);
  adb("shell", "wm", "density", "420");
  adb("shell", "settings", "put", "global", "window_animation_scale", "0");
  adb("shell", "settings", "put", "global", "transition_animation_scale", "0");
  adb("shell", "settings", "put", "global", "animator_duration_scale", "0");
  adb("install", "-r", "-g", APK);
  adb("reverse", `tcp:${METRO}`, `tcp:${METRO}`);
  adb("shell", "am", "force-stop", PKG);
  // The development build's own pop-up and floating gear are not part of the app: turn them off in its settings.
  const prefs = '<map><boolean name="isOnboardingFinished" value="true"/><boolean name="showsAtLaunch" value="false"/><boolean name="showFab" value="false"/></map>';
  execFileSync(ADB, ["shell", `run-as ${PKG} sh -c 'mkdir -p shared_prefs && cat > shared_prefs/expo.modules.devmenu.sharedpreferences.xml'`], { input: prefs, timeout: 60_000 });
  open(`badyet://expo-development-client/?url=${encodeURIComponent(`http://localhost:${METRO}`)}`);
  await sleep(45_000);
  fs.mkdirSync(OUT, { recursive: true });
  const showAmounts = async () => {
    open("badyet:///settings");
    await settled();
    if (tap("Amounts hidden: tap to show")) await sleep(1500);
  };
  await showAmounts();
  if (live) {
    open("badyet:///");
    console.log("LIVE: the app is running on made-up data in the emulator window. Stop this script to shut it down.");
    await new Promise(() => {});
  }
  // The card reminder pops up once a day: photograph it, then put it off.
  if (tap("Remind me tomorrow")) await sleep(1500);

  const { height, width } = (() => {
    const m = /(\d+)x(\d+)/.exec(DEVICE);
    return { width: Number(m[1]), height: Number(m[2]) };
  })();
  for (const route of process.argv.includes("--sheets") && !only.length ? [] : routes) {
    // "More" is not a page: its tab opens a sheet over whatever is showing.
    if (route === "/more") {
      open("badyet:///");
      await settled();
      adb("shell", "input", "tap", String(Math.round(width * 0.9)), String(height - 124));
      await settled(10_000);
      fs.writeFileSync(path.join(OUT, "more.png"), screen());
      adb("shell", "input", "keyevent", "KEYCODE_BACK");
      console.log(route);
      continue;
    }
    open(`badyet://${route === "/" ? "/" : route}`);
    await settled(60_000, true);
    await sleep(3000); // some screens (Forecast) work for a while after their data arrives
    const name = route === "/" ? "now" : route.slice(1).replace(/\//g, "-");
    // A long screen is photographed in steps: scroll until nothing moves.
    let before = null;
    for (let part = 1; part <= 5; part += 1) {
      const shot = screen();
      if (before && shot.length === before.length && shot.equals(before)) break;
      fs.writeFileSync(path.join(OUT, `${name}${part > 1 ? `-${part}` : ""}.png`), shot);
      before = shot;
      adb("shell", "input", "swipe", String(width / 2), String(Math.round(height * 0.75)), String(width / 2), String(Math.round(height * 0.25)), "600");
      await sleep(1200);
    }
    console.log(route);
  }
  if (process.argv.includes("--sheets")) {
    for (const [name, route, text] of SHEETS.filter(([n]) => !process.env.SHEET || process.env.SHEET.split(",").includes(n))) {
      open(`badyet://${route}`);
      await settled(60_000, true);
    await sleep(3000); // some screens (Forecast) work for a while after their data arrives
      // One tap, or several in a row (a second view inside the first).
      const taps = [text].flat();
      let found = true;
      for (const t of taps) {
        if (t.startsWith("type:")) { adb("shell", "input", "text", t.slice(5)); await sleep(1200); continue; }
        // A button below the fold: scroll down a little at a time until it shows.
        let hit = tap(t);
        for (let i = 0; i < 8 && !hit; i += 1) {
          adb("shell", "input", "swipe", String(width / 2), String(Math.round(height * 0.75)), String(width / 2), String(Math.round(height * 0.35)), "400");
          await sleep(800);
          hit = tap(t);
        }
        if (!hit) { found = false; break; }
        await settled(15_000);
      }
      if (!found) { console.log(`${name}: "${taps.join(" > ")}" not found`); continue; }
      fs.writeFileSync(path.join(OUT, `sheet-${name}.png`), screen());
      adb("shell", "input", "keyevent", "KEYCODE_BACK");
      await sleep(1500);
      console.log(`sheet-${name}`);
    }
  }
  // Dragging a fund by its handle: Emergency (first) is pulled down past Travel.
  if (process.argv.includes("--drag")) {
    open("badyet:///plan/funds");
    await settled();
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
    const xml = adb("shell", "cat", "/sdcard/ui.xml");
    const node = xml.split("<node ").find((n) => n.includes('content-desc="Reorder Emergency'));
    const b = node && /bounds="[(d+),(d+)][(d+),(d+)]"/.exec(node);
    {
      // The handle's accessibility name is not always in the dump, so fall back to where the first fund's handle is.
      const x = b ? (+b[1] + +b[3]) >> 1 : Math.round(width * 0.165), y = b ? (+b[2] + +b[4]) >> 1 : Math.round(height * 0.25);
      fs.writeFileSync(path.join(OUT, "funds-before-drag.png"), screen());
      // Not waiting for the swipe to end, so the middle of the drag can be photographed.
      const swipe = spawn(ADB, ["shell", "input", "swipe", String(x), String(y), String(x), String(y + 420), "3000"], { stdio: "ignore" });
      await sleep(1800);
      fs.writeFileSync(path.join(OUT, "funds-mid-drag.png"), screen());
      await new Promise((done) => swipe.on("exit", done));
      await settled();
      fs.writeFileSync(path.join(OUT, "funds-after-drag.png"), screen());
      console.log("drag done");
    }
  }
  // With amounts hidden (the eye at the top right), on the two screens with charts.
  if ((!only.length && !process.argv.includes("--sheets")) || process.argv.includes("--hidden")) {
    const swipe = (from, to) => adb("shell", "input", "swipe", String(width / 2), String(Math.round(height * from)), String(width / 2), String(Math.round(height * to)), "200");
    const top = async () => { for (let i = 0; i < 6; i += 1) swipe(0.3, 0.85); await sleep(1500); };
    const eye = () => adb("shell", "input", "tap", String(width - 84), "137");
    let hidden = false;
    for (const [route, name] of [["/plan/history", "plan-history-hidden"], ["/", "now-hidden"]]) {
      open(`badyet://${route}`);
      await settled(60_000, true);
    await sleep(3000); // some screens (Forecast) work for a while after their data arrives
      await top();
      if (!hidden) eye();
      hidden = true;
      await sleep(2500);
      fs.writeFileSync(path.join(OUT, `${name}.png`), screen());
      console.log(name);
    }
    await showAmounts(); // leave amounts showing
  }
} finally {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(metro.pid), "/t", "/f"]);
  else metro.kill();
  server.close();
  if (!keep) spawnSync(ADB, ["emu", "kill"]);
}
const errors = metroLog.join("").split("\n").filter((l) => /\b(ERROR|WARN)\b/.test(l));
console.log(errors.length ? `APP MESSAGES:\n${[...new Set(errors)].slice(0, 15).join("\n")}` : "no app errors");
process.exit(0);
