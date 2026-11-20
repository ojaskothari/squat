"""Checks for step 6's summary logic.

    python -m unittest tests.test_report -v
"""

import argparse
import unittest

import numpy as np

from main import parse_target
from src.report import depth_summary, focus_area, rep_rows
from src.reps import Rep

TARGET, TOL = (2.0, 2.0, 1.0), 0.3


def rows(*durations, knees=()):
    out = [{"complete": True, "durations": d} for d in durations]
    for r, k in zip(out, knees):
        r["deep"] = k
    return out


class TestFocus(unittest.TestCase):
    def test_biggest_percentage_wins_not_biggest_seconds(self):
        # ecc 0.5 s short (25%), con 0.4 s short (40%): con is the focus.
        f = focus_area(rows((1.5, 2.0, 0.6)), TARGET, TOL)
        self.assertEqual(f["phase"], "concentric")
        self.assertAlmostEqual(f["pct"], -40)

    def test_within_tolerance_is_ignored(self):
        # con 0.25 s short is 25% but within ±0.3 s; ecc 0.4 s short (20%) isn't.
        f = focus_area(rows((1.6, 2.0, 0.75)), TARGET, TOL)
        self.assertEqual(f["phase"], "eccentric")

    def test_on_target(self):
        self.assertIsNone(focus_area(rows((2.1, 1.9, 1.0)), TARGET, TOL))

    def test_averages_over_reps(self):
        f = focus_area(rows((2.0, 0.5, 1.0), (2.0, 0.7, 1.0)), TARGET, TOL)
        self.assertEqual(f["phase"], "pause")
        self.assertAlmostEqual(f["mean"], 0.6)

    def test_too_long(self):
        f = focus_area(rows((3.0, 2.0, 1.0)), TARGET, TOL)
        self.assertEqual(f["phase"], "eccentric")
        self.assertGreater(f["pct"], 0)


class TestDepthSummary(unittest.TestCase):
    def test_all_deep(self):
        self.assertEqual(depth_summary(rows(*[()] * 3, knees=[True] * 3), 90), "all 3 reps ≤ 90°")

    def test_unseen_rep_is_not_called_deep(self):
        text = depth_summary(rows(*[()] * 3, knees=[True, True, None]), 90)
        self.assertEqual(text, "2 of 3 reps ≤ 90° (1 couldn't be measured)")

    def test_uncertain_counted_separately(self):
        r = rows(*[()] * 3, knees=[True, None, None])
        r[1]["uncertain"] = True
        self.assertEqual(depth_summary(r, 90), "1 of 3 reps ≤ 90° (1 uncertain, 1 couldn't be measured)")


class TestUncertainDepth(unittest.TestCase):
    """Main knee angle vs the up/down cross-check at the rep's bottom."""

    def row(self, main, check):
        t = np.arange(5) / 30
        knee = np.array([170, 130, main, 130, 170.0])
        other = np.array([170, 130, check, 130, 170.0])
        rep = Rep(start=0, pause_start=2, pause_end=2, end=4, bottom=2, depth=-0.4, complete=True)
        return rep_rows([rep], t, knee, (2, 2, 1), 0.3, 90, other)[0]

    def test_agree(self):
        r = self.row(80, 83)
        self.assertEqual((r["deep"], r["uncertain"]), (True, False))

    def test_big_gap_same_verdict_keeps_verdict(self):
        r = self.row(70, 84)  # both deep enough: the pass/fail is still sound
        self.assertEqual((r["deep"], r["uncertain"]), (True, True))

    def test_split_verdict_is_withheld(self):
        r = self.row(94, 85)  # main says no, check says yes: don't guess
        self.assertEqual((r["deep"], r["uncertain"]), (None, True))

    def test_split_within_noise_keeps_main(self):
        r = self.row(91, 89)
        self.assertEqual((r["deep"], r["uncertain"]), (False, False))


class TestTarget(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(parse_target("3-1-1"), (3.0, 1.0, 1.0))
        self.assertEqual(parse_target("2.5-0-1"), (2.5, 0.0, 1.0))

    def test_bad(self):
        for bad in ("2-2", "a-b-c", "2-2-1-1", "-1-2-1"):
            with self.assertRaises(argparse.ArgumentTypeError):
                parse_target(bad)


if __name__ == "__main__":
    unittest.main()
