"""Render the recovery-skill clips in Isaac Sim (RTX) instead of MuJoCo: same recordings, same camera angles.

Offline replay: every shown tick teleports both arms and all parts to the recorded poses, then renders one frame
from a third-person camera. Nothing is simulated, so the picture is the recorded episode, not a new rollout.
Episodes and camera angles are the ones render_sim_videos.py uses, read from a bundle made by
tools/bundle_episodes.py (specs/<task>.json plus the two recorded files of each episode), so the same
script runs on another machine. Clips go to --out as <slug>.mp4 and .jpg with a manifest.json.

One task per process (Isaac builds one scene per launch), from the Plan A folder, through an Isaac slot:

    cd "Plan A" && PLAN_A_NO_HARDWARE=1 PLAN_A_PYTHON=../.venv-xarm-isaac/bin/python PYTHONPATH= \
        scripts/isaac_slot.sh scripts/plan_a.sh <this file> gear_mesh_medium --bundle <dir> --out <dir> [--only 0] [--test out.jpg]

--only K renders skill K alone; --test writes one frame of that skill's first key moment and exits.
--hero renders this task's parts of the opening reel instead (hero_seg_<n>.mp4 at 1600x900, slow orbiting camera,
faded in and out); tools/join_hero_reel.py joins the parts into assets/video/hero_sim.mp4.
"""
import argparse
import json
import os
import sys
from pathlib import Path

os.environ["PLAN_A_NO_HARDWARE"] = "1"
import numpy as np  # noqa: E402

W, H, FPS = 1280, 720, 30
TARGET_FRAMES = 360  # about 12 s
LEAD_TICKS = 120  # ticks shown before the first key moment
RENDER_PASSES = 8  # renders per frame, so the denoiser settles on the new pose
LABEL = {"gear_mesh_medium": "Gear Mesh Insertion", "gearbox_bearing": "Bearing Insertion",
         "gearbox_bushing": "Bushing Insertion", "gearbox_shaft_chamfer": "Shaft Insertion",
         "gearbox_second-cover": "Dual-Shaft Cover Assembly", "gearbox_third-cover": "Retainer Plate Placement"}

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("task", choices=sorted(LABEL))
ap.add_argument("--bundle", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--only", type=int, default=None)
ap.add_argument("--test", default="")
ap.add_argument("--hero", action="store_true")
args = ap.parse_args()
BUNDLE, OUT = Path(args.bundle).resolve(), Path(args.out).resolve()
OUT.mkdir(parents=True, exist_ok=True)
if args.hero:
    W, H = 1600, 900
# the opening reel, as in render_hero_reel.py: task, skill index, first tick, last tick, camera distance, azimuth from -> to
HERO = [
    ("gear_mesh_medium", 3, 180, 661, 0.36, 108, 132),
    ("gearbox_second-cover", 1, 200, 1151, 0.52, -14, 12),
    ("gearbox_shaft_chamfer", 0, 120, 1290, 0.42, -132, -106),
    ("gearbox_bearing", 2, 80, 900, 0.30, 138, 164),
    ("gear_mesh_medium", 0, 230, 1221, 0.50, 8, 34),
]
HERO_FRAMES, HERO_FADE, HERO_SHIFT = 150, 10, 0.30  # shift: the subject sits right of centre, the page title is on the left

from plan_a import isolation  # noqa: E402

isolation.install()
from plan_a.robots.sim_backend import IsaacStationBackend  # noqa: E402

backend = IsaacStationBackend(task=args.task)
backend.render_mode = "on_demand"
backend.reset(1, observe=False)
scene, sim, layout = backend.native_scene, backend._sim, backend._layout

import imageio.v2 as imageio  # noqa: E402
import omni.replicator.core as rep  # noqa: E402
from PIL import Image  # noqa: E402
from pxr import Gf, UsdGeom  # noqa: E402
import omni.usd  # noqa: E402

# a free third-person camera with its own render product
stage = omni.usd.get_context().get_stage()
# keep the sky's light but not its picture, so the background is black like the page
from pxr import Sdf  # noqa: E402

from pxr import UsdLux  # noqa: E402

# The look of the page, for these renders only (nothing here changes the task or its physics):
# the sky fill is dimmed so the ceiling tubes shape the parts, and the grid floor around the table is hidden so
# the table ends in the dark. The table model stops 25 mm behind the arm mounts and the mounts hang 3 mm above it,
# which reads as arms floating at the table's edge. The inspection arm stands at its measured pose, 21 mm above
# the table and a few millimetres beside its mount, so it hangs in the air. On the real cell the breadboard
# continues behind the arms and both arms are bolted to it the same way, so the table is drawn six hole pitches
# further back, the inspection arm is drawn at the manipulation arm's height, and each mount is the same thin
# plate, on the table and centred under its arm. The inspection arm does not move in these recordings.
DOME = float(os.environ.get("PAGE_DOME", 0.35))  # scale on the sky light
KEY = float(os.environ.get("PAGE_KEY", 0.0))  # intensity of an optional key light from almost overhead
for prim in stage.Traverse():
    kind = prim.GetTypeName()
    if kind.endswith("Light"):
        power = prim.GetAttribute("inputs:intensity")
        print("LIGHT", prim.GetPath(), kind, power.Get() if power else None, flush=True)
        if kind == "DomeLight":
            prim.CreateAttribute("visibleInPrimaryRay", Sdf.ValueTypeNames.Bool).Set(False)
            if power and power.Get() is not None:
                power.Set(float(power.Get()) * DOME)
if KEY > 0:
    key = UsdLux.DistantLight.Define(stage, "/World/page_key")
    key.CreateIntensityAttr(KEY)
    key.CreateAngleAttr(2.5)  # a soft edge on the shadows
    key.CreateColorAttr(Gf.Vec3f(1.0, 0.97, 0.93))
    tilt = [float(x) for x in os.environ.get("PAGE_KEY_TILT", "14,9").split(",")]
    UsdGeom.Xformable(key.GetPrim()).AddRotateXYZOp().Set(Gf.Vec3f(tilt[0], tilt[1], 0.0))
for prim in stage.Traverse():  # the grid floor's picture goes, its light stays
    if str(prim.GetPath()).startswith("/World/ground/") and prim.IsA(UsdGeom.Gprim):
        UsdGeom.Imageable(prim).MakeInvisible()
        print("HIDDEN", prim.GetPath(), flush=True)
def nudge(prim, dx, dy, dz):
    """Move a prim in its parent's frame, whatever transform ops it already has."""
    xf = UsdGeom.Xformable(prim)
    was = xf.GetLocalTransformation()
    xf.ClearXformOpOrder()
    xf.AddTransformOp(opSuffix="page").Set(was * Gf.Matrix4d().SetTranslate(Gf.Vec3d(dx, dy, dz)))


TABLE_BACK = 6 * 0.025  # a whole number of hole pitches, so the holes under the parts stay where they are
from pxr import Usd  # noqa: E402

import torch  # noqa: E402

scanner_root = torch.cat([scene["scanner"].data.root_pos_w.clone(), scene["scanner"].data.root_quat_w.clone()], dim=-1)
print("SCANNER BASE as simulated", [round(float(v), 4) for v in scanner_root[0]], flush=True)
scanner_root[:, 2] = scene["gripper"].data.root_pos_w[:, 2]  # the same height as the manipulation arm
scene["scanner"].write_root_pose_to_sim(scanner_root)
bases = {"gripper": scene["gripper"].data.root_pos_w[0].detach().cpu().numpy().astype(float),
         "scanner": scanner_root[0, :3].detach().cpu().numpy().astype(float)}
print("ARM BASES", {k: [round(float(x), 4) for x in v] for k, v in bases.items()}, flush=True)
station = [prim for prim in stage.Traverse() if prim.GetParent().GetName() == "Station"]
table_z = None
for prim in station:
    if prim.GetName().startswith(("table", "m6", "leg")):
        nudge(prim, TABLE_BACK, 0.0, 0.0)
    if prim.GetName() == "table_top":
        table_z = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ["default", "render"]).ComputeWorldBound(prim).ComputeAlignedRange().GetMax()[2]
for prim in station:
    if not prim.GetName().endswith("_mount"):
        continue
    box = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ["default", "render"]).ComputeWorldBound(prim).ComputeAlignedRange()
    lo, hi = np.array(box.GetMin()), np.array(box.GetMax())
    base = min(bases.values(), key=lambda b: np.hypot(*(b[:2] - (lo[:2] + hi[:2]) / 2)))  # the arm above this mount
    half = (hi[:2] - lo[:2]) / 2
    top = table_z + 0.005  # the same 5 mm plate under both arms
    new_lo = np.array([base[0] - half[0], base[1] - half[1], table_z])
    new_hi = np.array([base[0] + half[0], base[1] + half[1], top])
    scale = (new_hi - new_lo) / (hi - lo)
    world = Gf.Matrix4d().SetScale(Gf.Vec3d(*scale)) * Gf.Matrix4d().SetTranslate(Gf.Vec3d(*(new_lo - lo * scale)))
    xf = UsdGeom.Xformable(prim)
    parent = xf.ComputeParentToWorldTransform(Usd.TimeCode.Default())
    was = xf.GetLocalTransformation()
    xf.ClearXformOpOrder()
    xf.AddTransformOp(opSuffix="page").Set(was * parent * world * parent.GetInverse())
    print("MOUNT", prim.GetName(), [round(float(v), 4) for v in new_lo], [round(float(v), 4) for v in new_hi], flush=True)
if os.environ.get("PAGE_DEBUG"):  # where the table and the arm bases are
    import re
    boxes = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ["default", "render"])
    for prim in stage.Traverse():
        path = str(prim.GetPath())
        if path.count("/") <= 6 and re.search(r"(?i)station|table|mount|base|link1$|robot|plate|scanner|gripper", path.rsplit("/", 1)[-1]):
            box = boxes.ComputeWorldBound(prim).ComputeAlignedRange()
            print("BOX", path, prim.GetTypeName(), [round(v, 3) for v in box.GetMin()], [round(v, 3) for v in box.GetMax()], flush=True)
camera = UsdGeom.Camera.Define(stage, "/World/page_camera")
camera.CreateFocalLengthAttr(24.4)  # 45 degrees vertical, as MuJoCo's free camera
camera.CreateHorizontalApertureAttr(36.0)
camera.CreateVerticalApertureAttr(36.0 * H / W)
camera.CreateClippingRangeAttr(Gf.Vec2f(0.02, 20.0))
xform = UsdGeom.Xformable(camera.GetPrim())
xform.ClearXformOpOrder()
move = xform.AddTransformOp()
product = rep.create.render_product("/World/page_camera", (W, H))
rgb = rep.AnnotatorRegistry.get_annotator("rgb")
rgb.attach([product])


def look_from(lookat, dist, az, el, shift=0.0):
    """MuJoCo free-camera convention (azimuth and elevation in degrees, elevation negative looks down).
    shift moves the view point to the camera's left by that fraction of the distance."""
    a, e = np.radians(az), np.radians(el)
    forward = np.array([np.cos(e) * np.cos(a), np.cos(e) * np.sin(a), np.sin(e)])
    lookat = np.asarray(lookat, dtype=float) - np.array([np.sin(a), -np.cos(a), 0.0]) * shift * dist
    eye = lookat - dist * forward
    m = Gf.Matrix4d().SetLookAt(Gf.Vec3d(*eye), Gf.Vec3d(*lookat), Gf.Vec3d(0, 0, 1)).GetInverse()
    move.Set(m)


def pose_scene(tr, gt):
    """Teleport both arms, the claw and every part to one recorded tick. No physics step."""
    arm = scene["gripper"]
    q = arm.data.default_joint_pos.clone()
    q[0, layout["arm_ids"]] = backend.tensor(np.asarray(tr["q"], dtype=np.float64))
    drive = (1.0 - float(tr["gripper"])) * backend.gripper_closed_rad
    # CHECK: the MuJoCo replay sets all six claw joints to the drive angle; here every non-arm joint gets it.
    # If a mimic joint runs the other way in the USD, the fingers will look wrong and need a sign per joint.
    for j in range(q.shape[1]):
        if j not in layout["arm_ids"]:
            q[0, j] = drive
    arm.write_joint_state_to_sim(q, arm.data.default_joint_vel.clone() * 0.0)
    scanner = scene["scanner"]
    s = scanner.data.default_joint_pos.clone()
    s[0, layout["scan_ids"]] = backend.tensor(np.asarray(tr["inspection_q"], dtype=np.float64))
    scanner.write_root_pose_to_sim(scanner_root)
    scanner.write_joint_state_to_sim(s, scanner.data.default_joint_vel.clone() * 0.0)
    for name, p in gt["poses"].items():
        backend.place(name, p[:3], quaternion_wxyz=p[3:])  # CHECK: recorded names are the scene's entity names
    scene.write_data_to_sim()
    sim.forward()  # update link transforms without stepping physics


def frame():
    for _ in range(RENDER_PASSES):
        sim.render()
    return np.ascontiguousarray(rgb.get_data()[..., :3])


def load(episode):
    episode = Path(episode)
    tr = {r["tick"]: r for r in map(json.loads, (episode / "trajectory.jsonl").read_text().splitlines())}
    gt = {r["tick"]: r for r in map(json.loads, (episode / "privileged/ground_truth.jsonl").read_text().splitlines())}
    return tr, gt


spec = json.loads((BUNDLE / f"specs/{args.task}.json").read_text())


def view_point(s, gt, ticks):
    look = s.get("lookat", "")
    if "," in str(look):
        look = np.array([float(x) for x in look.split(",")])
    else:
        poses = gt[ticks[0]]["poses"]
        look = np.array((poses[look] if look in poses else next(iter(poses.values())))[:3])
    return look + [0, 0, s.get("dz", 0.04)]


if args.hero:
    for n, (task, k, t0, t1, dist, az0, az1) in enumerate(HERO):
        if task != args.task:
            continue
        s = spec["skills"][k]
        tr, gt = load(BUNDLE / s["episode"])
        ticks = sorted(tr)
        look = view_point(s, gt, ticks)
        writer = imageio.get_writer(OUT / (f"hero_seg_{n}.mp4" if not args.test else "hero_test.mp4"), fps=FPS, codec="libx264", quality=None, pixelformat="yuv420p",
                                    macro_block_size=1, output_params=["-crf", "12", "-preset", "slow"])
        for i in ([HERO_FRAMES // 2] if args.test else range(HERO_FRAMES)):
            u = i / (HERO_FRAMES - 1)
            t = min(ticks, key=lambda q: abs(q - (t0 + u * (t1 - t0))))
            pose_scene(tr[t], gt[t])
            look_from(look, dist, az0 + u * (az1 - az0), s.get("el", -30), HERO_SHIFT)
            fade = min(1.0, (i + 1) / HERO_FADE, (HERO_FRAMES - i) / HERO_FADE)
            if args.test:
                Image.fromarray(frame()).save(args.test, quality=90)
                print("TEST", args.test, flush=True)
                os._exit(0)
            writer.append_data((frame().astype(np.float32) * fade).astype(np.uint8))
        writer.close()
        print("hero", n, task, k, s["name"], flush=True)
    os._exit(0)
manifest_path = OUT / "manifest.json"
manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
for k, s in enumerate(spec["skills"]):
    if args.only is not None and k != args.only:
        continue
    tr, gt = load(BUNDLE / s["episode"])
    ticks = sorted(tr)
    look = s.get("lookat", "")
    if "," in str(look):
        look = np.array([float(x) for x in look.split(",")])
    else:
        poses = gt[ticks[0]]["poses"]
        look = np.array((poses[look] if look in poses else next(iter(poses.values())))[:3])
    look = look + [0, 0, s.get("dz", 0.04)]
    look_from(look, s.get("dist", 0.4), s.get("az", 135), s.get("el", -30))
    if args.test:
        if os.environ.get("PAGE_CAM"):  # x,y,z,dist,az,el
            cam = [float(v) for v in os.environ["PAGE_CAM"].split(",")]
            look_from(cam[:3], cam[3], cam[4], cam[5])
        pose_scene(tr[s["ticks"][0]], gt[s["ticks"][0]])
        Image.fromarray(frame()).save(args.test, quality=90)
        print("TEST", args.test, flush=True)
        break
    start = max(ticks[0], s["ticks"][0] - LEAD_TICKS)
    sel = [t for t in ticks if t >= start]
    step = max(1, -(-len(sel) // TARGET_FRAMES))
    sel = sel[::step] + ([sel[-1]] if (len(sel) - 1) % step else [])
    slug = f"{args.task.replace('gearbox_', '').replace('_medium', '').replace('_chamfer', '')}_{k:02d}".replace("-", "_")
    writer = imageio.get_writer(OUT / f"{slug}.mp4", fps=FPS, codec="libx264", quality=None, pixelformat="yuv420p",
                                macro_block_size=16, output_params=["-crf", "23", "-preset", "slow", "-movflags", "+faststart"])
    last = None
    for t in sel:
        pose_scene(tr[t], gt[t])
        last = frame()
        writer.append_data(last)
    for _ in range(int(FPS * 0.9)):  # hold the final state
        writer.append_data(last)
    writer.close()
    pose_scene(tr[s["ticks"][0]], gt[s["ticks"][0]])
    Image.fromarray(frame()).save(OUT / f"{slug}.jpg", quality=82)
    manifest[slug] = {"task": LABEL[args.task], "name": s["name"], "failure": s["failure"], "video": f"{slug}.mp4",
                      "poster": f"{slug}.jpg", "frames": len(sel), "tick_step": step, "renderer": "isaac",
                      "seconds": round((len(sel) + int(FPS * 0.9)) / FPS, 1)}
    manifest_path.write_text(json.dumps(manifest, indent=1))
    print(slug, s["name"], len(sel), "frames, step", step, flush=True)
os._exit(0)
