# RePract project page

Static site, no build step. Open `index.html` through any web server:

    cd website && python3 tools/serve.py         # then http://127.0.0.1:8765

`tools/serve.py` is `python3 -m http.server` plus a header that makes the browser check for newer files on every
load. The page's own scripts and styles are linked with a `?v=` tag in `index.html`; change the tag when they change,
so that visitors of the published site do not keep old copies.

## Before it goes public

- `js/data.js`: `LINKS.paper` is the arXiv link; `RePract.pdf` in this folder is the copy the figures were taken
  from. Set `LINKS.code` to turn that button on. `LINKS.video` points at the promo video in `promo/`, which plays in
  a window over the page; change it to a YouTube or other link once the video is hosted elsewhere.
- Authors and affiliations are in the hero block of `index.html` and in the BibTeX block.

## Promo video

`promo/repract_promo.mp4` (1920x1080, 30 fps, about 92 s, no sound) is built from the same material as the page: the
real recordings, the simulation clips, the paper's images and numbers, and the "One scan. Many ways back." stage.

    PYTHONPATH= ../.venv-xarm-isaac/bin/python promo/make.py                       # everything, a few minutes
    PYTHONPATH= ../.venv-xarm-isaac/bin/python promo/make.py --only film encode    # after editing film.html
    PYTHONPATH= ../.venv-xarm-isaac/bin/python promo/make.py --serve               # watch promo/film.html in a browser

The film is a web page, `promo/film.html`: every moving property is set by script for a given time, so any frame can
be drawn on request. `make.py` cuts the recordings named in `promo/clips.json` into still frames, records the site's
3D stage step by step (through `window.reasonAt`, which `js/reason3d.js` offers when a case is held with `?reason=`),
asks the film page for each frame through headless Chrome (`promo/capture.mjs`) and joins the frames. Intermediate
files go to `promo/work/` (or `--work <folder>`), about 2 GB, safe to remove.

To change the film: scene lengths are `LENGTHS` in `film.html` (keep `DURATION` equal to their sum), each scene's
timing is its function in `draw`, the wording is in the HTML, and the recordings, time windows and speeds are in
`clips.json`. Every real shot carries a "Real robot" tag with its speed, every simulated one a "Simulation" tag.
Needs google-chrome, node, and a network connection for the fonts.

## Real-robot clips

Drop the files named in `assets/video/real/README.md` into that folder. Each recovery case plays the real clip when
its file exists and a labelled simulation clip when it does not. No code change is needed.

### Title reel

The video behind the title, `assets/video/hero.mp4`, alternates real-robot moments with the five parts of the
simulation reel `assets/video/hero_sim.mp4`. `tools/build_hero_reel.py` builds it (the `PARTS` list names each
recording, its time window and its speed) together with `hero.jpg` and `hero.json`. The page reads `hero.json` to
label the part on screen "Real robot" or "Simulation". The real parts are cut, sped up at a constant rate (2x to 3x
for arm motion, 5x to 6x for the profiler's sweep) and enlarged to the reel's size; nothing else is changed in them.
They are shown whole. `PARTS` can also name a crop box per part, but the recordings are 960x540 and a crop is too soft
once enlarged, so none is set; it becomes useful with higher-resolution recordings.
`hero_sim.mp4` is only the builder's input and is the fallback if `hero.json` is missing.

    PYTHONPATH= ../.venv-xarm-isaac/bin/python tools/build_hero_reel.py

### Recorded runs (Robot section)

The originals are in `real_world_videos/` (ten wide shots of the cell with sound, 92 MB; leave the folder out when
publishing). `tools/prepare_real_videos.py` cuts them into `assets/video/real/runs/`: no sound, shortened in time only
(waiting plays 30 times faster, the profiler's sweep 5 times, arm motion 2 to 3 times; nothing is removed or
reordered), with `runs.json` listing each clip's length and overall speed. A run pairs a failed run of the assembly
program with the recovery recorded from the state it left; the pairs were matched by comparing the last frame of each
failure with the first frame of each recovery (`RUNS` in the script). Two more failure recordings (`cover_failure3`, `cover_failure4`) have no recovery recording and are not shown.

The page plays a run's failure, then its recovery, and round again; the tabs pick the run. The sentences under the
clips (`RUNS` in `js/data.js`) say only what is visible in the footage. These runs are not yet tied to the four
Fig. 5 cases below them, which still play simulation stand-ins until their own files exist.

    PYTHONPATH= ../.venv-xarm-isaac/bin/python tools/prepare_real_videos.py

## Inspection stations (first section)

`js/inspect3d.js` draws the two stations ("Today" and "RePract") in 3D, on one 15-second clock. Each station is our
cell from its CAD: the Keyence LJ-X8200 laser profiler on its bracket on the inspection arm, the optical table, and
in the RePract lane the manipulation arm with its gripper and claws. The cover is left tilted; the profiler's laser
line crosses the assembly and colours each surface by how far it sits above its seated CAD position (green in place,
yellow to red out of place). In the RePract lane the gripper lifts the cover, levels it and seats it, and the
profiler scans again. The phase boundaries are the `START` table, the captions are `NOTES` and the camera shots are
`SHOTS`, at the top of the file. It is a rendering, not a recording, and shows no measured values.
`?inspect=0.5` in the page address holds both lanes at that point of the loop, for stills and checks.

The cell comes from `tools/export_cell_models.py`, which reads the cell's MuJoCo model
(`Plan A/assets/workcell_mujoco/plan_a_cell`) and writes `assets/models/cell.glb` (every part once, 2.8 MB) and
`assets/models/cell.json` (colours, and each body's pose along the scan, along the gripper's reach and through the
claws' closing, solved with the model's kinematics). The page only interpolates those poses. The laser is drawn as
the head's datasheet gives it, with the values the project's simulated profiler uses
(`Plan A/src/plan_a/simulation/simulated_profiler.py`): the line leaves the head 245 mm above the reference plane
and its width grows from 64 to 80 mm over the 68 mm measuring range. Both arms stand on the table as on the real
cell; as in the simulation clips, the inspection arm is at its nominal mount, not its measured pose.

    PYTHONPATH= ../.venv-xarm-isaac/bin/python tools/export_cell_models.py

A lane plays real footage instead as soon as its file exists: `assets/video/real/inspect_today.mp4` (inspection on a
production line, any method) and `assets/video/real/inspect_ours.mp4` (our laser check and recovery). `js/inspect.js`
is a flat SVG version that takes over where WebGL is unavailable. `js/parts.js` loads the models for both 3D sections.

## Scan, read, recover ("One scan. Many ways back.")

`js/reason3d.js` shows, for 14 failed states of five tasks, what happens after a failed check: the scan, the state the
recovery program reads, the recovery it chooses, its steps, and the scan after it. Each case is one recorded
simulation episode, the same ones as the recovery-skill clips (`Plan A/outputs/recovery_skill_figure_20261123/specs`).
The task tabs and state chips pick a case; left alone, the section plays a task's states one after another.

The scene is the cell from its CAD with the task's fixture on the table. The profiler's laser line crosses it and
leaves a point cloud coloured by height; the view darkens and points more than 1 mm (`TOL`) from the CAD height run
from yellow to red; the part is outlined where the model puts it (white) and where it is (red); the part then follows
its recorded path back with a blue outline, and a second scan turns green. The cloud is taken from the model on the
page: `heights()` renders the fixture from straight above and reads back the top surface on a grid (`GRID`), once with
the part at its seat (the CAD heights) and once as it failed. It is not a recorded laser scan, and the robot's motion
is not drawn; the clip beside the scene shows the recorded recovery.

What comes from where:

- `assets/models/tasks/<task>.glb` and `assets/models/tasks/cases.json` are written by
  `tools/export_recovery_cases.py` from each task's MuJoCo model and each episode's ground truth: the part's height,
  tilt and lateral deviation at the first and the last tick (the numbers in the "Scan" and "Scans again" rows), and
  every body's pose along the episode, with keyframes spaced evenly along the part's motion.
- The words (`TRACE` at the top of `js/reason3d.js`: the state's short name, the "Reads" sentence and the steps) are
  written by hand from each episode's record (its events and the note in the spec). The "Chooses" line is the skill's
  name from the spec. Edit them there.
- The episodes come from several learned recovery programs, not one. Retainer Plate Placement is left out: its one
  episode succeeds during the run but is not successful at its last tick.

`?reason=bearing_00@0.45` in the page address holds that case at that point of its loop. The outlines use three.js's
wide lines (`js/vendor/three/jsm/lines/`, r160). Without WebGL the clip's first frame stands in for the scene.

    cd "Plan A" && PLAN_A_NO_HARDWARE=1 PYTHONPATH= ../.venv-xarm-isaac/bin/python ../website/tools/export_recovery_cases.py

## Gearbox teardown (Tasks section)

`js/gearbox.js` draws `assets/models/gearbox.glb` (a copy of `Task_gearbox/assembly.glb`) with three.js r160, vendored
in `js/vendor/three/`, so the page needs no network for it. The layers, the lift of each layer in the exploded view,
and the camera for each scroll step are the `LAYERS` and `VIEWS` tables at the top of that file. For each task, the
part that moves and the parts already in place follow `Plan A/assets/tasks/gearbox_preview/v3/gearbox_tasks/data/tasks/<id>/task.json`.
The page must be served over http for the model to load; opening `index.html` from disk shows the text only.

## Regenerating assets

    # simulation clips and hero reel: offline replay of the recorded episodes, drawn by Isaac Sim (see below)
    python3 tools/build_data.py
    # figures taken from the paper PDF
    pdfimages -png -f 1 -l 1 RePract.pdf /tmp/pdfimg/p1   # likewise pages 3, 5, 8 as p3, p5, p8
    pdftoppm -f 3 -l 3 -r 300 -x 235 -y 270 -W 2090 -H 1075 -png RePract.pdf /tmp/pdfimg/fig2
    python3 tools/prepare_images.py /tmp/pdfimg

### Simulation clips (Isaac Sim render)

The 21 skill clips in `assets/video/sim/` and the hero reel `assets/video/hero_sim.mp4` replay recorded episodes: every
frame sets the arm joints, the gripper and the part poses from the recording and draws the scene with Isaac Sim's
renderer. No physics runs during the replay. The episodes themselves were recorded in the MuJoCo evaluation, so the
page labels these clips "Simulation" and nothing more specific.

Isaac needs a free GPU (about 10 GB). The renders on the page were made on the lab server, one process at a time:

    python3 tools/bundle_episodes.py /tmp/isaac_bundle        # the 21 episodes and their camera specs, 19 MB
    # copy the bundle and tools/render_isaac_videos.py to the machine with the GPU, then from "Plan A/", per task:
    PLAN_A_DEVICE=cuda:0 PLAN_A_NO_HARDWARE=1 PLAN_A_PYTHON=../.venv-xarm-isaac/bin/python PYTHONPATH= \
      scripts/isaac_slot.sh -w 60 scripts/plan_a.sh render_isaac_videos.py <task> --bundle bundle --out out
    # the same with --hero --out hero for gear_mesh_medium, gearbox_second-cover, gearbox_shaft_chamfer, gearbox_bearing
    # copy out/*.mp4, out/*.jpg and out/manifest.json into assets/video/sim/, then join the reel:
    ../.venv-xarm-isaac/bin/python tools/join_hero_reel.py <folder with hero_seg_0..4.mp4>

Run the tasks one after another: each run adds its clips to `out/manifest.json`, and two runs at once lose entries.
`--only K --test frame.jpg` renders a single frame of skill K for checking the look.

The renderer changes the picture, not the task (`render_isaac_videos.py`, "The look of the page"): the sky light is
dimmed, the grid floor around the table is hidden, and the table is drawn 150 mm further back. The simulation
places the inspection arm at its measured pose, 21 mm above the table and a few millimetres off its mount, where it
would hang in the air; the renderer draws it at the manipulation arm's height and puts the same 5 mm plate under
both arms, centred under each. On the real cell both arms are bolted to the table the same way
(`assets/img/cell_a.jpg`). The inspection arm does not move in these recordings.

`assets/video/sim_mujoco/` keeps the earlier MuJoCo renders of the same clips (`tools/render_sim_videos.py`,
`tools/render_hero_reel.py`, both run locally with `MUJOCO_GL=egl`). The page does not load them; leave the folder
out when publishing.

All numbers on the page are in `js/data.js` and come from the paper's tables and figures. The Tasks section keeps its
numbers in `index.html`: per-task successes are the ASPIRE (Opus 5.5) and RePract columns of Table 1, failure counts
are Fig. 6, and the housing size and part count are from `Task_gearbox/README.md`.
