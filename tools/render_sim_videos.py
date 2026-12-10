"""Render the recovery-skill simulation clips for the project page.

Offline replay of recorded episodes (no physics stepping): each tick's robot and part poses are set from the
recording and rendered from a fixed third-person free camera. Episodes and camera angles come from
Plan A/outputs/recovery_skill_figure_20261123/specs (the same recordings as the paper's skill figures).

    MUJOCO_GL=egl .venv-xarm-isaac/bin/python website/tools/render_sim_videos.py [task ...]
"""
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("MUJOCO_GL", "egl")
FIG = Path("/mnt/ssd/ASPIRE/Plan A/outputs/recovery_skill_figure_20261123")
sys.path.insert(0, str(FIG / "scripts"))
import imageio.v2 as imageio  # noqa: E402
from replay import Image, Replayer, load, np, part_pos  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "assets/video/sim"
W, H, FPS = 1280, 720, 30
TARGET_FRAMES = 360  # about 12 s
LEAD_TICKS = 120  # ticks shown before the first key moment
DIST_SCALE = float(os.environ.get("DIST_SCALE", 1.25))  # wider than the paper's close-ups
TASKS = ["gear_mesh_medium", "gearbox_bearing", "gearbox_bushing", "gearbox_shaft_chamfer",
         "gearbox_second-cover", "gearbox_third-cover"]
LABEL = {"gear_mesh_medium": "Gear Mesh Insertion", "gearbox_bearing": "Bearing Insertion",
         "gearbox_bushing": "Bushing Insertion", "gearbox_shaft_chamfer": "Shaft Insertion",
         "gearbox_second-cover": "Dual-Shaft Cover Assembly", "gearbox_third-cover": "Retainer Plate Placement"}

manifest_path = OUT / "manifest.json"
manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
for task in sys.argv[1:] or TASKS:
    spec = json.loads((FIG / f"specs/{task}.json").read_text())
    R = Replayer(task, W, H)
    R.m.vis.quality.offsamples = 8
    for k, s in enumerate(spec["skills"]):
        tr, gt = load(s["episode"])
        ticks = sorted(tr)
        look = s.get("lookat", "")
        look = np.array([float(x) for x in look.split(",")]) if "," in str(look) else part_pos(gt[ticks[0]], look)
        look = look + [0, 0, s.get("dz", 0.04)]
        cam = (s.get("dist", 0.4) * DIST_SCALE, s.get("az", 135), s.get("el", -30))
        start = max(ticks[0], s["ticks"][0] - LEAD_TICKS)
        sel = [t for t in ticks if t >= start]
        step = max(1, -(-len(sel) // TARGET_FRAMES))
        sel = sel[::step] + ([sel[-1]] if (len(sel) - 1) % step else [])
        slug = f"{task.replace('gearbox_', '').replace('_medium', '').replace('_chamfer', '')}_{k:02d}".replace("-", "_")
        path = OUT / f"{slug}.mp4"
        w = imageio.get_writer(path, fps=FPS, codec="libx264", quality=None, pixelformat="yuv420p", macro_block_size=16,
                               output_params=["-crf", "23", "-preset", "slow", "-movflags", "+faststart"])
        last = None
        for t in sel:
            R.set(tr[t], gt[t])
            last = R.render(look, *cam)
            w.append_data(last)
        for _ in range(int(FPS * 0.9)):  # hold the final state
            w.append_data(last)
        w.close()
        R.set(tr[s["ticks"][0]], gt[s["ticks"][0]])
        Image.fromarray(R.render(look, *cam)).save(OUT / f"{slug}.jpg", quality=82)
        manifest[slug] = {"task": LABEL[task], "name": s["name"], "failure": s["failure"], "video": f"{slug}.mp4",
                          "poster": f"{slug}.jpg", "frames": len(sel), "tick_step": step,
                          "seconds": round((len(sel) + int(FPS * 0.9)) / FPS, 1)}
        manifest_path.write_text(json.dumps(manifest, indent=1))
        print(slug, s["name"], len(sel), "frames, step", step, flush=True)
