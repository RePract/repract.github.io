#!/usr/bin/env python3
"""Build the promo video, promo/repract_promo.mp4.

    PYTHONPATH= ../.venv-xarm-isaac/bin/python promo/make.py            # from website/, everything
    ... promo/make.py --only film encode                                # redo the film after editing film.html
    ... promo/make.py --serve                                           # only serve, to watch promo/film.html in a browser

The film is a web page, promo/film.html, that can draw any moment of itself. The steps:

  clips    cut the recordings named in clips.json into numbered still frames (a part is [from s, to s, speed])
  reason   record the site's "One scan. Many ways back." stage, step by step, for the cases in REASON
  film     ask film.html for every frame and save it as a PNG (several headless Chrome processes side by side)
  encode   join the PNGs into the video

Everything made on the way goes to the work folder (--work, default promo/work): about 2 GB, safe to remove.
Needs google-chrome, node, and the Python packages imageio, imageio-ffmpeg and pillow.
"""
import argparse
import json
import re
import subprocess
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE = HERE.parent
FPS = 30
REASON = {"second_cover_00": 198, "gear_mesh_03": 198}  # case -> frames recorded of its loop
STEPS = ["clips", "reason", "film", "encode"]


def serve(work, port):
    class Handler(SimpleHTTPRequestHandler):
        def translate_path(self, path):  # /work/... is the work folder, everything else the site
            clean = path.split("?", 1)[0].split("#", 1)[0]
            if clean.startswith("/work/"):
                return str(work / clean[len("/work/"):])
            return super().translate_path(path)

        def end_headers(self):
            self.send_header("Cache-Control", "no-cache")
            super().end_headers()

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(SITE)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def save_index(work, add):
    path = work / "clips.json"
    index = json.loads(path.read_text()) if path.exists() else {}
    index.update(add)
    path.write_text(json.dumps(index, indent=1) + "\n")


def clips(work):
    import imageio.v2 as imageio
    from PIL import Image

    index = {}
    for name, clip in json.loads((HERE / "clips.json").read_text()).items():
        out = work / "frames" / name
        out.mkdir(parents=True, exist_ok=True)
        reader = imageio.get_reader(SITE / clip["src"], format="ffmpeg")
        rate = reader.get_meta_data()["fps"]
        n, cuts = 0, []
        for start, end, speed in clip["parts"]:
            cuts.append(n)
            first, count = round(start * rate), int((end - start) * rate / speed)
            reader.set_image_index(first)
            at = first
            for k in range(count):
                want = first + round(k * speed)
                while at <= want:
                    im = reader.get_next_data()
                    at += 1
                im = Image.fromarray(im)
                if clip.get("width"):
                    im = im.resize((clip["width"], round(clip["width"] * im.height / im.width)), Image.LANCZOS)
                im.save(out / f"{n:05d}.jpg", quality=92)
                n += 1
        reader.close()
        index[name] = {"n": n, "cuts": cuts, "ext": "jpg"}
        print(f"clips   {name:14s} {n:4d} frames", flush=True)
    save_index(work, index)


def reason(work, base):
    jobs = {case: subprocess.Popen(["node", str(HERE / "capture.mjs"), "reason", base + "/", str(work / "frames" / f"reason_{case}"),
                                    case, str(n)]) for case, n in REASON.items()}
    for case, job in jobs.items():
        if job.wait():
            sys.exit(f"recording {case} failed")
        print(f"reason  {case}: {REASON[case]} frames", flush=True)
    save_index(work, {f"reason_{case}": {"n": n, "cuts": [0], "ext": "png"} for case, n in REASON.items()})


def film(work, base, workers):
    seconds = float(re.search(r"const DURATION = ([\d.]+);", (HERE / "film.html").read_text()).group(1))
    total = round(seconds * FPS)
    out = work / "film"
    out.mkdir(parents=True, exist_ok=True)
    step = -(-total // workers)
    jobs = [subprocess.Popen(["node", str(HERE / "capture.mjs"), "film", base + "/promo/film.html?capture", str(out),
                              str(a), str(min(total, a + step))]) for a in range(0, total, step)]
    if any(job.wait() for job in jobs):
        sys.exit("capturing the film failed")
    print(f"film    {total} frames ({seconds} s)", flush=True)
    return total


def encode(work):
    import imageio.v2 as imageio

    frames = sorted((work / "film").glob("*.png"))
    target = HERE / "repract_promo.mp4"
    writer = imageio.get_writer(target, fps=FPS, codec="libx264", quality=None, pixelformat="yuv420p", macro_block_size=4,
                                output_params=["-crf", "18", "-preset", "slow", "-movflags", "+faststart", "-an"])
    for path in frames:
        writer.append_data(imageio.imread(path)[..., :3])
    writer.close()
    from PIL import Image
    Image.open(frames[min(len(frames) - 1, round(11.5 * FPS))]).convert("RGB").resize((1280, 720), Image.LANCZOS).save(
        target.with_suffix(".jpg"), quality=85)  # the title frame, shown by the page before the video starts
    print(f"encode  {target}: {len(frames) / FPS:.1f} s, {target.stat().st_size / 1e6:.1f} MB", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", type=Path, default=HERE / "work")
    ap.add_argument("--only", nargs="+", choices=STEPS, default=STEPS)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--port", type=int, default=8791)
    ap.add_argument("--serve", action="store_true", help="serve the site and the work folder, and wait")
    args = ap.parse_args()
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    server = serve(work, args.port)
    base = f"http://127.0.0.1:{args.port}"
    if args.serve:
        print(f"{base}/promo/film.html   (add ?t=12.5 to hold a moment)")
        threading.Event().wait()
    if "clips" in args.only:
        clips(work)
    if "reason" in args.only:
        reason(work, base)
    if "film" in args.only:
        film(work, base, args.workers)
    if "encode" in args.only:
        encode(work)
    server.shutdown()


if __name__ == "__main__":
    main()
