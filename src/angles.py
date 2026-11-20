"""Step 3: knee angle (thigh vs shin) from any camera angle.

    python -m src.angles data/videos/diag_01.mp4
Writes data/out/<video>_knee.png.

Method used (knee): your legs move in the plane you face. Filmed at an
angle, forward/back distances in the image look squashed by one factor for
the whole clip; up/down distances stay true (level camera). That factor is
fitted as the one that keeps thigh and shin their real length in every
frame (fit_view), then horizontal distances are un-squashed and the angle
measured (planar_angle). Side-on the factor is 1 and this is the plain 2D
angle. Checked against home.mov (side-on): within ~1° per rep.

Cross-check (knee_vert): up/down distances only (vertical_angle). Doesn't
care about the view or knees pushing out. When the two disagree a lot at a
rep's bottom, the report calls that rep's depth uncertain.

Both include MediaPipe's landmark drift (the thigh reads ~5% short when
bent, even side-on; see DRIFT_THIGH).

Old method, still computed for comparison (knee_ray): rebuild the leg in 3D
per frame from known segment lengths, with a real (perspective) camera,
starting from the ankle because it doesn't move. It turns a few pixels of
length noise into depth, so it read 4-8° too deep on home.mov and ~160°
when standing. Its description:

  Each joint lies somewhere along the camera ray through its pixel. The
  ankle is planted, so it stays at its standing distance. The knee is the
  point on its ray exactly one shin length from the ankle; the hip is the
  point on its ray one thigh length from the knee. Each is a quadratic
  with two answers (nearer or farther from the camera).

With 3D hip, knee and ankle, the knee angle is the ordinary 3D angle.
Where the camera points (left/right, up/down) doesn't matter: it rotates
all three joints together. Assumptions:
  - thigh and shin lengths are known: measured while standing, legs straight;
  - the phone's focal length is roughly known (default 0.8 x the long side
    of the frame, typical for a phone's main camera; +-20% changes the
    angle by under 1 deg);
  - which of the two answers is right. In a squat the knee goes forward of
    both hip and ankle. Filmed from behind, the knee is the farthest of the
    three; from in front, the nearest. Which one is read once per clip from
    MediaPipe's own (rough, but here only needed as a vote) depth estimate.
  - the camera is roughly level (within ~10 deg). Tilting it further makes
    the up/down part of each segment count toward depth too, and the
    nearer/farther rule can break (see tests/test_angles.py for numbers).

Two other angles are computed for comparison only:
  - 2D: the angle as drawn in the image (only right when filmed side-on);
  - world: MediaPipe's 3D world landmarks (its depth is a guess from one
    image and is the model's weakest output).
"""

import argparse
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from src.pose import default_csv_path, load_landmarks, px
from src.smoothing import STAND_S, fill_short_gaps, process, resample_uniform, smooth_and_speed

VIS_MIN = 0.5        # knee and ankle visibility needed to report an angle
STAND_NEAR = 0.03    # "standing" = hip within this many leg lengths of standing height
DEEP_BELOW = -0.2    # frames this deep (leg lengths) are used to decide facing and leg
DEPTH_GOAL = 90.0    # knee angle (deg) at or below which a rep counts as deep enough
FOCAL_FRAC = 0.8     # focal length as a fraction of the frame's long side (phone main camera)
# MediaPipe's hip and knee points drift as the joints bend, so the thigh
# looks ~5% (shin ~2%) shorter at depth even filmed side-on (measured on
# home.mov: 0.491 -> 0.46 leg heights; side.MOV: 2-3%). Full drift by this bend.
DRIFT_THIGH = 0.05
DRIFT_SHIN = 0.02
DRIFT_FULL_DEG = 60.0
VIEW_GRID = np.linspace(0.2, 1.0, 81)  # candidate view factors (1 = side-on)
AGREE_DEG = 10.0     # main vs cross-check angle: bigger gap = depth verdict uncertain


def _angle(a, b):
    """Angle in degrees between rows of a and b (any dimension)."""
    cos = np.sum(a * b, axis=1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1))
    return np.degrees(np.arccos(np.clip(cos, -1, 1)))


def leg_points(lm, side):
    """Hip, knee, ankle pixel positions relative to the image centre (N x 2 each),
    and per-frame visibility."""
    cx, cy = lm["img_w"] / 2, lm["img_h"] / 2
    pts = {j: np.column_stack([px(lm, f"{side}_{j}", "x") - cx, px(lm, f"{side}_{j}", "y") - cy])
           for j in ("hip", "knee", "ankle")}
    # Hip visibility is always ~1.0 (useless), so only knee and ankle count.
    vis = np.minimum(lm[f"{side}_knee_vis"], lm[f"{side}_ankle_vis"])
    return pts["hip"], pts["knee"], pts["ankle"], vis


def pick_side(lm, height):
    """The leg that's more visible while squatting (usually the one nearer the camera)."""
    deep = height < DEEP_BELOW
    if not deep.any():
        deep = np.ones_like(height, dtype=bool)
    score = {s: np.nanmedian(leg_points(lm, s)[3][deep]) for s in ("left", "right")}
    return max(score, key=score.get)


def calibrate_lengths(hip, knee, ankle, vis, height, t, ref):
    """Thigh and shin length in pixels per frame, from standing frames.

    Uses every standing moment in the clip (between reps too), not just the
    start, so a badly-tracked first second doesn't ruin calibration. Each is
    stored as a fraction of the local standing leg height `ref` (px), then
    scaled back per frame: you look bigger after walking toward the camera.
    """
    standing = (height > -STAND_NEAR) & (vis > VIS_MIN)
    if standing.sum() < 10:  # fall back to the start of the clip
        standing = t < t[0] + STAND_S
    lengths = [float(np.nanmedian(np.linalg.norm((a - b)[standing], axis=1) / ref[standing])) * ref
               for a, b in ((hip, knee), (knee, ankle))]
    return lengths[0], lengths[1], int(standing.sum())


def camera_behind(lm, side, height, vis):
    """True if filmed from behind (hips nearer the camera than knees when squatting).

    Returns (behind, agreement): agreement is the fraction of deep frames
    voting that way. Near 0.5 means side-on, where it hardly matters.
    """
    deep = (height < DEEP_BELOW) & (vis > VIS_MIN)
    if not deep.any():
        deep = vis > VIS_MIN
    # MediaPipe world z: larger = farther from the camera.
    hip_nearer = np.mean(lm[f"{side}_hip_wz"][deep] < lm[f"{side}_knee_wz"][deep])
    return (True, hip_nearer) if hip_nearer >= 0.5 else (False, 1 - hip_nearer)


def _point_on_ray(ray, anchor, length, farther):
    """Point on ray (through the camera centre) at distance `length` from anchor.

    Solves |lam * ray - anchor| = length for lam; `farther` picks the root.
    If the segment looks too long for any solution (noise), takes the closest
    point instead, i.e. the segment lies flat in the image.
    """
    a = np.sum(ray * ray, axis=1)
    b = -2 * np.sum(ray * anchor, axis=1)
    c = np.sum(anchor * anchor, axis=1) - length**2
    root = np.sqrt(np.clip(b * b - 4 * a * c, 0, None))
    lam = np.where(farther, -b + root, -b - root) / (2 * a)
    return lam[:, None] * ray


def reconstruct_angle(hip, knee, ankle, len_thigh, len_shin, focal, behind):
    """Knee angle from pixel positions (relative to image centre) + lengths.

    Units: pixels at the ankle's distance, so the ankle sits at depth `focal`
    and the standing lengths in pixels are the true lengths.
    Also returns the fraction of frames where a segment looked >5% longer
    than its calibrated length (a lot of those = calibration is off).
    """
    def ray(p):
        return np.column_stack([p, np.full(len(p), focal)])

    A = ray(ankle)
    # Behind: knee farther than ankle, hip nearer than knee. In front: the reverse.
    K = _point_on_ray(ray(knee), A, len_shin, farther=behind)
    H = _point_on_ray(ray(hip), K, len_thigh, farther=not behind)
    angle = _angle(H - K, A - K)

    over = ((np.linalg.norm(hip - knee, axis=1) > 1.05 * len_thigh)
            | (np.linalg.norm(knee - ankle, axis=1) > 1.05 * len_shin))[~np.isnan(angle)]
    return angle, float(over.mean()) if over.size else 0.0


def drift(bend_deg, k):
    """Expected landmark segment length (fraction of standing) at this knee bend."""
    return 1 - k * np.clip(bend_deg / DRIFT_FULL_DEG, 0, 1)


def planar_angle(thigh, shin, view):
    """Knee angle with horizontal image distances un-squashed by the view factor.

    Your legs move in the plane you face. Filmed at an angle, forward/back
    distances look shorter by `view` (sine of the angle between the camera's
    line of sight and the way you face: 1 side-on, 0 front-on); up/down
    distances are true with a level camera. thigh, shin: knee->hip and
    knee->ankle image vectors (N x 2).
    """
    stretch = np.array([1 / view, 1.0])
    return _angle(thigh * stretch, shin * stretch)


def fit_view(thigh, shin, ok, len_t, len_s, k_thigh=DRIFT_THIGH, k_shin=DRIFT_SHIN):
    """View factor for the clip: the one that keeps thigh and shin their real length.

    One number fitted to every visible frame, not a depth guess per frame, so
    a few pixels of noise can't turn into a big angle error. Expected
    lengths include the landmark drift. Returns (view, cost); cost = median
    relative length error (lower = the planar model fits better).
    """
    th, sh = thigh[ok], shin[ok]
    best = (np.inf, 1.0)
    for view in VIEW_GRID:
        stretch = np.array([1 / view, 1.0])
        bend = 180 - _angle(th * stretch, sh * stretch)
        lt = np.linalg.norm(th * stretch, axis=1) / (len_t * drift(bend, k_thigh))
        ls = np.linalg.norm(sh * stretch, axis=1) / (len_s * drift(bend, k_shin))
        cost = np.median(np.abs(lt - 1)) + np.median(np.abs(ls - 1))
        if cost < best[0]:
            best = (cost, view)
    return best[1], float(best[0])


def vertical_angle(thigh, shin, len_t, len_s, k_thigh=DRIFT_THIGH, k_shin=DRIFT_SHIN):
    """Cross-check angle from up/down distances only: 180 - thigh tilt - shin tilt.

    Ignores horizontal image distances, so it doesn't care where the camera
    is around you or whether the knees push out. Needs a level camera, and is
    noisy when a segment is near vertical (standing), fine at the bottom.
    """
    angle = np.full(len(thigh), 120.0)
    for _ in range(3):  # drift depends on the angle: a few rounds converge
        bend = 180 - angle
        up = -thigh[:, 1] / (len_t * drift(bend, k_thigh))  # image y points down
        down = shin[:, 1] / (len_s * drift(bend, k_shin))
        angle = 180 - np.degrees(np.arccos(np.clip(up, -1, 1))) \
            - np.degrees(np.arccos(np.clip(down, -1, 1)))
    return angle


def world_angle(lm, side):
    """MediaPipe world-landmark knee angle (for comparison)."""
    w = {j: np.column_stack([lm[f"{side}_{j}_w{c}"] for c in "xyz"])
         for j in ("hip", "knee", "ankle")}
    return _angle(w["hip"] - w["knee"], w["ankle"] - w["knee"])


def knee_angles(lm, sig, focal=None):
    """All knee-angle signals on step 4's uniform time grid, plus calibration info.

    sig is the output of smoothing.process(lm). focal is in pixels
    (default FOCAL_FRAC x the frame's long side).
    """
    t_raw = lm["t_s"]
    height = np.interp(t_raw, sig["t"], sig["smooth"])  # smoothed hip height per frame
    if focal is None:
        focal = FOCAL_FRAC * float(np.nanmax([lm["img_w"][0], lm["img_h"][0]]))

    side = pick_side(lm, height)
    hip, knee, ankle, vis = leg_points(lm, side)

    # Main angle: one view factor for the clip (see fit_view). Image vectors
    # in standing-leg-heights, so walking toward the camera doesn't matter.
    ref = sig["ref_px"][:, None]
    thigh, shin = (hip - knee) / ref, (ankle - knee) / ref
    ok = (vis > VIS_MIN) & np.isfinite(thigh).all(axis=1) & np.isfinite(shin).all(axis=1)
    standing = ok & (height > -STAND_NEAR)
    if standing.sum() < 10:  # fall back to the start of the clip
        standing = ok & (t_raw < t_raw[0] + STAND_S)
    len_t = float(np.median(np.linalg.norm(thigh[standing], axis=1)))
    len_s = float(np.median(np.linalg.norm(shin[standing], axis=1)))
    view, view_cost = fit_view(thigh, shin, ok, len_t, len_s)

    # Old per-frame 3D rebuild, kept for comparison only.
    len_tp, len_sp, n_stand = calibrate_lengths(hip, knee, ankle, vis, height, t_raw, sig["ref_px"])
    behind, agreement = camera_behind(lm, side, height, vis)
    knee_ray, over = reconstruct_angle(hip, knee, ankle, len_tp, len_sp, focal, behind)

    raw = {
        "knee": planar_angle(thigh, shin, view),
        "knee_vert": vertical_angle(thigh, shin, len_t, len_s),
        "knee_ray": knee_ray,
        "knee_2d": _angle(hip - knee, ankle - knee),
        "knee_world": world_angle(lm, side),
    }
    out = {"t": sig["t"], "side": side,
           "len_thigh": float(np.nanmedian(len_tp)), "len_shin": float(np.nanmedian(len_sp)),
           "n_stand": n_stand, "behind": behind, "agreement": agreement,
           "over_length": over, "focal": focal,
           "view": view, "view_deg": float(np.degrees(np.arccos(view))), "view_cost": view_cost}
    for name, angle in raw.items():
        angle = np.where(vis > VIS_MIN, angle, np.nan)  # refuse rather than guess
        angle = fill_short_gaps(t_raw, angle)
        _, on_grid = resample_uniform(t_raw, angle)
        out[name] = smooth_and_speed(on_grid)[0]
    return out


def bottom_angle(rep, angle):
    """Smallest (smoothed) knee angle during a rep, NaN if never measurable."""
    seg = angle[rep.start:rep.end + 1]
    return float(np.nanmin(seg)) if np.isfinite(seg).any() else float("nan")


def describe(ka):
    where = "behind" if ka["behind"] else "in front of"
    return (f"Leg used: {ka['side']} | thigh {ka['len_thigh']:.1f} px, shin {ka['len_shin']:.1f} px "
            f"(from {ka['n_stand']} standing frames)\n"
            f"Camera ~{ka['view_deg']:.0f}° off side-on, probably {where} you "
            f"(fit error {ka['view_cost']:.3f})")


def plot(ka, reps, out_path):
    t = ka["t"]
    fig, ax = plt.subplots(figsize=(12, 5.5))
    ax.plot(t, ka["knee_2d"], color="0.6", lw=1, label="2D image angle (side-on only)")
    ax.plot(t, ka["knee_world"], color="tab:orange", lw=1, ls="--",
            label="MediaPipe 3D world (depth is a guess)")
    ax.plot(t, ka["knee_ray"], color="tab:green", lw=1, ls=":", label="per-frame 3D rebuild (old)")
    ax.plot(t, ka["knee_vert"], color="tab:purple", lw=1, label="up/down distances only (cross-check)")
    ax.plot(t, ka["knee"], color="tab:blue", lw=2.2, label="view-corrected (used)")
    ax.axhline(DEPTH_GOAL, color="tab:red", lw=1, ls=":")
    ax.text(t[0], DEPTH_GOAL - 2, f"goal ≤ {DEPTH_GOAL:g}°", color="tab:red", va="top", fontsize=9)
    for n, r in enumerate(reps, 1):
        a = bottom_angle(r, ka["knee"])
        if np.isnan(a):
            continue
        i = r.start + int(np.nanargmin(ka["knee"][r.start:r.end + 1]))
        ax.plot(t[i], a, "o", color="k", ms=4)
        ax.annotate(f"rep {n}\n{a:.0f}°", (t[i], a), xytext=(0, -26),
                    textcoords="offset points", ha="center", fontsize=8)
    ax.set_ylim(40, 190)
    ax.set_xlabel("time (s)")
    ax.set_ylabel("knee angle (°)  180 = straight")
    ax.set_title(f"Knee angle, {ka['side']} leg")
    ax.legend(loc="lower right", fontsize=8)
    fig.tight_layout()
    fig.savefig(out_path, dpi=110)
    plt.close(fig)


def main():
    from src.reps import find_reps  # here to avoid a circular import

    parser = argparse.ArgumentParser(description="Knee angle from any camera angle.")
    parser.add_argument("video")
    parser.add_argument("--csv", help="landmark CSV (default: data/landmarks/<video>.csv)")
    parser.add_argument("--focal", type=float,
                        help=f"focal length in px (default {FOCAL_FRAC} x long side of frame)")
    args = parser.parse_args()

    csv_path = Path(args.csv) if args.csv else default_csv_path(args.video)
    lm = load_landmarks(csv_path)
    sig = process(lm)
    ka = knee_angles(lm, sig, args.focal)
    reps = find_reps(sig["smooth"], sig["speed"])

    print(describe(ka))
    standing = sig["smooth"] > -STAND_NEAR
    print(f"Standing knee angle (should be ~175): {np.nanmedian(ka['knee'][standing]):.0f}°")
    print(f"{'rep':>3}  {'knee':>5}  {'check':>5}  {'old3D':>5}  {'2D':>5}  {'world':>5}  ≤{DEPTH_GOAL:g}°?")
    for n, r in enumerate(reps, 1):
        a = bottom_angle(r, ka["knee"])
        ok = "yes" if a <= DEPTH_GOAL else ("no" if np.isfinite(a) else "can't see knee")
        print(f"{n:>3}  {a:5.0f}  {bottom_angle(r, ka['knee_vert']):5.0f}  "
              f"{bottom_angle(r, ka['knee_ray']):5.0f}  {bottom_angle(r, ka['knee_2d']):5.0f}  "
              f"{bottom_angle(r, ka['knee_world']):5.0f}  {ok}")

    out_dir = Path("data/out")
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{Path(args.video).stem}_knee.png"
    plot(ka, reps, out_path)
    print(f"Saved {out_path}")


if __name__ == "__main__":
    main()
