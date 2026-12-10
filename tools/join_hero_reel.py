"""Join the Isaac-rendered parts of the opening reel (render_isaac_videos.py --hero) into assets/video/hero_sim.mp4.

    python tools/join_hero_reel.py <folder with hero_seg_0.mp4 ... hero_seg_4.mp4>
"""
import sys
from pathlib import Path

import imageio.v2 as imageio
from PIL import Image

src, out = Path(sys.argv[1]), Path(__file__).resolve().parents[1] / "assets/video"
writer = imageio.get_writer(out / "hero_sim.mp4", fps=30, codec="libx264", quality=None, pixelformat="yuv420p",
                            macro_block_size=1, output_params=["-crf", "25", "-preset", "slow", "-movflags", "+faststart"])
for n in range(5):
    for im in imageio.get_reader(src / f"hero_seg_{n}.mp4"):
        writer.append_data(im)
writer.close()
Image.fromarray(imageio.get_reader(out / "hero_sim.mp4").get_data(60)).save(out / "hero_sim.jpg", quality=80)
print("wrote", out / "hero_sim.mp4")
