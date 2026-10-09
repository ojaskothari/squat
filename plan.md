# Squat Tempo: project plan

## Goal
Analyze phone videos of my squat sets to get, per rep:
- depth: does my knee angle (the angle between thigh and shin) reach
  90° or less at the bottom? That's my standard for low enough.
- eccentric / pause / concentric time, against my 2-2-1 target tempo
I squat alone, so this replaces a coach watching. I'm building it to
learn computer vision and ML, so I write the code myself.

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
- [ ] Python 3.12 venv + libraries installed, requirements.txt saved
- [ ] Step 1: read_frames(path) yields (timestamp_s, frame). Print the
      reported FPS and frame count, frames actually read, last
      timestamp, min/max gap between timestamps, first frame's shape;
      save first frame as first.jpg to check orientation.