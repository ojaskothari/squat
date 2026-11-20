"""Clip check: is this video good enough to measure, and if not, why?

    python -m src.quality data/videos/diag_01.mp4

Runs on the cached landmark CSV (plus one quick pass over the video to see
if the camera moved), before any timing or angles. Each check gets
ok / warn / fail and a sentence on how to film it better. Any fail means
the report would be made-up numbers, so report.py refuses the clip instead.

Camera motion: sudden jumps, not slow drift. Hip height is measured from
the ankles, so a slow pan (iPhone stabilisation re-framing, chay285: 9%
over 16 s) doesn't change it; a jump mid-rep (a zoom or lens switch,
img-7447: 30% zoom at 11 s) does. Every 0.5 s:
  1. find distinctive background points (ORB) outside a box around the
     person, widened to cover the bar;
  2. match them to the sample 0.5 s earlier;
  3. fit one shift + zoom + rotation that moves most of them (RANSAC,
     so people walking past, mirrors and the bar don't count).
Comparing neighbours, never chaining, means errors can't add up (the old
chained version reported a 51% zoom on img-7447 for the whole set).
Tripod: jumps under ~1% (home 0.3%); 2.5% for ojas205.
"""

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from src.pose import LANDMARK_NAMES, default_csv_path, load_landmarks
from src.video_io import read_frames, video_info

VIS_MIN = 0.5  # same visibility bar the knee angle uses

# (warn below, fail below) for fractions where higher is better.
# Judged during the set (first rep - 1 s to last rep + 1 s) when reps were
# found: the unrack, walkout and picking the phone up afterwards don't count.
DETECTED = (0.97, 0.90)     # frames with a person found
LEGS = (0.70, 0.50)         # detected frames with knee + ankle visible
FRAMED = (0.98, 0.90)       # detected frames with hips, knees, ankles inside the picture
# Camera jumps within 0.5 s, during the set (warn above; never a fail on its own,
# since slow motion no longer affects the numbers)
JUMP_SHIFT = 0.03           # fraction of the frame height
JUMP_ZOOM = 0.05            # |scale - 1|
TRACKED_MIN = 0.7           # below this, too little background to judge motion
LEG_FRAC = (0.08, 0.35)     # hip-to-ankle height / frame height: too far below, too close above
MIN_FPS = 24
VIEW_WARN_DEG = 60          # camera this far off side-on (toward front/back): depth less reliable
VIEW_COST_WARN = 0.08       # leg-length fit error above this: depth less reliable

MOTION_WIDTH = 480          # motion is measured on frames shrunk to this width (fast)
MOTION_EVERY_S = 0.5        # ...every this many seconds
MIN_INLIERS = 25            # background points that must agree for a sample to count
MOTION_VERSION = 2          # bump to invalidate cached motion results

# How to film, in the order that matters most. Shown on the upload page
# and used in the advice below.
GUIDE = [
    ("Phone must not move",
     "Tripod, or prop it against a bag or bottle. No holding it, no zooming."),
    ("3-4 m away, whole body in frame",
     "Head to feet plus a bit of floor, for the whole set. Close up, the near plate "
     "hides your hips at the bottom."),
    ("Hip height, level",
     "Not on the floor pointing up: that hides you behind the plates and stretches your legs."),
    ("Side-on to 45° off it",
     "Side-on is the most accurate for depth. Up to 45° (front or behind) works; nearer "
     "front-on or behind than that, depth can't be measured well."),
    ("Lock out between reps",
     "Standing straight between reps is what everything is measured against. The unrack "
     "and walkout are fine to leave in."),
    ("1080p, 30 fps",
     "Plenty for this. 4K only makes processing slower."),
]


# ---------- camera motion ----------

def _person_box(lm, i, w, h, margin_x=0.4, bar_frac=0.7, margin_y=0.15):
    """Box (x0, y0, x1, y1) in pixels around all landmarks of frame i, or None.

    At least bar_frac x the person's height either side horizontally, so a
    loaded bar (wider than the shoulders, and moving) is masked too.
    """
    if i >= len(lm["t_s"]) or not lm["n_poses"][i] > 0:
        return None
    xs = np.array([lm[f"{n}_x"][i] for n in LANDMARK_NAMES]) * w
    ys = np.array([lm[f"{n}_y"][i] for n in LANDMARK_NAMES]) * h
    if np.isnan(xs).all():
        return None
    x0, x1, y0, y1 = np.nanmin(xs), np.nanmax(xs), np.nanmin(ys), np.nanmax(ys)
    mx = max(margin_x * (x1 - x0), bar_frac * (y1 - y0)) + 10
    my = margin_y * (y1 - y0) + 10
    return (max(0, x0 - mx), max(0, y0 - my), min(w, x1 + mx), min(h, y1 + my))


def measure_motion(frames):
    """Camera jump between each pair of neighbouring samples.

    frames: iterable of (t, gray_image, person_box or None); the box is left
    out when looking for background points.
    Returns {"series": [[t, shift, zoom, ok], ...]}: shift = how far the
    frame centre moved since the previous sample (fraction of frame height),
    zoom = |scale - 1|, ok = 1 if enough background points agreed.
    """
    orb = cv2.ORB_create(1500)
    matcher = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    prev, series = None, []
    for t, gray, box in frames:
        mask = np.full(gray.shape, 255, np.uint8)
        if box is not None:
            x0, y0, x1, y1 = (int(v) for v in box)
            mask[y0:y1, x0:x1] = 0
        kp, des = orb.detectAndCompute(gray, mask)
        if prev is not None:
            row = [t, float("nan"), float("nan"), 0]
            p_kp, p_des = prev
            if des is not None and p_des is not None:
                matches = matcher.match(p_des, des)
                if len(matches) >= MIN_INLIERS:
                    p0 = np.float32([p_kp[m.queryIdx].pt for m in matches])
                    p1 = np.float32([kp[m.trainIdx].pt for m in matches])
                    A, inliers = cv2.estimateAffinePartial2D(
                        p0, p1, method=cv2.RANSAC, ransacReprojThreshold=3.0)
                    if A is not None and inliers.sum() >= MIN_INLIERS:
                        c = np.array([gray.shape[1] / 2, gray.shape[0] / 2])
                        moved = A[:, :2] @ c + A[:, 2] - c
                        scale = np.sqrt(abs(np.linalg.det(A[:, :2])))
                        row = [t, float(np.hypot(*moved) / gray.shape[0]), float(abs(scale - 1)), 1]
            series.append(row)
        prev = (kp, des)
    return {"series": series}


def motion_in(motion, window=None):
    """Biggest jumps within window (t0, t1) -> shift, zoom, t_worst, tracked."""
    rows = [r for r in motion["series"] if window is None or window[0] <= r[0] <= window[1]]
    ok = [r for r in rows if r[3]]
    if not ok:
        return {"shift": 0.0, "zoom": 0.0, "t_worst": None, "tracked": 0.0}
    worst = max(ok, key=lambda r: max(r[1] / JUMP_SHIFT, r[2] / JUMP_ZOOM))
    return {"shift": max(r[1] for r in ok), "zoom": max(r[2] for r in ok),
            "t_worst": worst[0], "tracked": len(ok) / len(rows)}


def camera_motion(video, lm, every_s=MOTION_EVERY_S, width=MOTION_WIDTH):
    """measure_motion on the real video, with the person (and bar) masked out."""
    fps = 1 / np.nanmedian(np.diff(lm["t_s"])) if len(lm["t_s"]) > 1 else 30.0
    step = max(1, round(fps * every_s))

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


def leg_stats(lm, window=None):
    """Fractions the checks are based on, from landmarks alone.

    window: (t0, t1) seconds to judge (the set); None = the whole clip.
    """
    t = lm["t_s"]
    keep = np.ones(len(t), bool) if window is None else (t >= window[0]) & (t <= window[1])
    if not keep.any():
        keep[:] = True
    lm = {k: v[keep] for k, v in lm.items()}
    t = t[keep]
    found = lm["n_poses"] > 0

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
        "legs": float((vis[side][found] > VIS_MIN).sum() / n),
        "framed": float(inside[found].sum() / n),
        "leg_frac": float(np.nanmedian(leg[found])) if found.any() else float("nan"),
        "side": side,
    }


def check_clip(video, csv_path, lm=None, motion=None, window=None, ka=None):
    """All checks for one clip -> {"verdict": ok|warn|fail, "checks": [...]}.

    Each check: id, label, status (ok|warn|fail|info), value (what was
    measured, as text), advice (how to fix it; empty when ok).
    window: (t0, t1) of the set, if reps were found; ka: knee_angles()
    output, for the camera-angle check.
    """
    lm = load_landmarks(csv_path) if lm is None else lm
    st = leg_stats(lm, window)
    info = video_info(video)
    checks = []

    def add(id_, label, status, value, advice):
        checks.append({"id": id_, "label": label, "status": status, "value": value,
                       "advice": "" if status == "ok" else advice})

    add("detected", "Person found", _grade_min(st["detected"], DETECTED),
        f"in {st['detected']:.0%} of frames",
        "The pose model lost you. Usually the near plate hides your body at the bottom "
        "because the phone is too close (it finds people by their face and upper body "
        "first): move it back to 3-4 m at hip height, and turn it 20-45° off side-on.")

    if motion is None:
        motion = cached_motion(video, csv_path, lm)
    mv = motion_in(motion, window)
    if mv["tracked"] < TRACKED_MIN:
        add("camera", "Camera still", "warn",
            f"couldn't tell (background matched in {mv['tracked']:.0%} of samples)",
            "Too little steady background to check if the phone moved. Make sure it's on a "
            "tripod or propped up, and not zoomed while recording.")
    else:
        jumped = mv["shift"] > JUMP_SHIFT or mv["zoom"] > JUMP_ZOOM
        when = f" (worst at {mv['t_worst']:.0f} s)" if jumped and mv["t_worst"] is not None else ""
        add("camera", "Camera still", "warn" if jumped else "ok",
            f"biggest jump in 0.5 s: moved {mv['shift']:.1%} of the frame, "
            f"zoom {mv['zoom']:.0%}{when}",
            "The view jumped or zoomed during the set (a bump, a zoom, or the phone "
            "switching lenses as you walked close). A rep around then may be timed or "
            "measured wrong. Keep the phone fixed, don't zoom, and stay 3-4 m away.")

    add("legs", "Knee and ankle visible", _grade_min(st["legs"], LEGS),
        f"{st['legs']:.0%} of frames ({st['side']} leg)",
        "The knee angle needs the near leg's knee and ankle. Move so the rack upright or "
        "plates aren't in front of your legs, and keep the phone at hip height, 3-4 m away.")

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

    if ka is not None:
        deg, cost = ka["view_deg"], ka["view_cost"]
        status = "warn" if deg > VIEW_WARN_DEG or cost > VIEW_COST_WARN else "ok"
        add("view", "Camera angle", status,
            f"about {deg:.0f}° off side-on, leg lengths consistent to {cost:.0%}",
            "Depth is less reliable from here: reps where the two depth measurements "
            "disagree are marked uncertain. Side-on, or up to 45° off it, at hip height "
            "works best." if deg > VIEW_WARN_DEG else
            "Your leg lengths don't stay consistent through the reps, so depth is less "
            "reliable (often knees pushing out at a diagonal view, or a small, distant "
            "lifter). Side-on, or closer, measures depth best.")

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


def describe(quality, issues_only=False):
    """Clip check as text lines (issues_only: just the warnings and failures)."""
    mark = {"ok": "✓", "warn": "!", "fail": "✗", "info": "i"}
    lines = [f"Clip check: {quality['verdict']}"]
    for c in quality["checks"]:
        if issues_only and c["status"] not in ("warn", "fail"):
            continue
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
