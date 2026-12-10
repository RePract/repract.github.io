// Screenshots for the promo video, taken through headless Chrome. Called by make.py.
//
//   node capture.mjs film   <film url> <out folder> <first frame> <last frame + 1>
//   node capture.mjs reason <site url> <out folder> <case id> <frames>
//
// film:   asks the film page to draw frame n (window.renderAt) and saves a 1920x1080 PNG of it.
// reason: opens the site's "One scan. Many ways back." section with one case held, steps it through its loop
//         (window.reasonAt, see js/reason3d.js) and saves the stage of each step.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";

const [mode, url, out, a, b] = process.argv.slice(2);
const FPS = 30, SCALE = 1.6; // SCALE: pixels per CSS pixel when recording the site's stage
const port = 9400 + Math.floor(Math.random() * 500);
const profile = `${out}/.chrome-${port}`;
mkdirSync(out, { recursive: true });
const chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const name = (n) => String(n).padStart(5, "0");

let target;
for (let i = 0; i < 60 && !target; i++) {
  await sleep(250);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") console.log("EXCEPTION", d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") console.log("CONSOLE", d.params.args.map((x) => x.value || x.description).join(" ").slice(0, 400));
};
const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => {
  const d = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || d.result.exceptionDetails.text);
  return d.result?.result?.value;
};
const painted = "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))";
const shot = async (file, clip) => {
  const d = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
  writeFileSync(file, Buffer.from(d.result.data, "base64"));
};
const until = async (expression, seconds) => {
  for (let i = 0; i < seconds * 4; i++) { if (await run(expression)) return; await sleep(250); }
  throw new Error("timed out waiting for: " + expression);
};

let failed = null;
try {
  await send("Page.enable");
  await send("Runtime.enable");
  if (mode === "film") {
    await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url });
    await until("window.filmReady === true", 60);
    for (let n = +a; n < +b; n++) {
      await run(`window.renderAt(${n / FPS}).then(() => ${painted})`);
      await shot(`${out}/${name(n)}.png`, { x: 0, y: 0, width: 1920, height: 1080, scale: 1 });
    }
  } else {
    const frames = +b;
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 1000, deviceScaleFactor: SCALE, mobile: false });
    await send("Page.navigate", { url: `${url}?reason=${a}@0.02` });
    await until("document.getElementById('reason')?.dataset.ready === '1' && typeof window.reasonAt === 'function'", 90);
    // no fades while recording: each screenshot must show the finished state of its step. The small recorded clip in
    // the trace is left out: it plays in real time, and without it the stage is wide enough for its text to be read.
    await run(`(() => { const s = document.createElement("style");
      s.textContent = "*, *::before, *::after { transition: none !important; animation: none !important; } .reveal { opacity: 1 !important; transform: none !important; } .trace-clip { display: none !important; }";
      document.head.append(s);
      const r = document.querySelector(".reason-stage").getBoundingClientRect();
      scrollTo(0, r.top + scrollY - (innerHeight - r.height) / 2); })()`);
    await sleep(1500);
    // centre the stage again (the page above it may have grown), then take its place in the document: the clip of a
    // screenshot is given in document coordinates
    const r = await run(`(() => { const stage = document.querySelector(".reason-stage"); let r = stage.getBoundingClientRect();
      scrollTo(0, r.top + scrollY - (innerHeight - r.height) / 2); r = stage.getBoundingClientRect();
      return [r.left + scrollX, r.top + scrollY, r.width, r.height]; })()`);
    await sleep(300);
    const clip = { x: Math.floor(r[0]), y: Math.floor(r[1]), width: Math.ceil(r[2]), height: Math.ceil(r[3]), scale: 1 };
    console.log("stage", JSON.stringify(clip), "mode", await run("document.getElementById('reason').dataset.mode || '3d'"));
    for (let n = 0; n < frames; n++) {
      const f = 0.02 + (0.975 * n) / (frames - 1);
      await run(`(window.reasonAt(${f}), ${painted})`);
      await shot(`${out}/${name(n)}.png`, clip);
    }
  }
} catch (err) {
  failed = err;
}
ws.close();
chrome.kill();
await sleep(300);
try { rmSync(profile, { recursive: true, force: true }); } catch {}
if (failed) { console.error(failed.message); process.exit(1); }
