"""Collect what render_isaac_videos.py needs into one folder that can be copied to another machine.

    python3 tools/bundle_episodes.py <out dir>

Writes specs/<task>.json (the skill list and camera angles, with each episode path made relative to the bundle)
and, for each episode, trajectory.jsonl and privileged/ground_truth.jsonl.
"""
import json
import shutil
import sys
from pathlib import Path

FIG = Path("/mnt/ssd/ASPIRE/Plan A/outputs/recovery_skill_figure_20261123")
TASKS = ["gear_mesh_medium", "gearbox_bearing", "gearbox_bushing", "gearbox_shaft_chamfer",
         "gearbox_second-cover", "gearbox_third-cover"]
out = Path(sys.argv[1])
(out / "specs").mkdir(parents=True, exist_ok=True)
for task in TASKS:
    spec = json.loads((FIG / f"specs/{task}.json").read_text())
    for k, s in enumerate(spec["skills"]):
        src, rel = Path(s["episode"]), f"episodes/{task}/{k:02d}"
        (out / rel / "privileged").mkdir(parents=True, exist_ok=True)
        for name in ("trajectory.jsonl", "privileged/ground_truth.jsonl"):
            shutil.copyfile(src / name, out / rel / name)
        s["source_episode"], s["episode"] = s["episode"], rel
    (out / f"specs/{task}.json").write_text(json.dumps(spec, indent=1))
    print(task, len(spec["skills"]), "episodes")
