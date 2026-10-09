"""Fake-data checks for step 4: a 2-2-1 rep with known speeds, plus noise.

    python -m unittest tests.test_smoothing -v
"""

import unittest

import numpy as np

from src.smoothing import FPS, fill_short_gaps, resample_uniform, smooth_and_speed


def fake_rep(depth=0.4, down_s=2.0, pause_s=2.0, up_s=1.0, stand_s=1.5, noise=0.003, seed=0):
    """Hip height: stand, descend linearly, pause, rise linearly, stand."""
    t = np.arange(0, stand_s * 2 + down_s + pause_s + up_s, 1 / FPS)
    knots_t = np.cumsum([0, stand_s, down_s, pause_s, up_s, stand_s])
    knots_h = [0, 0, -depth, -depth, 0, 0]
    h = np.interp(t, knots_t, knots_h)
    h += np.random.default_rng(seed).normal(0, noise, len(t))
    return t, h, knots_t


class TestSmoothing(unittest.TestCase):
    def test_recovers_phase_speeds(self):
        t, h, k = fake_rep()
        _, speed = smooth_and_speed(h)
        mid = lambda a, b: (t > a + 0.3) & (t < b - 0.3)  # skip blurred corners
        self.assertAlmostEqual(np.median(speed[mid(k[1], k[2])]), -0.4 / 2.0, delta=0.02)
        self.assertAlmostEqual(np.median(speed[mid(k[2], k[3])]), 0.0, delta=0.02)
        self.assertAlmostEqual(np.median(speed[mid(k[3], k[4])]), 0.4 / 1.0, delta=0.03)

    def test_no_timing_shift(self):
        # Zero-lag filter: the smoothed bottom-reach time should match the truth.
        t, h, k = fake_rep(noise=0)
        smooth, _ = smooth_and_speed(h)
        reached = t[np.argmax(smooth < -0.39)]
        self.assertAlmostEqual(reached, k[2] - 0.05, delta=0.1)

    def test_fills_short_gap_only(self):
        t = np.arange(0, 2, 1 / FPS)
        y = t.copy()
        y[10:13] = np.nan   # 0.13 s gap -> filled
        y[30:45] = np.nan   # 0.53 s gap -> left NaN
        out = fill_short_gaps(t, y)
        np.testing.assert_allclose(out[10:13], t[10:13])
        self.assertTrue(np.isnan(out[30:45]).all())

    def test_resample_uniform_spacing(self):
        t = np.array([0, 0.033, 0.075, 0.1, 0.133])  # uneven, like a dropped frame
        t_u, y_u = resample_uniform(t, 2 * t)
        np.testing.assert_allclose(np.diff(t_u), 1 / FPS)
        np.testing.assert_allclose(y_u, 2 * t_u)


if __name__ == "__main__":
    unittest.main()
