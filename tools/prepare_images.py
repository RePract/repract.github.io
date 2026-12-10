"""Copy the paper's embedded figures into assets/img (source: pdfimages -png on the paper PDF)."""
import sys
from pathlib import Path
from PIL import Image

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[1] / "assets/img"
OUT.mkdir(parents=True, exist_ok=True)


def save(src, name, width=None, quality=86):
    im = Image.open(SRC / src).convert("RGB")
    if width and im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(OUT / name, quality=quality, optimize=True, progressive=True)
    print(name, im.size, (OUT / name).stat().st_size // 1024, "KB")


save("p1-000.png", "hero_rgb.jpg")
save("p1-001.png", "hero_scan_fail.jpg", quality=90)
save("p1-002.png", "hero_scan_pass.jpg", quality=90)
save("p1-004.png", "cell_a.jpg")
save("p1-006.png", "cell_b.jpg", 1400)
for src, name in [("p5-005", "gear_mesh"), ("p5-004", "bearing"), ("p5-003", "shaft"), ("p5-002", "bushing"),
                  ("p5-001", "cover"), ("p5-000", "retainer")]:
    save(src + ".png", f"task_{name}.jpg", 720)
save("p5-007.png", "sim_isaac.jpg")
save("p5-006.png", "sim_mujoco.jpg", 1200)
save("p5-009.png", "criteria.jpg", quality=92)
save(next(SRC.glob("fig2-*.png")).name, "overview.jpg", quality=90)
# Real-world recovery figure: rows in paper order; columns failure photo, scan before, recovery a/b, scan after.
ROWS = {"cover_tilted_jam": ("001", "000", "018", "019", "009"), "cover_on_shaft_tips": ("003", "005", "021", "020", "010"),
        "gear_tilted_jam": ("006", "008", "022", "024", "014"), "gear_suspended": ("013", "011", "023", "025", "016")}
for slug, (fail, scan0, ra, rb, scan1) in ROWS.items():
    save(f"p8-{fail}.png", f"real_{slug}_failure.jpg", 1200)
    save(f"p8-{scan0}.png", f"real_{slug}_scan_fail.jpg", quality=90)
    save(f"p8-{ra}.png", f"real_{slug}_recovery_a.jpg", 1200)
    save(f"p8-{rb}.png", f"real_{slug}_recovery_b.jpg", 1200)
    save(f"p8-{scan1}.png", f"real_{slug}_scan_pass.jpg", quality=90)
