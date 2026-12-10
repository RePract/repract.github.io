"""Export the task models and the recorded recovery episodes behind the "scan, read, recover" section.

    cd "Plan A" && PLAN_A_NO_HARDWARE=1 PYTHONPATH= ../.venv-xarm-isaac/bin/python ../website/tools/export_recovery_cases.py

For each task this writes assets/models/tasks/<task>.glb: the fixture and the parts of the task's MuJoCo model, every
visual mesh once, in its body's frame. assets/models/tasks/cases.json holds, for each recorded episode (the same ones as
the recovery-skill clips, Plan A/outputs/recovery_skill_figure_20261123/specs): the part's deviation from its seat at
the first and the last tick (from the episode's ground truth), and the pose of every body along the episode.

Poses are [x, y, z, qx, qy, qz, qw] in a frame on the table: Z up, X along the fixture's long side, origin at the
fixture's middle along X and at the part's seat along Y, so the profiler's line (along Y) passes over the seat.
Keyframes are spaced evenly along the part's motion, not in time, so waiting and looking take no frames.
"""
import json
import os
import sys
from pathlib import Path

os.environ["PLAN_A_NO_HARDWARE"] = "1"
ROOT = Path("/mnt/ssd/ASPIRE/Plan A")
sys.path.insert(0, str(ROOT / "src"))
import mujoco  # noqa: E402
import numpy as np  # noqa: E402
import trimesh  # noqa: E402
from scipy.spatial.transform import Rotation  # noqa: E402
from plan_a.mujoco.gear_task import MujocoGearScene  # noqa: E402
from plan_a.mujoco.gearbox_tasks import MujocoGearboxScene  # noqa: E402
from plan_a.robots.mujoco_backend import MujocoStationBackend  # noqa: E402

FIG = ROOT / "outputs/recovery_skill_figure_20261123"
OUT = Path(__file__).resolve().parents[1] / "assets/models/tasks"
TASKS = {"gear_mesh_medium": "Gear Mesh Insertion", "gearbox_bearing": "Bearing Insertion", "gearbox_bushing": "Bushing Insertion",
         "gearbox_shaft_chamfer": "Shaft Insertion", "gearbox_second-cover": "Dual-Shaft Cover Assembly"}
TABLE_Z = 0.8  # the table top in the world frame
FRAMES = 48  # keyframes per episode
REACH = 0.068  # the profiler's travel either side of the origin, m
TURN = 0.03  # metres of travel that one radian of turning counts for, when spacing keyframes


def slug(task, k=None):
    name = task.replace("gearbox_", "").replace("_medium", "").replace("_chamfer", "").replace("-", "_")
    return name if k is None else f"{name}_{k:02d}"


def rot(q_wxyz):
    return Rotation.from_quat(np.roll(q_wxyz, -1))


OUT.mkdir(parents=True, exist_ok=True)
book = {}
for task, label in TASKS.items():
    scene = MujocoGearScene() if task == "gear_mesh_medium" else MujocoGearboxScene(task.removeprefix("gearbox_"))
    back = MujocoStationBackend(task=task, task_scene=scene, gripper_only=True)
    back._build()
    m, d = back.model, back.data
    m.opt.disableflags |= int(mujoco.mjtDisableBit.mjDSBL_CONTACT) | int(mujoco.mjtDisableBit.mjDSBL_CONSTRAINT)  # poses only
    spec = json.loads((FIG / f"specs/{task}.json").read_text())

    def world(gt):  # body name -> (position, rotation) with the recorded poses applied
        for name, p in gt["poses"].items():
            scene.place(back, name, p[:3], quaternion_wxyz=p[3:])
        mujoco.mj_forward(m, d)
        return {b: (d.xpos[m.body(b).id].copy(), rot(d.xquat[m.body(b).id])) for b in bodies}

    # the task's own bodies and their visual meshes
    bodies, meshes = [], {}
    for g in range(m.ngeom):
        body = m.body(m.geom_bodyid[g]).name
        if not body.startswith(("gbx_", "gear_")) or m.geom_type[g] != mujoco.mjtGeom.mjGEOM_MESH or m.geom_group[g] > 2:
            continue
        mesh = m.mesh(m.geom_dataid[g])
        v = m.mesh_vert[mesh.vertadr[0]:mesh.vertadr[0] + mesh.vertnum[0]]
        f = m.mesh_face[mesh.faceadr[0]:mesh.faceadr[0] + mesh.facenum[0]]
        v = v @ rot(m.geom_quat[g]).as_matrix().T + m.geom_pos[g]
        rgba = m.mat_rgba[m.geom_matid[g]] if m.geom_matid[g] >= 0 else m.geom_rgba[g]
        meshes[f"{body}__{len(meshes)}"] = (body, v, f, [round(float(c), 3) for c in rgba[:3]])
        if body not in bodies:
            bodies.append(body)
    fixture = "gbx_assembly" if "gbx_assembly" in bodies else "gear_base"
    glb, parts = trimesh.Scene(), {}
    for node, (body, v, f, rgb) in meshes.items():
        glb.add_geometry(trimesh.Trimesh(v, f, process=True), geom_name=node, node_name=node)
        parts[node] = {"body": body, "rgb": rgb}
    glb.export(OUT / f"{slug(task)}.glb")

    cases = []
    for k, s in enumerate(spec["skills"]):
        ep = Path(s["episode"])
        gts = [json.loads(line) for line in (ep / "privileged/ground_truth.jsonl").read_text().splitlines()]
        first, last = world(gts[0]), world(gts[-1])
        # the part: the body that travels furthest
        part = max((b for b in bodies if b != fixture),
                   key=lambda b: np.linalg.norm(first[b][0] - last[b][0]) + (first[b][1].inv() * last[b][1]).magnitude() * TURN)
        # the frame: X along the fixture's long side, origin at its middle along X and at the seat along Y
        p0, R0 = first[fixture]
        yaw = np.arctan2(R0.as_matrix()[1, 0], R0.as_matrix()[0, 0])
        verts = np.vstack([v @ R0.as_matrix().T + p0 for body, v, f, rgb in meshes.values() if body == fixture])
        for _ in range(2):
            Rz = Rotation.from_euler("z", yaw)
            local = (verts - p0) @ Rz.as_matrix()
            lo, hi = local.min(0), local.max(0)
            if hi[1] - lo[1] <= hi[0] - lo[0]:
                break
            yaw += np.pi / 2
        seat = (last[part][0] - p0) @ Rz.as_matrix()
        mid_x = (lo[0] + hi[0]) / 2 if hi[0] - lo[0] <= 2 * REACH else float(np.clip(seat[0], lo[0] + REACH, hi[0] - REACH))
        origin = p0 + Rz.as_matrix() @ np.array([mid_x, seat[1], 0.0])
        origin[2] = TABLE_Z
        sweep = [max(lo[0] - mid_x - 0.004, -REACH), min(hi[0] - mid_x + 0.004, REACH)]

        def seven(pose):
            p, R = pose
            q = (Rz.inv() * R).as_quat()
            return [round(float(x), 5) for x in (p - origin) @ Rz.as_matrix()] + [round(float(x), 5) for x in q]

        # keyframes evenly spaced along the part's motion
        track = [world(gt) for gt in gts[::2]] + [last]
        step = [np.linalg.norm(b[part][0] - a[part][0]) + (a[part][1].inv() * b[part][1]).magnitude() * TURN for a, b in zip(track, track[1:])]
        along = np.concatenate([[0], np.cumsum(step)])
        picks = [int(np.searchsorted(along, x)) for x in np.linspace(0, along[-1], FRAMES)]
        picks[0], picks[-1] = 0, len(track) - 1
        poses = {b: [seven(track[i][b]) for i in picks] for b in bodies}
        for b, seq in poses.items():  # a body that never moves keeps one pose
            if all(np.allclose(seq[0], x, atol=2e-5) for x in seq):
                poses[b] = seq[:1]

        def state(gt):
            return {"lateral_mm": round(gt["lateral_m"] * 1000, 2), "height_mm": round(gt.get("seat_signed_m", gt["seat_m"]) * 1000, 2),
                    "tilt_deg": round(gt["tilt_deg"], 1)}

        cases.append({"id": slug(task, k), "name": s["name"], "part": part, "start": state(gts[0]), "end": state(gts[-1]),
                      "success": bool(gts[-1]["success_now"]), "ticks": len(gts), "sweep_mm": [round(x * 1000, 1) for x in sweep],
                      "poses": poses})
        print(slug(task, k), part, cases[-1]["start"], "->", cases[-1]["end"], cases[-1]["success"], cases[-1]["sweep_mm"],
              "extent mm", np.round((hi - lo) * 1000), flush=True)
    book[slug(task)] = {"label": label, "glb": f"{slug(task)}.glb", "fixture": fixture, "parts": parts, "cases": cases}
    print(task, len(parts), "meshes", sum(len(f) for _, _, f, _ in meshes.values()), "faces", flush=True)

(OUT / "cases.json").write_text(json.dumps(book, separators=(",", ":")))
print("wrote", OUT, f"{(OUT / 'cases.json').stat().st_size / 1e6:.2f} MB")
