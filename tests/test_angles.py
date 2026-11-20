"""Fake-data checks for step 3: 3D legs with known knee angles, filmed by a
simulated phone camera from many directions, must come back with the
right angle.

    python -m unittest tests.test_angles -v
"""

import unittest

import numpy as np

from src.angles import _angle, fit_view, planar_angle, reconstruct_angle, vertical_angle

THIGH, SHIN = 0.45, 0.43  # meters
FOCAL = 1000.0            # px


def leg_3d(knee_deg, shin_lean_deg, knees_out_deg=0.0):
    """Knee->hip and knee->ankle vectors in world coords (x forward, y left, z up).

    The shin leans forward by shin_lean_deg; the thigh is placed so the
    knee angle is knee_deg. knees_out_deg swings the knee sideways about
    the hip-ankle line, like pushing the knees out.
    """
    lean = np.radians(shin_lean_deg)
    shin = SHIN * np.array([-np.sin(lean), 0, -np.cos(lean)])  # back + down
    thigh_tilt = np.radians(180 - knee_deg) - lean
    thigh = THIGH * np.array([-np.sin(thigh_tilt), 0, np.cos(thigh_tilt)])  # back + up
    if knees_out_deg:
        axis = (shin - thigh) / np.linalg.norm(shin - thigh)
        a = np.radians(knees_out_deg)
        rot = lambda v: (v * np.cos(a) + np.cross(axis, v) * np.sin(a)
                         + axis * np.dot(axis, v) * (1 - np.cos(a)))
        thigh, shin = rot(thigh), rot(shin)
    return thigh, shin


def camera(yaw_deg, pitch_deg):
    """Rotation world -> camera (x right, y down, z away from camera).

    yaw 0 = camera in front of the lifter, 180 = behind, 90 = side-on.
    pitch > 0 = camera looking down.
    """
    yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
    d = np.array([np.cos(yaw), np.sin(yaw), 0.0])  # lifter -> camera
    fwd = -d * np.cos(pitch) + np.array([0, 0, -np.sin(pitch)])
    right = np.cross(fwd, [0, 0, 1.0])
    right /= np.linalg.norm(right)
    return np.vstack([right, np.cross(fwd, right), fwd])


def film(knee_deg, shin_lean, yaw, pitch=0.0, dist=3.5, knees_out=0.0, len_scale=1.0):
    """Simulate the app on one squat-bottom frame; returns (measured, true) angle.

    Perspective camera; lengths calibrated the way the app does it (legs
    vertical while standing, measured in pixels); camera side decided the
    way the app does (is the hip nearer than the knee?).
    """
    thigh, shin = leg_3d(knee_deg, shin_lean, knees_out)
    R = camera(yaw, pitch)
    proj = lambda p: FOCAL * p[:2] / p[2]
    ankle = np.array([0.15, 0.7, dist])  # camera coords, off-centre like real footage
    knee = ankle - R @ shin
    hip = knee + R @ thigh
    up = R @ np.array([0, 0, 1.0])
    stand_knee, stand_hip = ankle + up * SHIN, ankle + up * (SHIN + THIGH)
    len_s = np.linalg.norm(proj(stand_knee) - proj(ankle)) * len_scale
    len_t = np.linalg.norm(proj(stand_hip) - proj(stand_knee)) * len_scale
    behind = hip[2] < knee[2]
    got, _ = reconstruct_angle(proj(hip)[None], proj(knee)[None], proj(ankle)[None],
                               len_t, len_s, FOCAL, behind)
    return got[0], _angle(thigh[None], shin[None])[0]


ALL_YAWS = range(0, 360, 15)


class TestReconstruction(unittest.TestCase):
    def check(self, delta, **kw):
        got, true = film(**kw)
        self.assertAlmostEqual(got, true, delta=delta, msg=f"{kw}: got {got:.1f}, true {true:.1f}")

    def test_level_camera_any_direction(self):
        """Level camera: within ~2 deg of the truth from every direction and distance."""
        for knee, lean in ((110, 30), (90, 35), (75, 40)):
            for yaw in ALL_YAWS:
                for dist in (2.5, 3.5, 5.0):
                    self.check(2.0, knee_deg=knee, shin_lean=lean, yaw=yaw, dist=dist)

    def test_slightly_tilted_camera(self):
        """Camera tilted 5 deg up or down: within ~5 deg."""
        for knee, lean in ((110, 30), (90, 35), (75, 40)):
            for yaw in ALL_YAWS:
                for pitch in (-5, 5):
                    self.check(5.0, knee_deg=knee, shin_lean=lean, yaw=yaw, pitch=pitch)

    def test_tilted_camera_errs_toward_shallow(self):
        """At 10 deg tilt errors reach ~+10 deg, but almost all in the safe
        direction: it reads the knee as straighter (shallower) than it is,
        so a rep it calls deep enough really is."""
        for knee, lean in ((90, 35), (75, 40)):
            for yaw in ALL_YAWS:
                for pitch in (-10, 10):
                    got, true = film(knee, lean, yaw, pitch=pitch)
                    self.assertGreater(got - true, -3, msg=f"knee {knee} yaw {yaw} pitch {pitch}")
                    self.assertLess(got - true, 10, msg=f"knee {knee} yaw {yaw} pitch {pitch}")

    def test_knees_out(self):
        """Pushing the knees out 20 deg doesn't break it."""
        for yaw in (0, 45, 135, 180, 225, 315):
            self.check(2.5, knee_deg=85, shin_lean=35, yaw=yaw, knees_out=20)

    def test_length_error_is_mild(self):
        """A 3% calibration error moves a deep angle by only a few degrees."""
        for scale in (0.97, 1.03):
            for yaw in (135, 180, 225):
                self.check(5.0, knee_deg=85, shin_lean=35, yaw=yaw, len_scale=scale)

    def test_2d_angle_is_wrong_off_side(self):
        """Why we bother: the plain 2D image angle is far off at 45 degrees."""
        thigh, shin = leg_3d(85, 35)
        R = camera(135, 0)
        t2, s2 = (R @ thigh)[None, :2], (R @ shin)[None, :2]
        self.assertGreater(abs(_angle(t2, s2)[0] - 85), 15)


SET_KNEES = (178, 165, 150, 130, 110, 95, 85, 75)  # one squat, top to bottom


def film_set(yaw, pitch=0.0, knees_out=0.0, dist=3.5):
    """Simulate a squat seen from one camera; returns knee->hip and knee->ankle
    image vectors in standing-leg-heights (as knee_angles makes them) + truth."""
    R = camera(yaw, pitch)
    proj = lambda p: FOCAL * p[:2] / p[2]
    ankle = np.array([0.15, 0.7, dist])
    thighs, shins, true = [], [], []
    for knee_deg in SET_KNEES:
        thigh, shin = leg_3d(knee_deg, 0.4 * (180 - knee_deg), knees_out if knee_deg < 170 else 0)
        knee = ankle - R @ shin
        hip = knee + R @ thigh
        thighs.append(proj(hip) - proj(knee))
        shins.append(proj(ankle) - proj(knee))
        true.append(_angle(thigh[None], shin[None])[0])
    up = R @ np.array([0, 0, 1.0])
    ref = np.linalg.norm(proj(ankle + up * (SHIN + THIGH)) - proj(ankle))
    thighs, shins = np.array(thighs) / ref, np.array(shins) / ref
    len_t, len_s = np.linalg.norm(thighs[0]), np.linalg.norm(shins[0])  # standing frame
    return thighs, shins, len_t, len_s, np.array(true)


VIEW_YAWS = (40, 60, 90, 120, 140, 220, 240, 270, 300, 320)  # 40+ deg off front/back


class TestViewCorrected(unittest.TestCase):
    """The method used: one view factor per clip, horizontal distances un-squashed."""

    def angles(self, **kw):
        th, sh, lt, ls, true = film_set(**kw)
        view, _ = fit_view(th, sh, np.ones(len(th), bool), lt, ls, k_thigh=0, k_shin=0)
        return planar_angle(th, sh, view), vertical_angle(th, sh, lt, ls, 0, 0), true, view

    def test_any_view_level_camera(self):
        """Every frame of the squat within 3 deg (measured: 0 side-on, up to
        2.6 at 40 deg off front/back, from perspective at 3.5 m)."""
        for yaw in VIEW_YAWS:
            got, _, true, _ = self.angles(yaw=yaw)
            np.testing.assert_allclose(got, true, atol=3.0, err_msg=f"yaw {yaw}")

    def test_view_factor_found(self):
        """The fitted factor is the sine of the angle between line of sight and
        facing, to within 0.1 (perspective shifts it a little off side-on)."""
        for yaw in VIEW_YAWS:
            *_, view = self.angles(yaw=yaw)
            self.assertAlmostEqual(view, abs(np.sin(np.radians(yaw))), delta=0.1, msg=f"yaw {yaw}")

    def test_standing_reads_straight(self):
        """The old per-frame rebuild read ~160 standing on real clips; this can't drift there."""
        for yaw in VIEW_YAWS:
            got, *_ = self.angles(yaw=yaw)
            self.assertGreater(got[0], 175, msg=f"yaw {yaw}")

    def test_cross_check_at_depth(self):
        """Up/down-only angle agrees at the bottom (it's noisy near straight, not at depth)."""
        for yaw in VIEW_YAWS:
            _, vert, true, _ = self.angles(yaw=yaw)
            np.testing.assert_allclose(vert[-4:], true[-4:], atol=2.5, err_msg=f"yaw {yaw}")

    def test_knees_out_cross_check_still_holds(self):
        """Knees pushed out leave the plane the main method assumes (measured:
        up to 11 deg off at diagonal views, ~1.5 side-on); the up/down check
        doesn't care. This is why reps where they disagree are flagged."""
        for yaw in (45, 135, 225, 315):
            _, vert, true, _ = self.angles(yaw=yaw, knees_out=20)
            np.testing.assert_allclose(vert[-4:], true[-4:], atol=3.0, err_msg=f"yaw {yaw}")


if __name__ == "__main__":
    unittest.main()
