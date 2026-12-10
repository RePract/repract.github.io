// "One scan, many ways back": for a failed placement, the scan, what the recovery program reads from the state, the
// recovery it chooses, and the scan after it. Every case is a recorded simulation episode (tools/export_recovery_cases.py):
// the deviations and the part's path are the episode's, the words in TRACE restate its record.
// The scene is our cell from its CAD. The profiler's laser line crosses the fixture and leaves a point cloud coloured
// by height; the view darkens and points away from the CAD model run to red; the part is outlined where the model
// puts it (white) and where it is (red); it then follows its recorded path back, and the second scan turns green.
// The cloud is taken from the model on the page (a view straight down), not from a recording.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { cell, place, studio, orbit } from "./parts.js";

// case id -> [state in a few words, what the program reads, the steps of the recovery it chooses]
const TRACE = {
  gear_mesh_03: ["On the tooth tips", "The gear is level and centred on its shaft, but rests on the tooth tips of its neighbours.", ["Grasp the hub", "Lift", "Turn about the bore", "Lower into mesh"]],
  gear_mesh_02: ["Cocked on the teeth", "The gear leans on the teeth, steeply tilted and well off its shaft. It cannot be pushed down from here.", ["Pinch the hub", "Carry aside", "Lay flat", "Pick from the table", "Insert"]],
  gear_mesh_04: ["Dropped on the table", "The shaft is empty. The gear lies flat on the table, away from the base.", ["Pick from the table", "Carry to the shaft", "Lower into mesh"]],
  bearing_00: ["Cocked in the pocket", "The bearing is over its pocket, slightly cocked and proud of the housing.", ["Close the claws", "Guarded press", "Release"]],
  bearing_02: ["Tipped and off centre", "The bearing stands tipped in the pocket and off centre. Pressing would not level it.", ["Grip and lift out", "Set flat on the table", "Pick it level", "Lower into the pocket", "Press"]],
  bearing_03: ["Flat on the housing", "The bearing lies flat on the housing, beside its pocket.", ["Lift off", "Set on the table", "Pick again", "Insert", "Press"]],
  shaft_02: ["Cocked in the bore", "The shaft is in the bore entry, cocked and not down.", ["Close along the lean", "Held push", "Release"]],
  shaft_03: ["Leaning", "The shaft leans steeply with its foot in the bore entry.", ["Ramped close", "Bring upright", "Release", "Check the lean"]],
  shaft_01: ["On the housing", "The shaft stands upright on the housing top, beside the bore.", ["Grasp", "Lift", "Carry to the bore", "Held push"]],
  shaft_00: ["Lying down", "The shaft lies on its side, its collar end on the bearing.", ["Pick it up lying", "Turn upright in the hand", "Stand it on the table", "Grasp again", "Insert"]],
  bushing_02: ["Jammed high", "The bushing is on the output shaft but jammed far above its seat.", ["Pull off", "Set on the table", "Pick again", "Insert", "Push"]],
  bushing_00: ["Dropped on the table", "The seat is empty. The bushing stands on the table, beside the housing.", ["Centring grasp", "Pick up", "Probe for the shaft", "Insert"]],
  second_cover_00: ["Tilted in place", "The cover is on the housing near its target, but not seated: one edge rides high.", ["Grasp", "Lift", "Realign", "Lower to contact", "Verify"]],
  second_cover_01: ["On the shaft tips", "The cover is on the housing but rests on the shaft tips, far above its seat.", ["Grasp", "Lift off", "Set on the table", "Refine the pose", "Place"]],
};
const LOOP = 14000; // ms for one case
// share of the loop where each phase starts: approach, scan, judge, recover, scan again, result
const START = [0, 0.05, 0.24, 0.47, 0.74, 0.89, 1];
const PARK = -250; // where the laser line waits, mm
const LASER = 0x6a63ff; // 405 nm, as the eye sees it
const GRID = [0.8, 0.6]; // the point cloud: mm between profiles, mm between points on a profile
const LOW = -30, HIGH = 140; // heights the scan can tell apart, mm
const TOL = 1; // a point further than this from the CAD height shows as off, mm
const DARK = 0.2; // exposure of the solid scene while the scan is judged
const WHITE = new THREE.Color(0xdfe6ff), RED = new THREE.Color(0xff4a3d), BLUE = new THREE.Color(0x5b8cff), GREEN = new THREE.Color(0x3ddc84);

const root = document.getElementById("reason");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const seg = (f, a, b) => Math.min(1, Math.max(0, (f - a) / (b - a)));
const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
const lerp = (a, b, u) => a + (b - a) * u;
const set = (uniforms, values) => { for (const name in values) uniforms[name].value = values[name]; };
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const signed = (v) => `${v > 0.049 ? "+" : v < -0.049 ? "−" : ""}${Math.abs(v).toFixed(1)}`;
const fine = (v) => (Math.abs(v) < 1 ? Math.abs(v).toFixed(2) : Math.abs(v).toFixed(1));

// Adds the laser line to a material.
const lit = { uLaserX: { value: 0 }, uLaserOn: { value: 0 }, uLaserHalf: { value: 40 } }; // where the line is, whether it is on, half its length
const scannable = (mat) => {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, lit);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt; uniform float uLaserX, uLaserOn, uLaserHalf;")
      .replace("#include <dithering_fragment>", `
        float up = smoothstep(0.25, 0.7, inverseTransformDirection(normalize(vNormal), viewMatrix).y);
        gl_FragColor.rgb += uLaserOn * up * step(abs(vAt.z), uLaserHalf) * smoothstep(1.1, 0.0, abs(vAt.x - uLaserX)) * vec3(0.5, 0.46, 1.0) * 2.2;
        #include <dithering_fragment>`);
  };
  return mat;
};

// What the profiler measures: the height of the top surface at every grid point between x0 and x1, read back from a
// view straight down. A height is packed into two bytes.
const heightMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  vertexShader: "varying float vY; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }",
  fragmentShader: `varying float vY; void main() { float h = clamp((vY - (${LOW}.0)) / ${HIGH - LOW}.0, 0.0, 1.0) * 255.0; gl_FragColor = vec4(floor(h) / 255.0, fract(h), 0.0, 1.0); }`,
});
const heights = (renderer, scene, x0, x1, reach) => {
  const w = Math.round((x1 - x0) / GRID[0]), h = Math.round((2 * reach) / GRID[1]);
  const eye = new THREE.OrthographicCamera(x0, x1, reach, -reach, 1, 800); // +x right, -z up
  eye.position.set(0, 500, 0);
  eye.up.set(0, 0, -1);
  eye.lookAt(0, 0, 0);
  const target = new THREE.WebGLRenderTarget(w, h), bytes = new Uint8Array(4 * w * h);
  scene.overrideMaterial = heightMat;
  renderer.setRenderTarget(target);
  renderer.render(scene, eye);
  renderer.readRenderTargetPixels(target, 0, 0, w, h, bytes);
  renderer.setRenderTarget(null);
  scene.overrideMaterial = null;
  target.dispose();
  return { w, h, x0, x1, reach, has: (i, j) => bytes[4 * (j * w + i) + 3] > 0,
    at: (i, j) => LOW + ((bytes[4 * (j * w + i)] + bytes[4 * (j * w + i) + 1] / 255) / 255) * (HIGH - LOW) };
};

// The scan as points. Each carries how far it sits from the CAD height at its grid point. Colours are height (blue
// at the table to orange at the top) until the scan is judged; then points off the CAD model run to red and the
// rest go quiet, or, on a pass, green.
const cloudMat = (U) => new THREE.ShaderMaterial({
  uniforms: U,
  vertexShader: `
    attribute float aDev, aRand;
    uniform float uFront, uShow, uJudge, uPass, uFlash, uSize, uLo, uHi;
    varying vec3 vColor;
    vec3 ramp(float t) {
      vec3 c = mix(vec3(0.16, 0.42, 0.98), vec3(0.08, 0.80, 0.92), smoothstep(0.0, 0.2, t));
      c = mix(c, vec3(0.22, 0.90, 0.45), smoothstep(0.2, 0.5, t));
      c = mix(c, vec3(0.97, 0.90, 0.18), smoothstep(0.5, 0.8, t));
      return mix(c, vec3(1.0, 0.56, 0.10), smoothstep(0.8, 1.0, t));
    }
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      float seen = step(position.x, uFront) * step(aRand, uShow);
      gl_Position = seen > 0.5 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = max(1.6, uSize / -mv.z);
      vec3 height = ramp(clamp((position.y - uLo) / (uHi - uLo), 0.0, 1.0));
      float off = smoothstep(${TOL}.0, ${TOL}.0 + 1.5, abs(aDev));
      vec3 hot = mix(vec3(1.0, 0.80, 0.14), vec3(1.0, 0.12, 0.10), smoothstep(1.5, 8.5, abs(aDev)));
      vec3 quiet = mix(height, vec3(0.20, 0.42, 0.52), 0.75) * 0.75;
      vColor = mix(height, mix(quiet, hot, off), uJudge);
      vColor = mix(vColor, mix(height, vec3(0.20, 0.88, 0.50), 0.8), uPass);
      vColor += uFlash * smoothstep(3.5, 0.0, uFront - position.x) * vec3(0.55, 0.5, 1.0);
    }`,
  fragmentShader: "varying vec3 vColor; void main() { vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard; gl_FragColor = vec4(vColor, 1.0); }",
});
const cloud = (now, cad, lineHalf, floor) => {
  const at = [], dev = [], rnd = [];
  let top = floor + 10;
  for (let j = 0; j < now.h; j++) for (let i = 0; i < now.w; i++) {
    if (!now.has(i, j)) continue;
    const y = now.at(i, j), z = now.reach - ((j + 0.5) / now.h) * 2 * now.reach;
    if (Math.abs(z) > lineHalf(y)) continue; // beyond the end of the laser line at this height
    at.push(now.x0 + ((i + 0.5) / now.w) * (now.x1 - now.x0), y + 0.5, z);
    dev.push(cad.has(i, j) ? y - cad.at(i, j) : 0);
    rnd.push(Math.random());
    top = Math.max(top, y);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute("aDev", new THREE.Float32BufferAttribute(dev, 1));
  geo.setAttribute("aRand", new THREE.Float32BufferAttribute(rnd, 1));
  const U = { uFront: { value: now.x0 - 1 }, uShow: { value: 1 }, uJudge: { value: 0 }, uPass: { value: 0 }, uFlash: { value: 0 }, uSize: { value: 1 },
    uLo: { value: floor }, uHi: { value: top + 4 } };
  const points = new THREE.Points(geo, cloudMat(U));
  points.frustumCulled = false;
  return { points, U };
};

// A download that is tried again: a busy server can drop a request among the page's many.
const again = async (get, tries = 4) => {
  for (let i = 1; ; i++) {
    try { return await get(); } catch (err) {
      if (i === tries) throw err;
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
};

// A task's model: body name -> group of its meshes, in metres in the body's frame.
const models = {};
const model = (task) => (models[task.glb] ||= again(() => new GLTFLoader().loadAsync(`assets/models/tasks/${task.glb}`)).then((gltf) => {
  const bodies = {};
  gltf.scene.traverse((o) => {
    const part = o.isMesh && task.parts[o.name];
    if (!part) return;
    o.geometry.deleteAttribute("color");
    const mesh = new THREE.Mesh(toCreasedNormals(o.geometry, (40 * Math.PI) / 180), scannable(new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(...part.rgb, THREE.SRGBColorSpace), metalness: 0.2, roughness: 0.55 })));
    mesh.castShadow = mesh.receiveShadow = true;
    (bodies[part.body] ||= new THREE.Group()).add(mesh);
  });
  return bodies;
}));

const build = async () => {
  const book = await again(() => fetch("assets/models/tasks/cases.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error("cases.json")))));
  const tasks = Object.values(book).map((t) => ({ ...t, cases: t.cases.filter((c) => TRACE[c.id]).sort((a, b) => Object.keys(TRACE).indexOf(a.id) - Object.keys(TRACE).indexOf(b.id)) }))
    .filter((t) => t.cases.length);

  // the words: task tabs, the states of the task, and the trace beside the scene
  const taskTabs = root.querySelector("#reason-tasks"), stateTabs = root.querySelector("#reason-states");
  const host = root.querySelector("#reason-scene"), trace = root.querySelector("#reason-trace");
  const rows = {};
  for (const [key, name] of [["scan", "Scan"], ["reads", "Reads"], ["chooses", "Chooses"], ["does", "Does"], ["again", "Scans again"]]) {
    const row = el("div", "trace-row"), body = el("div", "trace-body");
    row.append(el("span", "trace-key", name), body);
    trace.append(row);
    rows[key] = { row, body };
  }
  const clip = el("video");
  Object.assign(clip, { muted: true, loop: true, playsInline: true, preload: "none" });
  const clipBox = el("div", "trace-clip");
  clipBox.append(clip, el("span", "tag", "Simulation"));
  trace.append(clipBox);
  const numbers = (s) => [["Height", `${signed(s.height_mm)} mm`], ["Tilt", `${s.tilt_deg.toFixed(1)}°`], ["Lateral", `${fine(s.lateral_mm)} mm`]];
  const fill = (c) => {
    const [, reads, steps] = TRACE[c.id];
    rows.scan.body.replaceChildren(...numbers(c.start).map(([k, v]) => { const n = el("span", "num"); n.append(el("b", "", v), el("i", "", k)); return n; }));
    rows.reads.body.replaceChildren(el("p", "", reads));
    rows.chooses.body.replaceChildren(el("p", "pick", c.name));
    rows.does.body.replaceChildren(...steps.map((s) => el("span", "step", s)));
    rows.again.body.replaceChildren(...numbers(c.end).map(([k, v]) => { const n = el("span", "num"); n.append(el("b", "", v), el("i", "", k)); return n; }), el("span", "verdict", "Seated"));
    clip.poster = `assets/video/sim/${c.id}.jpg`;
    clip.src = `assets/video/sim/${c.id}.mp4`;
  };
  // how far the trace has got: rows shown, steps lit
  let shown = -1, lit3 = -1;
  const show = (stage, step) => {
    if (stage !== shown) {
      Object.values(rows).forEach(({ row }, i) => row.classList.toggle("on", i <= stage));
      clipBox.classList.toggle("on", stage >= 3);
      if (stage >= 3 && shown < 3) clip.play().catch(() => {});
      if (stage < 3) { clip.pause(); if (clip.readyState) clip.currentTime = 0; }
      shown = stage;
    }
    if (step !== lit3) {
      [...rows.does.body.children].forEach((n, i) => n.classList.toggle("on", i <= step));
      lit3 = step;
    }
  };

  let task = tasks[0], current = task.cases[0], clock = 0, play = null; // play(f) draws the current case
  const tab = (parent, label, on, pick) => {
    const b = el("button", "", label);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", on);
    b.onclick = pick;
    parent.append(b);
  };
  const choose = async (t, c) => {
    task = t;
    current = c;
    clock = 0;
    play = null; // nothing is drawn until the new case is set up
    shown = lit3 = -1;
    taskTabs.replaceChildren();
    stateTabs.replaceChildren();
    tasks.forEach((x) => tab(taskTabs, x.label, x === t, () => choose(x, x.cases[0])));
    t.cases.forEach((x) => tab(stateTabs, TRACE[x.id][0], x === c, () => choose(t, x)));
    fill(c);
    if (stage3d) play = await stage3d(t, c);
    if (task !== t || current !== c) return; // another choice came in while this one loaded
    if (!stage3d) { host.innerHTML = `<img src="assets/video/sim/${c.id}.jpg" alt=""><span class="tag">Simulation</span>`; show(4, 99); return; }
    if (hold !== null || calm) { play(hold !== null ? hold : START[3] - 0.01); if (calm) show(4, 99); }
  };

  // the scene, made once; stage3d(task, case) sets a case up and returns its draw function
  let stage3d = null;
  const wanted = new URLSearchParams(location.search).get("reason"); // ?reason=bearing_00@0.4 holds that case at that point of its loop
  const hold = wanted && wanted.includes("@") ? +wanted.split("@")[1] : null;
  try {
    const { renderer, scene, camera } = studio({ shadows: 1500 });
    const robot = await cell(() => true);
    const { info, bodies: arm } = robot;
    const scanPoses = info.scanner.poses, tableY = info.table_mm, optics = info.optics;
    const scanStep = (x) => (x - info.scanner.x_mm[0]) / (info.scanner.x_mm[1] - info.scanner.x_mm[0]);
    for (const [name, poses] of Object.entries(info.gripper.poses)) place(arm[name], poses, 0); // the manipulation arm waits
    for (const [name, poses] of Object.entries(info.fingers.poses)) place(arm[name], poses, 0);

    // the breadboard (M6 holes on a 25 mm grid) and a mount plate under each arm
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
    const slab = (w, h, d, extra) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.15, ...extra }));
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    const table = slab(3200, 20, 2600, { map: holes });
    scannable(table.material);
    table.position.set(0, tableY - 10, -500);
    scene.add(table, robot.pivot);
    for (const base of [scanPoses.arm2_link_base, info.gripper.poses.link_base]) {
      const mount = slab(140, 5, 180, { color: 0x9a9da3, roughness: 0.45, metalness: 0.6 });
      mount.position.set(base[0][0] * 1000, tableY + 2.5, -base[0][1] * 1000);
      scene.add(mount);
    }
    // the fixture and its parts, on the table
    const pivot = new THREE.Group();
    pivot.rotation.x = -Math.PI / 2; // the case frame is Z-up
    pivot.scale.setScalar(1000); // metres -> millimetres
    pivot.position.y = tableY;
    scene.add(pivot);

    // the laser: a fan that leaves the head 245 mm above the reference plane and widens as the datasheet says
    const windowY = info.reference_height_mm + optics.reference_mm, half = (down) => optics.half_tan * (down + optics.apex_behind_window_mm);
    const lineHalf = (y) => half(windowY - y);
    lit.uLaserHalf.value = lineHalf(tableY / 2);
    const fan = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: LASER, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    fan.geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, windowY, -half(0), 0, windowY, half(0), 0, tableY, lineHalf(tableY), 0, tableY, -lineHalf(tableY)], 3));
    fan.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 2 * half(0)), new THREE.MeshBasicMaterial({ color: 0xb8b4ff }));
    slit.position.y = windowY - 0.4;
    const beam = new THREE.Group();
    beam.add(fan, slit);
    scene.add(beam);

    host.replaceChildren(renderer.domElement);
    let lines = [], clouds = [];
    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      lines.forEach((o) => o.mat.resolution.set(w, h)); // line widths are in CSS pixels
      // a point covers 0.5 mm: this many pixels at 1 mm from the camera
      clouds.forEach((c) => (c.U.uSize.value = (0.5 * renderer.domElement.height) / (2 * Math.tan((camera.fov * Math.PI) / 360))));
    };
    new ResizeObserver(resize).observe(host);

    stage3d = async (t, c) => {
      const bodies = await model(t);
      if (task !== t || current !== c) return () => {};
      pivot.clear();
      Object.values(bodies).forEach((g) => pivot.add(g));
      for (const o of [...clouds.map((x) => x.points), ...lines.map((x) => x.lines)]) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); }
      const last = (seq) => seq.length - 1;
      const pose = (step, partStep = step) => { // every body at a step of the episode; the part may be at another
        for (const [name, seq] of Object.entries(c.poses)) place(bodies[name], seq.length > 1 ? seq : [seq[0], seq[0]], seq.length > 1 ? (name === c.part ? partStep : step) : 0);
      };
      const frames = last(c.poses[c.part]), [x0, x1] = c.sweep_mm, reach = lineHalf(tableY);
      // the scans: the failed state against the CAD (every body as found, the part at its seat), and the final state
      robot.pivot.visible = beam.visible = false;
      const look = (step, partStep) => { pose(step, partStep); return heights(renderer, scene, x0, x1, reach); };
      const cad = look(0, frames), end = look(frames, frames);
      const first = cloud(look(0, 0), cad, lineHalf, tableY), second = cloud(end, end, lineHalf, tableY);
      robot.pivot.visible = true;
      scene.add(first.points, second.points);
      clouds = [first, second];
      // the part in lines: where the model puts it, and where it is
      const edge = [];
      bodies[c.part].children.forEach((m) => edge.push(...new THREE.EdgesGeometry(m.geometry, 40).attributes.position.array));
      const outline = new LineSegmentsGeometry().setPositions(edge);
      const overlay = (glow) => { // glow: the part's volume shows faintly too, for parts whose edges say little (a shaft)
        const mat = new LineMaterial({ linewidth: 1.2, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
        const o = new LineSegments2(outline, mat);
        o.renderOrder = 5;
        const fill = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
        if (glow) bodies[c.part].children.forEach((m) => { const g = new THREE.Mesh(m.geometry, fill); g.renderOrder = 4; o.add(g); });
        pivot.add(o);
        return { lines: o, mat, show: (alpha, color) => { o.visible = alpha > 0.003; mat.opacity = 0.7 * alpha; fill.opacity = glow * alpha; mat.color.copy(color); fill.color.copy(color); } };
      };
      const seat = overlay(0.07), found = overlay(0);
      lines = [seat, found];
      const partPoses = c.poses[c.part];
      place(seat.lines, partPoses, frames);
      resize();
      // is the part under the laser line at all? If not, the scan finds an empty seat and no part
      const [px, py] = partPoses[0], inScan = px * 1000 > x0 - 15 && px * 1000 < x1 + 15 && Math.abs(py * 1000) < reach;
      const steps = TRACE[c.id][2].length, span = x1 - x0, tint = new THREE.Color();
      const WIDE = [0, 175, 820, 0.3, 0.5], NEAR = [(x0 + x1) / 2, 8, 2.45 * span + 30, 0.62, 0.55];

      return (f) => {
        const a = seg(f, START[0], START[1]), s = seg(f, START[1], START[2]), v = seg(f, START[2], START[3]);
        const d = seg(f, START[3], START[4]), r = seg(f, START[4], START[5]), e = seg(f, START[5], START[6]);
        // the laser line: in from its park position, across the fixture at constant speed, back out; then once more
        let laserX = lerp(PARK, x0, ease(a)), laserOn = s > 0 && s < 1;
        if (s > 0) laserX = lerp(x0, x1, s);
        if (v > 0) laserX = lerp(x1, PARK, ease(seg(v, 0.04, 0.45)));
        const sweep = seg(r, 0.3, 1);
        if (r > 0) { laserX = sweep > 0 ? lerp(x0, x1, sweep) : lerp(PARK, x0, ease(seg(r, 0, 0.3))); laserOn = sweep > 0 && sweep < 1; }
        if (e > 0) laserX = lerp(x1, PARK, ease(seg(e, 0.04, 0.5)));
        // the part follows its recorded path while it recovers
        const go = ease(seg(d, 0.12, 0.95)) * frames;
        pose(d >= 1 ? frames : 0, go);
        place(found.lines, partPoses, go);
        seat.show(r > 0 ? ease(seg(e, 0.1, 0.3)) : ease(seg(v, 0.14, 0.3)) * (1 - seg(d, 0.9, 1)), e > 0 ? tint.copy(WHITE).lerp(GREEN, ease(seg(e, 0.3, 0.5))) : WHITE);
        found.show(d > 0 ? 1 - seg(d, 0.93, 1) : inScan ? ease(seg(v, 0.4, 0.55)) : 0, d > 0 ? BLUE : RED);
        set(first.U, { uFront: s > 0 ? lerp(x0, x1, s) : x0 - 1, uShow: 1 - seg(d, 0, 0.14), uJudge: ease(seg(v, 0.2, 0.42)), uFlash: laserOn && r === 0 ? 1 : 0 });
        set(second.U, { uFront: e > 0 ? x1 + 1 : sweep > 0 ? laserX : x0 - 1, uFlash: laserOn ? 1 : 0, uPass: ease(seg(e, 0.3, 0.5)) });
        // the view darkens to the cloud as the scan comes in, lifts a little while the part moves
        const dark = e > 0 ? 1 : r > 0 ? lerp(0.55, 1, ease(seg(sweep, 0, 0.6))) : d > 0 ? lerp(1, 0.55, ease(seg(d, 0, 0.2))) : Math.max(0.45 * ease(seg(s, 0, 0.5)), ease(seg(v, 0, 0.18)));
        for (const [name, poses] of Object.entries(scanPoses)) place(arm[name], poses, scanStep(laserX));
        beam.position.x = lit.uLaserX.value = laserX;
        beam.visible = laserOn;
        lit.uLaserOn.value = laserOn ? 1 : 0;
        const u = ease(seg(f, START[2] + 0.005, START[2] + 0.06)), view = WIDE.map((w, i) => lerp(w, NEAR[i], u));
        orbit(camera, view[0], view[1], view[2], view[4] + (calm ? 0 : 0.1 * Math.sin(f * 2 * Math.PI)), view[3]);
        renderer.toneMappingExposure = lerp(1.05, DARK, dark);
        renderer.domElement.style.opacity = Math.min(seg(f, 0, 0.02), 1 - seg(f, 0.975, 1));
        renderer.render(scene, camera);
        if (!calm) show(e > 0.3 ? 4 : d > 0 ? 3 : v > 0.72 ? 2 : v > 0.32 ? 1 : s > 0.9 ? 0 : -1, d > 0 ? Math.min(steps - 1, Math.floor(seg(d, 0.1, 0.95) * steps)) : -1);
      };
    };
  } catch (err) {
    root.dataset.mode = "flat"; // no WebGL: the recorded clip's first frame stands in for the scene
  }

  const named = wanted && tasks.flatMap((t) => t.cases.map((c) => [t, c])).find(([, c]) => c.id === wanted.split("@")[0]);
  await choose(...(named || [task, current]));
  root.dataset.ready = "1";
  if (hold !== null) window.reasonAt = (f) => play && play(f); // a held page can be stepped from outside (promo/make.py records it)
  if (!stage3d || hold !== null || calm) return;
  let last = 0, running = false;
  const frame = (now) => {
    if (!running) return;
    clock += Math.min(100, now - last);
    last = now;
    if (clock >= LOOP) { // on to the task's next state
      const i = task.cases.indexOf(current);
      choose(task, task.cases[(i + 1) % task.cases.length]);
    } else if (play) play(clock / LOOP);
    requestAnimationFrame(frame);
  };
  new IntersectionObserver((seen) => {
    const e = seen[seen.length - 1]; // several updates can arrive at once; the newest holds
    const was = running;
    running = e.isIntersecting;
    if (running && !was) { last = performance.now(); requestAnimationFrame(frame); }
  }, { threshold: 0.2 }).observe(root);
};

if (root) build().catch((err) => { console.error(err); root.hidden = true; });
