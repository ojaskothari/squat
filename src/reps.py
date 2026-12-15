"""Step 5: find reps and split each into eccentric / pause / concentric.

    python -m src.reps data/videos/diag_01.mp4
Prints a per-rep table vs the 2-2-1 target and writes data/out/<video>_reps.png.

Works on step 4's smoothed hip height (leg lengths, 0 = standing, negative =
down) and speed (leg lengths / s).
"""

import argparse
from dataclasses import dataclass
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from scipy.signal import find_peaks

from src.angles import DEPTH_GOAL, knee_angles
from src.pose import default_csv_path, load_landmarks
from src.smoothing import process

# Rep detection (hysteresis on height): a rep starts below DOWN_AT and ends
# back above UP_AT. The gap stops wobbles near one line counting twice.
DOWN_AT = -0.15
UP_AT = -0.05
# "Still" speed: |speed| below this counts as not moving. Larger -> longer pauses.
# Keep it fixed across sessions so numbers stay comparable.
STILL_V = 0.08
# A still frame only counts as pause if it's this close to the rep's lowest point,
# and a frame only counts as "back at the top" if it's this close to standing.
NEAR = 0.03

# Setting up alone, you press Start, walk to your spot, squat, then walk back
# to stop. Walking can dip the hips enough to look like a rep, so reps at the
# start and end of the set are dropped unless they look real: not cut off by
# the recording starting or stopping, and feet planted. Mid-set reps are never dropped.
# Feet planted: the steadier ankle's 10th-90th percentile spread over the rep,
# in leg lengths, at most FEET_MOVED (fixed-camera clips: real reps 0.02-0.18,
# walking / glitches 0.3-3). A handheld camera that follows the lifter moves
# the feet in the picture too; if half or more of the timed reps fail, assume
# that and skip the feet check (better an extra rep than a lost real one).
FEET_MOVED = 0.25
# A cut-off rep this close to the start / end of the recording was cut by the
# recording (dropped at the ends of the set), not by a tracking gap (kept).
EDGE_S = 0.5

TARGET = (2.0, 2.0, 1.0)  # eccentric, pause, concentric (s)
TOLERANCE = 0.3


@dataclass
class Rep:
    start: int          # indices into the uniform time grid
    pause_start: int
    pause_end: int
    end: int
    bottom: int
    depth: float        # lowest hip height, leg lengths (negative)
    complete: bool      # False if cut off by the start/end of the clip or a gap

    def durations(self, t):
        return (t[self.pause_start] - t[self.start],
                t[self.pause_end] - t[self.pause_start],
                t[self.end] - t[self.pause_end])


def find_rep_windows(h, down_at=DOWN_AT, up_at=UP_AT):
    """Hysteresis state machine on height -> list of (i_down, i_up) crossings.

    i_up is None if the clip ends (or data goes missing) mid-rep.
    """
    windows = []
    in_rep = False
    i_down = None
    for i, x in enumerate(h):
        if np.isnan(x):
            if in_rep:  # lost tracking mid-rep: can't time it
                windows.append((i_down, None))
                in_rep = False
            continue
        if not in_rep and x < down_at:
            in_rep, i_down = True, i
        elif in_rep and x > up_at:
            windows.append((i_down, i))
            in_rep = False
    if in_rep:
        windows.append((i_down, None))
    return windows


def _walk(i, step, lo, hi, keep_going):
    """Move i by step while keep_going(next index) holds, staying in [lo, hi]."""
    while lo <= i + step <= hi and keep_going(i + step):
        i += step
    return i


def split_rep(h, speed, i_down, i_up, lo, hi, still_v=STILL_V, near=NEAR):
    """Turn one threshold window into a Rep with phase boundaries.

    lo / hi bound the search (previous rep's end, next rep's crossing) so
    neighbouring reps can't overlap.
    """
    complete = i_up is not None
    if not complete:
        i_up = hi

    # Real start: walk back from the crossing while still moving down, or
    # not yet back near standing (0: height is measured from a local
    # straight-leg reference). The second condition stops a brief slowdown
    # early in the descent from cutting the rep short. Not the max height
    # before the rep: a brief overshoot at lockout would set it out of reach.
    start = _walk(i_down, -1, lo, hi,
                  lambda j: speed[j] < -still_v or h[j] < -near)

    # Real end: same idea forward from the up-crossing.
    end = _walk(i_up, +1, lo, hi,
                lambda j: speed[j] > still_v or h[j] < -near)

    bottom = start + int(np.nanargmin(h[start:end + 1]))
    depth = float(h[bottom])

    # Pause: still AND near the bottom, grown outward from the lowest frame.
    # Position + speed together, so a slowdown halfway down isn't a "pause".
    is_pause = lambda j: abs(speed[j]) <= still_v and h[j] <= depth + near
    pause_start = _walk(bottom, -1, start, end, is_pause)
    pause_end = _walk(bottom, +1, start, end, is_pause)

    if start == lo or (np.isnan(h[lo]) and start == lo + 1):
        complete = False  # rep was already under way when the clip / data began
    if end == hi and not np.isnan(h[hi]) and speed[hi] > still_v:
        complete = False  # still rising when the clip ended

    return Rep(start, pause_start, pause_end, end, bottom, depth, complete)


def find_reps(h, speed, **kwargs):
    """Full step 5 on a uniform-grid height + speed signal -> list of Rep."""
    thresholds = {k: kwargs.pop(k) for k in ("down_at", "up_at") if k in kwargs}
    windows = find_rep_windows(h, **thresholds)
    reps = []
    for n, (i_down, i_up) in enumerate(windows):
        lo = reps[-1].end if reps else 0
        hi = windows[n + 1][0] if n + 1 < len(windows) else len(h) - 1
        reps.append(split_rep(h, speed, i_down, i_up, lo, hi, **kwargs))
    return reps


def feet_spread(lm, sig, rep):
    """How far the steadier ankle moved during the rep, in leg lengths (NaN if unknown)."""
    from src.pose import px

    t_raw, t = lm["t_s"], sig["t"]
    m = (t_raw >= t[rep.start]) & (t_raw <= t[rep.end])
    leg = np.nanmedian(sig["ref_px"][m]) if m.any() else np.nan
    spreads = []
    for s in ("left", "right"):
        x, y = px(lm, f"{s}_ankle", "x")[m], px(lm, f"{s}_ankle", "y")[m]
        ok = np.isfinite(x) & np.isfinite(y)
        if ok.sum() < 3:
            continue
        dx = np.percentile(x[ok], 90) - np.percentile(x[ok], 10)
        dy = np.percentile(y[ok], 90) - np.percentile(y[ok], 10)
        spreads.append(np.hypot(dx, dy) / leg)
    return min(spreads) if spreads else np.nan


def trim_set(reps, lm, sig, max_spread=FEET_MOVED):
    """Drop reps before the first and after the last real-looking rep."""
    moved = [feet_spread(lm, sig, r) > max_spread for r in reps]
    timed = [m for r, m in zip(reps, moved) if r.complete]
    if timed and 2 * sum(timed) >= len(timed):  # camera moving with the lifter
        moved = [False] * len(reps)
    t, last = sig["t"], len(sig["t"]) - 1
    at_edge = [r.start == 0 or r.end == last or
               (not r.complete and (t[r.start] - t[0] < EDGE_S or t[last] - t[r.end] < EDGE_S))
               for r in reps]
    real = [n for n, (m, e) in enumerate(zip(moved, at_edge)) if not m and not e]
    if not real:
        return reps
    return reps[real[0]:real[-1] + 1]


def detect_reps(lm, sig):
    """find_reps on the smoothed signal, minus walking in / out at either end."""
    return trim_set(find_reps(sig["smooth"], sig["speed"]), lm, sig)


def verdicts(durations, target=TARGET, tol=TOLERANCE):
    """Per phase: 'ok', 'fast' (too short) or 'slow' (too long)."""
    out = []
    for d, goal in zip(durations, target):
        out.append("ok" if abs(d - goal) <= tol else ("fast" if d < goal else "slow"))
    return out


def print_table(reps, t, knee=None):
    """knee: optional knee-angle signal (step 3) on the same grid as t."""
    from src.angles import bottom_angle

    goal = "-".join(f"{g:g}" for g in TARGET)
    print(f"{'rep':>3}  {'start':>6}  {'bottom':>6}  {'end':>6}  "
          f"{'ecc':>5}  {'pause':>5}  {'con':>5}  {'knee':>9}  vs {goal} (±{TOLERANCE:g}s)")
    complete = []
    for n, r in enumerate(reps, 1):
        d = r.durations(t)
        flag = "" if r.complete else "  (cut off: not timed)"
        v = verdicts(d)
        tempo = " / ".join(f"{name} {x}" for name, x in zip(("ecc", "pause", "con"), v))
        a = bottom_angle(r, knee) if knee is not None else np.nan
        depth = (f"{a:4.0f}° {'ok' if a <= DEPTH_GOAL else 'hi'}" if np.isfinite(a)
                 else "      ?")
        print(f"{n:>3}  {t[r.start]:6.2f}  {t[r.bottom]:6.2f}  {t[r.end]:6.2f}  "
              f"{d[0]:5.2f}  {d[1]:5.2f}  {d[2]:5.2f}  {depth:>9}  "
              f"{tempo if r.complete else ''}{flag}")
        if r.complete:
            complete.append(d)
    if complete:
        m = np.mean(complete, axis=0)
        print(f"Mean of {len(complete)} timed reps: {m[0]:.2f} / {m[1]:.2f} / {m[2]:.2f} s "
              f"(target {goal})")


def plot(sig, reps, out_path):
    t, h, speed = sig["t"], sig["smooth"], sig["speed"]
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 8), sharex=True,
                                   gridspec_kw={"height_ratios": [2, 1]})
    colors = {"eccentric": "tab:red", "pause": "tab:green", "concentric": "tab:purple"}

    ax1.plot(t, h, color="tab:blue", lw=2)
    ax1.axhline(DOWN_AT, color="0.5", ls="--", lw=1)
    ax1.axhline(UP_AT, color="0.5", ls=":", lw=1)
    ax1.text(t[-1], DOWN_AT, f" rep starts\n below {DOWN_AT}", va="center", fontsize=8)
    ax1.text(t[-1], UP_AT, f" rep ends\n above {UP_AT}", va="center", fontsize=8)
    for n, r in enumerate(reps, 1):
        spans = [("eccentric", r.start, r.pause_start), ("pause", r.pause_start, r.pause_end),
                 ("concentric", r.pause_end, r.end)]
        for name, a, b in spans:
            for ax in (ax1, ax2):
                ax.axvspan(t[a], t[b], color=colors[name], alpha=0.2 if r.complete else 0.07,
                           label=name if n == 1 and ax is ax1 else None)
        d = r.durations(t)
        label = f"rep {n}\n{d[0]:.1f}/{d[1]:.1f}/{d[2]:.1f}" if r.complete else f"rep {n}\ncut off"
        ax1.annotate(label, (t[r.bottom], r.depth), xytext=(0, -28),
                     textcoords="offset points", ha="center", fontsize=8)
        ax1.plot(t[r.bottom], r.depth, "o", color="k", ms=4)
    ax1.set_ylabel("hip height (leg lengths)")
    lo = np.nanmin(h)
    ax1.set_ylim(lo - 0.12, 0.08)
    ax1.set_title("Reps and phases (seconds: eccentric / pause / concentric, "
                  f"target {'/'.join(f'{g:g}' for g in TARGET)})")
    ax1.legend(loc="upper left", fontsize=8, ncol=3)

    ax2.plot(t, speed, color="tab:blue", lw=1.5)
    ax2.axhspan(-STILL_V, STILL_V, color="0.5", alpha=0.15)
    ax2.axhline(0, color="k", lw=0.5)
    ax2.set_ylabel("speed (leg lengths / s)")
    ax2.set_xlabel("time (s)")

    fig.tight_layout()
    fig.savefig(out_path, dpi=110)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description="Find reps and time their phases.")
    parser.add_argument("video")
    parser.add_argument("--csv", help="landmark CSV (default: data/landmarks/<video>.csv)")
    args = parser.parse_args()

    csv_path = Path(args.csv) if args.csv else default_csv_path(args.video)
    lm = load_landmarks(csv_path)
    sig = process(lm)
    t, h = sig["t"], sig["smooth"]
    reps = detect_reps(lm, sig)
    knee = knee_angles(lm, sig)["knee"]

    print_table(reps, t, knee)
    print(f"knee = smallest knee angle in the rep; ok = at or below {DEPTH_GOAL:g}°")
    peaks, _ = find_peaks(-np.nan_to_num(h), prominence=0.2)
    check = "agrees" if len(peaks) == len(reps) else "DISAGREES: look at the plot"
    print(f"Cross-check: find_peaks sees {len(peaks)} bottoms, state machine {len(reps)} reps ({check})")

    out_dir = Path("data/out")
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{Path(args.video).stem}_reps.png"
    plot(sig, reps, out_path)
    print(f"Saved {out_path}")


if __name__ == "__main__":
    main()
