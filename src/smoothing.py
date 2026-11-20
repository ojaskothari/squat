"""Step 4: turn noisy hip height into a smooth position + speed signal.

(Named smoothing.py, not signal.py, so it can't shadow Python's built-in
`signal` module.)

    python -m src.smoothing data/videos/diag_01.mp4
Writes data/out/<video>_smoothing.png.

Units: height is "leg lengths" (hip drop / standing hip-to-ankle height),
0 = standing, negative = squatting down. Speed is leg lengths per second.
Dividing by a body length makes thresholds work at any camera distance.
"""

import argparse
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from scipy.signal import savgol_filter

from src.pose import default_csv_path, load_landmarks, px

STAND_S = 1.5        # fallback: assume you stand still for this long at the start
MAX_GAP_S = 0.2      # interpolate missing stretches shorter than this; longer stay NaN
FPS = 30.0           # uniform grid to resample onto
WINDOW_S = 0.27      # Savitzky-Golay window (~8 frames -> 9, must be odd)
POLYORDER = 2
STRAIGHT_DEG = 165   # both 2D knee angles above this = standing (true from any view:
                     # a straight leg looks straight from every direction)
REF_WINDOW_S = 3.0   # standing reference = median straight-leg height within +-this
REF_SMOOTH_S = 1.0   # then a moving average, so the reference itself adds no speed


def leg_height_px(lm):
    """Vertical hip-above-ankle distance in pixels, per frame.

    Visibility-weighted mean of both legs (a hidden ankle is still roughly
    right in y, and is down-weighted). NaN where the pose is impossible
    (ankle level with or above the hip: a mis-fit, e.g. leaning on the rack).
    """
    ds, ws = [], []
    for s in ("left", "right"):
        ds.append(px(lm, f"{s}_ankle", "y") - px(lm, f"{s}_hip", "y"))
        ws.append(np.clip(np.nan_to_num(lm[f"{s}_ankle_vis"]), 0.05, 1.0))
    d, w = np.array(ds), np.array(ws)
    w = np.where(np.isnan(d), 0, w)
    with np.errstate(invalid="ignore"):
        out = np.nansum(d * w, axis=0) / w.sum(axis=0)
    out[w.sum(axis=0) == 0] = np.nan
    out[out <= 0] = np.nan
    return out


def knee_angle_2d(lm, side):
    """Hip-knee-ankle angle as drawn in the image, degrees."""
    p = {j: np.column_stack([px(lm, f"{side}_{j}", "x"), px(lm, f"{side}_{j}", "y")])
         for j in ("hip", "knee", "ankle")}
    u, v = p["hip"] - p["knee"], p["ankle"] - p["knee"]
    cos = np.sum(u * v, axis=1) / (np.linalg.norm(u, axis=1) * np.linalg.norm(v, axis=1))
    return np.degrees(np.arccos(np.clip(cos, -1, 1)))


def _rolling(t, y, half_s, fn):
    """fn over the finite values of y within +-half_s of each sample (NaN if none)."""
    lo = np.searchsorted(t, t - half_s)
    hi = np.searchsorted(t, t + half_s, side="right")
    out = np.full(len(t), np.nan)
    for i, (a, b) in enumerate(zip(lo, hi)):
        win = y[a:b]
        win = win[np.isfinite(win)]
        if win.size:
            out[i] = fn(win)
    return out


def standing_reference(t, d, straight, window_s=REF_WINDOW_S, smooth_s=REF_SMOOTH_S):
    """Standing leg height (px) near each frame, from straight-leg frames.

    Local rather than one number for the clip, because walking out of the
    rack toward or away from the camera changes how tall you look. Between
    standing moments (mid-rep) it's interpolated from the ones either side.
    """
    ref = _rolling(t, np.where(straight, d, np.nan), window_s, np.median)
    ok = np.isfinite(ref)
    if ok.sum() < 2:  # never clearly standing: best guess is the tallest you look
        return np.full(len(t), np.nanpercentile(d, 95))
    ref = np.interp(t, t[ok], ref[ok])
    return _rolling(t, ref, smooth_s / 2, np.mean)


def hip_height(lm):
    """Hip height in leg lengths, up = positive, 0 = standing.

    Measured from the ankles, not a fixed point in the image, so it moves
    with you: the unrack, the walkout and the camera distance don't shift
    "standing". Returns (t, height, ref_px): ref_px = local standing
    hip-above-ankle height in pixels per frame.
    """
    t = lm["t_s"]
    d = leg_height_px(lm)
    straight = np.fmin(knee_angle_2d(lm, "left"), knee_angle_2d(lm, "right")) > STRAIGHT_DEG
    ref = standing_reference(t, d, straight)
    height = d / ref - 1
    return t, height, ref


def fill_short_gaps(t, y, max_gap_s=MAX_GAP_S):
    """Linearly interpolate NaN runs shorter than max_gap_s; leave long ones NaN."""
    y = y.copy()
    bad = np.isnan(y)
    if not bad.any() or bad.all():
        return y
    filled = np.interp(t, t[~bad], y[~bad])
    i = 0
    while i < len(y):
        if not bad[i]:
            i += 1
            continue
        j = i
        while j < len(y) and bad[j]:
            j += 1
        # Gap duration measured between the good samples on either side.
        t_before = t[i - 1] if i > 0 else t[i]
        t_after = t[j] if j < len(y) else t[j - 1]
        inside = 0 < i and j < len(y)  # don't extrapolate at the ends
        if inside and t_after - t_before <= max_gap_s:
            y[i:j] = filled[i:j]
        i = j
    return y


def resample_uniform(t, y, fps=FPS):
    """Interpolate onto an evenly spaced time grid (Savitzky-Golay assumes one).

    Samples near a NaN in the input stay NaN.
    """
    t_u = np.arange(t[0], t[-1] + 1e-9, 1.0 / fps)
    good = ~np.isnan(y)
    y_u = np.interp(t_u, t[good], y[good])
    near_nan = np.interp(t_u, t, (~good).astype(float)) > 0
    y_u[near_nan] = np.nan
    return t_u, y_u


def smooth_and_speed(y, fps=FPS, window_s=WINDOW_S, polyorder=POLYORDER):
    """Zero-lag Savitzky-Golay smoothing and first derivative.

    Uses both past and future frames, so phase boundaries aren't delayed.
    Each NaN-free stretch is filtered separately; stretches shorter than
    the window are left NaN.
    """
    window = int(round(window_s * fps)) | 1  # force odd
    smooth = np.full_like(y, np.nan)
    speed = np.full_like(y, np.nan)
    good = ~np.isnan(y)
    edges = np.flatnonzero(np.diff(np.r_[0, good.astype(int), 0]))
    for start, stop in zip(edges[::2], edges[1::2]):
        if stop - start < window:
            continue
        seg = y[start:stop]
        smooth[start:stop] = savgol_filter(seg, window, polyorder)
        speed[start:stop] = savgol_filter(seg, window, polyorder, deriv=1, delta=1.0 / fps)
    return smooth, speed


def process(lm):
    """Landmarks -> dict with raw and smoothed hip height and speed on a uniform grid."""
    t, height, ref = hip_height(lm)
    height = fill_short_gaps(t, height)
    t_u, h_u = resample_uniform(t, height)
    smooth, speed = smooth_and_speed(h_u)
    return {"t_raw": t, "h_raw": height, "t": t_u, "h": h_u,
            "smooth": smooth, "speed": speed,
            "ref_px": ref, "leg_px": float(np.nanmedian(ref))}


def noise_level(sig, stand_s=STAND_S):
    """Std of speed while standing still: the noise floor for step 5 thresholds."""
    standing = sig["t"] < sig["t"][0] + stand_s
    return float(np.nanstd(sig["speed"][standing]))


def plot(sig, out_path, noise):
    t = sig["t"]
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 8), sharex=True)

    ax1.plot(sig["t_raw"], sig["h_raw"], color="0.7", lw=1, label="raw (MediaPipe)")
    ax1.plot(t, sig["smooth"], color="tab:blue", lw=2, label="smoothed")
    ax1.axhline(0, color="k", lw=0.5)
    ax1.set_ylabel("hip height (leg lengths)\n0 = standing")
    ax1.set_title(f"Hip height (leg = {sig['leg_px']:.0f} px)")
    ax1.legend(loc="lower right")

    raw_speed = np.gradient(sig["h"], t)
    thr = 3 * noise
    ax2.plot(t, raw_speed, color="0.8", lw=1, label="raw frame-to-frame speed")
    ax2.plot(t, sig["speed"], color="tab:blue", lw=2, label="smoothed speed")
    ax2.axhline(0, color="k", lw=0.5)
    ax2.axhspan(-thr, thr, color="tab:green", alpha=0.15,
                label=f"±3× standing noise = ±{thr:.3f}/s")
    ax2.fill_between(t, sig["speed"], 0, where=sig["speed"] < -thr,
                     color="tab:red", alpha=0.3, label="moving down")
    ax2.fill_between(t, sig["speed"], 0, where=sig["speed"] > thr,
                     color="tab:purple", alpha=0.3, label="moving up")
    lim = 1.3 * np.nanmax(np.abs(sig["speed"]))
    ax2.set_ylim(-lim, lim)  # raw speed spikes would squash the plot otherwise
    ax2.set_ylabel("speed (leg lengths / s)")
    ax2.set_xlabel("time (s)")
    ax2.set_title("Speed: down = negative, up = positive, near 0 = standing / pause")
    ax2.legend(loc="lower right", fontsize=8, ncol=2)

    fig.tight_layout()
    fig.savefig(out_path, dpi=110)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description="Smooth hip height and compute speed.")
    parser.add_argument("video")
    parser.add_argument("--csv", help="landmark CSV (default: data/landmarks/<video>.csv)")
    args = parser.parse_args()

    csv_path = Path(args.csv) if args.csv else default_csv_path(args.video)
    sig = process(load_landmarks(csv_path))
    noise = noise_level(sig)

    out_dir = Path("data/out")
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{Path(args.video).stem}_smoothing.png"
    plot(sig, out_path, noise)

    raw_speed = np.gradient(sig["h"], sig["t"])
    standing = sig["t"] < sig["t"][0] + STAND_S
    print(f"Leg length: {sig['leg_px']:.1f} px")
    print(f"Deepest hip drop: {-np.nanmin(sig['smooth']):.3f} leg lengths")
    print(f"Speed range: {np.nanmin(sig['speed']):.3f} to {np.nanmax(sig['speed']):.3f} leg lengths/s")
    print(f"Standing noise (speed std): raw {np.nanstd(raw_speed[standing]):.3f}, "
          f"smoothed {noise:.3f} -> suggested threshold ±{3 * noise:.3f}/s")
    print(f"Saved {out_path}")


if __name__ == "__main__":
    main()
