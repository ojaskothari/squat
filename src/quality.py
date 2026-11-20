"""Clip check: is this video good enough to measure, and if not, why?

    python -m src.quality data/videos/diag_01.mp4

Runs on the cached landmark CSV (plus one quick pass over the video to see
if the camera moved), before any timing or angles. Each check gets
ok / warn / fail and a sentence on how to film it better. Any fail means
the report would be made-up numbers, so report.py refuses the clip instead.

Camera motion is measured with optical flow on the background:
  1. find corner-like points (goodFeaturesToTrack) outside the person's box;
  2. follow them into the next frame (calcOpticalFlowPyrLK);
  3. fit one shift + zoom + rotation that moves most of them (RANSAC,
     so people walking past or a swinging bar don't count);
  4. chain those frame-to-frame moves to get how far the view drifted
     from the first frame.
A phone on a tripod drifts ~1-2% of the frame height (tracking noise);
handheld or zooming drifts 10%+.
"""

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from src.pose import LANDMARK_NAMES, default_csv_path, load_landmarks
from src.smoothing import STAND_S
from src.video_io import read_frames, video_info

VIS_MIN = 0.5  # same visibility bar the knee angle uses

# (warn below, fail below) for fractions where higher is better
DETECTED = (0.97, 0.90)     # frames with a person found
START = (0.90, 0.90)        # frames with a person found in the first STAND_S seconds
LEGS = (0.70, 0.50)         # detected frames with knee + ankle visible
FRAMED = (0.98, 0.90)       # detected frames with hips, knees, ankles inside the picture
# (warn above, fail above) for camera motion, as fractions of the frame height
DRIFT = (0.03, 0.06)
ZOOM = (0.03, 0.06)
TRACKED_MIN = 0.7           # below this, too little background to judge motion
LEG_FRAC = (0.08, 0.35)     # hip-to-ankle height / frame height: too far below, too close above
MIN_FPS = 24

MOTION_WIDTH = 360          # motion is measured on frames shrunk to this width (fast)
MOTION_STEP = 2             # ...and on every 2nd frame
MOTION_VERSION = 1          # bump to invalidate cached motion results

# How to film, in the order that matters most. Shown on the upload page
# and used in the advice below.
GUIDE = [
    ("Phone must not move",
     "Tripod, or prop it against a bag or bottle. No holding it, no zooming."),
    ("3-4 m away, whole body in frame",
     "Head to feet plus a bit of floor, for the whole set."),
    ("Hip to chest height, level",
     "Not on the floor pointing up: that hides you behind the plates and stretches your legs."),
    ("30-45° off side-on, toward your front",
     "Pure side-on puts the plates over your face, and then the pose model can't find you."),
    ("Stand still for 2 s first",
     "Start recording after the walk-out. Your legs are measured while you stand."),
    ("1080p, 30 fps",
     "Plenty for this. 4K only makes processing slower."),
]


# ---------- camera motion ----------

def _person_box(lm, i, w, h, margin_x=0.4, margin_y=0.15):
    """Bounding box (x0, y0, x1, y1) in pixels around all landmarks of frame i, or None."""
    if i >= len(lm["t_s"]) or not lm["n_poses"][i] > 0:
        return None
    xs = np.array([lm[f"{n}_x"][i] for n in LANDMARK_NAMES]) * w
    ys = np.array([lm[f"{n}_y"][i] for n in LANDMARK_NAMES]) * h
    if np.isnan(xs).all():
        return None
    x0, x1, y0, y1 = np.nanmin(xs), np.nanmax(xs), np.nanmin(ys), np.nanmax(ys)
    mx, my = margin_x * (x1 - x0) + 10, margin_y * (y1 - y0) + 10
    return (max(0, x0 - mx), max(0, y0 - my), min(w, x1 + mx), min(h, y1 + my))


def measure_motion(frames):
    """How far the view drifted from the first frame.

    frames: iterable of (t, gray_image, person_box or None). The box is left
    out when looking for background points.
    Returns dict: drift (max shift, fraction of frame height), zoom (max
    |scale - 1|), t_worst (when the view was furthest from the start),
    tracked (fraction of frame pairs where the fit worked).
    """
    prev = None
    cum = np.eye(3)  # first frame -> current frame
    drift, zoom, t_worst, n_pairs, n_ok = 0.0, 0.0, None, 0, 0
    for t, gray, box in frames:
        mask = np.full(gray.shape, 255, np.uint8)
        if box is not None:
            x0, y0, x1, y1 = (int(v) for v in box)
            mask[y0:y1, x0:x1] = 0
        if prev is not None:
            n_pairs += 1
            p_gray, p_mask = prev
            pts = cv2.goodFeaturesToTrack(p_gray, maxCorners=300, qualityLevel=0.01,
                                          minDistance=8, mask=p_mask)
            if pts is not None and len(pts) >= 15:
                nxt, status, _ = cv2.calcOpticalFlowPyrLK(p_gray, gray, pts, None)
                good = status.ravel() == 1
                if good.sum() >= 15:
                    m, inliers = cv2.estimateAffinePartial2D(
                        pts[good], nxt[good], method=cv2.RANSAC, ransacReprojThreshold=2.0)
                    if m is not None and inliers.sum() >= 10:
                        cum = np.vstack([m, [0, 0, 1]]) @ cum
                        n_ok += 1
            shift = np.hypot(cum[0, 2], cum[1, 2]) / gray.shape[0]
            scale = np.sqrt(abs(np.linalg.det(cum[:2, :2])))
            if max(shift, abs(scale - 1)) > max(drift, zoom):
                t_worst = t
            drift, zoom = max(drift, shift), max(zoom, abs(scale - 1))
        prev = (gray, mask)
    return {"drift": float(drift), "zoom": float(zoom), "t_worst": t_worst,
            "tracked": n_ok / n_pairs if n_pairs else 0.0}


def camera_motion(video, lm, step=MOTION_STEP, width=MOTION_WIDTH):
    """measure_motion on the real video, with the person masked out."""
    def frames():
        box = None
        for i, (t, frame) in enumerate(read_frames(video)):
            if i % step:
                continue
            h, w = frame.shape[:2]
            s = width / w
            small = cv2.resize(frame, (width, round(h * s)), interpolation=cv2.INTER_AREA)
            new = _person_box(lm, i, w, h)
            box = tuple(v * s for v in new) if new is not None else box  # keep the last one
            yield t, cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), box
    return measure_motion(frames())


def cached_motion(video, csv_path, lm):
    """camera_motion, saved next to the landmark CSV (it decodes the whole video)."""
    path = Path(csv_path).with_suffix(".motion.json")
    if path.exists() and path.stat().st_mtime >= Path(csv_path).stat().st_mtime:
        try:
            saved = json.loads(path.read_text())
            if saved.get("version") == MOTION_VERSION:
                return saved
        except (OSError, json.JSONDecodeError):
            pass
    motion = camera_motion(video, lm)
    motion["version"] = MOTION_VERSION
    path.write_text(json.dumps(motion))
    return motion


# ---------- the checks ----------

def _grade_min(value, warn_fail):
    warn, fail = warn_fail
    return "fail" if value < fail else "warn" if value < warn else "ok"


def _grade_max(value, warn_fail):
    warn, fail = warn_fail
    return "fail" if value > fail else "warn" if value > warn else "ok"


def leg_stats(lm, stand_s=STAND_S):
    """Fractions the checks are based on, from landmarks alone."""
    t = lm["t_s"]
    found = lm["n_poses"] > 0
    start = t < t[0] + stand_s

    vis = {s: np.minimum(lm[f"{s}_knee_vis"], lm[f"{s}_ankle_vis"]) for s in ("left", "right")}
    side = max(vis, key=lambda s: np.nanmean(vis[s][found]) if found.any() else 0)

    inside = np.ones(len(t), bool)
    for s in ("left", "right"):
        for j in ("hip", "knee", "ankle"):
            for a in ("x", "y"):
                v = lm[f"{s}_{j}_{a}"]
                inside &= (v >= 0) & (v <= 1)

    leg = lm[f"{side}_ankle_y"] - lm[f"{side}_hip_y"]  # already a fraction of frame height
    n = max(found.sum(), 1)
    return {
        "detected": float(found.mean()),
        "start": float(found[start].mean()) if start.any() else 0.0,
        "legs": float((vis[side][found] > VIS_MIN).sum() / n),
        "framed": float(inside[found].sum() / n),
        "leg_frac": float(np.nanmedian(leg[found])) if found.any() else float("nan"),
        "side": side,
    }


def check_clip(video, csv_path, lm=None, motion=None):
    """All checks for one clip -> {"verdict": ok|warn|fail, "checks": [...]}.

    Each check: id, label, status (ok|warn|fail|info), value (what was
    measured, as text), advice (how to fix it; empty when ok).
    """
    lm = load_landmarks(csv_path) if lm is None else lm
    st = leg_stats(lm)
    info = video_info(video)
    checks = []

    def add(id_, label, status, value, advice):
        checks.append({"id": id_, "label": label, "status": status, "value": value,
                       "advice": "" if status == "ok" else advice})

    add("detected", "Person found", _grade_min(st["detected"], DETECTED),
        f"in {st['detected']:.0%} of frames",
        "The pose model lost you. Usually the plates or rack hide your head and shoulders "
        "(it finds people by their face and upper body first): turn the phone 30-45° toward "
        "your front and raise it to chest height.")

    add("start", "Standing start", _grade_min(st["start"], START),
        f"found in {st['start']:.0%} of the first {STAND_S:g} s",
        "Your standing height and leg length are measured in the first seconds. Start "
        "recording after the walk-out, and stand still in view for 2 s before the first rep.")

    if motion is None:
        motion = cached_motion(video, csv_path, lm)
    if motion["tracked"] < TRACKED_MIN:
        add("camera", "Camera still", "warn",
            f"couldn't tell (background tracked in {motion['tracked']:.0%} of frames)",
            "Too little background detail to check if the phone moved. Make sure it's on a "
            "tripod or propped up: tempo is timed from where your hips are in the picture.")
    else:
        status = max(_grade_max(motion["drift"], DRIFT), _grade_max(motion["zoom"], ZOOM),
                     key=["ok", "warn", "fail"].index)
        when = f", most around {motion['t_worst']:.0f} s" if status != "ok" and motion["t_worst"] else ""
        add("camera", "Camera still", status,
            f"view moved {motion['drift']:.0%} of the frame, zoom changed {motion['zoom']:.0%}{when}",
            "The phone moved or zoomed. Tempo is timed from where your hips are in the "
            "picture, so any camera movement looks like you moving. Use a tripod or prop "
            "the phone up, and don't zoom while recording.")

    add("legs", "Knee and ankle visible", _grade_min(st["legs"], LEGS),
        f"{st['legs']:.0%} of frames ({st['side']} leg)",
        "The knee angle needs the near leg's knee and ankle. Move so the rack upright or "
        "plates aren't in front of your legs, and keep the phone at hip to chest height.")

    add("framed", "Legs in frame", _grade_min(st["framed"], FRAMED),
        f"{st['framed']:.0%} of frames",
        "Part of your legs went out of the picture. Move the phone back so you're in "
        "frame head to feet for the whole set.")

    lf = st["leg_frac"]
    if not np.isfinite(lf):
        status, value = "fail", "unknown"
    else:
        status = "warn" if lf < LEG_FRAC[0] or lf > LEG_FRAC[1] else "ok"
        value = f"hip-to-ankle is {lf:.0%} of the frame height"
    add("distance", "Distance", status, value,
        "Too far: you're small in the frame and every pixel of error counts more. Move "
        "the phone closer (3-4 m)." if np.isfinite(lf) and lf < LEG_FRAC[0] else
        "Very close: perspective distorts your leg lengths. Move the phone back to 3-4 m.")

    fps = info["fps"]
    add("fps", "Frame rate", "warn" if fps < MIN_FPS else "ok", f"{fps:.0f} fps",
        "Below 24 fps, phase times get coarse. Record at 30 fps.")

    long_side = max(info["width"], info["height"])
    if long_side > 2000:
        add("resolution", "Resolution", "info", f"{info['width']}×{info['height']}",
            "4K takes ~4x longer to process and isn't more accurate here: 1080p is plenty.")

    statuses = {c["status"] for c in checks}
    verdict = "fail" if "fail" in statuses else "warn" if "warn" in statuses else "ok"
    return {"verdict": verdict, "checks": checks, "motion": motion}


def describe(quality):
    """Clip check as text lines."""
    mark = {"ok": "✓", "warn": "!", "fail": "✗", "info": "i"}
    lines = [f"Clip check: {quality['verdict']}"]
    for c in quality["checks"]:
        lines.append(f"  {mark[c['status']]} {c['label']}: {c['value']}")
        if c["advice"]:
            lines.append(f"      -> {c['advice']}")
    return "\n".join(lines)


def guide_text():
    return "How to film:\n" + "\n".join(f"  {n}. {title}: {detail}"
                                        for n, (title, detail) in enumerate(GUIDE, 1))


def main():
    parser = argparse.ArgumentParser(description="Check if a squat clip is good enough to measure.")
    parser.add_argument("video")
    args = parser.parse_args()
    csv_path = default_csv_path(args.video)
    if not csv_path.exists():
        raise SystemExit(f"No pose data at {csv_path}: run main.py or src.pose on it first.")
    print(describe(check_clip(args.video, csv_path)))


if __name__ == "__main__":
    main()
