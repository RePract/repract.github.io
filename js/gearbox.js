// Layered teardown of the gearbox: the model explodes into its eight layers, then each task shows the part it
// installs dropping into the stack that is already there. Parts and pre-assembled sets follow the task package.
import * as THREE from "three";
import { gearbox, studio, orbit } from "./parts.js";

const stage = document.getElementById("gearbox-stage");
const steps = [...document.querySelectorAll(".task-steps li")];
const labelBox = document.getElementById("gearbox-labels");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

const BL = ["bearing_lower_0", "bearing_lower_1", "bearing_lower_2"];
const SH = ["shaft_0", "shaft_1", "shaft_2"];
const BU = ["bearing_upper_0", "bearing_upper_1", "bearing_upper_2"];
const STAGE1 = ["input_pinion", "intermediate_wheel", "output_spacer"];
const STAGE2 = ["input_spacer", "intermediate_pinion", "output_wheel"];
// bottom to top: name, parts, lift in the exploded view (mm), height of the label anchor when assembled (mm)
const LAYERS = [
  ["Housing", ["base"], 0, 6],
  ["Lower bearings ×3", BL, 16, 5.5],
  ["Shafts ×3", SH, 34, 33],
  ["Gear stage 1", STAGE1, 96, 15.5],
  ["Gear stage 2", STAGE2, 124, 26],
  ["Cover", ["lid"], 172, 26],
  ["Upper bearings ×3", BU, 216, 37.5],
  ["Retainer plate", ["bearing_retainer"], 242, 42.5],
];
const LIFT = {};
LAYERS.forEach(([, parts, lift]) => parts.forEach((p) => (LIFT[p] = lift)));
const ALL = Object.keys(LIFT);
const upTo = (name) => ALL.slice(0, ALL.indexOf(name));

// what each scroll step shows. pre: parts already in place; move: the part being installed and its hover height (mm).
// label, at: name tag for the moving part, its x position and how far to the side the tag sits (mm).
// wide: on a narrow stage the camera backs off until this aspect ratio fits; shift: slide the model left, as a share of the width
const VIEWS = [
  { mode: "assembled", z: 25, dist: 275, el: 26 },
  { mode: "exploded", z: 146, dist: 690, el: 10, wide: 0.55, shift: 0.14 },
  { pre: ["base", "bearing_lower_1", "bearing_lower_2"], move: "bearing_lower_0", hover: 30, label: "Bearing", at: [-30, 18], x: -10, z: 16, dist: 255, el: 34 },
  { pre: ["base", ...BL, "shaft_1", "shaft_2"], move: "shaft_0", hover: 46, label: "Shaft", at: [-30, 12], x: -8, z: 42, dist: 325, el: 22 },
  { pre: ["base", ...BL, ...SH, "input_pinion", "intermediate_wheel", "input_spacer"], move: "output_spacer", hover: 66, label: "Bushing", at: [30, 12], x: 8, z: 42, dist: 305, el: 24 },
  { pre: upTo("lid"), move: "lid", hover: 64, z: 52, dist: 325, el: 20 },
  { pre: upTo("bearing_retainer"), move: "bearing_retainer", hover: 34, z: 44, dist: 290, el: 28 },
  { mode: "assembled", z: 25, dist: 275, el: 26 },
];

const ACCENT = new THREE.Color(0x4f7dff);

let view;
try {
  view = studio();
} catch {
  stage.classList.add("failed");
}

if (view) {
  const { renderer, scene, camera } = view;
  stage.prepend(renderer.domElement);

  const parts = {}; // name -> { node, mat, base, z, op, glow }

  const labels = LAYERS.map(([name]) => {
    const n = document.createElement("span");
    n.className = "gb-label";
    n.textContent = name;
    labelBox.append(n);
    return n;
  });
  const moveLabel = document.createElement("span");
  moveLabel.className = "gb-label gb-move";
  labelBox.append(moveLabel);

  let step = 0, az = 0.65, dragging = false, lastX = 0, running = false, t0 = performance.now(), last = t0;
  const cur = { x: 0, z: 25, dist: 275, el: 26, labels: 0, shift: 0 };

  const target = (name, v, phase) => {
    const hw = !(name in LIFT);
    if (v.mode === "assembled") return { z: 0, op: 1, glow: 0 };
    if (v.mode === "exploded") return { z: hw ? 0 : LIFT[name], op: hw ? 0 : 1, glow: 0 };
    if (name === v.move) {
      // hover, drop, rest, lift back
      const e = phase < 0.3 ? 0 : phase < 0.62 ? ease((phase - 0.3) / 0.32) : phase < 0.9 ? 1 : 1 - ease((phase - 0.9) / 0.1);
      return { z: v.hover * (1 - e), op: 1, glow: 1 - 0.75 * e, direct: true };
    }
    return { z: 0, op: v.pre.includes(name) ? 1 : 0, glow: 0 };
  };
  const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    for (const el of [...labels, moveLabel]) el.w = el.offsetWidth;
  };
  new ResizeObserver(resize).observe(stage);
  resize();
  document.fonts.ready.then(resize);

  const v3 = new THREE.Vector3();
  const place = (el, yMm, show, xMm = 0, sideMm = 64) => {
    const w = stage.clientWidth, h = stage.clientHeight;
    v3.set(xMm, yMm, 0).project(camera);
    const pxPerMm = h / 2 / (Math.tan((camera.fov * Math.PI) / 360) * cur.dist);
    const x = Math.min(w - el.w, ((v3.x + 1) / 2) * w + sideMm * pxPerMm);
    el.style.transform = `translate(${x}px, ${((1 - v3.y) / 2) * h}px) translateY(-50%)`;
    el.style.opacity = show;
  };

  const frame = (now) => {
    if (!running) return;
    // smoothing is per second, not per frame, so it runs the same at any refresh rate
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const toward = (rate) => (calm ? 1 : 1 - Math.exp(-rate * dt));
    const v = VIEWS[step], k = toward(5.5);
    const phase = calm ? 0.75 : (((now - t0) / 4200) % 1);
    for (const [name, p] of Object.entries(parts)) {
      const t = target(name, v, phase);
      p.z += (t.z - p.z) * (t.direct ? toward(14) : k);
      p.op += (t.op - p.op) * toward(8);
      p.glow += (t.glow - p.glow) * toward(10);
      p.node.position.z = p.z / 1000;
      p.node.visible = p.op > 0.01;
      p.mat.opacity = p.op;
      p.mat.transparent = p.op < 0.99;
      p.mat.depthWrite = p.op > 0.5;
      p.mat.color.copy(p.base).lerp(ACCENT, 0.55 * p.glow);
      p.mat.emissive.copy(ACCENT).multiplyScalar(0.55 * p.glow);
    }
    // back off on a narrow stage so the model still fits
    const fit = Math.max(1, (v.wide || 0.86) / camera.aspect);
    cur.dist += (v.dist * fit - cur.dist) * k;
    for (const key of ["z", "el"]) cur[key] += (v[key] - cur[key]) * k;
    cur.x += ((v.x || 0) - cur.x) * k;
    cur.shift += ((v.shift || 0) - cur.shift) * k;
    const w = stage.clientWidth, h = stage.clientHeight;
    camera.setViewOffset(w, h, cur.shift * w, 0, w, h);
    cur.labels += ((v.mode === "exploded" ? 1 : 0) - cur.labels) * toward(6);
    if (!dragging && !calm) az += 0.13 * dt;
    const el = (cur.el * Math.PI) / 180;
    orbit(camera, cur.x, cur.z, cur.dist, az, el);
    renderer.render(scene, camera);
    LAYERS.forEach(([, , lift, anchor], i) => place(labels[i], anchor + lift * Math.min(1, cur.labels * 1.2), cur.labels));
    if (v.label) place(moveLabel, LAYERS.find(([, ps]) => ps.includes(v.move))[3] + parts[v.move].z, 1, ...v.at);
    else moveLabel.style.opacity = 0;
    requestAnimationFrame(frame);
  };

  gearbox().then(({ pivot, parts: loaded }) => {
    for (const [name, p] of Object.entries(loaded)) parts[name] = { ...p, z: 0, op: 1, glow: 0 };
    scene.add(pivot);
    stage.classList.add("ready");
    new IntersectionObserver((seen) => {
      const e = seen[seen.length - 1]; // several updates can arrive at once; the newest holds
      const was = running;
      running = e.isIntersecting;
      if (running && !was) { last = performance.now(); requestAnimationFrame(frame); }
    }).observe(stage);
  }, () => stage.classList.add("failed"));

  // drag to turn
  stage.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener("pointermove", (e) => { if (dragging) { az -= (e.clientX - lastX) * 0.008; lastX = e.clientX; } });
  for (const type of ["pointerup", "pointercancel"]) stage.addEventListener(type, () => (dragging = false));

  // the step in the middle of the viewport drives the model
  const setStep = (k) => {
    if (k !== step) t0 = performance.now();
    step = k;
    if (VIEWS[k].label) { moveLabel.textContent = VIEWS[k].label; moveLabel.w = moveLabel.offsetWidth; }
    steps.forEach((li) => li.classList.toggle("active", +li.dataset.step === k));
  };
  const watcher = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) setStep(+e.target.dataset.step);
  }), { rootMargin: matchMedia("(max-width: 980px)").matches ? "-66% 0px -32% 0px" : "-48% 0px -48% 0px" });
  steps.forEach((li) => watcher.observe(li));
  setStep(0);
} else {
  steps.forEach((li) => li.classList.add("active"));
}
