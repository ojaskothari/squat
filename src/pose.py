"""Step 2: run MediaPipe pose on every frame and cache landmarks to CSV.

This is the slow step, so it runs once; later steps only read the CSV.
    python -m src.pose data/videos/diag_01.mp4            # -> data/landmarks/diag_01.csv
    python -m src.pose data/videos/diag_01.mp4 --force    # re-run even if cached
    python -m src.pose data/videos/diag_01.mp4 --num-poses 3   # if it grabs the wrong person
"""

import argparse
import csv
import math
import time
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions
from mediapipe.tasks.python.vision import (
    PoseLandmark,
    PoseLandmarker,
    PoseLandmarkerOptions,
    RunningMode,
)

from src.video_io import read_frames, video_info

DEFAULT_MODEL = Path("models/pose_landmarker_heavy.task")

# "left_hip", "right_knee", ... in MediaPipe's index order (0..32).
LANDMARK_NAMES = [lm.name.lower() for lm in PoseLandmark]
L_HIP, R_HIP = PoseLandmark.LEFT_HIP.value, PoseLandmark.RIGHT_HIP.value

# Per landmark: normalized image coords (x, y as 0-1 fractions of width /
# height, z relative depth), visibility, presence, and world coords in meters.
FIELDS = ["x", "y", "z", "vis", "pres", "wx", "wy", "wz"]
COLUMNS = ["frame", "t_s", "img_w", "img_h", "n_poses"] + [
    f"{name}_{f}" for name in LANDMARK_NAMES for f in FIELDS
]


def default_csv_path(video_path):
    return Path("data/landmarks") / (Path(video_path).stem + ".csv")


def load_landmarks(csv_path):
    """CSV -> dict of column name -> 1D float array."""
    data = np.genfromtxt(csv_path, delimiter=",", names=True)
    return {name: data[name] for name in data.dtype.names}


def px(lm, joint, axis):
    """Landmark coordinate in pixels (x * width or y * height)."""
    scale = lm["img_w"] if axis == "x" else lm["img_h"]
    return lm[f"{joint}_{axis}"] * scale


def _hip_center_px(landmarks, w, h):
    lh, rh = landmarks[L_HIP], landmarks[R_HIP]
    return ((lh.x + rh.x) / 2 * w, (lh.y + rh.y) / 2 * h)


def _pick_person(poses, prev_hip, w, h):
    """Index of the pose to keep when several people are detected.

    First frame: the tallest person (usually the lifter, nearest the camera).
    After that: whoever's hips are closest to the previous frame's hips,
    so we don't jump to someone in the background.
    """
    if len(poses) == 1:
        return 0
    if prev_hip is None:
        heights = [max(lm.y for lm in p) - min(lm.y for lm in p) for p in poses]
        return heights.index(max(heights))
    dists = [math.dist(_hip_center_px(p, w, h), prev_hip) for p in poses]
    return dists.index(min(dists))


def run_pose(video_path, csv_path, model_path=DEFAULT_MODEL, num_poses=1, progress=None):
    """Run pose on every frame of video_path and write one CSV row per frame.

    Frames with no detection get NaN landmarks (not skipped), so frame
    count and timing stay intact for later steps.
    progress: optional function called with a 0-1 fraction as frames are done.
    Writes to a temporary file first, so a crash never leaves a half-finished
    CSV that later runs would mistake for a cached result.
    """
    model_path = Path(model_path)
    if not model_path.exists():
        raise FileNotFoundError(
            f"Model not found: {model_path}. Download pose_landmarker_heavy.task "
            "from the MediaPipe pose landmarker page into models/."
        )
    options = PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(model_path)),
        running_mode=RunningMode.VIDEO,
        num_poses=num_poses,
    )

    csv_path = Path(csv_path)
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = csv_path.with_suffix(".partial.csv")
    nan_row = {c: math.nan for c in COLUMNS}
    total = max(video_info(video_path)["frame_count"], 1)  # an estimate, for progress only

    start = time.time()
    n_frames = n_missing = 0
    last_ms = -1
    prev_hip = None
    with PoseLandmarker.create_from_options(options) as landmarker, \
            open(tmp_path, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS)
        writer.writeheader()

        for i, (t, frame) in enumerate(read_frames(video_path)):
            h, w = frame.shape[:2]
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

            # MediaPipe needs strictly increasing integer milliseconds.
            t_ms = max(int(round(t * 1000)), last_ms + 1)
            last_ms = t_ms
            result = landmarker.detect_for_video(image, t_ms)

            row = dict(nan_row, frame=i, t_s=t, img_w=w, img_h=h,
                       n_poses=len(result.pose_landmarks))
            if result.pose_landmarks:
                k = _pick_person(result.pose_landmarks, prev_hip, w, h)
                img_lms = result.pose_landmarks[k]
                world_lms = result.pose_world_landmarks[k]
                prev_hip = _hip_center_px(img_lms, w, h)
                for name, lm, wl in zip(LANDMARK_NAMES, img_lms, world_lms):
                    row[f"{name}_x"] = lm.x
                    row[f"{name}_y"] = lm.y
                    row[f"{name}_z"] = lm.z
                    row[f"{name}_vis"] = lm.visibility
                    row[f"{name}_pres"] = lm.presence
                    row[f"{name}_wx"] = wl.x
                    row[f"{name}_wy"] = wl.y
                    row[f"{name}_wz"] = wl.z
            else:
                n_missing += 1
            writer.writerow(row)

            n_frames += 1
            if progress and n_frames % 10 == 0:
                progress(min(n_frames / total, 1.0))
            if n_frames % 100 == 0:
                print(f"  {n_frames} frames ({n_frames / (time.time() - start):.1f} fps)")

    if n_frames == 0:
        tmp_path.unlink(missing_ok=True)
        raise ValueError(f"Couldn't read any frames from {video_path}")
    tmp_path.replace(csv_path)
    if progress:
        progress(1.0)
    elapsed = time.time() - start
    print(f"Pose done: {n_frames} frames in {elapsed:.1f} s, "
          f"{n_missing} with no person detected -> {csv_path}")
    return csv_path


def main():
    parser = argparse.ArgumentParser(description="Cache MediaPipe pose landmarks to CSV.")
    parser.add_argument("video")
    parser.add_argument("--out", help="CSV path (default: data/landmarks/<video>.csv)")
    parser.add_argument("--model", default=str(DEFAULT_MODEL))
    parser.add_argument("--num-poses", type=int, default=1)
    parser.add_argument("--force", action="store_true", help="re-run even if the CSV exists")
    args = parser.parse_args()

    csv_path = Path(args.out) if args.out else default_csv_path(args.video)
    if csv_path.exists() and not args.force:
        print(f"Using cached {csv_path} (pass --force to re-run)")
        return
    run_pose(args.video, csv_path, args.model, args.num_poses)


if __name__ == "__main__":
    main()
