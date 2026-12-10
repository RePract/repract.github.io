"""Render the hero reel: five recovery rollouts, slow orbiting third-person camera, cross-faded through black.

Offline replay of recorded episodes (same recordings as render_sim_videos.py); no physics is stepped.

    MUJOCO_GL=egl .venv-xarm-isaac/bin/python website/tools/render_hero_reel.py [--test]
"""
import json
import math
import os
import sys
from pathlib import Path

os.environ.setdefault("MUJOCO_GL", "egl")
FIG = Path("/mnt/ssd/ASPIRE/Plan A/outputs/recovery_skill_figure_20261123")
sys.path.insert(0, str(FIG / "scripts"))
import imageio.v2 as imageio  # noqa: E402
import mujoco  # noqa: E402
from replay import Image, Replayer, load, np, part_pos  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "assets/video"
W, H, FPS, SEG, FADE = 1600, 900, 30, 150, 10
SHIFT = 0.30  # move the subject right of centre (fraction of camera distance); the page title sits on the left
# task, skill index, first tick, last tick, camera distance, azimuth from -> to
SEGMENTS = [
    ("gear_mesh_medium", 3, 180, 661, 0.36, 108, 132),
    ("gearbox_second-cover", 1, 200, 1151, 0.52, -14, 12),
    ("gearbox_shaft_chamfer", 0, 120, 1290, 0.42, -132, -106),
    ("gearbox_bearing", 2, 80, 900, 0.30, 138, 164),
    ("gear_mesh_medium", 0, 230, 1221, 0.50, 8, 34),
]


def render(R, look, dist, az, el):
    cam = mujoco.MjvCamera()
    cam.type = mujoco.mjtCamera.mjCAMERA_FREE
    a = math.radians(az)
    right = np.array([math.sin(a), -math.cos(a), 0.0])
    cam.lookat[:] = look - right * SHIFT * dist
    cam.distance, cam.azimuth, cam.elevation = dist, az, el
    R.r.update_scene(R.d, camera=cam, scene_option=R.opt)
    return R.r.render()


test = "--test" in sys.argv
replayers, frames = {}, []
writer = None if test else imageio.get_writer(OUT / "hero_sim.mp4", fps=FPS, codec="libx264", quality=None,
                                              pixelformat="yuv420p", macro_block_size=1,
                                              output_params=["-crf", "25", "-preset", "slow", "-movflags", "+faststart"])
for task, k, t0, t1, dist, az0, az1 in SEGMENTS:
    s = json.loads((FIG / f"specs/{task}.json").read_text())["skills"][k]
    if task not in replayers:
        replayers[task] = Replayer(task, W, H)
        replayers[task].m.vis.quality.offsamples = 8
    R = replayers[task]
    tr, gt = load(s["episode"])
    ticks = sorted(tr)
    look = s.get("lookat", "")
    look = np.array([float(x) for x in look.split(",")]) if "," in str(look) else part_pos(gt[ticks[0]], look)
    look = look + [0, 0, s.get("dz", 0.04)]
    idx = [SEG // 3] if test else range(SEG)
    for i in idx:
        u = i / (SEG - 1)
        t = min(ticks, key=lambda q: abs(q - (t0 + u * (t1 - t0))))
        R.set(tr[t], gt[t])
        im = render(R, look, dist, az0 + u * (az1 - az0), s.get("el", -30)).astype(np.float32)
        fade = min(1.0, (i + 1) / FADE, (SEG - i) / FADE)
        im = (im * fade).astype(np.uint8)
        if test:
            frames.append(im)
        else:
            writer.append_data(im)
    print(task, k, s["name"], flush=True)
if test:
    sheet = np.concatenate([np.asarray(Image.fromarray(f).resize((640, 360))) for f in frames], axis=0)
    Image.fromarray(sheet).save(sys.argv[sys.argv.index("--test") + 1])
else:
    writer.close()
    R = replayers[SEGMENTS[0][0]]
    Image.fromarray(imageio.get_reader(OUT / "hero_sim.mp4").get_data(60)).save(OUT / "hero_sim.jpg", quality=80)
