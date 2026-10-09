"""Step 1: read a video as (timestamp_s, frame) pairs.

Run as a script to print sanity-check stats and save the first frame:
    python -m src.video_io data/videos/diag_01.mp4
"""

import sys

import cv2
import numpy as np


def read_frames(path):
    """Yield (timestamp_s, frame) for each frame in the video.

    timestamp_s comes from the container (CAP_PROP_POS_MSEC), not
    frame_index / fps, because phones don't record at a perfectly
    constant rate. frame is a BGR uint8 array of shape (h, w, 3).
    """
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise FileNotFoundError(f"Could not open video: {path}")
    # Apply the phone's rotation tag so portrait clips come out upright.
    cap.set(cv2.CAP_PROP_ORIENTATION_AUTO, 1)
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            t_ms = cap.get(cv2.CAP_PROP_POS_MSEC)
            yield t_ms / 1000.0, frame
    finally:
        # Runs even if the caller breaks out of the loop early.
        cap.release()


def video_info(path):
    """What the file claims about itself (may differ from what we read)."""
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise FileNotFoundError(f"Could not open video: {path}")
    info = {
        "fps": cap.get(cv2.CAP_PROP_FPS),
        "frame_count": int(cap.get(cv2.CAP_PROP_FRAME_COUNT)),
        "width": int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
        "height": int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        "rotation_tag": cap.get(cv2.CAP_PROP_ORIENTATION_META),
    }
    cap.release()
    return info


def main(path):
    info = video_info(path)
    print(f"Reported: {info['fps']:.3f} fps, {info['frame_count']} frames, "
          f"{info['width']}x{info['height']} stored, "
          f"rotation tag {info['rotation_tag']:.0f}°")

    timestamps = []
    first_frame = None
    for t, frame in read_frames(path):
        if first_frame is None:
            first_frame = frame
        timestamps.append(t)

    if first_frame is None:
        print("No frames could be read.")
        return

    ts = np.array(timestamps)
    gaps = np.diff(ts)
    print(f"Read:     {len(ts)} frames")
    print(f"Time:     first {ts[0]:.3f} s, last {ts[-1]:.3f} s")
    if len(gaps):
        print(f"Gaps:     min {gaps.min():.4f} s, max {gaps.max():.4f} s, "
              f"median {np.median(gaps):.4f} s")
        bad = np.flatnonzero(gaps <= 0)
        if len(bad):
            print(f"WARNING:  {len(bad)} non-increasing timestamps "
                  f"(first at frame {bad[0] + 1}); MediaPipe will reject these")
    h, w = first_frame.shape[:2]
    orientation = "portrait" if h > w else "landscape"
    print(f"Frame:    shape {first_frame.shape} -> {orientation}")

    cv2.imwrite("first.jpg", first_frame)
    print("Saved first.jpg: open it and check you're upright.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: python -m src.video_io <video_path>")
        sys.exit(1)
    main(sys.argv[1])
