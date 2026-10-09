"""Step 2 checks: plot the cached landmarks and overlay joints on the deepest frame.

    python -m src.check_pose data/videos/diag_01.mp4
Writes data/out/<video>_pose_check.png and data/out/<video>_bottom.jpg.
"""

import argparse
from pathlib import Path

import cv2
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from src.pose import default_csv_path, load_landmarks, px
from src.video_io import read_frames

SIDES = ("left", "right")
JOINTS = ("hip", "knee", "ankle")
COLORS = {"left": "tab:blue", "right": "tab:orange"}


def plot_checks(lm, out_path):
    t = lm["t_s"]
    fig, axes = plt.subplots(3, 1, figsize=(11, 9), sharex=True)

    ax = axes[0]
    for side in SIDES:
        ax.plot(t, px(lm, f"{side}_hip", "y"), color=COLORS[side], label=f"{side} hip")
    ax.invert_yaxis()  # image y grows downward; flip so squatting down plots as down
    ax.set_ylabel("hip y (px)\n(down = deeper)")
    ax.set_title("1. Hip height: expect flat standing, then one dip per rep")
    ax.legend(loc="lower right")

    ax = axes[1]
    for side in SIDES:
        ax.plot(t, px(lm, f"{side}_hip", "x"), color=COLORS[side], label=f"{side} hip")
    ax.set_ylabel("hip x (px)")
    ax.set_title("2. Hip x: sudden jumps = tracking switched to another person")
    ax.legend(loc="lower right")

    ax = axes[2]
    for side in SIDES:
        for joint, style in zip(JOINTS, ("-", "--", ":")):
            ax.plot(t, lm[f"{side}_{joint}_vis"], style, color=COLORS[side],
                    label=f"{side} {joint}")
    ax.set_ylim(0, 1.05)
    ax.set_ylabel("visibility")
    ax.set_xlabel("time (s)")
    ax.set_title("3. Visibility: which leg is more reliable, and where joints get hidden")
    ax.legend(loc="lower right", ncol=3, fontsize=8)

    fig.tight_layout()
    fig.savefig(out_path, dpi=110)
    plt.close(fig)


def draw_bottom_frame(video_path, lm, out_path):
    """Draw hip/knee/ankle dots on the frame where the hips are lowest."""
    hip_y = (px(lm, "left_hip", "y") + px(lm, "right_hip", "y")) / 2
    i_bottom = int(np.nanargmax(hip_y))  # largest y = lowest in the image

    for i, (_, frame) in enumerate(read_frames(video_path)):
        if i == i_bottom:
            break
    for side in SIDES:
        color = (255, 128, 0) if side == "left" else (0, 140, 255)  # BGR
        pts = [(int(px(lm, f"{side}_{j}", "x")[i]), int(px(lm, f"{side}_{j}", "y")[i]))
               for j in JOINTS]
        cv2.line(frame, pts[0], pts[1], color, 2)
        cv2.line(frame, pts[1], pts[2], color, 2)
        for p in pts:
            cv2.circle(frame, p, 6, color, -1)
    cv2.putText(frame, f"frame {i}  t={lm['t_s'][i]:.2f}s  blue=left orange=right",
                (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
    cv2.imwrite(str(out_path), frame)
    return i_bottom


def main():
    parser = argparse.ArgumentParser(description="Sanity-check cached pose landmarks.")
    parser.add_argument("video")
    parser.add_argument("--csv", help="landmark CSV (default: data/landmarks/<video>.csv)")
    args = parser.parse_args()

    csv_path = Path(args.csv) if args.csv else default_csv_path(args.video)
    lm = load_landmarks(csv_path)
    out_dir = Path("data/out")
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = Path(args.video).stem

    plot_path = out_dir / f"{stem}_pose_check.png"
    plot_checks(lm, plot_path)
    bottom_path = out_dir / f"{stem}_bottom.jpg"
    i_bottom = draw_bottom_frame(args.video, lm, bottom_path)

    print(f"Frames: {len(lm['t_s'])}, no detection: {int(np.isnan(lm['left_hip_x']).sum())}, "
          f"multiple people detected: {int((lm['n_poses'] > 1).sum())}")
    for side in SIDES:
        means = ", ".join(f"{j} {np.nanmean(lm[f'{side}_{j}_vis']):.2f}" for j in JOINTS)
        print(f"Mean visibility {side:5s}: {means}")
    hip_x = (px(lm, "left_hip", "x") + px(lm, "right_hip", "x")) / 2
    print(f"Largest frame-to-frame hip x jump: {np.nanmax(np.abs(np.diff(hip_x))):.1f} px")
    print(f"Saved {plot_path}")
    print(f"Saved {bottom_path} (deepest frame: {i_bottom})")


if __name__ == "__main__":
    main()
