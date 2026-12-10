# Real-robot clips

Drop the real-robot recordings here with these exact names. The page checks for each file when it loads:
if the file is there it plays it with a "Real robot" label, otherwise it plays the matching simulation
clip with a "Simulation stand-in" label.

| File | Case (paper Fig. 5) | Task |
| --- | --- | --- |
| `cover_tilted_jam.mp4` | Tilted cover jam | Dual-Shaft Cover Assembly |
| `cover_on_shaft_tips.mp4` | Cover on the shaft tips | Dual-Shaft Cover Assembly |
| `gear_tilted_jam.mp4` | Tilted gear jam | Gear Mesh Insertion |
| `gear_suspended.mp4` | Gear suspended | Gear Mesh Insertion |
| `inspect_today.mp4` | First section, "Today" station: inspection on a production line, any method. Footage from elsewhere needs a licence that allows reuse; add the credit to the caption in `index.html` | — |
| `inspect_ours.mp4` | First section, "RePract" station: our laser check, recovery, and second check | — |

Recommended: H.264 MP4, 16:9, 1280x720 or 1920x1080, no audio, 10 to 30 s, under 8 MB each.
The player crops to 16:9 (`object-fit: cover`), loops, and starts muted.
