"""Fake-data checks for step 5: known tempos in, known durations out.

    python -m unittest tests.test_reps -v
"""

import unittest

import numpy as np

from src.reps import find_reps
from src.smoothing import FPS, smooth_and_speed


def fake_set(segments, noise=0.002, seed=0):
    """Piecewise-linear hip height from (duration_s, end_height) segments, from 0."""
    knots_t, knots_h = [0.0], [0.0]
    for dur, end_h in segments:
        knots_t.append(knots_t[-1] + dur)
        knots_h.append(end_h)
    t = np.arange(0, knots_t[-1], 1 / FPS)
    h = np.interp(t, knots_t, knots_h)
    h += np.random.default_rng(seed).normal(0, noise, len(t))
    smooth, speed = smooth_and_speed(h)
    return t, smooth, speed


def rep(down=2.0, pause=2.0, up=1.0, depth=-0.4, stand=1.5):
    return [(down, depth), (pause, depth), (up, 0.0), (stand, 0.0)]


class TestReps(unittest.TestCase):
    def assertDurations(self, got, want, delta=0.2):
        for g, w, name in zip(got, want, ("ecc", "pause", "con")):
            self.assertAlmostEqual(g, w, delta=delta, msg=f"{name}: got {g:.2f}, want {w}")

    def test_perfect_221(self):
        t, h, v = fake_set([(1.5, 0.0)] + rep())
        reps = find_reps(h, v)
        self.assertEqual(len(reps), 1)
        self.assertTrue(reps[0].complete)
        self.assertDurations(reps[0].durations(t), (2.0, 2.0, 1.0))

    def test_counts_several_reps(self):
        t, h, v = fake_set([(1.5, 0.0)] + rep() + rep(1.5, 0.5, 0.8) + rep(3.0, 1.0, 1.2))
        reps = find_reps(h, v)
        self.assertEqual(len(reps), 3)
        self.assertDurations(reps[1].durations(t), (1.5, 0.5, 0.8))
        self.assertDurations(reps[2].durations(t), (3.0, 1.0, 1.2))

    def test_slowdown_mid_descent_is_not_a_pause(self):
        # Descend to -0.2, hold still 0.5 s halfway down, then continue to -0.4.
        segs = [(1.5, 0.0), (1.0, -0.2), (0.5, -0.2), (1.0, -0.4),
                (2.0, -0.4), (1.0, 0.0), (1.5, 0.0)]
        t, h, v = fake_set(segs)
        reps = find_reps(h, v)
        self.assertEqual(len(reps), 1)
        self.assertDurations(reps[0].durations(t), (2.5, 2.0, 1.0))

    def test_bounce_gives_near_zero_pause(self):
        t, h, v = fake_set([(1.5, 0.0)] + rep(pause=0.0))
        reps = find_reps(h, v)
        self.assertEqual(len(reps), 1)
        self.assertLess(reps[0].durations(t)[1], 0.3)

    def test_small_movement_is_not_a_rep(self):
        t, h, v = fake_set([(1.5, 0.0), (0.5, -0.08), (0.5, 0.0), (1.5, 0.0)])
        self.assertEqual(find_reps(h, v), [])

    def test_rep_cut_off_by_end_of_clip(self):
        t, h, v = fake_set([(1.5, 0.0)] + rep() + [(2.0, -0.4), (1.0, -0.4)])
        reps = find_reps(h, v)
        self.assertEqual(len(reps), 2)
        self.assertTrue(reps[0].complete)
        self.assertFalse(reps[1].complete)


if __name__ == "__main__":
    unittest.main()
