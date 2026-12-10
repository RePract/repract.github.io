"""Build the title reel: real-robot moments and the simulation reel, taking turns.

    PYTHONPATH= ../.venv-xarm-isaac/bin/python tools/build_hero_reel.py      # from website/

Reads the recordings in real_world_videos/ and assets/video/hero_sim.mp4 (five 5-second parts, see join_hero_reel.py)
and writes assets/video/hero.mp4, hero.jpg and hero.json. hero.json lists when each part starts and whether it is
real or simulated; the page uses it to label the reel while it plays.

The real parts are cut, sped up at a constant rate and enlarged from 960x540 to the reel's size. Nothing else is
changed in them. They are shown whole: a part may name a crop box in PARTS to fill the picture with the gripper and the
part, but at 960x540 a crop is too soft once enlarged, so none is set. With a box that reaches below the recorded
frame, the strip is filled with the page's background colour (BELOW) and the recording's last rows fade into it.
"""
import json
from pathlib import Path

import imageio.v2 as imageio
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
REAL, OUT = ROOT / "real_world_videos", ROOT / "assets/video"
SIZE, FPS, FADE = (1600, 900), 30, 12  # FADE: frames two neighbouring parts are blended over

BELOW, EDGE = (5, 6, 7), 20  # fill under the recorded frame (the page's --bg), and the rows that fade into it

# (kind, source, start s, end s, speed, crop box (left, top, width) in the 960x540 recording or None, what it shows)
PARTS = [
    ("real", "gear_recover1", 76.0, 88.0, 3, None, "the arm seats the gear"),
    ("sim", "hero_sim", 0, 5, 1, None, "part 1 of the simulation reel"),
    ("real", "cover_recover1", 2.5, 10.5, 2, None, "the arm reaches for the cover"),
    ("sim", "hero_sim", 5, 10, 1, None, "part 2 of the simulation reel"),
    ("real", "gear_recover2", 88.0, 106.0, 5, None, "the profiler sweeps the gear assembly"),
    ("sim", "hero_sim", 10, 15, 1, None, "part 3 of the simulation reel"),
    ("real", "cover_recover2", 133.0, 143.0, 3, None, "the arm seats the cover"),
    ("sim", "hero_sim", 15, 20, 1, None, "part 4 of the simulation reel"),
    ("real", "cover_recover2", 164.0, 189.0, 6, None, "the profiler sweeps the cover assembly"),
    ("sim", "hero_sim", 20, 25, 1, None, "part 5 of the simulation reel"),
]


def cropped(im, box):
    """The box of the recording, on the background colour where the box reaches below the frame."""
    left, top, width = box
    height = width * 9 // 16
    part = im[top:top + height, left:left + width].astype(np.float32)
    fill = np.array(BELOW, np.float32)
    if top + height > im.shape[0]:
        keep = np.ones(len(part), np.float32)
        keep[-EDGE:] = np.linspace(1, 0, EDGE + 1)[1:]
        part = part * keep[:, None, None] + fill * (1 - keep[:, None, None])
    canvas = np.empty((height, width, 3), np.float32)
    canvas[:] = fill
    canvas[:len(part)] = part
    return canvas.astype(np.uint8)


def frames(kind, source, start, end, speed, box):
    path = OUT / "hero_sim.mp4" if kind == "sim" else REAL / f"{source}.mp4"
    reader = imageio.get_reader(path, format="ffmpeg")
    rate = reader.get_meta_data()["fps"]
    first, count = round(start * rate), round((end - start) * rate / speed)
    reader.set_image_index(first)
    out = []
    for k in range((count - 1) * speed + 1):
        im = reader.get_next_data()
        if k % speed == 0:
            im = cropped(im, box) if box else im
            out.append(np.asarray(Image.fromarray(im).resize(SIZE, Image.LANCZOS)) if im.shape[1] != SIZE[0] else im)
    reader.close()
    return out


def main():
    writer = imageio.get_writer(OUT / "hero.mp4", fps=FPS, codec="libx264", quality=None, pixelformat="yuv420p",
                                macro_block_size=4,
                                output_params=["-crf", "26", "-preset", "slow", "-movflags", "+faststart", "-an"])
    written, tail, listing, poster = 0, [], [], None
    for n, (kind, source, start, end, speed, box, shows) in enumerate(PARTS):
        part = frames(kind, source, start, end, speed, box)
        # the part is taken to start at the middle of the blend with the one before it
        listing.append({"start": round((written + len(tail) / 2) / FPS, 2), "kind": kind, "source": source,
                        "from": start, "to": end, "speed": speed, "crop": box, "shows": shows})
        for k, old in enumerate(tail):
            a = (k + 1) / (len(tail) + 1)
            writer.append_data((old * (1 - a) + part[k] * a).astype(np.uint8))
        body = part[len(tail):] if n == len(PARTS) - 1 else part[len(tail):-FADE]
        for im in body:
            writer.append_data(im)
        poster = part[min(45, len(part) - 1)] if poster is None else poster
        written += len(tail) + len(body)
        tail = [] if n == len(PARTS) - 1 else part[-FADE:]
        print(f"{kind:4s} {source:15s} {len(part):4d} frames, starts at {listing[-1]['start']:.2f} s", flush=True)
    writer.close()
    Image.fromarray(poster).save(OUT / "hero.jpg", quality=80)
    info = {"file": "hero.mp4", "poster": "hero.jpg", "seconds": round(written / FPS, 2), "parts": listing}
    (OUT / "hero.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"wrote {OUT / 'hero.mp4'}: {written / FPS:.1f} s, {(OUT / 'hero.mp4').stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
