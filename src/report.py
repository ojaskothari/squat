"""Step 6: turn the analysis into a coach-style report.

Used by main.py. Writes into one folder per video:
    report.txt   summary line, per-rep table, the one thing to work on
    report.png   hip height with phases shaded + knee angle over time
    bottoms.jpg  each rep's deepest frame with the leg and angle drawn on
"""

import json
from pathlib import Path

import cv2
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from src.angles import AGREE_DEG, bottom_angle, describe, knee_angles
from src.pose import LANDMARK_NAMES, load_landmarks, px
from src.quality import check_clip
from src.recon_export import export_pose
from src.quality import describe as describe_quality
from src.reps import find_reps
from src.smoothing import process
from src.video_io import read_frames

VERDICT_NOISE_DEG = 3.0  # main vs cross-check may straddle the depth goal by this much

PHASES = ("eccentric", "pause", "concentric")
PHASE_COLORS = {"eccentric": "tab:red", "pause": "tab:green", "concentric": "tab:purple"}


def analyze(csv_path, focal=None):
    """Landmark CSV -> everything the report needs."""
    lm = load_landmarks(csv_path)
    sig = process(lm)
    ka = knee_angles(lm, sig, focal)
    reps = find_reps(sig["smooth"], sig["speed"])
    return lm, sig, ka, reps


def rep_rows(reps, t, knee, target, tol, depth_goal, check=None):
    """One dict per rep: phase durations + verdicts, knee angle + depth verdict.

    check: cross-check knee angle (same grid). The rep is "uncertain" (shown
    as a range) where the two differ by more than AGREE_DEG at its bottom, or
    where they land on different sides of depth_goal by more than
    VERDICT_NOISE_DEG; in that second case it gets no depth verdict, since a
    confident wrong pass/fail right at the line is the worst error.
    """
    rows = []
    for n, r in enumerate(reps, 1):
        row = {"n": n, "rep": r, "complete": r.complete,
               "start": t[r.start], "end": t[r.end]}
        if r.complete:
            row["durations"] = r.durations(t)
            row["verdicts"] = [
                "ok" if abs(d - goal) <= tol else ("short" if d < goal else "long")
                for d, goal in zip(row["durations"], target)]
        angle = bottom_angle(r, knee)
        row["knee"] = angle
        row["deep"] = bool(angle <= depth_goal) if np.isfinite(angle) else None
        row["knee_check"], row["uncertain"] = float("nan"), False
        if check is not None and np.isfinite(angle):
            i = r.start + int(np.nanargmin(knee[r.start:r.end + 1]))
            other = float(check[i])
            row["knee_check"] = other
            if np.isfinite(other):
                gap = abs(other - angle)
                split = (angle <= depth_goal) != (other <= depth_goal)
                if split and gap > VERDICT_NOISE_DEG:
                    row["uncertain"], row["deep"] = True, None
                elif gap > AGREE_DEG:
                    row["uncertain"] = True
        rows.append(row)
    return rows


def knee_range(row):
    """'82-97°' for an uncertain rep, '88°' otherwise."""
    if row["uncertain"]:
        lo, hi = sorted((row["knee"], row["knee_check"]))
        return f"{lo:.0f}-{hi:.0f}°"
    return f"{row['knee']:.0f}°"


def focus_area(rows, target, tol):
    """The phase furthest from its target, by percentage, averaged over timed reps.

    Percentage, not seconds, so a 0.3 s miss on a 1 s concentric (30%)
    counts more than a 0.3 s miss on a 2 s eccentric (15%). Phases within
    tolerance on average are ignored. Returns None if all are on target.
    """
    timed = [r["durations"] for r in rows if r["complete"]]
    if not timed:
        return None
    means = np.mean(timed, axis=0)
    worst = None
    for phase, mean, goal in zip(PHASES, means, target):
        if abs(mean - goal) <= tol:
            continue
        pct = (mean - goal) / goal * 100 if goal > 0 else np.inf
        if worst is None or abs(pct) > abs(worst["pct"]):
            worst = {"phase": phase, "mean": mean, "target": goal, "pct": pct}
    return worst


def depth_summary(rows, depth_goal):
    measured = [r for r in rows if r["deep"] is not None]
    deep = sum(r["deep"] for r in measured)
    unsure = sum(1 for r in rows if r["deep"] is None and r.get("uncertain"))
    unseen = len(rows) - len(measured) - unsure
    if not measured:
        return "depth unknown" + (f" ({unsure} uncertain)" if unsure else ": knee not visible")
    text = (f"all {deep} reps ≤ {depth_goal:g}°" if deep == len(rows)
            else f"{deep} of {len(rows)} reps ≤ {depth_goal:g}°")
    notes = []
    if unsure:
        notes.append(f"{unsure} uncertain")
    if unseen:
        notes.append(f"{unseen} couldn't be measured")
    if notes:
        text += f" ({', '.join(notes)})"
    return text


def focus_text(focus):
    if focus is None:
        return "tempo on target"
    word = "too short" if focus["pct"] < 0 else "too long"
    return (f"{focus['phase']} {word} ({focus['mean']:.2f} s vs {focus['target']:g} s, "
            f"{focus['pct']:+.0f}%)")


def text_report(video, rows, ka, target, tol, depth_goal):
    goal = "-".join(f"{g:g}" for g in target)
    focus = focus_area(rows, target, tol)
    lines = [
        f"Squat report: {Path(video).name}",
        f"{len(rows)} reps · {depth_summary(rows, depth_goal)} · work on: {focus_text(focus)}",
        "",
        f"{'rep':>3}  {'ecc':>5}  {'pause':>5}  {'con':>5}  {'knee':>5}  "
        f"tempo vs {goal} (±{tol:g} s), depth ≤ {depth_goal:g}°",
    ]
    for r in rows:
        knee = f"{r['knee']:4.0f}°" if np.isfinite(r["knee"]) else "    ?"
        if r["uncertain"]:
            knee = knee.rstrip() + "?"
        depth = {True: "deep enough", False: "not deep enough", None: "knee not visible"}[r["deep"]]
        if r["uncertain"]:
            depth = ("depth uncertain" if r["deep"] is None else depth) + f" ({knee_range(r)})"
        if r["complete"]:
            d = r["durations"]
            tempo = ", ".join(f"{p} {v}" for p, v in zip(("ecc", "pause", "con"), r["verdicts"]))
            lines.append(f"{r['n']:>3}  {d[0]:5.2f}  {d[1]:5.2f}  {d[2]:5.2f}  {knee}  "
                         f"{tempo} · {depth}")
        else:
            lines.append(f"{r['n']:>3}  {'cut off by start/end of video: not timed':>21}  "
                         f"{knee}  {depth}")
    timed = [r["durations"] for r in rows if r["complete"]]
    if timed:
        m = np.mean(timed, axis=0)
        lines.append(f"avg  {m[0]:5.2f}  {m[1]:5.2f}  {m[2]:5.2f}")
    lines += ["", describe(ka)]
    return "\n".join(lines), focus


def plot_report(sig, ka, rows, target, depth_goal, out_path):
    t = sig["t"]
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 8), sharex=True)
    for row in rows:
        r = row["rep"]
        spans = (("eccentric", r.start, r.pause_start), ("pause", r.pause_start, r.pause_end),
                 ("concentric", r.pause_end, r.end))
        for name, a, b in spans:
            for ax in (ax1, ax2):
                ax.axvspan(t[a], t[b], color=PHASE_COLORS[name],
                           alpha=0.2 if r.complete else 0.07,
                           label=name if row["n"] == 1 and ax is ax1 else None)
        if r.complete:
            d = row["durations"]
            ax1.annotate(f"rep {row['n']}\n{d[0]:.1f}/{d[1]:.1f}/{d[2]:.1f} s",
                         (t[r.bottom], r.depth), xytext=(0, -30), textcoords="offset points",
                         ha="center", fontsize=8)
        if np.isfinite(row["knee"]):
            i = r.start + int(np.nanargmin(ka["knee"][r.start:r.end + 1]))
            ax2.plot(t[i], row["knee"], "o", color="k", ms=4)
            ax2.annotate(f"{row['knee']:.0f}°", (t[i], row["knee"]), xytext=(0, -16),
                         textcoords="offset points", ha="center", fontsize=8)

    ax1.plot(t, sig["smooth"], color="tab:blue", lw=2)
    ax1.set_ylim(np.nanmin(sig["smooth"]) - 0.15, 0.08)
    ax1.set_ylabel("hip height (leg lengths)")
    ax1.set_title("Tempo: eccentric / pause / concentric, target "
                  + "/".join(f"{g:g}" for g in target) + " s")
    ax1.legend(loc="upper right", fontsize=8, ncol=3)

    ax2.plot(t, ka["knee"], color="tab:blue", lw=2)
    ax2.axhline(depth_goal, color="tab:red", ls=":", lw=1)
    ax2.text(t[0], depth_goal - 2, f"goal ≤ {depth_goal:g}°", color="tab:red", va="top", fontsize=9)
    ax2.set_ylim(40, 190)
    ax2.set_ylabel("knee angle (°)")
    ax2.set_xlabel("time (s)")
    ax2.set_title(f"Depth: knee angle, {ka['side']} leg (gaps = knee hidden)")

    fig.tight_layout()
    fig.savefig(out_path, dpi=110)
    plt.close(fig)


def bottom_frames(video, lm, sig, ka, rows, depth_goal, out_path, crop_h=520):
    """Side-by-side crops of each rep's deepest frame, leg and angle drawn on."""
    t_raw = lm["t_s"]
    wanted = {}  # raw frame index -> row
    for row in rows:
        r = row["rep"]
        if np.isfinite(row["knee"]):
            i_grid = r.start + int(np.nanargmin(ka["knee"][r.start:r.end + 1]))
        else:
            i_grid = r.bottom
        wanted[int(np.argmin(np.abs(t_raw - sig["t"][i_grid])))] = row
    if not wanted:
        return False

    crops = []
    for i, (_, frame) in enumerate(read_frames(video)):
        if i not in wanted:
            continue
        row = wanted[i]
        h, w = frame.shape[:2]
        side = ka["side"]
        ok = row["deep"]
        color = (80, 200, 80) if ok else ((60, 60, 230) if ok is False else (180, 180, 180))
        xy = [(px(lm, f"{side}_{j}", "x")[i], px(lm, f"{side}_{j}", "y")[i])
              for j in ("hip", "knee", "ankle")]
        if np.isfinite(xy).all():  # no person found in this frame: draw nothing
            pts = [(int(x), int(y)) for x, y in xy]
            cv2.line(frame, pts[0], pts[1], color, 3)
            cv2.line(frame, pts[1], pts[2], color, 3)
            for p in pts:
                cv2.circle(frame, p, 6, color, -1)

        # Crop around the whole body, with some margin (whole frame if no body).
        xs = np.array([lm[f"{n}_x"][i] for n in LANDMARK_NAMES]) * w
        ys = np.array([lm[f"{n}_y"][i] for n in LANDMARK_NAMES]) * h
        if np.isfinite(xs).any():
            x0, x1, y0, y1 = np.nanmin(xs), np.nanmax(xs), np.nanmin(ys), np.nanmax(ys)
            mx, my = 0.35 * (x1 - x0) + 20, 0.15 * (y1 - y0) + 20
            x0, x1 = int(max(0, x0 - mx)), int(min(w, x1 + mx))
            y0, y1 = int(max(0, y0 - my)), int(min(h, y1 + my))
        else:
            x0, x1, y0, y1 = 0, w, 0, h
        crop = frame[y0:y1, x0:x1]
        crop = cv2.resize(crop, (int(crop.shape[1] * crop_h / crop.shape[0]), crop_h))

        knee = (knee_range(row).replace("°", " deg") + ("?" if row["uncertain"] else "")
                if np.isfinite(row["knee"]) else "knee hidden")
        cv2.rectangle(crop, (0, 0), (crop.shape[1], 34), (0, 0, 0), -1)
        cv2.putText(crop, f"rep {row['n']}: {knee}", (8, 24), cv2.FONT_HERSHEY_SIMPLEX,
                    0.7, color, 2)
        crops.append(crop)
        if len(crops) == len(wanted):
            break

    sheet = cv2.hconcat([cv2.copyMakeBorder(c, 0, 0, 0, 6, cv2.BORDER_CONSTANT, value=(255, 255, 255))
                         for c in crops])
    cv2.imwrite(str(out_path), sheet)
    return True


def _num(x, nd=3):
    """JSON-safe number: NaN/inf -> None, numpy -> float, rounded."""
    x = float(x)
    return round(x, nd) if np.isfinite(x) else None


def results_json(video, sig, ka, rows, focus, target, tol, depth_goal):
    """Everything the web page needs, as plain JSON-able Python."""
    t = sig["t"]
    timed = [r["durations"] for r in rows if r["complete"]]
    phases = []
    for row in rows:
        r = row["rep"]
        for name, a, b in (("eccentric", r.start, r.pause_start), ("pause", r.pause_start, r.pause_end),
                           ("concentric", r.pause_end, r.end)):
            phases.append({"rep": row["n"], "phase": name, "t0": _num(t[a]), "t1": _num(t[b]),
                           "complete": r.complete})
    return {
        "name": Path(video).stem,
        "video": Path(video).name,
        "settings": {"target": list(target), "tolerance": tol, "depth": depth_goal},
        "n_reps": len(rows),
        "depth_summary": depth_summary(rows, depth_goal),
        "all_deep": all(r["deep"] for r in rows),
        "focus": None if focus is None else {k: (_num(v) if k != "phase" else v)
                                             for k, v in focus.items()},
        "focus_text": focus_text(focus),
        "averages": [_num(x) for x in np.mean(timed, axis=0)] if timed else None,
        "reps": [{
            "n": r["n"], "complete": r["complete"],
            "start": _num(r["start"]), "end": _num(r["end"]),
            "durations": [_num(d) for d in r["durations"]] if r["complete"] else None,
            "verdicts": r.get("verdicts"),
            "knee": _num(r["knee"], 1), "deep": r["deep"],
            "knee_check": _num(r["knee_check"], 1), "uncertain": r["uncertain"],
        } for r in rows],
        "phases": phases,
        "series": {"t": [_num(x) for x in t],
                   "height": [_num(x) for x in sig["smooth"]],
                   "knee": [_num(x, 1) for x in ka["knee"]]},
        "calibration": {"side": ka["side"], "behind": bool(ka["behind"]),
                        "agreement": _num(ka["agreement"]),
                        "len_thigh": _num(ka["len_thigh"], 1), "len_shin": _num(ka["len_shin"], 1),
                        "over_length": _num(ka["over_length"]),
                        "view_deg": _num(ka["view_deg"], 1), "view_cost": _num(ka["view_cost"])},
        "files": {"report_png": "report.png", "bottoms_jpg": "bottoms.jpg",
                  "report_txt": "report.txt"},
    }


def make_report(video, csv_path, out_dir, target, tol, depth_goal, focal=None):
    """Run steps 3-5 on cached landmarks, check the clip, and write the report
    files (report.txt, report.png, bottoms.jpg, results.json).

    Returns the results dict (with the printable report under "text"). If no
    reps were found or the clip check fails, the numbers would be made up,
    so it refuses instead: returns {"refused": True, "quality", "text"},
    writes only report.txt (why, and how to film it better) and removes
    results from earlier runs.
    """
    lm, sig, ka, reps = analyze(csv_path, focal)
    window = (sig["t"][reps[0].start] - 1, sig["t"][reps[-1].end] + 1) if reps else None
    quality = check_clip(video, csv_path, lm, window=window, ka=ka if reps else None)
    quality = {"verdict": quality["verdict"], "checks": quality["checks"]}  # JSON-able part

    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    if not reps or quality["verdict"] == "fail":
        why = "found no reps" if not reps else "this clip can't be measured reliably"
        text = f"Squat report: {Path(video).name}\nNo report: {why}.\n\n{describe_quality(quality)}"
        for name in ("results.json", "report.png", "bottoms.jpg", "pose.json"):
            (out_dir / name).unlink(missing_ok=True)
        (out_dir / "report.txt").write_text(text + "\n")
        return {"refused": True, "quality": quality, "text": text}

    rows = rep_rows(reps, sig["t"], ka["knee"], target, tol, depth_goal, ka["knee_vert"])
    text, focus = text_report(video, rows, ka, target, tol, depth_goal)
    if quality["verdict"] != "ok":
        text += "\n\n" + describe_quality(quality, issues_only=True)
    (out_dir / "report.txt").write_text(text + "\n")
    plot_report(sig, ka, rows, target, depth_goal, out_dir / "report.png")
    bottom_frames(video, lm, sig, ka, rows, depth_goal, out_dir / "bottoms.jpg")

    pose = export_pose(lm, sig, ka, reps)
    (out_dir / "pose.json").write_text(json.dumps(pose, separators=(",", ":")))

    results = results_json(video, sig, ka, rows, focus, target, tol, depth_goal)
    results["quality"] = quality
    results["files"]["pose_json"] = "pose.json"
    (out_dir / "results.json").write_text(json.dumps(results))
    results["text"] = text
    return results
