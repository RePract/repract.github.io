// Page content that is data. Every number is from the paper.

// Set a URL to turn the matching button on. A video file (.mp4, .webm) plays in a window over the page, with the
// picture next to it (same name, .jpg) shown before it starts; any other video link opens as a link.
window.LINKS = { paper: "https://arxiv.org/pdf/2612.18043", code: null, video: "promo/repract_promo.mp4" };

// Table 7: 300 nominal executions (165 failed, 135 successful).
window.INSPECTION = [
  { name: "Program self-check", missed: 42, alarms: 0 },
  { name: "RGB-D verifier", missed: 8, alarms: 5 },
  { name: "Laser inspection", missed: 0, alarms: 21, ours: true },
];

// Table 2: successes out of 10 on the physical robot, all methods on Opus 5.5.
window.REAL = [
  { task: "Gear Mesh Insertion", rows: [["CaP-Agent0", 0], ["ASPIRE", 2], ["RePract", 8]] },
  { task: "Dual-Shaft Cover Assembly", rows: [["CaP-Agent0", 0], ["ASPIRE", 1], ["RePract", 10]] },
];

// Real-robot recordings (assets/video/real/runs, cut from real_world_videos by tools/prepare_real_videos.py).
// A run is one failed run of the assembly program and, where it was recorded, the recovery from the state it left.
// `left` and `fix` say what each clip shows; clip lengths and speeds come from runs.json.
window.RUNS = [
  { id: "cover_1", tab: "Cover · run 1", left: "The cover is left on the housing, not seated.", fix: "The arm grips the cover and seats it." },
  { id: "cover_2", tab: "Cover · run 2", left: "The cover is left on the housing, not seated.", fix: "The profiler scans the assembly, the arm seats the cover, and the profiler scans again." },
  { id: "gear_1", tab: "Gear · run 1", left: "The gear is left on top of the teeth, not in mesh.", fix: "The profiler scans the assembly, then the arm seats the gear." },
  { id: "gear_2", tab: "Gear · run 2", left: "The gear is left on top of the teeth, not in mesh.", fix: "The profiler scans the assembly, the arm seats the gear, and the profiler scans again." },
];

// Figure 5 cases. `real` is where the real-robot clip goes; until that file exists the page plays `sim` and says so.
window.CASES = [
  { id: "cover_tilted_jam", title: "Tilted cover jam", task: "Dual-Shaft Cover Assembly",
    steps: ["Lift off", "Realign", "Reinstall"], sim: "second_cover_00" },
  { id: "cover_on_shaft_tips", title: "Cover on the shaft tips", task: "Dual-Shaft Cover Assembly",
    steps: ["Lift off", "Align to shaft holes", "Lower"], sim: "second_cover_01" },
  { id: "gear_tilted_jam", title: "Tilted gear jam", task: "Gear Mesh Insertion",
    steps: ["Regrasp", "Place flat", "Reinstall"], sim: "gear_mesh_02" },
  { id: "gear_suspended", title: "Gear suspended", task: "Gear Mesh Insertion",
    steps: ["Regrasp", "Rotate", "Lower"], sim: "gear_mesh_03" },
];

window.TASKS = [
  { name: "Gear Mesh Insertion", img: "assets/img/task_gear_mesh.jpg" },
  { name: "Bearing Insertion", img: "assets/img/task_bearing.jpg" },
  { name: "Bushing Insertion", img: "assets/img/task_bushing.jpg" },
  { name: "Shaft Insertion", img: "assets/img/task_shaft.jpg" },
  { name: "Dual-Shaft Cover Assembly", img: "assets/img/task_cover.jpg" },
  { name: "Retainer Plate Placement", img: "assets/img/task_retainer.jpg" },
];

// Table 1: successes out of 50 held-out initializations.
window.METHODS = [
  { group: "CaP-Agent0", model: "GPT-6 Astra" },
  { group: "CaP-Agent0", model: "Opus 5.5" },
  { group: "ASPIRE", model: "GPT-6 Astra" },
  { group: "ASPIRE", model: "Opus 5.5" },
  { group: "ASPIRE", model: "Opus 5.5 + direct recovery" },
  { group: "RePract", model: "Opus 5.5", ours: true },
];
window.MAIN = [
  ["Gear Mesh Insertion", [15, 35, 26, 37, 40, 43]],
  ["Bearing Insertion", [0, 0, 0, 1, 5, 45]],
  ["Bushing Insertion", [5, 2, 18, 33, 34, 37]],
  ["Shaft Insertion", [19, 27, 32, 15, 23, 22]],
  ["Dual-Shaft Cover Assembly", [0, 0, 0, 26, 27, 44]],
  ["Retainer Plate Placement", [17, 26, 18, 23, 28, 24]],
];
window.MEAN = [18.7, 30.0, 31.3, 45.0, 52.3, 71.7];

// Figure 4A: percent, rounds R0 to R3.
window.ROUNDS = { success: [45.0, 63.0, 66.0, 71.7], recovery: [0, 32.7, 38.2, 48.5] };

// Table 3: unsolved practice states out of 16, rounds 2 and 3.
window.GENERATOR = [
  { name: "Frozen generator", rounds: [0, 0] },
  { name: "Frequency-only update", rounds: [0, 0] },
  { name: "RePract", rounds: [12, 13], ours: true },
];

// Figure 6: failures of the nominal program by final part state.
window.MODES = ["Near miss", "Under-seated", "Tilted / jammed", "Off target", "Toppled / flipped", "Not picked"];
window.MODE_GROUPS = [["Contact failures at the target", 3], ["Regrasp or reorientation", 2], ["Grasp", 1]];
window.HEAT = [
  ["Gear Mesh Insertion", [0, 2, 3, 0, 8, 0]],
  ["Bearing Insertion", [0, 0, 49, 0, 0, 0]],
  ["Bushing Insertion", [1, 0, 8, 2, 6, 0]],
  ["Shaft Insertion", [2, 2, 7, 8, 12, 4]],
  ["Dual-Shaft Cover Assembly", [23, 0, 1, 0, 0, 0]],
  ["Retainer Plate Placement", [21, 3, 1, 0, 2, 0]],
];
