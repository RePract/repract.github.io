// Two inspection stations in 3D, on one clock. Each is our cell: the Keyence LJ-X8200 laser profiler on the
// inspection arm, and in the RePract lane the manipulation arm with its gripper, all from the cell's CAD
// (tools/export_cell_models.py). Each holds the gearbox at the cover step with the cover left tilted.
// The profiler's laser line crosses the assembly and paints how far each surface sits from where the CAD model puts it.
// "Today" sends the failed assembly down the line; RePract lifts the cover, levels it, seats it and scans again.
// A lane plays a real clip instead when assets/video/real/inspect_<lane>.mp4 exists.
import * as THREE from "three";
import { gearbox, cell, place, studio, orbit } from "./parts.js";

const root = document.getElementById("lanes");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const LOOP = 15000; // ms
// share of the loop where each phase starts: arrive, scan, verdict, act, scan again, result
const START = [0, 0.08, 0.27, 0.38, 0.65, 0.86, 1];
const NOTES = {
  today: ["An assembly comes off the line.", "A laser profiler scans it.", "The cover sits high and tilted.", "Pulled for scrap or manual rework."],
  ours: ["An assembly comes off the line.", "A laser profiler scans it.", "The cover sits high and tilted.", "The robot lifts the cover and seats it again.", "The profiler scans it again.", "Seated. The failure becomes practice for the next round."],
};
const SHOWN = ["base", "bearing_lower_0", "bearing_lower_1", "bearing_lower_2", "shaft_0", "shaft_1", "shaft_2",
  "input_pinion", "intermediate_wheel", "output_spacer", "input_spacer", "intermediate_pinion", "output_wheel", "lid"];
// cover pose: tilt about its short axis (degrees) and lift (mm). Tilted, its low end rests where it should.
const TILTED = { rot: 4.5, dz: 4.9 }, SEATED = { rot: 0, dz: 0 };
const X0 = -62, X1 = 62; // scan range along the housing, mm
const PARK = -250; // where the laser line waits, clear of the assembly
// The gripper's grasp point sits 70 mm above the claw tips. Held at 84 mm above the assembly's underside, the tips
// reach 13 mm: on the cover's sides, clear of the housing below it.
const HOLD = 84, LIFT = 26; // grasp point height on a seated cover; how far the cover is lifted
const GRASP = 8.2; // claw step (of 17) where the claws meet the cover's 50 mm sides
const LASER = 0x6a63ff; // 405 nm, as the eye sees it

const seg = (f, a, b) => Math.min(1, Math.max(0, (f - a) / (b - a)));
const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
const lerp = (a, b, u) => a + (b - a) * u;
const box = (w, h, d, color, extra = {}) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3, ...extra }));
  m.castShadow = m.receiveShadow = true;
  return m;
};

// Camera: [x, y, distance, elevation, azimuth]. The view moves between the cell seen from the front, as in the
// photo of the real one but turned enough to see the laser's fan, and a close look at the assembly.
const CELL = [30, 200, 1060, 0.17, 0.3], PART = [0, 34, 430, 0.5, 0.42], WORK = [10, 125, 720, 0.24, 0.26];
const SHOTS = {
  today: [[0, CELL], [START[2] + 0.01, CELL], [START[2] + 0.06, PART], [START[3] + 0.02, PART], [START[3] + 0.09, CELL], [1, CELL]],
  ours: [[0, CELL], [START[2] + 0.01, CELL], [START[2] + 0.06, PART], [START[3], PART], [START[3] + 0.05, WORK], [START[4] - 0.02, WORK],
    [START[4] + 0.03, CELL], [START[5] - 0.01, CELL], [START[5] + 0.05, PART], [0.985, PART], [1, PART]],
};
const shot = (keys, f) => {
  let k = 0;
  while (k < keys.length - 2 && f >= keys[k + 1][0]) k++;
  const u = ease(seg(f, keys[k][0], keys[k + 1][0]));
  return keys[k][1].map((v, i) => lerp(v, keys[k + 1][1][i], u));
};

// Adds the laser line and the deviation map to a part's material. Deviation is measured, per fragment, as the
// height above where the same point of the CAD model sits when the part is seated.
const scannable = (mat, U) => {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt; varying float vDev; uniform float uUnitX;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz; vAt.x -= uUnitX; vDev = vAt.y - position.z;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt; varying float vDev; uniform float uLaserX, uLaserOn, uScanA, uScanB, uPaint;")
      .replace("#include <dithering_fragment>", `
        float up = smoothstep(0.25, 0.7, inverseTransformDirection(normalize(vNormal), viewMatrix).y);
        vec3 map = mix(vec3(0.08, 0.78, 0.62), vec3(1.0, 0.8, 0.2), smoothstep(0.5, 3.0, abs(vDev)));
        map = mix(map, vec3(1.0, 0.24, 0.2), smoothstep(3.0, 7.0, abs(vDev)));
        float shade = dot(gl_FragColor.rgb, vec3(0.3, 0.6, 0.1));
        float scanned = step(uScanA, vAt.x) * step(vAt.x, uScanB) * up * uPaint;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, map * (0.3 + 0.85 * shade), 0.82 * scanned);
        gl_FragColor.rgb += uLaserOn * up * smoothstep(1.1, 0.0, abs(vAt.x - uLaserX)) * vec3(0.5, 0.46, 1.0) * 2.2;
        #include <dithering_fragment>`);
  };
};

const station = async (el) => {
  const kind = el.dataset.lane, ours = kind === "ours";
  const host = el.querySelector(".lane-scene");
  const { renderer, scene, camera } = studio({ shadows: 1500 });
  const { pivot, parts } = await gearbox();
  const U = { uLaserX: { value: 0 }, uLaserOn: { value: 0 }, uScanA: { value: 0 }, uScanB: { value: 0 }, uPaint: { value: 0 }, uUnitX: { value: 0 } };
  for (const [name, p] of Object.entries(parts)) {
    p.node.visible = SHOWN.includes(name);
    p.node.castShadow = p.node.receiveShadow = true;
    scannable(p.mat, U);
  }
  const lid = parts.lid.node;

  // the cell: the inspection arm always, the manipulation arm where a robot recovers
  const robot = await cell((body) => ours || body.startsWith("arm2_") || body === "bracket_scanner" || body === "lj_scanner");
  const { info, bodies } = robot;
  const scanPoses = info.scanner.poses, gripPoses = info.gripper.poses, clawPoses = info.fingers.poses;
  const scanStep = (x) => (x - info.scanner.x_mm[0]) / (info.scanner.x_mm[1] - info.scanner.x_mm[0]);
  const path = info.gripper.path_mm, above = path.findIndex(([x]) => x === 0); // the step straight above the cover
  const dropStep = (h) => above + ((path[above][1] - h) / (path[above][1] - path[path.length - 1][1])) * (path.length - 1 - above);
  const tableY = info.table_mm, ref = info.reference_height_mm, optics = info.optics;

  // the table, a mount plate under each arm, and the assembly on its plate on a belt
  // the breadboard: M6 holes on a 25 mm grid
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  const ink = tile.getContext("2d");
  ink.fillStyle = "#30343b";
  ink.fillRect(0, 0, 64, 64);
  ink.fillStyle = "#0b0d10";
  ink.beginPath();
  ink.arc(32, 32, 7.7, 0, 2 * Math.PI);
  ink.fill();
  const holes = new THREE.CanvasTexture(tile);
  holes.wrapS = holes.wrapT = THREE.RepeatWrapping;
  holes.repeat.set(3200 / 25, 2600 / 25);
  holes.colorSpace = THREE.SRGBColorSpace;
  holes.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const table = box(3200, 20, 2600, 0xffffff, { roughness: 0.8, metalness: 0.15, map: holes });
  table.position.set(0, tableY - 10, -500);
  scene.add(table, robot.pivot);
  for (const base of [scanPoses.arm2_link_base, ours && gripPoses.link_base]) {
    if (!base) continue;
    const mount = box(140, 5, 180, 0x9a9da3, { roughness: 0.45, metalness: 0.6 });
    mount.position.set(base[0][0] * 1000, tableY + 2.5, -base[0][1] * 1000);
    scene.add(mount);
  }
  const unit = new THREE.Group();
  const plate = box(176, 8, 96, 0x232830);
  plate.position.y = -4;
  unit.add(pivot, plate);
  const belt = box(2400, -8 - tableY, 118, 0x1d2228, { roughness: 0.9, metalness: 0 }); // from the table up to the plate
  belt.position.y = (tableY - 8) / 2;
  scene.add(unit, belt);

  // the laser: a fan that leaves the head 245 mm above the reference plane and widens as the datasheet says
  const windowY = ref + optics.reference_mm, half = (down) => optics.half_tan * (down + optics.apex_behind_window_mm);
  const fan = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: LASER, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  fan.geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, windowY, -half(0), 0, windowY, half(0), 0, 0, half(windowY), 0, 0, -half(windowY)], 3));
  fan.geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const slit = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 2 * half(0)), new THREE.MeshBasicMaterial({ color: 0xb8b4ff }));
  slit.position.y = windowY - 0.4;
  const beam = new THREE.Group();
  beam.add(fan, slit);
  scene.add(beam);

  const read = document.createElement("div");
  read.className = "lane-read";
  read.innerHTML = `<span>Height</span><span>Tilt</span><span>Lateral</span><b></b>`;
  host.replaceChildren(renderer.domElement, read);
  const dotEls = [...read.querySelectorAll("span")], verdictEl = read.querySelector("b");
  const note = el.querySelector(".lane-note"), chips = [...el.querySelectorAll(".lane-steps li")];
  let phase = -1;

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(host);
  resize();

  const draw = (f) => {
    const a = seg(f, START[0], START[1]), s = seg(f, START[1], START[2]), v = seg(f, START[2], START[3]);
    const d = seg(f, START[3], START[4]), r = seg(f, START[4], START[5]), e = seg(f, START[5], START[6]);
    let pose = TILTED, unitX = -560 * (1 - ease(a)), paint = 1, readOp = a;
    // the laser line: in from its park position, across the housing at constant speed, back out
    let laserX = lerp(PARK, X0, ease(seg(a, 0.45, 1))), laserOn = s > 0 && s < 1, scan = [X0, X0];
    if (s > 0) { laserX = lerp(X0, X1, s); scan = [X0, laserX]; }
    if (v > 0) laserX = lerp(X1, PARK, ease(seg(v, 0.08, 0.95)));
    let hand = 0, claws = 0; // manipulation arm: step along its path, and how far the claws have closed
    let dots = [v > 0.15 ? "fail" : "", v > 0.4 ? "fail" : "", v > 0.65 ? "ok" : ""], verdict = v > 0.8 ? "FAIL" : "";

    if (!ours) {
      unitX += 620 * ease(seg(d, 0.1, 0.75)); // down the line
      readOp = 1 - 0.5 * seg(d, 0.4, 0.9);
    } else if (d > 0) {
      // reach in, close on the cover, lift and level it, set it down, let go, leave
      const lift = ease(seg(d, 0.36, 0.52)), down = ease(seg(d, 0.52, 0.72));
      pose = { rot: lerp(TILTED.rot, 0, lift), dz: lerp(lerp(TILTED.dz, LIFT, lift), 0, down) };
      const height = d < 0.36 ? lerp(path[above][1], HOLD + TILTED.dz, ease(seg(d, 0.14, 0.27))) : d < 0.8 ? HOLD + pose.dz : lerp(HOLD, path[above][1], ease(seg(d, 0.8, 0.9)));
      hand = d < 0.14 ? above * ease(seg(d, 0, 0.14)) : d < 0.9 ? dropStep(height) : above * (1 - ease(seg(d, 0.9, 1)));
      claws = d < 0.5 ? GRASP * ease(seg(d, 0.27, 0.35)) : GRASP * (1 - ease(seg(d, 0.72, 0.8)));
      paint = 1 - seg(d, 0, 0.15);
      readOp = 1 - 0.6 * seg(d, 0, 0.2);
      if (r > 0) {
        const again = seg(r, 0.3, 1);
        laserX = again > 0 ? lerp(X0, X1, again) : lerp(PARK, X0, ease(seg(r, 0, 0.3)));
        laserOn = again > 0 && again < 1;
        scan = [X0, again > 0 ? laserX : X0];
        paint = readOp = 1;
        dots = [e > 0.1 ? "ok" : "", e > 0.25 ? "ok" : "", e > 0.4 ? "ok" : ""];
        verdict = e > 0.5 ? "PASS" : "";
        if (e > 0) laserX = lerp(X1, PARK, ease(seg(e, 0.1, 0.7)));
      }
    }

    unit.position.x = U.uUnitX.value = unitX;
    lid.rotation.y = (pose.rot * Math.PI) / 180;
    lid.position.z = pose.dz / 1000;
    for (const [name, poses] of Object.entries(scanPoses)) place(bodies[name], poses, scanStep(laserX));
    if (ours) {
      for (const [name, poses] of Object.entries(gripPoses)) place(bodies[name], poses, hand);
      for (const [name, poses] of Object.entries(clawPoses)) place(bodies[name], poses, claws);
    }
    beam.position.x = laserX;
    beam.visible = laserOn;
    U.uLaserX.value = laserX;
    U.uLaserOn.value = laserOn ? 1 : 0;
    U.uScanA.value = scan[0];
    U.uScanB.value = scan[1];
    U.uPaint.value = paint;
    const [cx, cy, dist, tilt, turn] = shot(SHOTS[kind], f);
    orbit(camera, cx, cy, dist, turn + (calm ? 0 : 0.08 * Math.sin(f * 2 * Math.PI)), tilt);
    renderer.domElement.style.opacity = Math.min(seg(f, 0, 0.015), 1 - seg(f, 0.975, 1));
    renderer.render(scene, camera);

    read.style.opacity = readOp;
    dotEls.forEach((n, i) => (n.className = dots[i]));
    verdictEl.textContent = verdict;
    verdictEl.className = verdict === "PASS" ? "ok" : "fail";
    let k = 0;
    while (k < 5 && f >= START[k + 1]) k++;
    k = Math.min(k, NOTES[kind].length - 1);
    if (k !== phase && !calm) {
      phase = k;
      note.textContent = NOTES[kind][k];
      chips.forEach((c, i) => { c.classList.toggle("on", i === k - 1); c.classList.toggle("past", i < k - 1); });
    }
  };
  return { kind, draw };
};

// does a real clip exist for this lane?
const clip = (src) => new Promise((resolve) => {
  const v = document.createElement("video");
  v.preload = "metadata";
  v.onloadedmetadata = () => resolve(true);
  v.onerror = () => resolve(false);
  v.src = src;
});

const start = async () => {
  const lanes = [];
  for (const el of root.querySelectorAll(".lane")) {
    const src = `assets/video/real/inspect_${el.dataset.lane}.mp4`;
    if (await clip(src)) {
      el.classList.add("real");
      el.querySelector(".lane-scene").innerHTML = `<video src="${src}" autoplay muted loop playsinline></video><span class="tag">Real footage</span>`;
      el.querySelector(".lane-note").textContent = el.querySelector(".lane-note").dataset.still;
    } else lanes.push(await station(el));
  }
  root.dataset.mode = "3d";
  if (!lanes.length) return;
  const still = new URLSearchParams(location.search).get("inspect"); // ?inspect=0.5 holds both lanes at that point of the loop
  if (still !== null) return lanes.forEach((L) => L.draw(+still));
  if (calm) {
    // one still frame each: the failed scan, and the cover seated
    lanes.forEach((L) => L.draw(L.kind === "ours" ? 0.96 : START[3] - 0.005));
    return;
  }
  root.classList.add("live");
  let clock = 0, last = 0, running = false;
  const frame = (now) => {
    if (!running) return;
    clock = (clock + Math.min(100, now - last)) % LOOP;
    last = now;
    lanes.forEach((L) => L.draw(clock / LOOP));
    requestAnimationFrame(frame);
  };
  lanes.forEach((L) => L.draw(0));
  new IntersectionObserver((seen) => {
    const e = seen[seen.length - 1]; // several updates can arrive at once; the newest holds
    const was = running;
    running = e.isIntersecting;
    if (running && !was) { last = performance.now(); requestAnimationFrame(frame); }
  }, { threshold: 0.2 }).observe(root);
};

if (root) start().catch(() => window.inspectFallback?.());
