"""Analyze one squat video: tempo vs target and knee-angle depth per rep.

    python main.py data/videos/diag_01.mp4
    python main.py my_set.mp4 --target 3-1-1 --depth 95
    python main.py my_set.mp4 --force          # re-run pose detection

Writes data/out/<video name>/report.txt, report.png and bottoms.jpg.
Pose detection (the slow part, ~1 min per 25 s of video) runs once per
video; later runs reuse data/landmarks/<video name>.csv.
"""

import argparse
import sys
from pathlib import Path

from src.angles import DEPTH_GOAL
from src.pose import DEFAULT_MODEL, default_csv_path, run_pose
from src.reps import TARGET, TOLERANCE
from src.report import make_report


def parse_target(text):
    parts = text.split("-")
    try:
        target = tuple(float(p) for p in parts)
    except ValueError:
        target = ()
    if len(target) != 3 or any(x < 0 for x in target):
        raise argparse.ArgumentTypeError(
            f"'{text}' isn't a tempo: use eccentric-pause-concentric seconds, like 2-2-1")
    return target


def main():
    parser = argparse.ArgumentParser(description="Squat tempo + depth report from a phone video.")
    parser.add_argument("video", help="path to the video")
    parser.add_argument("--target", type=parse_target, default=TARGET,
                        help="tempo eccentric-pause-concentric in seconds (default 2-2-1)")
    parser.add_argument("--tolerance", type=float, default=TOLERANCE,
                        help=f"seconds either side of the target that count as ok (default {TOLERANCE:g})")
    parser.add_argument("--depth", type=float, default=DEPTH_GOAL,
                        help=f"knee angle a rep must reach, degrees (default {DEPTH_GOAL:g})")
    parser.add_argument("--focal", type=float, help="phone focal length in px (default: estimated)")
    parser.add_argument("--num-poses", type=int, default=1,
                        help="people to look for; try 3 if it tracks someone in the background")
    parser.add_argument("--force", action="store_true", help="re-run pose detection")
    args = parser.parse_args()

    video = Path(args.video)
    if not video.exists():
        sys.exit(f"Can't find the video: {video}")
    if not DEFAULT_MODEL.exists():
        sys.exit(f"Pose model missing: {DEFAULT_MODEL}. Download pose_landmarker_heavy.task "
                 "from the MediaPipe pose landmarker page into models/.")

    csv_path = default_csv_path(video)
    if args.force or not csv_path.exists():
        print("Finding your pose in every frame (about a minute per 25 s of video)...")
        run_pose(video, csv_path, num_poses=args.num_poses)
    else:
        print(f"Reusing pose data from {csv_path} (--force to redo)")

    out_dir = Path("data/out") / video.stem
    results = make_report(video, csv_path, out_dir, args.target, args.tolerance, args.depth, args.focal)
    if results is None:
        sys.exit("Found no reps. Is your whole body in frame, and do you stand still "
                 "for a moment before the first rep?")

    print()
    print(results["text"])
    print()
    print(f"Saved {out_dir}/report.txt, report.png, bottoms.jpg")


if __name__ == "__main__":
    main()
