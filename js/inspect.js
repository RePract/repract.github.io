// Flat stand-in for the 3D inspection stations (js/inspect3d.js), used where WebGL or the model is unavailable.
// Two stations on one clock. Both scan the same badly seated part and both fail it.
// "Today" pulls the part from the line; RePract re-seats it and scans again.
window.inspectFallback = () => {
  const root = document.getElementById("lanes");
  if (!root || root.dataset.mode) return;
  root.dataset.mode = "flat";
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const LOOP = 12000; // ms
  // share of the loop where each phase starts: arrive, scan, verdict, act, scan again, result
  const START = [0, 0.07, 0.29, 0.4, 0.68, 0.86, 1];
  const NOTES = {
    today: ["A part comes off assembly.", "A laser scans it.", "Out of tolerance.", "Pulled for scrap or manual rework."],
    ours: ["A part comes off assembly.", "A laser scans it.", "Out of tolerance.", "The robot lifts and re-seats the part.", "The laser scans it again.", "Seated. The failure becomes practice for the next round."],
  };
  const seg = (f, a, b) => Math.min(1, Math.max(0, (f - a) / (b - a)));
  const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
  const lerp = (a, b, u) => a + (b - a) * u;

  // side view, in SVG units: the fixture top is y = 214, the shaft is at x = 260, the part is 140 wide and 22 thick
  const TILTED = { cy: 194.5, rot: -7 }, SEATED = { cy: 203, rot: 0 };
  // height the laser sees at x: shaft tip, hub, rim, or the fixture
  const surface = (x, { cy, rot }) => {
    const th = (rot * Math.PI) / 180, dx = x - 260, u = Math.abs(dx / Math.cos(th));
    if (Math.abs(dx) <= 8) return 150;
    if (u <= 22) return cy - 19 / Math.cos(th) + dx * Math.tan(th);
    if (u <= 70) return cy - 11 / Math.cos(th) + dx * Math.tan(th);
    return 214;
  };

  const scene = (ours) => `
<svg viewBox="96 22 414 232" aria-hidden="true">
  <line class="rail" x1="130" y1="49" x2="390" y2="49"/>
  <line class="floor" x1="96" y1="244" x2="510" y2="244"/>
  <rect class="empty" x="150" y="214" width="220" height="30" rx="4"/>
  <g class="unit">
    <rect class="fixture" x="150" y="214" width="220" height="30" rx="4"/>
    <rect class="post" x="252" y="150" width="16" height="64" rx="2"/>
    <g class="part"><rect x="-22" y="-19" width="44" height="10" rx="2"/><rect x="-70" y="-11" width="140" height="22" rx="4"/></g>
    <line class="nominal" x1="172" y1="192" x2="348" y2="192"/>
    <polyline class="trace" points=""/>
  </g>
  <g class="laser"><line class="beam" x1="0" y1="62" x2="0" y2="62"/><circle class="hit" r="3.5"/><rect x="-22" y="36" width="44" height="26" rx="5"/></g>
  ${ours ? `<g class="gripper"><rect x="-7" y="-260" width="14" height="250"/><rect x="-92" y="-12" width="184" height="12" rx="3"/><rect class="fl" y="0" width="8" height="62" rx="2"/><rect class="fr" y="0" width="8" height="62" rx="2"/></g>` : ""}
  <g class="readout">
    ${["Height", "Tilt", "Lateral"].map((n, i) => `<g class="dot"><circle cx="412" cy="${78 + i * 22}" r="4"/><text x="426" y="${82 + i * 22}">${n}</text></g>`).join("")}
    <text class="verdict" x="406" y="162"></text>
  </g>
</svg>`;

  const lanes = [...root.querySelectorAll(".lane")].map((el) => {
    const kind = el.dataset.lane;
    el.querySelector(".lane-scene").innerHTML = scene(kind === "ours");
    const q = (s) => el.querySelector(s);
    return { kind, svg: q("svg"), unit: q(".unit"), part: q(".part"), trace: q(".trace"), empty: q(".empty"), laser: q(".laser"), beam: q(".beam"), hit: q(".hit"),
      gripper: q(".gripper"), fl: q(".fl"), fr: q(".fr"), readout: q(".readout"), dots: [...el.querySelectorAll(".dot")], verdict: q(".verdict"),
      note: q(".lane-note"), chips: [...el.querySelectorAll(".lane-steps li")], phase: -1 };
  });

  const draw = (L, f) => {
    const ours = L.kind === "ours";
    const a = seg(f, START[0], START[1]), s = seg(f, START[1], START[2]), v = seg(f, START[2], START[3]);
    const d = seg(f, START[3], START[4]), r = seg(f, START[4], START[5]), e = seg(f, START[5], START[6]);
    let pose = TILTED, unitX = -150 * (1 - ease(a)), unitY = 0, unitOp = a, laserX = 160 + 200 * ease(s), beam = s > 0 && s < 1;
    let trace = s > 0 ? [160, laserX, TILTED] : null, traceOp = 1, mark = v > 0.8 ? "fail" : "scan";
    let dots = [v > 0.15 ? "fail" : "", v > 0.4 ? "fail" : "", v > 0.65 ? "ok" : ""], verdict = v > 0.8 ? "FAIL" : "";
    let grip = null, emptyOp = 0, readOp = 1;

    if (!ours) {
      const out = ease(seg(d, 0, 0.6));
      // off the line
      unitX += 170 * out;
      unitOp *= 1 - out;
      emptyOp = seg(d, 0.5, 0.9);
      readOp = 1 - 0.55 * seg(d, 0.3, 0.8);
    } else if (d > 0) {
      // close on the part, lift and level it, set it down, let go
      const lift = ease(seg(d, 0.3, 0.5)), down = ease(seg(d, 0.5, 0.75));
      pose = { cy: lerp(lerp(TILTED.cy, 168, lift), SEATED.cy, down), rot: lerp(TILTED.rot, 0, lift) };
      grip = {
        open: d < 0.3 ? lerp(12, 0, seg(d, 0.2, 0.3)) : lerp(0, 12, seg(d, 0.75, 0.85)),
        y: d < 0.2 ? lerp(-130, TILTED.cy - 56, ease(seg(d, 0, 0.2))) : d < 0.85 ? pose.cy - 56 : lerp(SEATED.cy - 56, -130, ease(seg(d, 0.85, 1))),
      };
      traceOp = 1 - seg(d, 0, 0.15);
      readOp = 1 - 0.6 * seg(d, 0, 0.2);
      if (r > 0) {
        laserX = 360 - 200 * ease(r);
        beam = r < 1;
        trace = [laserX, 360, SEATED];
        traceOp = readOp = 1;
        mark = e > 0.5 ? "pass" : "scan";
        dots = [e > 0.1 ? "ok" : "", e > 0.25 ? "ok" : "", e > 0.4 ? "ok" : ""];
        verdict = e > 0.5 ? "PASS" : "";
      }
    }

    L.svg.style.opacity = 1 - seg(f, 0.97, 1);
    L.unit.setAttribute("transform", `translate(${unitX.toFixed(1)} ${unitY.toFixed(1)})`);
    L.unit.style.opacity = unitOp;
    L.part.setAttribute("transform", `translate(260 ${pose.cy.toFixed(2)}) rotate(${pose.rot.toFixed(2)})`);
    L.empty.style.opacity = emptyOp;
    L.laser.setAttribute("transform", `translate(${laserX.toFixed(1)} 0)`);
    const hitY = surface(laserX, pose);
    L.beam.setAttribute("y2", hitY);
    L.hit.setAttribute("cy", hitY);
    L.beam.style.opacity = L.hit.style.opacity = beam ? 1 : 0;
    let points = "";
    if (trace) {
      // sample the profile; at a step, add a corner so edges stay vertical
      let prev = null;
      for (let x = trace[0]; ; x = Math.min(x + 2, trace[1])) {
        const y = surface(x, trace[2]);
        if (prev !== null && Math.abs(y - prev) > 5) points += `${x.toFixed(1)},${prev.toFixed(1)} `;
        points += `${x.toFixed(1)},${y.toFixed(1)} `;
        prev = y;
        if (x >= trace[1]) break;
      }
    }
    L.trace.setAttribute("points", points);
    L.trace.setAttribute("class", "trace " + mark);
    L.trace.style.opacity = traceOp;
    if (L.gripper) {
      L.gripper.style.display = grip ? "" : "none";
      if (grip) {
        L.gripper.setAttribute("transform", `translate(260 ${grip.y.toFixed(1)})`);
        L.fl.setAttribute("x", -78 - grip.open);
        L.fr.setAttribute("x", 70 + grip.open);
      }
    }
    L.readout.style.opacity = readOp;
    L.dots.forEach((n, i) => n.setAttribute("class", "dot " + dots[i]));
    L.verdict.textContent = verdict;
    L.verdict.setAttribute("class", "verdict " + (verdict === "PASS" ? "ok" : "fail"));

    // the caption and the step chips follow the phase
    let k = 0;
    while (k < 5 && f >= START[k + 1]) k++;
    k = Math.min(k, NOTES[L.kind].length - 1);
    if (k !== L.phase) {
      L.phase = k;
      L.note.textContent = NOTES[L.kind][k];
      L.chips.forEach((c, i) => { c.classList.toggle("on", i === k - 1); c.classList.toggle("past", i < k - 1); });
    }
  };

  if (calm) {
    // one still frame each: the failed scan, and the part re-seated
    lanes.forEach((L) => { draw(L, L.kind === "ours" ? 0.96 : 0.4); L.note.textContent = L.note.dataset.still; L.chips.forEach((c) => c.classList.remove("on", "past")); });
    return;
  }
  root.classList.add("live");
  let clock = 0, last = 0, running = false;
  const frame = (now) => {
    if (!running) return;
    clock = (clock + Math.min(100, now - last)) % LOOP;
    last = now;
    lanes.forEach((L) => draw(L, clock / LOOP));
    requestAnimationFrame(frame);
  };
  lanes.forEach((L) => draw(L, 0));
  new IntersectionObserver((seen) => {
    const e = seen[seen.length - 1]; // several updates can arrive at once; the newest holds
    const was = running;
    running = e.isIntersecting;
    if (running && !was) { last = performance.now(); requestAnimationFrame(frame); }
  }, { threshold: 0.25 }).observe(root);
};
// if the 3D version has not taken over a few seconds after load, show this one
addEventListener("load", () => setTimeout(window.inspectFallback, 4000));
