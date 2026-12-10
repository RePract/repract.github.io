(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, attrs = {}, html = "") => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.innerHTML = html;
    return n;
  };
  const pct = (a, b) => ((100 * a) / b).toFixed(1).replace(/\.0$/, "") + "%";
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ── nav ── */
  const nav = $("#nav");
  const onScroll = () => nav.classList.toggle("scrolled", scrollY > 40);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ── buttons ── */
  const actions = $("#actions");
  [["paper", "Paper"], ["code", "Code"], ["video", "Video"]].forEach(([key, label], i) => {
    const url = LINKS[key];
    actions.append(
      url
        ? el("a", { class: "btn" + (i === 0 ? " primary" : ""), href: url }, label)
        : el("span", { class: "btn soon", "aria-disabled": "true" }, `${label} <small>soon</small>`)
    );
  });
  if (LINKS.paper) $("#nav-cta").append(el("a", { class: "btn", href: LINKS.paper }, "Paper"));

  /* ── the Video button plays a video file in a window over the page ── */
  if (/\.(mp4|webm)$/i.test(LINKS.video || "")) {
    let player = null;
    $(`#actions a[href="${LINKS.video}"]`).addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || !("showModal" in HTMLDialogElement.prototype)) return; // the plain link still works
      e.preventDefault();
      if (!player) {
        player = el("dialog", { class: "player", "aria-label": "RePract video" },
          `<button type="button" aria-label="Close">Close</button>
           <video controls playsinline preload="metadata" poster="${LINKS.video.replace(/\.\w+$/, ".jpg")}" src="${LINKS.video}"></video>`);
        document.body.append(player);
        const film = $("video", player), hero = $("#hero-video");
        $("button", player).onclick = () => player.close();
        player.addEventListener("click", (c) => { if (c.target === player) player.close(); }); // a click beside the picture
        player.addEventListener("close", () => { film.pause(); hero.play().catch(() => {}); });
      }
      $("#hero-video").pause();
      player.showModal();
      $("video", player).play().catch(() => {});
    });
  }

  /* ── does a real-robot clip exist? ── */
  const probes = {};
  const hasClip = (src) =>
    (probes[src] ??= new Promise((resolve) => {
      const probe = document.createElement("video");
      probe.preload = "metadata";
      probe.muted = true;
      probe.onloadedmetadata = () => resolve(true);
      probe.onerror = () => resolve(false);
      probe.src = src;
    }));

  /* ── hero video: real-robot and simulation parts take turns; hero.json says which part is on screen ── */
  const hero = $("#hero-video"), heroTag = $("#hero-tag");
  const heroLabel = (kind) => {
    heroTag.textContent = kind === "real" ? "Real robot" : "Simulation";
    heroTag.classList.toggle("real", kind === "real");
  };
  fetch("assets/video/hero.json").then((r) => r.json()).then((reel) => {
    const at = () => heroLabel(reel.parts.reduce((now, p) => (hero.currentTime >= p.start ? p : now), reel.parts[0]).kind);
    // per drawn frame where the browser offers it, so the label changes with the picture
    const frame = () => { at(); hero.requestVideoFrameCallback(frame); };
    if (hero.requestVideoFrameCallback) hero.requestVideoFrameCallback(frame);
    else hero.addEventListener("timeupdate", at);
    hero.addEventListener("seeked", at);
    hero.src = "assets/video/" + reel.file;
    at();
    hero.play().catch(() => {});
  }).catch(() => {
    hero.poster = "assets/video/hero_sim.jpg";
    hero.src = "assets/video/hero_sim.mp4";
    heroLabel("sim");
    hero.play().catch(() => {});
  });

  /* ── build content first, then wire reveals ── */

  // Failures missed (Table 7)
  const missed = $("#missed");
  INSPECTION.forEach((m) => {
    missed.append(el("div", { class: "miss reveal" + (m.ours ? " ours" : "") },
      `<p class="big"><span data-count="${m.missed}">${m.missed}</span><small>/165</small></p><p class="name">${m.name}</p>`));
  });

  // Real-robot results (Table 2)
  const real = $("#real-results");
  REAL.forEach((t) => {
    const ours = t.rows.find(([n]) => n === "RePract")[1];
    const rows = t.rows.map(([name, k]) =>
      `<div class="real-row${name === "RePract" ? " ours" : ""}"><span>${name}</span>` +
      `<span class="dots" role="img" aria-label="${k} of 10 successes">` +
      Array.from({ length: 10 }, (_, i) => `<i class="${i < k ? "on" : ""}" style="transition-delay:${i * 45}ms"></i>`).join("") +
      `</span><b>${k}/10</b></div>`).join("");
    real.append(el("div", { class: "real-task reveal" },
      `<h3>${t.task}</h3><p class="score"><span data-count="${ours}">${ours}</span><small>/10</small></p><div class="real-rows">${rows}</div>`));
  });

  // Mean success bars (Table 1)
  const bars = $("#bars");
  METHODS.forEach((m, i) => {
    const v = MEAN[i];
    bars.append(el("div", { class: "bar-row reveal" + (m.ours ? " ours" : ""), style: `--v:${v}` },
      `<span class="name">${m.group}<small>${m.model}</small></span>` +
      `<span class="track"><span class="fill"></span><span class="val">${v.toFixed(1)}${m.ours ? "<small>%</small>" : ""}</span></span>`));
  });

  // Per-task table (Table 1)
  const groups = [];
  METHODS.forEach((m) => {
    const g = groups[groups.length - 1];
    if (g && g.name === m.group) g.n++;
    else groups.push({ name: m.group, n: 1, ours: m.ours });
  });
  const cls = (m, extra = "") => [m.ours ? "ours" : "", extra].filter(Boolean).join(" ");
  $("#main-table").innerHTML =
    `<thead><tr class="group"><th></th>${groups.map((g) => `<th colspan="${g.n}" class="${g.ours ? "ours" : ""}">${g.name}</th>`).join("")}</tr>` +
    `<tr><th>Task</th>${METHODS.map((m) => `<th class="${cls(m)}">${m.model}</th>`).join("")}</tr></thead>` +
    `<tbody>${MAIN.map(([task, v]) => {
      const best = Math.max(...v);
      return `<tr><th scope="row">${task}</th>${v.map((k, i) =>
        `<td class="${cls(METHODS[i], k === best ? "best" : "")}">${k}<small>/50</small></td>`).join("")}</tr>`;
    }).join("")}</tbody>` +
    `<tfoot><tr><th scope="row">Mean success</th>${MEAN.map((m, i) => `<td class="${cls(METHODS[i])}">${m.toFixed(1)}<small>%</small></td>`).join("")}</tr></tfoot>`;

  // Rounds chart (Figure 4A)
  (() => {
    const W = 540, H = 270, L = 34, R = 150, T = 20, B = 34;
    const x = (i) => L + 14 + (i * (W - L - R - 14)) / 3;
    const y = (v) => T + (1 - v / 100) * (H - T - B);
    const series = [
      { name: "End-to-end success", v: ROUNDS.success, color: "#4f7dff" },
      { name: "Recovery rate", v: ROUNDS.recovery, color: "#f4f5f7" },
    ];
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="End-to-end success rises from 45% to 71.7% and recovery rate from 0% to 48.5% over three practice rounds">`;
    [0, 25, 50, 75, 100].forEach((g) => {
      s += `<line x1="${L}" x2="${W - R + 8}" y1="${y(g)}" y2="${y(g)}" stroke="rgba(255,255,255,0.08)"/>` +
        `<text x="${L - 8}" y="${y(g) + 4}" text-anchor="end">${g}</text>`;
    });
    ["R0", "R1", "R2", "R3"].forEach((r, i) => (s += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${r}</text>`));
    series.forEach((se, k) => {
      const pts = se.v.map((v, i) => `${x(i)},${y(v)}`).join(" ");
      s += `<polyline class="draw" pathLength="1" points="${pts}" fill="none" stroke="${se.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      se.v.forEach((v, i) => {
        const last = i === 3;
        s += `<circle cx="${x(i)}" cy="${y(v)}" r="${last ? 5.5 : 4}" fill="${last ? se.color : "#0d0f12"}" stroke="${se.color}" stroke-width="2"/>`;
        if (!last) s += `<text class="lbl" x="${x(i)}" y="${y(v) + (k === 0 || i === 0 ? -12 : 20)}" text-anchor="middle">${v}%</text>`;
      });
      const end = se.v[3];
      s += `<text class="end" x="${x(3) + 14}" y="${y(end) + 2}" style="fill:${se.color}">${end}%</text>` +
        `<text class="series" x="${x(3) + 14}" y="${y(end) + 18}" style="fill:${se.color};opacity:.75">${se.name}</text>`;
    });
    $("#rounds-chart").innerHTML = s + "</svg>";
  })();

  // Generator comparison (Table 3)
  const gen = $("#generator");
  gen.append(el("div", { class: "gen-head" }, "<span>Generator</span><span>Round 2</span><span>Round 3</span>"));
  GENERATOR.forEach((g) => {
    const cell = (k) => `<span class="gen-cell"><span class="pips" role="img" aria-label="${k} of 16 unsolved">` +
      Array.from({ length: 16 }, (_, i) => `<i class="${i < k ? "on" : ""}"></i>`).join("") + `</span><b>${k}/16</b></span>`;
    gen.append(el("div", { class: "gen-row" + (g.ours ? " ours" : "") }, `<span class="name">${g.name}</span>${g.rounds.map(cell).join("")}`));
  });

  // Failure heatmap (Figure 6)
  let h = `<span></span>${MODE_GROUPS.map(([name, n]) => `<span class="g" style="grid-column:span ${n}">${name}</span>`).join("")}<span></span>`;
  h += `<span></span>${MODES.map((m) => `<span class="h">${m}</span>`).join("")}<span class="h" style="text-align:right">Total</span>`;
  HEAT.forEach(([task, v]) => {
    const total = v.reduce((a, b) => a + b, 0);
    h += `<span class="t">${task}</span>` + v.map((k) => {
      if (!k) return `<span class="c" aria-label="0">–</span>`;
      const mix = Math.round(16 + 84 * (k / total));
      return `<span class="c" style="background:color-mix(in srgb, var(--blue) ${mix}%, var(--surface));color:#fff" title="${pct(k, total)} of this task's failures">${k}</span>`;
    }).join("") + `<span class="tot">${total}</span>`;
  });
  $("#heatmap").innerHTML = h;

  /* ── reveal + count-up ── */
  const countUp = (n) => {
    const target = parseFloat(n.dataset.count), dec = +(n.dataset.decimals || 0);
    if (calm || !target) return;
    const t0 = performance.now(), dur = 1300;
    const tick = (t) => {
      const u = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - u, 4);
      n.textContent = (target * e).toFixed(dec);
      if (u < 1) requestAnimationFrame(tick);
      else n.textContent = target.toFixed(dec);
    };
    requestAnimationFrame(tick);
  };
  const revealer = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    $$("[data-count]", e.target).forEach(countUp);
    revealer.unobserve(e.target);
  }), { threshold: 0.15, rootMargin: "0px 0px -6% 0px" });
  $$(".reveal").forEach((n) => revealer.observe(n));

  /* ── method loop ── */
  const loop = $("#loop"), where = $("#loop-where"), steps = $$(".method-steps li");
  $$(".arc", loop).forEach((a) => a.setAttribute("pathLength", "1"));
  const setStep = (k) => {
    loop.dataset.active = k;
    steps.forEach((li) => li.classList.toggle("active", +li.dataset.step === k));
    where.textContent = steps[k - 1].dataset.where;
    for (let j = 1; j <= 5; j++) {
      const node = $(`.n${j}`, loop), lab = $(`.l${j}`, loop), arc = $(`.a${j}`, loop);
      node.classList.toggle("now", j === k);
      node.classList.toggle("done", j < k);
      lab.classList.toggle("now", j === k);
      // arc j leaves node j; a5 closes the loop back to node 2
      const on = j < k || (j === 5 && k === 5);
      arc.classList.toggle("on", on);
      arc.classList.toggle("now", j === k - 1 || (j === 5 && k === 5));
    }
  };
  const stepWatcher = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) setStep(+e.target.dataset.step);
  }), { rootMargin: "-48% 0px -48% 0px" });
  steps.forEach((li) => stepWatcher.observe(li));
  setStep(1);

  /* ── play only what is on screen ── */
  const visible = new WeakMap();
  const watcher = new IntersectionObserver((entries) => entries.forEach((e) => {
    visible.set(e.target, e.isIntersecting);
    if (e.isIntersecting && !e.target.dataset.paused) e.target.play().catch(() => {});
    else e.target.pause();
  }), { threshold: 0.3 });
  const start = (v) => { if (visible.get(v) && !v.dataset.paused) v.play().catch(() => {}); };
  watcher.observe(hero);
  const skillById = Object.fromEntries(SKILLS.map((s) => [s.id, s]));

  /* ── real-robot runs: the failed run plays, then the recovery from the state it left, and round again ── */
  const runTabs = $("#run-tabs"), runStage = $("#run-stage");
  let runSeen = false, runClips = [], runOn = 0;
  const runPlay = () => runClips.forEach((v, i) => {
    v.closest(".run").classList.toggle("wait", runClips.length > 1 && i !== runOn);
    if (i === runOn && runSeen) v.play().catch(() => {}); else v.pause();
  });
  new IntersectionObserver((seen) => { runSeen = seen[seen.length - 1].isIntersecting; runPlay(); }, { threshold: 0.3 }).observe(runStage);
  const showRun = (r, clips) => {
    $$("button", runTabs).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.id === r.id)));
    const info = clips[r.id], dir = "assets/video/real/runs/";
    const clip = (c, kicker, text) => `
      <figure class="run">
        <div class="slot">
          <video muted playsinline preload="metadata" poster="${dir + c.poster}" src="${dir + c.file}"></video>
          <span class="tag real-tag">Real robot</span><span class="speed">${c.speed}× speed</span>
        </div>
        <figcaption><span class="k">${kicker}</span><p>${text}</p></figcaption>
      </figure>`;
    runStage.innerHTML = clip(info.failure, `${info.task} · assembly program alone`, r.left) +
      (info.recovery ? clip(info.recovery, "RePract · recovery", r.fix)
        : `<figure class="run"><div class="run-none">No recovery was recorded for this run.</div></figure>`);
    runClips = $$("video", runStage);
    runOn = 0;
    runClips.forEach((v, i) => {
      v.loop = runClips.length === 1;
      v.addEventListener("ended", () => { runOn = (i + 1) % runClips.length; runClips[runOn].currentTime = 0; runPlay(); });
      v.addEventListener("click", () => { runOn = i; runPlay(); });
    });
    runPlay();
  };
  fetch("assets/video/real/runs/runs.json").then((res) => (res.ok ? res.json() : Promise.reject())).then((clips) => {
    const runs = RUNS.filter((r) => clips[r.id]);
    runs.forEach((r) => {
      const b = el("button", { type: "button", role: "tab", "data-id": r.id }, r.tab);
      b.addEventListener("click", () => showRun(r, clips));
      runTabs.append(b);
    });
    showRun(runs[0], clips);
  }).catch(() => { $("#runs").hidden = true; });

  /* ── recovery cases ── */
  const caseTabs = $("#case-tabs"), stage = $("#case-stage");
  let current = null;
  const showCase = (c) => {
    current = c.id;
    $$("button", caseTabs).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.id === c.id)));
    const sim = skillById[c.sim];
    const realSrc = `assets/video/real/${c.id}.mp4`;
    const img = (k) => `assets/img/real_${c.id}_${k}.jpg`;
    stage.innerHTML = `
      <div class="slot">
        <video muted loop playsinline preload="metadata" poster="${sim.poster}"></video>
        <span class="tag" hidden></span>
        <p class="slot-note"></p>
      </div>
      <div class="report">
        <div class="report-text">
          <span class="k">${c.task}</span>
          <h3>${c.title}</h3>
          <ol class="steps">${c.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
        </div>
        <figure class="scan"><img src="${img("scan_fail")}" alt="Laser height map before recovery" loading="lazy"><span class="stamp fail">FAIL</span><figcaption>Laser scan · before</figcaption></figure>
        <span class="arrow" aria-hidden="true">→</span>
        <figure class="scan"><img src="${img("scan_pass")}" alt="Laser height map after recovery" loading="lazy"><span class="stamp pass">PASS</span><figcaption>Laser scan · after</figcaption></figure>
      </div>`;
    const video = $("video", stage), tag = $(".tag", stage), note = $(".slot-note", stage);
    watcher.observe(video);
    hasClip(realSrc).then((yes) => {
      if (current !== c.id) return;
      tag.hidden = false;
      if (yes) {
        video.poster = img("failure");
        video.src = realSrc;
        tag.textContent = "Real robot";
        tag.className = "tag real-tag";
      } else {
        video.src = sim.video;
        tag.textContent = "Simulation stand-in";
        tag.className = "tag standin";
        note.textContent = `Real-robot footage coming. Playing the matching skill in simulation: “${sim.name}”. The laser scans below are from the physical cell.`;
      }
      start(video);
    });
  };
  CASES.forEach((c) => {
    const b = el("button", { type: "button", role: "tab", "data-id": c.id }, c.title);
    b.addEventListener("click", () => showCase(c));
    caseTabs.append(b);
  });
  showCase(CASES[0]);

  /* ── skills player ── */
  const taskTabs = $("#task-tabs"), list = $("#skill-list"), video = $("#skill-video");
  const speed = $("#skill-speed"), progress = $("#skill-bar"), nameEl = $("#skill-name"), startEl = $("#skill-start");
  $("#skill-count").textContent = SKILLS.length;
  watcher.observe(video);
  const showSkill = (s) => {
    $$("button", list).forEach((b) => b.setAttribute("aria-current", String(b.dataset.id === s.id)));
    video.poster = s.poster;
    video.src = s.video;
    delete video.dataset.paused;
    nameEl.textContent = s.name;
    startEl.textContent = `Starts from: ${s.start}`;
    speed.textContent = `${s.speed}× speed`;
    progress.style.width = "0";
    start(video);
  };
  const showTask = (t) => {
    $$("button", taskTabs).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.task === t.name)));
    const skills = SKILLS.filter((s) => s.task === t.name);
    list.innerHTML = "";
    skills.forEach((s) => {
      const li = el("li");
      const b = el("button", { type: "button", "data-id": s.id }, `<img src="${s.poster}" alt="" loading="lazy"><span>${s.name}</span>`);
      b.addEventListener("click", () => showSkill(s));
      li.append(b);
      list.append(li);
    });
    showSkill(skills[0]);
  };
  TASKS.forEach((t) => {
    const n = SKILLS.filter((s) => s.task === t.name).length;
    const b = el("button", { type: "button", role: "tab", "data-task": t.name }, `${t.name}<small>${n}</small>`);
    b.addEventListener("click", () => showTask(t));
    taskTabs.append(b);
  });
  video.addEventListener("timeupdate", () => {
    if (video.duration) progress.style.width = `${(100 * video.currentTime) / video.duration}%`;
  });
  $("#skill-screen").addEventListener("click", () => {
    if (video.paused) { delete video.dataset.paused; video.play().catch(() => {}); }
    else { video.dataset.paused = "1"; video.pause(); }
  });
  showTask(TASKS[0]);

  /* ── copy BibTeX ── */
  const copy = $("#copy-bib");
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("#bib").textContent); copy.textContent = "Copied"; }
    catch { copy.textContent = "Select and copy"; }
    setTimeout(() => (copy.textContent = "Copy"), 1600);
  });
})();
