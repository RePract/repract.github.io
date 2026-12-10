"""Cut the real-robot recordings in real_world_videos/ into the clips the page plays (assets/video/real/runs/).

    PYTHONPATH= ../.venv-xarm-isaac/bin/python tools/prepare_real_videos.py

Each recording is one fixed wide shot of the cell with sound. The page's clip has no sound and is shortened in time
only: seconds in which nothing moves play 30 times faster, the profiler's slow sweep 5 times, and arm motion 2 times
(failed runs) or 3 times (recoveries). Nothing is cut out or reordered. A run pairs a failed nominal run with the
recovery recorded from the state it left: the pairs were matched by comparing the last frame of each failure with the
first frame of each recovery. Writes runs.json with each clip's length and overall speed.
"""
import json
from pathlib import Path

import imageio.v2 as imageio
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC, OUT = ROOT / "real_world_videos", ROOT / "assets/video/real/runs"
# run id -> (task, failed nominal run, recovery from the state it left or None)
RUNS = {
    "cover_1": ("Dual-Shaft Cover Assembly", "cover_failure1", "cover_recover1"),
    "cover_2": ("Dual-Shaft Cover Assembly", "cover_failure2", "cover_recover2"),
    "gear_1": ("Gear Mesh Insertion", "gear_failure2", "gear_recover1"),
    "gear_2": ("Gear Mesh Insertion", "gear_failure1", "gear_recover2"),
}
STILL, SWEEP = 0.003, 0.020  # share of pixels changing within a second: below STILL nothing moves, below SWEEP only the profiler
IDLE_X, SWEEP_X = 30, 5


def small(frame):
    return np.asarray(Image.fromarray(frame).convert("L").resize((240, 135)), dtype=np.float32)


def shorten(name, out, arm_x):
    reader = imageio.get_reader(SRC / f"{name}.mp4", format="ffmpeg")
    fps = reader.get_meta_data()["fps"]
    # how much of the picture changes in each second
    moved, prev = [], None
    for i, frame in enumerate(reader):
        if i % 3:
            continue
        grey, sec = small(frame), int(i / fps)
        if len(moved) <= sec:
            moved.append(0.0)
        if prev is not None:
            moved[sec] = max(moved[sec], float(np.mean(np.abs(grey - prev) > 12)))
        prev = grey
    # a second next to arm motion counts as arm motion, so starts and stops are not rushed
    arm = [m >= SWEEP for m in moved]
    speed = [arm_x if any(arm[max(0, s - 1):s + 2]) else SWEEP_X if moved[s] >= STILL else IDLE_X for s in range(len(moved))]
    writer = imageio.get_writer(out, fps=30, codec="libx264", quality=None, pixelformat="yuv420p", macro_block_size=4,
                                output_params=["-crf", "25", "-preset", "slow", "-movflags", "+faststart", "-an"])
    due, kept, total, first = 1.0, 0, 0, None
    for i, frame in enumerate(imageio.get_reader(SRC / f"{name}.mp4", format="ffmpeg")):
        total += 1
        due += 1 / speed[min(int(i / fps), len(speed) - 1)]
        if due >= 1:
            due -= 1
            writer.append_data(frame)
            kept += 1
            first = frame if first is None else first
    for _ in range(24):  # hold the last frame: the state the clip ends in
        writer.append_data(frame)
    writer.close()
    Image.fromarray(first).save(out.with_suffix(".jpg"), quality=82)
    return {"file": out.name, "poster": out.with_suffix(".jpg").name, "source": f"{name}.mp4", "source_seconds": round(total / fps, 1),
            "seconds": round((kept + 24) / 30, 1), "speed": round(total / fps / (kept / 30), 1)}


OUT.mkdir(parents=True, exist_ok=True)
book = {}
for run, (task, failure, recovery) in RUNS.items():
    book[run] = {"task": task, "failure": shorten(failure, OUT / f"{run}_failure.mp4", 2)}
    if recovery:
        book[run]["recovery"] = shorten(recovery, OUT / f"{run}_recovery.mp4", 3)
    print(run, {k: (v["seconds"], v["speed"]) for k, v in book[run].items() if k != "task"}, flush=True)
(OUT / "runs.json").write_text(json.dumps(book, indent=1))
