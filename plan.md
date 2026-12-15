# Squat Tempo: project plan

## Goal
Analyze phone videos of my squat sets to get, per rep:
- depth: does my knee angle (the angle between thigh and shin) reach
  90° or less at the bottom? That's my standard for low enough.
- eccentric / pause / concentric time, against my 2-2-1 target tempo
I squat alone, so this replaces a coach watching.

Product goal (2026-11): one phone, any angle, in a real gym, with
measured accuracy. Live per-rep cues during the set, a detailed review
after it, and a 3D view of the set that can be turned to a true side
view even when filmed from 45°. See Roadmap.

## Roadmap: to the 3D viewer
Order matters: build the viewer on the rough 3D we already have, so the
whole experience works before the better 3D model arrives. Then
swapping in WHAM / 4DHumans is only a data change.

### Phase 0: housekeeping (before starting)
- [ ] Commit the 2026-11-18 pipeline changes (walkout / standing fix).
- [ ] Decide the 3D data format (below) so every phase writes the same
      thing.

Pose-sequence format, one JSON per clip, data/recon/<clip>.<source>.json:
- source ("pipeline" | "wham" | "4dhumans"), fps, frame times (s)
- joint names + per-frame 3D positions (metres, y up, floor at y = 0,
  lifter facing +z), per-joint confidence (0–1)
- per-frame knee angle, phase label, rep number (from the pipeline)
- video size + camera position/direction, so the 3D can be drawn from
  the original camera's viewpoint and lined up with the video

### Phase 1: viewer v0, on the Mac, no GPU
- [x] 1.1 Exporter src/recon_export.py → data/out/<clip>/pose.json
      (written by every report). Changed from the plan: not MediaPipe
      world landmarks (20-40° off at diagonals) but the knee angle's own
      view factor applied to every near-side joint, so the 3D knee angle
      equals the report's (home: within 0.4°, p95). Widths from MediaPipe
      world; far side mirrored (symmetric squat assumed); head from the
      ear (nose is a guess from behind). Frames the pipeline rejects
      (ankle above hip) are left empty.
- [x] 1.2 frontend/viewer.js, three.js r160 vendored in
      frontend/vendor/three (MIT). Video left, 3D right, one timeline
      (the video is the clock; own clock if the video can't play).
- [x] 1.3 Buttons: Your camera / Side / Front / Free (drag = free).
- [x] 1.4 Knee arc + angle label (green when ≤ depth goal), knee-height
      line, body coloured by phase, phase strip under the scrubber, rep
      buttons, far side faded, low-confidence joints drawn smaller.
- [x] 1.5 server.py: /files/<name>/pose.json and
      /api/sessions/<name>/video (range requests, so seeking works);
      "View in 3D" on the results page; #/s/<name>/3d?t=6.4&view=side
      opens at a moment.
- [ ] Check video + 3D sync in a real browser (headless Chrome can't
      decode iPhone HEVC .MOV, so screenshots showed the 3D only).
- Known v0 roughness: arms when filmed from behind (MediaPipe guesses
  hidden wrists); brief height spikes at lockout and while walking.

### Phase 2: real 3D reconstruction in Colab
- [ ] 2.1 Colab notebook (notebooks/recon_colab.ipynb): mount Google
      Drive, install WHAM, run on all 6 clips. Tripod clips: treat the
      camera as fixed (skip camera-motion tracking). Fallback if WHAM
      won't install: 4DHumans (frame by frame, then smooth).
- [ ] 2.2 Pick the lifter when several people are found: match to the
      person MediaPipe tracked (hip position per frame).
- [ ] 2.3 Handle portrait rotation and the 60 fps clip (ojas205).
- [ ] 2.4 Export the same pose JSON (SMPL joints → our joint names),
      save to Drive, download into data/recon/.
- Done when: 6 *.wham.json files load in the viewer.

### Phase 3: compare and decide
- [ ] 3.1 Viewer toggle: pipeline 3D vs WHAM 3D on the same clip.
- [ ] 3.2 Accuracy table: bottom knee angle per rep, from WHAM vs our
      pipeline vs truth (home.mov side-on 2D). Plus whether the depth
      verdict (≤ 90°) agrees on every clip, and how each handles the
      occluded side.MOV.
- [ ] 3.3 Decide: if WHAM is clearly better, it becomes the detailed
      review's knee angle; the pipeline stays for live mode.
- Done when: the table is in this file with a decision.

### Phase 4: ground truth (needed to claim accuracy)
- [ ] 4.1 Recording protocol: two phones at once, one side-on (truth)
      plus one at 20° / 45° / rear-45°; clap at the start to sync;
      bodyweight and loaded; several lifters.
- [ ] 4.2 Error by camera angle for each method. This is the
      "accurate to X° from any angle" number.

### Later (after the viewer)
- Correction model trained on phase 4 data (removes the 3D model's bias)
- Live web app: on-device MediaPipe, per-rep spoken cues
- Small distilled model so live mode gets near-3D-quality knee angles
- Real users (team / gym), history, coach view
- Balance, bar path, joint loads (OpenSim), physics

### Open questions / risks
- Licensing: SMPL and models built on it are research-only. Fine for
  experiments; check before anything commercial. Viewer uses a simple
  stylised body, not the SMPL mesh.
- WHAM on loaded deep squats is untested: it may pull deep poses toward
  "average" and read shallow. Phase 3 measures this.
- MediaPipe world landmarks (v0) are 20–40° off at diagonal views: v0
  will look rough. Expected; it's for building the UI.

## Decisions so far
- Python (OpenCV, MediaPipe, NumPy, SciPy, matplotlib), Python 3.12 venv.
- Workflow: record on my phone, analyze on my computer. Phone use later
  (upload server or port to phone) once the pipeline works.
- Inspired by github.com/Premuthung/Gym_form_coach- (MediaPipe pose,
  angle-based rep counting, rule-based scoring).
- Should work from any horizontal camera angle, not just side-on.

## Pipeline
1. src/video_io.py: video → (timestamp_s, frame), using real
   timestamps (CAP_PROP_POS_MSEC), not frame_index / fps
2. src/pose.py: MediaPipe pose per frame → save landmarks to CSV
   (the slow step: run once, cache, iterate on later steps)
3. src/angles.py: knee angle (hip–knee–ankle), plus hip height for
   rep detection
4. src/signal.py: fill low-visibility gaps, smooth, angular speed
5. src/reps.py: find reps, split into eccentric / pause / concentric
   by speed thresholds, record the smallest knee angle per rep and
   whether it reached ≤ 90°
6. src/report.py: plot + video with skeleton overlay
Plus main.py (CLI), a notebook for exploring, tests/ with fake data
of known timings and angles.

## Measuring the knee angle
- Side-on: the 2D angle between the knee→hip and knee→ankle vectors
  (in pixels) is close to the true angle.
- From other angles, the 2D angle is distorted, because thigh and
  shin point partly toward the camera and look shorter (foreshortening).

## Any-angle idea
Turning the camera around me mostly changes horizontal distances, not
heights (if the camera is level, at about hip height). So:
- Measure thigh and shin length while standing. Both are vertical
  then, so neither is foreshortened.
- At any frame, each segment's tilt from vertical ≈
  acos(vertical extent / standing length).
- If thigh and shin stay in one plane (knees tracking over toes):
  knee angle ≈ 180° − thigh tilt − shin tilt.
- Cross-check with MediaPipe's 3D world landmarks (3D knee angle).
- Validate: film one set from the side and the diagonal at the same
  time, then compare knee angles rep by rep.
Fails when filmed straight from the front, with the camera far above
or below hip height, or with heavy occlusion.

## Test clip: data/videos/diag_01.mp4 (not in git)
- ~23.5 s, 705 frames, essentially constant 30 fps (one 0.042 s gap)
- Stored as 1280×720 with a −90° rotation tag: actually portrait.
  Check whether OpenCV returns frames upright.
- ~45° front-diagonal, camera low, me small in frame (~¼ height),
  black pants on a black mat, rack upright near my body line.
- Fine for timing and for building steps 1–2; knee angle will be
  noisy and distorted. A good first test case for the any-angle idea.
- Better future clips: side-on (10–20° toward the front to see past
  the rack upright), camera at hip height, me filling ~⅔ of the frame.

## Gotchas
- MediaPipe gives x, y as 0–1 fractions: convert to pixels before
  computing angles, or portrait video skews them.
- Use the visibility score; the barbell and plates can hide the hip.
- The landmarks are joint centres, which is what a knee angle needs.
  Still, check a few bottom frames by eye to confirm 90° looks right.

## Status
- [x] Repo created, cloned into VS Code, .gitignore excludes videos
- [x] Python 3.12 venv + libraries installed, requirements.txt saved
      (opencv-python and opencv-contrib-python both installed: keep one)
- [x] Step 1: src/video_io.py. diag_01: 706 frames, 0–23.50 s, gaps
      0.025–0.042 s, frames come out upright (1280×720 portrait).
- [x] Step 2: src/pose.py → data/landmarks/<clip>.csv (all 33 points,
      image + world coords, NaN rows when no person). Heavy model in
      models/. src/check_pose.py plots. Left leg far more visible;
      hip visibility is always ~1.0, so it's useless.
- [x] Step 4: src/smoothing.py. Hip height in leg lengths, gap fill,
      30 Hz resample, Savitzky–Golay (9 frames) → height + speed.
- [x] Step 5: src/reps.py. Hysteresis −0.15 / −0.05, still = |speed|
      < 0.08, pause = still AND near bottom. diag_01: 5 reps, mean
      1.69 / 0.65 / 0.76 s vs 2-2-1 (pauses too short).
- [x] Step 3: src/angles.py. Perspective 3D rebuild from the ankle
      using standing lengths (2D and MediaPipe world angles are off by
      20–40° at this view). diag_01: 78–87° at the bottom, all ≤ 90°.
      Accurate to ~2° with a level phone; tilt makes it read shallower.
      diag_01 is actually filmed from BEHIND, not the front.
- [x] Step 6: main.py + src/report.py. `python main.py <video>` → pose
      (cached) → data/out/<video>/report.txt, report.png, bottoms.jpg.
      Options: --target 2-2-1, --tolerance, --depth 90, --force.
      "Work on" = phase furthest from target by PERCENTAGE (within
      tolerance ignored). Reps whose knee can't be seen are not counted
      as deep enough.
- [x] Tests: tests/ (25 fake-data tests, all pass)
- [x] Web app: server.py (FastAPI) + frontend/ (plain HTML/CSS/JS, no
      build step, no CDN). `.venv/bin/python server.py` → localhost:8000;
      `--lan` to open it from a phone on the same Wi-Fi. Upload with
      progress, results (stat cards, tempo bars, interactive chart, bottom
      frames, table), re-score with new targets without re-running pose,
      history. Uploads saved as data/videos/<date_time>_<name>.<ext>.
- [ ] Optional: review video with skeleton, live angle and phase drawn on
- [ ] Validate knee angle: film side-on + usual angle at the same time
- [x] 2026-11-18: hip height is now hip-above-ankle / local standing
      reference (median of straight-leg frames, 2D knee > 165°, ±3 s,
      interpolated between). Handles unrack + walkout + walking toward the
      camera; leg lengths scale with it. Rep start/end use standing = 0
      (no more max-overshoot bug). chay285 3/3 reps, ojas205 3/3 (was 0),
      img-7447 3/3 (was 2, broken), home + diag_01 unchanged or better.
- [x] 2026-11-19: knee angle rebuilt. Cause of the 4-8° too-deep error:
      (1) per-frame depth guesses turned pixel noise into depth; (2)
      MediaPipe's thigh reads ~5% short when bent even side-on (shin ~2%).
      Now: one view factor per clip (fit so thigh/shin keep their length,
      with that drift), horizontal distances un-squashed (src/angles.py
      fit_view / planar_angle). home.mov within ~1° of side-on truth per
      rep, standing 175° (was 159°). Cross-check from up/down distances only
      (vertical_angle); report withholds the depth verdict when the two
      split across the goal by >3°, shows a range when they differ >10°.
      Simulation: ≤3° from any view 40°+ off front/back, but knees pushed
      out at a diagonal view can push the main angle up to 11° shallow;
      the cross-check holds (≤2°). diag_01 now: 5 of 5 depth uncertain
      (82-102°); its old "all deep" was never verified. No focal length
      needed any more. Leg swaps checked: none in the 5 usable clips.
- [ ] Next for accuracy: two-phone recordings at diagonal views (Phase 4)
      to decide between / blend the main angle and the cross-check there.
- [x] 2026-11-20: clip check wired in (report.make_report → main.py,
      server, web page). Judged during the set only (first rep − 1 s to
      last rep + 1 s). Camera check rebuilt: ORB background matches between
      samples 0.5 s apart, warns on sudden jumps (shift > 3%, zoom > 5%),
      never fails on motion alone (hip-above-ankle ignores slow drift). The
      old chained version invented a 51% zoom on img-7447. New camera-angle
      warning (> 60° off side-on or leg-length fit > 8%). "Standing start"
      check removed. Fail or no reps → no numbers, just why + how to film
      (stale results deleted). Results: home, ojas205, chay285 ok;
      diag_01 warn (angle fit 12%); img-7447 warn (real 26% zoom at 11 s);
      side.MOV refused (person found 77%, knee + ankle 39%).
- [x] 2026-12-14: phone app in app/ (static, GitHub Pages, installable).
      MediaPipe JS 1.1.1 runs in the browser; pipeline ported to
      app/pipeline.js (smoothing, reps, view-corrected knee angle).
      tests/check_js_port.py: JS matches Python on all 8 saved landmark
      CSVs (timing 0.01 s, angle 0.1°). Camera → live knee angle + rep
      count → Stop → chart (report.png without targets) + rep table.
      Headless-Chrome test with ojas225back as the camera: knees within
      ~5° of Python; phase times vary ±0.3 s run to run with the "full"
      model, heavy matches Python but ran ~15 fps here (?model=heavy).
      Deploy: .github/workflows/pages.yml (needs a public repo or Pro).
- [x] 2026-12-14: heavy model is the phone default (smooth on the user's
      phone; ?model=full for older phones). Camera controls: lens buttons
      from device labels (0.5× / 1× / Zoom), Flip (front camera mirrored),
      zoom slider where the browser supports zoom; all locked while
      recording. Camera screen is a column, nothing covers the video.
      Live at https://ojaskothari.github.io/squat/
- [x] 2026-12-14: phone app saves the set: the camera canvas (video +
      skeleton + burned-in knee angle / reps / time box) is recorded with
      MediaRecorder (MP4 on iPhone), and a full report image (table +
      chart + notes, 1080 px) is made. "Save to Photos" shares both via
      the share sheet (websites can't write to Photos without a tap).
      Service worker now revalidates app files (no mixed old/new modules).
- [x] 2026-12-14: lag fix. Preview is the camera feed itself (no canvas),
      no live angle / rep count / analysis; pose runs on the side (~30 fps
      in the Chrome test, was ~18). Camera stream recorded directly. After
      Stop the report shows at once, then the video is replayed once with
      skeleton + box (final view-corrected knee angle, rep, phase) drawn
      from the saved landmarks (no model), ~1x the set length.
- [x] 2026-12-14: saved video was choppy (canvas captureStream +
      MediaRecorder drops/bunches frames on iPhone). Now built frame by
      frame: seek to each 1/30 s, draw, VideoEncoder (H.264) + mp4-muxer
      with exact timestamps -> constant 30 fps (Chrome test: 407 frames,
      every gap 33.3 ms, 404 distinct). Takes ~1.6x the set length in
      Chrome; old real-time path kept as fallback when VideoEncoder is
      missing. Live skeleton back as a transparent canvas over the camera
      feed (lines only, no angle).
- [ ] Phone app: check the frame-by-frame save speed on a real iPhone
      (seeking may be slower than in Chrome).
- [x] 2026-12-14: walking in / out no longer counts as a rep (src/reps.py
      trim_set, ported to app/pipeline.js). Reps before the first and after
      the last real-looking rep are dropped; real = not cut off by the
      recording start/stop, and feet planted (steadier ankle moves <= 0.25
      leg lengths; fixed-camera real reps 0.02-0.18, walking/glitches
      0.3-3). Mid-set reps are never dropped. Handheld clips that follow
      the lifter move the feet in the picture too (0.2-0.8 on real reps),
      so if >= half the timed reps fail the feet check it is skipped.
      All 16 clips: every drop checked by eye (walk-ins, re-racks, the
      ojas225side head-occlusion glitches, side.MOV 12 -> 6); no timed
      mid-set rep lost. Not yet tested on an app recording that includes
      the walk itself (the saved video was cut short, see below).
- [x] 2026-12-14: saved video came out short on iPhone (22 s set -> 9.3 s
      video). Likely cause: recording with a 1 s timeslice makes a
      fragmented MP4 that iPhone reports/seeks wrongly. Now records in one
      piece; seeks time out after 1.5 s. Needs checking on the phone.
- [ ] Knee angles were badly off on the 2026-12-14 22:27 app set
      (report: 76/68/45/87-102°; camera ~35° from side-on, at home).
- [ ] Phone app: live pose still loses tracking when a plate hides the
      head (same as ojas225side).
