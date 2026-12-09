#!/usr/bin/env node
/*
 * Screenshots the Android app into docs/ui/inventory/android/, running in an emulator on MADE-UP data (scripts/sample-server.mjs).
 * No real account, server or phone is involved: the script stops if the real server address would be in the app.
 *
 * Needs once: an emulator named badyet_sample, and a debug build (mobile/android: gradlew assembleDebug). On Windows add
 * `-DCMAKE_MAKE_PROGRAM=<ninja 1.12 or newer>` to externalNativeBuild.cmake.arguments in android/app/build.gradle (long paths).
 *   node scripts/mobile-inventory.mjs [route ...]     (--keep leaves the emulator running; MSYS_NO_PATHCONV=1 in Git Bash)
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
const OUT = path.resolve("docs/ui/inventory/android");
const PKG = "com.docoats.badyet";
const API = 54399, METRO = 8081;
const ALL = ["/", "/inbox", "/add", "/accounts", "/more", "/plan/budget", "/plan/history", "/plan/salary", "/plan/checklist", "/plan/installments", "/plan/lending", "/plan/bonuses", "/plan/funds", "/plan/forecast", "/settings", "/rules"];
const keep = process.argv.includes("--keep");
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const routes = only.length ? only : ALL;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...args) => execFileSync(ADB, args, { encoding: "utf8", maxBuffer: 50e6, timeout: 180_000, stdio: ["ignore", "pipe", "pipe"] });
const screen = () => execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 50e6 });
const open = (url) => adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", `'${url}'`, PKG);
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
    emulator = spawn(EMULATOR, ["-avd", "badyet_sample", "-no-window", "-no-audio", "-no-boot-anim", "-no-snapshot", "-gpu", "swiftshader_indirect"], { stdio: "ignore", detached: process.platform !== "win32", windowsHide: true });
    emulator.unref();
  }
  adb("wait-for-device");
  for (let i = 0; adb("shell", "getprop", "sys.boot_completed").trim() !== "1"; i += 1) {
    if (i > 240) throw new Error("the emulator did not boot");
    await sleep(2000);
  }
  console.log("emulator ready");
  adb("shell", "cmd", "uimode", "night", "yes");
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
  // The card reminder pops up once a day: photograph it, then put it off.
  if (tap("Remind me tomorrow")) await sleep(1500);

  const { height, width } = (() => {
    const m = /(\d+)x(\d+)/.exec(adb("shell", "wm", "size"));
    return { width: Number(m[1]), height: Number(m[2]) };
  })();
  for (const route of routes) {
    // "More" is not a page: its tab opens a sheet over whatever is showing.
    if (route === "/more") {
      open("badyet:///");
      await sleep(22_000);
      adb("shell", "input", "tap", String(Math.round(width * 0.9)), String(Math.round(height * 0.947)));
      await sleep(3000);
      fs.writeFileSync(path.join(OUT, "more.png"), screen());
      adb("shell", "input", "keyevent", "KEYCODE_BACK");
      console.log(route);
      continue;
    }
    open(`badyet://${route === "/" ? "/" : route}`);
    await sleep(22_000); // the emulator is slow: a first load can take this long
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
  // With amounts hidden (the eye at the top right), on the two screens with charts.
  if (!only.length || process.argv.includes("--hidden")) {
    const swipe = (from, to) => adb("shell", "input", "swipe", String(width / 2), String(Math.round(height * from)), String(width / 2), String(Math.round(height * to)), "200");
    const top = async () => { for (let i = 0; i < 6; i += 1) swipe(0.3, 0.85); await sleep(1500); };
    const eye = () => adb("shell", "input", "tap", String(Math.round(width * 0.922)), String(Math.round(height * 0.0585)));
    let hidden = false;
    for (const [route, name] of [["/plan/history", "plan-history-hidden"], ["/", "now-hidden"]]) {
      open(`badyet://${route}`);
      await sleep(22_000);
      await top();
      if (!hidden) eye();
      hidden = true;
      await sleep(2500);
      fs.writeFileSync(path.join(OUT, `${name}.png`), screen());
      console.log(name);
    }
    eye(); // show amounts again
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
