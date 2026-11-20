"""3D pose for the viewer, from the pipeline's own measurements.

    python -m src.recon_export data/videos/home.mov
Writes data/out/<video>/pose.json (main.py does this too).

Method (v0, no 3D model): the same view factor the knee angle uses
(angles.fit_view) un-squashes forward/back image distances for every
joint on the near side, relative to the near ankle. That gives a side-view
body whose knee angle is exactly the one in the report. Left-right spacing
(hip, shoulder width...) comes from MediaPipe's world landmarks, and the far
side mirrors the near side: a symmetric squat is assumed. A real 3D model
(WHAM / 4DHumans, see plan.md phase 2) will write the same format.

Format: positions in metres, y up, floor at y = 0, lifter facing +z, +x =
the lifter's left. Per frame: joints [x, y, z] (null if no person),
confidence 0-1, knee angle, phase, rep. Camera: where the phone was,
from the view factor (angle off side-on) and which side / front or behind.
"""

import argparse
import json
from pathlib import Path

import numpy as np

from src.angles import knee_angles
from src.pose import default_csv_path, load_landmarks, px
from src.reps import find_reps
from src.smoothing import fill_short_gaps, process, resample_uniform, smooth_and_speed

LEG_M = 0.88  # standing hip-above-ankle height in metres (scale only: angles don't depend on it)

# (name in pose.json, MediaPipe landmark without the left_/right_ prefix)
SIDED = [("shoulder", "shoulder"), ("elbow", "elbow"), ("wrist", "wrist"), ("hip", "hip"),
         ("knee", "knee"), ("ankle", "ankle"), ("heel", "heel"), ("toe", "foot_index"),
         ("ear", "ear")]
JOINTS = ["head"] + [f"{s}_{j}" for j, _ in SIDED for s in ("left", "right")]
BONES = [("left_shoulder", "right_shoulder"), ("left_hip", "right_hip"),
         ("left_shoulder", "left_hip"), ("right_shoulder", "right_hip")] + [
    (f"{s}_{a}", f"{s}_{b}") for s in ("left", "right") for a, b in (
        ("shoulder", "elbow"), ("elbow", "wrist"), ("hip", "knee"), ("knee", "ankle"),
        ("ankle", "heel"), ("heel", "toe"), ("ankle", "toe"))]


def _on_grid(t_raw, t_grid, y):
    """Raw per-frame values -> the pipeline's smoothed 30 Hz grid (NaN where no data)."""
    y = fill_short_gaps(t_raw, y)
    if np.isfinite(y).sum() < 2:
        return np.full(len(t_grid), np.nan)
    _, on = resample_uniform(t_raw, y)
    smooth = smooth_and_speed(on)[0]
    return smooth[:len(t_grid)] if len(smooth) >= len(t_grid) else np.pad(
        smooth, (0, len(t_grid) - len(smooth)), constant_values=np.nan)


def _half_width(lm, joint):
    """Half the left-right distance between a joint pair, metres (MediaPipe world, median)."""
    d = np.sqrt(sum((lm[f"left_{joint}_w{c}"] - lm[f"right_{joint}_w{c}"]) ** 2 for c in "xyz"))
    return float(np.nanmedian(d)) / 2 if np.isfinite(d).any() else 0.1


def facing_sign(lm, side):
    """+1 if the lifter faces image-right, -1 if image-left (toes point forward)."""
    toe = px(lm, f"{side}_foot_index", "x") - px(lm, f"{side}_heel", "x")
    s = np.nanmedian(toe)
    return 1.0 if not np.isfinite(s) or s >= 0 else -1.0


def phases_on_grid(reps, n):
    """Per grid sample: phase name (or None) and rep number (or None)."""
    phase, rep_n = [None] * n, [None] * n
    for k, r in enumerate(reps, 1):
        for name, a, b in (("eccentric", r.start, r.pause_start), ("pause", r.pause_start, r.pause_end),
                           ("concentric", r.pause_end, r.end + 1)):
            for i in range(a, min(b, n)):
                phase[i], rep_n[i] = name, k
    return phase, rep_n


def export_pose(lm, sig, ka, reps):
    """Pipeline outputs -> pose.json dict (see module docstring)."""
    t_raw, t = lm["t_s"], sig["t"]
    near = ka["side"]
    view, ref = ka["view"], sig["ref_px"]
    face = facing_sign(lm, near)
    ax, ay = px(lm, f"{near}_ankle", "x"), px(lm, f"{near}_ankle", "y")

    # Side-view (forward, up) of every near-side joint, in standing-leg heights.
    sag, conf = {}, {}
    for j, mp_name in SIDED + [("nose", "nose")]:
        name = mp_name if j == "nose" else f"{near}_{mp_name}"
        fwd = face * (px(lm, name, "x") - ax) / view / ref
        up = -(px(lm, name, "y") - ay) / ref
        sag[j] = (_on_grid(t_raw, t, fwd), _on_grid(t_raw, t, up))
        conf[j] = _on_grid(t_raw, t, np.nan_to_num(lm[f"{name}_vis"]))
    floor = np.nanmedian(np.fmin(sag["heel"][1], sag["toe"][1]))  # feet rest on y = 0

    # Camera on the side the lifter's near leg faces: facing image-right means
    # the camera sees the lifter's right side (+x is the lifter's left).
    cam_side = -1.0 if face > 0 else 1.0
    width = {j: _half_width(lm, mp) for j, mp in SIDED}
    width["ear"] = min(width["ear"], 0.08)

    n = len(t)
    pos = np.full((n, len(JOINTS), 3), np.nan)
    cf = np.zeros((n, len(JOINTS)))
    for k, name in enumerate(JOINTS):
        if name == "head":
            # Mostly the ear: from behind, MediaPipe has to guess where the nose is.
            f, u = sag["nose"][0] * 0.2 + sag["ear"][0] * 0.8, sag["nose"][1] * 0.2 + sag["ear"][1] * 0.8
            x, c = np.zeros(n), conf["ear"]
        else:
            s, j = name.split("_", 1)
            f, u = sag[j]
            x = np.full(n, (1.0 if s == "left" else -1.0) * width[j])
            near_side = (1.0 if s == "left" else -1.0) == cam_side
            c = conf[j] if near_side else conf[j] * 0.6  # far side is mirrored: less sure
        pos[:, k] = np.column_stack([x, (u - floor) * LEG_M, f * LEG_M])  # widths already metres
        cf[:, k] = np.clip(c, 0, 1)

    phase, rep_n = phases_on_grid(reps, n)
    off = float(ka["view_deg"])
    front = -1.0 if ka["behind"] else 1.0
    cam_dir = [cam_side * np.cos(np.radians(off)), 0.0, front * np.sin(np.radians(off))]

    rnd = lambda v, d=3: None if not np.isfinite(v) else round(float(v), d)
    valid = np.isfinite(sig["smooth"])  # hip height rejected impossible poses (ankle above hip)
    frames = []
    for i in range(n):
        if not valid[i] or not np.isfinite(pos[i]).all():
            frames.append(None)
            continue
        frames.append({"j": [[rnd(v) for v in p] for p in pos[i]],
                       "c": [rnd(v, 2) for v in cf[i]],
                       "knee": rnd(ka["knee"][i], 1), "phase": phase[i], "rep": rep_n[i]})
    return {
        "source": "pipeline", "version": 1,
        "note": "Side view measured; left-right spacing from MediaPipe, far side mirrored.",
        "t": [round(float(x), 3) for x in t],
        "joints": JOINTS, "bones": BONES,
        "measured_side": near,
        "frames": frames,
        "reps": [{"n": k, "start": rnd(t[r.start]), "end": rnd(t[r.end]), "bottom": rnd(t[r.bottom])}
                 for k, r in enumerate(reps, 1)],
        "camera": {"dir": [round(v, 3) for v in cam_dir], "deg_off_side": round(off, 1),
                   "behind": bool(ka["behind"]), "side": "left" if cam_side > 0 else "right"},
        "video": {"width": int(lm["img_w"][0]), "height": int(lm["img_h"][0])},
    }


def main():
    parser = argparse.ArgumentParser(description="Write pose.json for the 3D viewer.")
    parser.add_argument("video")
    args = parser.parse_args()
    lm = load_landmarks(default_csv_path(args.video))
    sig = process(lm)
    ka = knee_angles(lm, sig)
    reps = find_reps(sig["smooth"], sig["speed"])
    out = Path("data/out") / Path(args.video).stem / "pose.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(export_pose(lm, sig, ka, reps), separators=(",", ":")))
    print(f"Saved {out} ({out.stat().st_size / 1e3:.0f} kB)")


if __name__ == "__main__":
    main()
