"""Export the real cell's two arms, the LJ-X8200 laser profiler on its bracket and the gripper for the page's
inspection animation (js/inspect3d.js).

    PYTHONPATH= ../.venv-xarm-isaac/bin/python tools/export_cell_models.py

Reads the cell's MuJoCo model (Plan A/assets/workcell_mujoco/plan_a_cell), which holds the vendor CAD of the arms and
the gripper and our CAD of the profiler, its bracket and the claws. Writes

    assets/models/cell.glb    every part once, in its own body frame (metres)
    assets/models/cell.json   colours, and where each body is at every step of three motions

The motions are solved here with the model's own kinematics, so the page only interpolates:
  scanner   the profiler's laser line travels along the housing at the reference distance (245 mm)
  gripper   the gripper's grasp point goes park -> above the cover -> on the cover, pointing straight down
  fingers   the claw linkage from open to closed, relative to the gripper body
Poses are [x, y, z, qx, qy, qz, qw] in the page's cell frame: metres, Z up, X to the right as seen from the front of
the cell (inspection arm on the left), Y away from the viewer, origin on the work area where the assembly stands.
The laser's geometry comes from Plan A/src/plan_a/simulation/simulated_profiler.py (the head's datasheet values).
"""
import json
from pathlib import Path

import mujoco
import numpy as np
import trimesh
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

SITE = Path(__file__).resolve().parents[1]
CELL = SITE.parent / "Plan A/assets/workcell_mujoco/plan_a_cell/scene_camstand.xml"
OUT = SITE / "assets/models"

# the profiler's optics in the inspection arm's flange (link6) frame, from simulated_profiler.py
EMITTER = np.array([0.069, -0.0765, 0.1435])  # where the line leaves the head
SENSOR = np.array([[0.0, -1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]])  # columns: line, towards the receiver, beam
OPTICS = {"reference_mm": 245.0, "range_mm": [211.0, 279.0], "apex_behind_window_mm": 61.0,
          "half_tan": 0.040 / (0.279 + 0.061), "receiver_mm": [101.0, 14.5]}  # receiver: along the head, up the beam

WORK = np.array([0.0098, 0.9019])  # centre of the work area on the table, world x and y
STAND = 0.012  # the assembly's underside above the table: belt and carrier plate, as drawn on the page
REF_HEIGHT = 0.046  # the laser's reference plane above the assembly's underside: the top of a seated cover
SCAN_X = np.arange(-0.270, 0.0701, 0.010)  # the laser line's positions along the housing
GRIP_PATH = np.array([[0.250, 0.300], [0.0, 0.200], [0.0, 0.030]])  # grasp point: x and height; park, above, on the cover
GRIP_STEP = 0.010

m = mujoco.MjModel.from_xml_path(str(CELL))
d = mujoco.MjData(m)
bid = lambda name: mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_BODY, name)
table_z = float(m.geom("table_top").pos[2] + m.body("table").pos[2] + m.geom("table_top").size[2])
ORIGIN = np.array([WORK[0], WORK[1], table_z + STAND])
# cell frame -> world: X = -world y, Y = world x, Z = world z
TO_WORLD = np.array([[0.0, 1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 0.0, 1.0]])
world = lambda p: ORIGIN + TO_WORLD @ np.asarray(p, dtype=float)


def pose_of(body):
    """A body's pose in the cell frame."""
    b = bid(body)
    R = TO_WORLD.T @ d.xmat[b].reshape(3, 3)
    return TO_WORLD.T @ (d.xpos[b] - ORIGIN), R


def solve(joints, frame, target_p, target_R, seed):
    """Joint angles that put `frame()` (position, rotation in the world) on the target."""
    adr = [m.jnt_qposadr[mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_JOINT, j)] for j in joints]
    lo = np.array([m.jnt_range[mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_JOINT, j)][0] for j in joints])
    hi = np.array([m.jnt_range[mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_JOINT, j)][1] for j in joints])

    def miss(q):
        d.qpos[adr] = q
        mujoco.mj_kinematics(m, d)
        p, R = frame()
        return np.concatenate([(p - target_p) * 20.0, Rotation.from_matrix(target_R.T @ R).as_rotvec()])

    best = least_squares(miss, np.clip(seed, lo + 1e-3, hi - 1e-3), bounds=(lo, hi), xtol=1e-12, ftol=1e-12)
    err = miss(best.x)
    assert np.abs(err[:3]).max() / 20.0 < 2e-4 and np.abs(err[3:]).max() < 2e-3, (target_p, err)
    return best.x


def laser():
    """The laser's reference point and the sensor's axes, in the world."""
    b = bid("arm2_link6")
    R = d.xmat[b].reshape(3, 3) @ SENSOR
    return d.xpos[b] + d.xmat[b].reshape(3, 3) @ EMITTER + R[:, 2] * OPTICS["reference_mm"] / 1000.0, R


def grasp():
    """The grasp point between the claws; columns: finger-to-finger, the third axis, the approach direction."""
    s = mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_SITE, "gripper_tcp")
    R = d.site_xmat[s].reshape(3, 3)
    across = d.xpos[bid("right_finger")] - d.xpos[bid("left_finger")]
    across = across - R[:, 2] * (across @ R[:, 2])
    across /= np.linalg.norm(across)
    return d.site_xpos[s].copy(), np.column_stack([across, np.cross(R[:, 2], across), R[:, 2]])


SCANNER_BODIES = ["arm2_link_base", "arm2_link1", "arm2_link2", "arm2_link3", "arm2_link4", "arm2_link5", "arm2_link6",
                  "arm2_ee", "bracket_scanner", "lj_scanner"]
GRIPPER_BODIES = ["link_base", "link1", "link2", "link3", "link4", "link5", "link6", "ee", "camera_stand",
                  "xarm_gripper_base_link"]
FINGER_BODIES = ["left_outer_knuckle", "left_finger", "left_inner_knuckle", "right_outer_knuckle", "right_finger",
                 "right_inner_knuckle"]
ARM1 = [f"joint{i}" for i in range(1, 7)]
ARM2 = [f"arm2_joint{i}" for i in range(1, 7)]
FINGER_JOINTS = ["left_driver_joint", "left_finger_joint", "left_inner_knuckle_joint", "right_driver_joint",
                 "right_finger_joint", "right_inner_knuckle_joint"]
qadr = lambda names: [m.jnt_qposadr[mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_JOINT, j)] for j in names]


def seven(p, R, before=None):
    q = Rotation.from_matrix(R).as_quat()
    if before is not None and np.dot(q, before[3:]) < 0:  # keep to one side, so the page can interpolate
        q = -q
    return [round(float(v), 6) for v in (*p, *q)]


def record(bodies, frames, relative_to=None):
    mujoco.mj_kinematics(m, d)
    for body in bodies:
        p, R = pose_of(body)
        if relative_to:
            p0, R0 = pose_of(relative_to)
            p, R = R0.T @ (p - p0), R0.T @ R
        frames.setdefault(body, []).append(seven(p, R, np.array(frames[body][-1]) if frames.get(body) else None))


mujoco.mj_resetData(m, d)
mujoco.mj_kinematics(m, d)

# ── the scan: the beam points straight down, the line lies across the housing, the receiver trails to the left
beam_R = TO_WORLD @ np.array([[0.0, -1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 0.0, -1.0]])  # columns: line, receiver, beam
scanner, q = {}, d.qpos[qadr(ARM2)].copy()
for x in SCAN_X:
    q = solve(ARM2, laser, world([x, 0.0, REF_HEIGHT]), beam_R, q)
    record(SCANNER_BODIES, scanner)
mujoco.mj_resetData(m, d)

# ── the gripper: the claws close across the housing, the approach is straight down
grip_R = TO_WORLD @ np.array([[0.0, 1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, -1.0]])
legs = np.linalg.norm(np.diff(GRIP_PATH, axis=0), axis=1)
along = np.unique(np.concatenate([np.linspace(0, legs[0], int(np.ceil(legs[0] / GRIP_STEP)) + 1),
                                  legs[0] + np.linspace(0, legs[1], int(np.ceil(legs[1] / GRIP_STEP)) + 1)]))
gripper, q, path = {}, d.qpos[qadr(ARM1)].copy(), []
for s in along:
    k = 0 if s <= legs[0] else 1
    x, z = GRIP_PATH[k] + (GRIP_PATH[k + 1] - GRIP_PATH[k]) * ((s - (legs[0] if k else 0.0)) / legs[k])
    q = solve(ARM1, grasp, world([x, 0.0, z]), grip_R, q)
    record(GRIPPER_BODIES, gripper)
    path.append([round(float(x) * 1000, 2), round(float(z) * 1000, 2)])

# ── the claws: every joint of the linkage follows the drive angle, as in the replays of the recorded episodes
fingers, drives, gaps = {}, np.linspace(0.0, 0.85, 18), []
pads = [g for g in range(m.ngeom) if (m.geom(g).name or "").startswith(("LF_pad", "RF_pad"))]
for drive in drives:
    d.qpos[qadr(FINGER_JOINTS)] = drive
    record(FINGER_BODIES, fingers, relative_to="xarm_gripper_base_link")
    p, R = grasp()
    side = [(d.geom_xpos[g] - p) @ R[:, 0] for g in pads]
    tip = [abs(v) - float(m.geom_size[g].min()) for g, v in zip(pads, side)]
    gaps.append(round(2000.0 * min(tip), 2))

# ── the parts, each in its body's frame
colours, scene = {}, trimesh.Scene()
PARENT = {b: b for b in SCANNER_BODIES + GRIPPER_BODIES + FINGER_BODIES}
made = {}
for g in range(m.ngeom):
    body = m.body(m.geom_bodyid[g]).name
    if m.geom_type[g] != mujoco.mjtGeom.mjGEOM_MESH or body not in PARENT:
        continue
    mesh = m.mesh(m.geom_dataid[g])
    v = m.mesh_vert[mesh.vertadr[0]:mesh.vertadr[0] + mesh.vertnum[0]]
    f = m.mesh_face[mesh.faceadr[0]:mesh.faceadr[0] + mesh.facenum[0]]
    v = v @ Rotation.from_quat(np.roll(m.geom_quat[g], -1)).as_matrix().T + m.geom_pos[g]
    rgba = m.mat_rgba[m.geom_matid[g]] if m.geom_matid[g] >= 0 else m.geom_rgba[g]
    key = (mesh.name, tuple(np.round(m.geom_pos[g], 6)), tuple(np.round(m.geom_quat[g], 6)))
    node = f"{body}__{mesh.name}"
    if key not in made:  # the two arms share their links
        part = trimesh.Trimesh(v, f, process=True)
        part.merge_vertices()
        part.visual = trimesh.visual.ColorVisuals(part)
        made[key] = f"mesh_{mesh.name}_{len(made)}"
        scene.add_geometry(part, geom_name=made[key], node_name=node)
    else:
        scene.graph.update(frame_to=node, geometry=made[key], matrix=np.eye(4))
    colours[node] = {"body": body, "mesh": mesh.name, "rgb": [round(float(c), 3) for c in rgba[:3]]}

OUT.mkdir(parents=True, exist_ok=True)
scene.export(OUT / "cell.glb")
(OUT / "cell.json").write_text(json.dumps({
    "frame": "metres, Z up, X right seen from the front of the cell, Y away from the viewer; origin under the assembly",
    "table_mm": -STAND * 1000, "reference_height_mm": REF_HEIGHT * 1000, "optics": OPTICS, "parts": colours,
    "scanner": {"x_mm": [round(float(x) * 1000, 2) for x in SCAN_X], "poses": scanner},
    "gripper": {"path_mm": path, "poses": gripper},
    "fingers": {"drive_rad": [round(float(v), 4) for v in drives], "gap_mm": gaps, "relative_to": "xarm_gripper_base_link",
                "poses": fingers},
}, separators=(",", ":")))
print("parts", len(colours), "meshes", len(made), "scan steps", len(SCAN_X), "gripper steps", len(along))
print("pad gap mm, open to closed:", gaps)
print("glb", (OUT / "cell.glb").stat().st_size, "json", (OUT / "cell.json").stat().st_size)
