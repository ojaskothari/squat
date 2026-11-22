"""Web app: upload a squat video in the browser, get the report.

    .venv/bin/python server.py           # http://localhost:8000 (this computer only)
    .venv/bin/python server.py --lan     # also reachable from your phone on the same Wi-Fi

A thin layer over the same pipeline main.py uses. Pose detection runs in a
background thread (one video at a time); the page polls /api/jobs/<id>
for progress, then shows data/out/<session>/results.json.
"""

import argparse
import json
import re
import shutil
import socket
import threading
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from src.angles import DEPTH_GOAL
from src.pose import DEFAULT_MODEL, default_csv_path, run_pose
from src.reps import TARGET, TOLERANCE
from src.quality import GUIDE
from src.report import make_report

VIDEO_DIR = Path("data/videos")
OUT_DIR = Path("data/out")
FRONTEND = Path("frontend")
VIDEO_TYPES = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".webm"}

app = FastAPI(title="Squat Coach")
worker = ThreadPoolExecutor(max_workers=1)  # MediaPipe + CPU: one video at a time
jobs = {}
jobs_lock = threading.Lock()


class Settings(BaseModel):
    target: list[float] = Field(default=list(TARGET), min_length=3, max_length=3)
    tolerance: float = Field(default=TOLERANCE, ge=0, le=5)
    depth: float = Field(default=DEPTH_GOAL, ge=30, le=180)


def _update(job_id, **fields):
    with jobs_lock:
        jobs[job_id].update(fields)


def _safe_name(filename):
    """'My Squat (2).MOV' -> '2026-10-12_1530_my-squat-2', unique and filesystem-safe."""
    stem = re.sub(r"[^a-z0-9]+", "-", Path(filename).stem.lower()).strip("-")[:40] or "squat"
    name = f"{datetime.now():%Y-%m-%d_%H%M}_{stem}"
    n, candidate = 2, name
    while any(VIDEO_DIR.glob(f"{candidate}.*")):
        candidate, n = f"{name}-{n}", n + 1
    return candidate


def _video_for(name):
    matches = [p for p in VIDEO_DIR.glob(f"{name}.*") if p.suffix.lower() in VIDEO_TYPES]
    if not matches:
        raise HTTPException(404, f"No video for session '{name}'")
    return matches[0]


def _check_name(name):
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", name):
        raise HTTPException(400, "Bad session name")


def _refusal_message(quality):
    failed = [c["label"].lower() for c in quality["checks"] if c["status"] == "fail"]
    if failed:
        return "This clip can't be measured reliably: " + ", ".join(failed) + "."
    return "Found no reps. Is your whole body in frame, and do you stand up straight between reps?"


def _analyze(job_id, video, settings):
    """Background job: pose (cached) -> report. Progress goes into jobs[job_id]."""
    try:
        csv_path = default_csv_path(video)
        if not csv_path.exists():
            _update(job_id, status="pose", message="Finding your pose in every frame…")
            run_pose(video, csv_path, progress=lambda f: _update(job_id, progress=round(f, 3)))
        _update(job_id, status="report", progress=1.0, message="Timing reps and measuring depth…")
        results = make_report(video, csv_path, OUT_DIR / video.stem, tuple(settings.target),
                              settings.tolerance, settings.depth)
        if results.get("refused"):
            _update(job_id, status="error", quality=results["quality"],
                    message=_refusal_message(results["quality"]))
            return
        _update(job_id, status="done", message="Done", session=video.stem)
    except Exception as e:  # report any failure to the page instead of hanging
        traceback.print_exc()
        _update(job_id, status="error", message=f"Something went wrong: {e}")


@app.post("/api/analyze")
async def analyze(video: UploadFile = File(...), target: str = Form("2-2-1"),
                  tolerance: float = Form(TOLERANCE), depth: float = Form(DEPTH_GOAL)):
    suffix = Path(video.filename or "").suffix.lower()
    if suffix not in VIDEO_TYPES:
        raise HTTPException(400, f"That doesn't look like a video ({suffix or 'no extension'}).")
    try:
        settings = Settings(target=[float(x) for x in target.split("-")],
                            tolerance=tolerance, depth=depth)
    except ValueError:
        raise HTTPException(400, f"'{target}' isn't a tempo: use something like 2-2-1")

    VIDEO_DIR.mkdir(parents=True, exist_ok=True)
    path = VIDEO_DIR / f"{_safe_name(video.filename)}{suffix}"
    with open(path, "wb") as f:
        shutil.copyfileobj(video.file, f, length=1024 * 1024)  # stream: phone videos are big

    job_id = uuid.uuid4().hex[:12]
    with jobs_lock:
        jobs[job_id] = {"status": "queued", "progress": 0.0, "session": None,
                        "message": "Waiting for the previous video to finish…"}
    worker.submit(_analyze, job_id, path, settings)
    return {"job_id": job_id}


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    with jobs_lock:
        if job_id not in jobs:
            raise HTTPException(404, "Unknown job")
        return dict(jobs[job_id])


def _feed_extras(r, points=120):
    """Small extras for the session feed: a downsampled hip-height trace and depth counts."""
    t, h = r["series"]["t"], r["series"]["height"]
    step = max(1, len(t) // points)
    reps = r["reps"]
    knees = [x["knee"] for x in reps if x.get("knee") is not None]
    return {
        "trace": {"t": t[::step], "h": h[::step],
                  "reps": [[x["start"], x["end"]] for x in reps]},
        "duration": round(t[-1] - t[0], 1) if t else None,
        "n_deep": sum(1 for x in reps if x.get("deep")),
        "best_knee": min(knees) if knees else None,
    }


@app.get("/api/sessions")
def sessions():
    out = []
    for f in OUT_DIR.glob("*/results.json"):
        try:
            r = json.loads(f.read_text())
        except (OSError, json.JSONDecodeError):
            continue
        out.append({"name": r["name"], "video": r["video"], "n_reps": r["n_reps"],
                    "all_deep": r["all_deep"], "focus_text": r["focus_text"],
                    "focus": r.get("focus"), "averages": r["averages"],
                    "settings": r["settings"], **_feed_extras(r),
                    "updated": datetime.fromtimestamp(f.stat().st_mtime).isoformat(timespec="minutes")})
    return sorted(out, key=lambda s: s["updated"], reverse=True)


@app.get("/api/sessions/{name}")
def session(name: str):
    _check_name(name)
    f = OUT_DIR / name / "results.json"
    if not f.exists():
        raise HTTPException(404, f"No results for '{name}'")
    r = json.loads(f.read_text())
    r["version"] = int(f.stat().st_mtime)  # lets the page bust the image cache
    return r


@app.post("/api/sessions/{name}/settings")
def resettings(name: str, settings: Settings):
    """Re-run the (fast) analysis with new targets; pose is reused from cache."""
    _check_name(name)
    video = _video_for(name)
    csv_path = default_csv_path(video)
    if not csv_path.exists():
        raise HTTPException(409, "Pose data missing for this session; upload it again.")
    results = make_report(video, csv_path, OUT_DIR / name, tuple(settings.target),
                          settings.tolerance, settings.depth)
    if results.get("refused"):
        raise HTTPException(422, _refusal_message(results["quality"]))
    return session(name)


@app.get("/api/defaults")
def defaults():
    return {"target": list(TARGET), "tolerance": TOLERANCE, "depth": DEPTH_GOAL,
            "model_ok": DEFAULT_MODEL.exists(),
            "guide": [{"title": t, "detail": d} for t, d in GUIDE]}


@app.get("/files/{name}/{filename}")
def files(name: str, filename: str):
    _check_name(name)
    if filename not in {"report.png", "bottoms.jpg", "report.txt", "pose.json"}:
        raise HTTPException(404)
    path = OUT_DIR / name / filename
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path)


@app.get("/api/sessions/{name}/video")
def session_video(name: str):
    """The original upload, for the 3D viewer (range requests, so the page can seek)."""
    _check_name(name)
    return FileResponse(_video_for(name))


@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")


app.mount("/static", StaticFiles(directory=FRONTEND), name="static")


def _lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no packet is sent; just picks the outgoing interface
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


if __name__ == "__main__":
    import uvicorn

    parser = argparse.ArgumentParser(description="Squat Coach web app")
    parser.add_argument("--lan", action="store_true",
                        help="also listen on your Wi-Fi so your phone can open it")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    host = "0.0.0.0" if args.lan else "127.0.0.1"
    print(f"\n  Squat Coach: http://localhost:{args.port}")
    if args.lan and (ip := _lan_ip()):
        print(f"  On your phone (same Wi-Fi): http://{ip}:{args.port}")
    print()
    uvicorn.run(app, host=host, port=args.port, log_level="warning")
