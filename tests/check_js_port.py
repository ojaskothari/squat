"""Check the phone app's JS pipeline (app/pipeline.js) against the Python one.

    .venv/bin/python tests/check_js_port.py            # every CSV in data/landmarks
    .venv/bin/python tests/check_js_port.py ojas205    # one clip

Runs both on the same saved landmarks, so any difference is a porting bug,
not MediaPipe. Needs node on PATH.
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np

from src.angles import bottom_angle, knee_angles
from src.pose import load_landmarks
from src.reps import find_reps
from src.smoothing import process

TOL_S = 0.01    # phase timing
TOL_DEG = 0.1   # knee angle


def python_result(csv):
    lm = load_landmarks(csv)
    sig = process(lm)
    ka = knee_angles(lm, sig)
    reps = find_reps(sig["smooth"], sig["speed"])
    t = sig["t"]
    out = []
    for r in reps:
        i = r.start + int(np.nanargmin(ka["knee"][r.start:r.end + 1])) \
            if np.isfinite(ka["knee"][r.start:r.end + 1]).any() else None
        out.append({"start": t[r.start], "end": t[r.end], "complete": r.complete,
                    "durations": list(r.durations(t)) if r.complete else None,
                    "knee": bottom_angle(r, ka["knee"]),
                    "knee_check": float(ka["knee_vert"][i]) if i is not None else None})
    return {"side": ka["side"], "view_deg": ka["view_deg"], "reps": out}


def close(a, b, tol):
    if a is None or b is None or (isinstance(a, float) and np.isnan(a)):
        return (a is None or np.isnan(a)) and (b is None or np.isnan(b))
    return abs(a - b) <= tol


def compare(csv):
    py = python_result(csv)
    js = json.loads(subprocess.run(["node", "app/tests/run_csv.mjs", str(csv)],
                                   capture_output=True, text=True, check=True).stdout)
    problems = []
    if py["side"] != js["side"]:
        problems.append(f"side {py['side']} vs {js['side']}")
    if not close(py["view_deg"], js["view_deg"], 0.01):
        problems.append(f"view {py['view_deg']:.2f} vs {js['view_deg']:.2f}")
    if len(py["reps"]) != len(js["reps"]):
        problems.append(f"{len(py['reps'])} reps vs {len(js['reps'])}")
    for n, (a, b) in enumerate(zip(py["reps"], js["reps"]), 1):
        for key, tol in (("start", TOL_S), ("end", TOL_S), ("knee", TOL_DEG), ("knee_check", TOL_DEG)):
            if not close(a[key], b[key], tol):
                problems.append(f"rep {n} {key}: {a[key]} vs {b[key]}")
        if a["complete"] != b["complete"]:
            problems.append(f"rep {n} complete: {a['complete']} vs {b['complete']}")
        if a["durations"] and b["durations"]:
            for p, (x, y) in enumerate(zip(a["durations"], b["durations"])):
                if not close(x, y, TOL_S):
                    problems.append(f"rep {n} phase {p}: {x:.3f} vs {y:.3f}")
    knees = " ".join(f"{r['knee']:.0f}°" if r["knee"] is not None and np.isfinite(r["knee"]) else "?"
                     for r in py["reps"])
    status = "OK  " if not problems else "DIFF"
    print(f"{status} {csv.stem:32s} {len(py['reps'])} reps  {knees}")
    for p in problems:
        print("       ", p)
    return not problems


def main():
    names = sys.argv[1:]
    csvs = sorted(Path("data/landmarks").glob("*.csv"))
    if names:
        csvs = [c for c in csvs if c.stem in names]
    results = [compare(c) for c in csvs]
    print(f"{sum(results)}/{len(results)} clips match")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
