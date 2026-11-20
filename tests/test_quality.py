"""Checks for the clip check's landmark-based numbers.

    python -m unittest tests.test_quality -v
"""

import unittest

import numpy as np

from src.pose import LANDMARK_NAMES
from src.quality import motion_in, leg_stats


def fake_landmarks(n=100, lost=()):
    """n frames at 30 fps, lifter found and legs visible except in `lost` frames."""
    lm = {"t_s": np.arange(n) / 30, "n_poses": np.ones(n)}
    for name in LANDMARK_NAMES:
        lm[f"{name}_x"] = np.full(n, 0.5)
        lm[f"{name}_y"] = np.full(n, 0.5)
        lm[f"{name}_vis"] = np.full(n, 0.9)
    lm["left_hip_y"][:], lm["right_hip_y"][:] = 0.5, 0.5
    lm["left_ankle_y"][:], lm["right_ankle_y"][:] = 0.7, 0.7
    for i in lost:
        lm["n_poses"][i] = 0
        for name in LANDMARK_NAMES:
            lm[f"{name}_x"][i] = lm[f"{name}_y"][i] = lm[f"{name}_vis"][i] = np.nan
    return lm


class TestLegStats(unittest.TestCase):
    def test_whole_clip(self):
        st = leg_stats(fake_landmarks(lost=range(20)))
        self.assertAlmostEqual(st["detected"], 0.8)

    def test_window_ignores_walkout(self):
        # Lost for the first 20 frames (walkout), set runs from 1 s on: judged fine.
        st = leg_stats(fake_landmarks(lost=range(20)), window=(1.0, 3.0))
        self.assertEqual(st["detected"], 1.0)
        self.assertEqual(st["legs"], 1.0)

    def test_leg_fraction(self):
        st = leg_stats(fake_landmarks())
        self.assertAlmostEqual(st["leg_frac"], 0.2)


class TestMotionWindow(unittest.TestCase):
    # [t, shift, zoom, ok]: a zoom jump at 2 s, the phone picked up at 9 s.
    SERIES = [[t, 0.002, 0.001, 1] for t in np.arange(0.5, 10, 0.5)]
    SERIES[3] = [2.0, 0.004, 0.30, 1]
    SERIES[17] = [9.0, 0.40, 0.20, 1]

    def test_jump_inside_set_found(self):
        mv = motion_in({"series": self.SERIES}, window=(1, 8))
        self.assertAlmostEqual(mv["zoom"], 0.30)
        self.assertEqual(mv["t_worst"], 2.0)

    def test_after_the_set_ignored(self):
        mv = motion_in({"series": self.SERIES}, window=(3, 8))
        self.assertLess(mv["shift"], 0.01)
        self.assertLess(mv["zoom"], 0.01)

    def test_unmatched_samples_lower_tracked(self):
        series = [[t, float("nan"), float("nan"), 0] for t in (1.0, 1.5)] + self.SERIES[4:8]
        self.assertAlmostEqual(motion_in({"series": series}, (0, 5))["tracked"], 4 / 6)


if __name__ == "__main__":
    unittest.main()
