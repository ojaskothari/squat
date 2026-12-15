// Squat analysis, ported from the Python pipeline (src/smoothing.py,
// src/reps.py, src/angles.py, src/report.py). Same constants, same steps,
// so phone results match `python main.py`. No DOM here: tests run it in Node.
//
// Input: landmarks as columns, like the Python CSV:
//   lm.t_s, lm.img_w, lm.img_h            per-frame arrays
//   lm[`${side}_${joint}_x|y|vis|wz`]     side = left|right, joint = hip|knee|ankle
// x, y are normalised (0-1), as MediaPipe gives them.

// ---- constants (keep in step with the Python files) ----
const STAND_S = 1.5;
const MAX_GAP_S = 0.2;
const FPS = 30.0;
const WINDOW_S = 0.27;
const POLYORDER = 2;
const STRAIGHT_DEG = 165;
const REF_WINDOW_S = 3.0;
const REF_SMOOTH_S = 1.0;

const DOWN_AT = -0.15;
const UP_AT = -0.05;
const STILL_V = 0.08;
const NEAR = 0.03;
const FEET_MOVED = 0.25;
const EDGE_S = 0.5;

const VIS_MIN = 0.5;
const STAND_NEAR = 0.03;
const DEEP_BELOW = -0.2;
const DRIFT_THIGH = 0.05;
const DRIFT_SHIN = 0.02;
const DRIFT_FULL_DEG = 60.0;
const AGREE_DEG = 10.0;
const VIEW_GRID = Array.from({ length: 81 }, (_, i) => 0.2 + (0.8 * i) / 80);

const SIDES = ["left", "right"];
export const JOINTS = ["hip", "knee", "ankle"];

// ---- numpy-ish helpers ----
const isNum = (x) => Number.isFinite(x);
const finite = (a) => a.filter(isNum);

function median(a) {
  const s = finite(a).sort((x, y) => x - y);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function percentile(a, q) {
  const s = finite(a).sort((x, y) => x - y);
  if (!s.length) return NaN;
  const pos = (q / 100) * (s.length - 1);
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

const mean = (a) => { const f = finite(a); return f.length ? f.reduce((x, y) => x + y, 0) / f.length : NaN; };

// First index i with a[i] >= v (left) or a[i] > v (right). a sorted.
function searchsorted(a, v, right = false) {
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (right ? a[mid] <= v : a[mid] < v) lo = mid + 1; else hi = mid;
  }
  return lo;
}

// np.interp: xp increasing, clamps outside, NaN in fp spreads to neighbours.
function interp(x, xp, fp) {
  const out = new Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (v <= xp[0]) { out[i] = fp[0]; continue; }
    if (v >= xp[xp.length - 1]) { out[i] = fp[fp.length - 1]; continue; }
    const j = searchsorted(xp, v, true) - 1;
    const f = (v - xp[j]) / (xp[j + 1] - xp[j]);
    out[i] = f === 0 ? fp[j] : fp[j] + f * (fp[j + 1] - fp[j]);
  }
  return out;
}

function angleBetween(ax, ay, bx, by) {
  const c = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by));
  return (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
}

// ---- step 4: hip height, smoothing, speed ----
const px = (lm, joint, axis) =>
  lm[`${joint}_${axis}`].map((v, i) => v * (axis === "x" ? lm.img_w[i] : lm.img_h[i]));

export function legHeightPx(lm) {
  const n = lm.t_s.length;
  const d = SIDES.map((s) => {
    const ay = px(lm, `${s}_ankle`, "y"), hy = px(lm, `${s}_hip`, "y");
    return ay.map((v, i) => v - hy[i]);
  });
  const w = SIDES.map((s) => lm[`${s}_ankle_vis`].map((v) => Math.min(1, Math.max(0.05, isNum(v) ? v : 0))));
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let num = 0, den = 0;
    for (let k = 0; k < 2; k++) {
      if (!isNum(d[k][i])) continue;
      num += d[k][i] * w[k][i];
      den += w[k][i];
    }
    out[i] = den === 0 ? NaN : num / den;
    if (out[i] <= 0) out[i] = NaN;
  }
  return out;
}

export function kneeAngle2d(lm, side) {
  const p = {};
  for (const j of JOINTS) p[j] = [px(lm, `${side}_${j}`, "x"), px(lm, `${side}_${j}`, "y")];
  return lm.t_s.map((_, i) => angleBetween(
    p.hip[0][i] - p.knee[0][i], p.hip[1][i] - p.knee[1][i],
    p.ankle[0][i] - p.knee[0][i], p.ankle[1][i] - p.knee[1][i]));
}

function rolling(t, y, half, fn) {
  return t.map((ti) => {
    const a = searchsorted(t, ti - half), b = searchsorted(t, ti + half, true);
    const win = finite(y.slice(a, b));
    return win.length ? fn(win) : NaN;
  });
}

function standingReference(t, d, straight) {
  let ref = rolling(t, d.map((v, i) => (straight[i] ? v : NaN)), REF_WINDOW_S, median);
  const okT = [], okR = [];
  ref.forEach((v, i) => { if (isNum(v)) { okT.push(t[i]); okR.push(v); } });
  if (okT.length < 2) return t.map(() => percentile(d, 95));
  ref = interp(t, okT, okR);
  return rolling(t, ref, REF_SMOOTH_S / 2, mean);
}

export function hipHeight(lm) {
  const t = lm.t_s;
  const d = legHeightPx(lm);
  const kl = kneeAngle2d(lm, "left"), kr = kneeAngle2d(lm, "right");
  // np.fmin: NaN only if both NaN; comparison with NaN is false.
  const straight = kl.map((a, i) => {
    const m = isNum(a) && isNum(kr[i]) ? Math.min(a, kr[i]) : isNum(a) ? a : kr[i];
    return m > STRAIGHT_DEG;
  });
  const ref = standingReference(t, d, straight);
  return { t, height: d.map((v, i) => v / ref[i] - 1), ref };
}

export function fillShortGaps(t, y, maxGap = MAX_GAP_S) {
  y = y.slice();
  const bad = y.map((v) => !isNum(v));
  const goodT = [], goodY = [];
  y.forEach((v, i) => { if (!bad[i]) { goodT.push(t[i]); goodY.push(v); } });
  if (!goodT.length || goodT.length === y.length) return y;
  const filled = interp(t, goodT, goodY);
  let i = 0;
  while (i < y.length) {
    if (!bad[i]) { i++; continue; }
    let j = i;
    while (j < y.length && bad[j]) j++;
    const tBefore = i > 0 ? t[i - 1] : t[i];
    const tAfter = j < y.length ? t[j] : t[j - 1];
    if (i > 0 && j < y.length && tAfter - tBefore <= maxGap) {
      for (let k = i; k < j; k++) y[k] = filled[k];
    }
    i = j;
  }
  return y;
}

export function resampleUniform(t, y, fps = FPS) {
  // Same grid as np.arange(t0, t_end + 1e-9, 1/fps): numpy steps by
  // (t0 + step) - t0, not step, and the two differ in the last bit. That
  // matters: a grid point a hair off a missing frame flips "near missing".
  const step = 1 / fps, t0 = t[0], delta = (t0 + step) - t0;
  const n = Math.max(0, Math.ceil((t[t.length - 1] + 1e-9 - t0) / step));
  const tu = Array.from({ length: n }, (_, k) => t0 + k * delta);
  const gT = [], gY = [];
  y.forEach((v, i) => { if (isNum(v)) { gT.push(t[i]); gY.push(v); } });
  if (!gT.length) return { t: tu, y: tu.map(() => NaN) };
  const yu = interp(tu, gT, gY);
  const nearNan = interp(tu, t, y.map((v) => (isNum(v) ? 0 : 1)));
  return { t: tu, y: yu.map((v, i) => (nearNan[i] > 0 ? NaN : v)) };
}

// Least-squares polynomial through (xs, ys); returns coefficients c0..cP.
function polyfit(xs, ys, order) {
  const m = order + 1;
  const A = Array.from({ length: m }, () => new Array(m + 1).fill(0));
  for (let k = 0; k < xs.length; k++) {
    const pw = [1];
    for (let p = 1; p < 2 * m; p++) pw.push(pw[p - 1] * xs[k]);
    for (let r = 0; r < m; r++) {
      for (let c = 0; c < m; c++) A[r][c] += pw[r + c];
      A[r][m] += pw[r] * ys[k];
    }
  }
  for (let c = 0; c < m; c++) { // Gauss-Jordan
    let piv = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= m; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row, r) => row[m] / A[r][r]);
}

// Savitzky-Golay value and first derivative, scipy's mode="interp" at the edges.
function savgol(seg, window, order, delta) {
  const n = seg.length, half = window >> 1;
  const val = new Array(n), der = new Array(n);
  const xs = Array.from({ length: window }, (_, k) => k - half);
  const evalAt = (c, x) => {
    let v = 0, d = 0;
    for (let p = c.length - 1; p >= 0; p--) v = v * x + c[p];
    for (let p = c.length - 1; p >= 1; p--) d = d * x + p * c[p];
    return [v, d / delta];
  };
  for (let i = half; i < n - half; i++) {
    const c = polyfit(xs, seg.slice(i - half, i + half + 1), order);
    [val[i], der[i]] = evalAt(c, 0);
  }
  const head = polyfit(xs, seg.slice(0, window), order);
  for (let i = 0; i < half; i++) [val[i], der[i]] = evalAt(head, i - half);
  const tail = polyfit(xs, seg.slice(n - window), order);
  for (let i = n - half; i < n; i++) [val[i], der[i]] = evalAt(tail, i - (n - window) - half);
  return { val, der };
}

export function smoothAndSpeed(y, fps = FPS) {
  const window = Math.round(WINDOW_S * fps) | 1;
  const smooth = y.map(() => NaN), speed = y.map(() => NaN);
  let i = 0;
  while (i < y.length) {
    if (!isNum(y[i])) { i++; continue; }
    let j = i;
    while (j < y.length && isNum(y[j])) j++;
    if (j - i >= window) {
      const { val, der } = savgol(y.slice(i, j), window, POLYORDER, 1 / fps);
      for (let k = i; k < j; k++) { smooth[k] = val[k - i]; speed[k] = der[k - i]; }
    }
    i = j;
  }
  return { smooth, speed };
}

export function processSignal(lm) {
  const { t, height, ref } = hipHeight(lm);
  const filled = fillShortGaps(t, height);
  const u = resampleUniform(t, filled);
  const { smooth, speed } = smoothAndSpeed(u.y);
  return { t: u.t, h: u.y, smooth, speed, refPx: ref };
}

// ---- step 5: reps ----
function findRepWindows(h) {
  const windows = [];
  let inRep = false, iDown = null;
  h.forEach((x, i) => {
    if (!isNum(x)) {
      if (inRep) { windows.push([iDown, null]); inRep = false; }
      return;
    }
    if (!inRep && x < DOWN_AT) { inRep = true; iDown = i; }
    else if (inRep && x > UP_AT) { windows.push([iDown, i]); inRep = false; }
  });
  if (inRep) windows.push([iDown, null]);
  return windows;
}

function walk(i, step, lo, hi, keepGoing) {
  while (lo <= i + step && i + step <= hi && keepGoing(i + step)) i += step;
  return i;
}

function splitRep(h, speed, iDown, iUp, lo, hi) {
  let complete = iUp !== null;
  if (!complete) iUp = hi;
  const start = walk(iDown, -1, lo, hi, (j) => speed[j] < -STILL_V || h[j] < -NEAR);
  const end = walk(iUp, 1, lo, hi, (j) => speed[j] > STILL_V || h[j] < -NEAR);
  let bottom = start, depth = Infinity;
  for (let j = start; j <= end; j++) if (isNum(h[j]) && h[j] < depth) { depth = h[j]; bottom = j; }
  const isPause = (j) => Math.abs(speed[j]) <= STILL_V && h[j] <= depth + NEAR;
  const pauseStart = walk(bottom, -1, start, end, isPause);
  const pauseEnd = walk(bottom, 1, start, end, isPause);
  if (start === lo || (!isNum(h[lo]) && start === lo + 1)) complete = false;
  if (end === hi && isNum(h[hi]) && speed[hi] > STILL_V) complete = false;
  return { start, pauseStart, pauseEnd, end, bottom, depth, complete };
}

export function findReps(h, speed) {
  const windows = findRepWindows(h);
  const reps = [];
  windows.forEach(([iDown, iUp], n) => {
    const lo = reps.length ? reps[reps.length - 1].end : 0;
    const hi = n + 1 < windows.length ? windows[n + 1][0] : h.length - 1;
    reps.push(splitRep(h, speed, iDown, iUp, lo, hi));
  });
  return reps;
}

// Walking in / out at either end of the set (src/reps.py trim_set): reps
// before the first and after the last real-looking one are dropped. Real =
// not cut off by the recording starting / stopping, and feet planted (the
// steadier ankle moved at most FEET_MOVED leg lengths). If half or more of the
// timed reps fail the feet check, the camera is probably moving with the
// lifter, so the check is skipped.
export function feetSpread(lm, sig, rep) {
  const t0 = sig.t[rep.start], t1 = sig.t[rep.end];
  const idx = [];
  lm.t_s.forEach((v, i) => { if (v >= t0 && v <= t1) idx.push(i); });
  const leg = idx.length ? median(idx.map((i) => sig.refPx[i])) : NaN;
  const spreads = [];
  for (const s of SIDES) {
    const xs = [], ys = [];
    for (const i of idx) {
      const x = lm[`${s}_ankle_x`][i] * lm.img_w[i], y = lm[`${s}_ankle_y`][i] * lm.img_h[i];
      if (isNum(x) && isNum(y)) { xs.push(x); ys.push(y); }
    }
    if (xs.length < 3) continue;
    const dx = percentile(xs, 90) - percentile(xs, 10), dy = percentile(ys, 90) - percentile(ys, 10);
    spreads.push(Math.hypot(dx, dy) / leg);
  }
  return spreads.length ? Math.min(...spreads) : NaN;
}

export function trimSet(reps, lm, sig) {
  let moved = reps.map((r) => feetSpread(lm, sig, r) > FEET_MOVED);
  const timed = moved.filter((m, k) => reps[k].complete);
  if (timed.length && 2 * timed.filter(Boolean).length >= timed.length) moved = reps.map(() => false);
  const t = sig.t, last = t.length - 1;
  const atEdge = reps.map((r) => r.start === 0 || r.end === last ||
    (!r.complete && (t[r.start] - t[0] < EDGE_S || t[last] - t[r.end] < EDGE_S)));
  const real = reps.map((r, k) => k).filter((k) => !moved[k] && !atEdge[k]);
  if (!real.length) return reps;
  return reps.slice(real[0], real[real.length - 1] + 1);
}

export function detectReps(lm, sig) {
  return trimSet(findReps(sig.smooth, sig.speed), lm, sig);
}

// ---- step 3: knee angle from any view ----
function legPoints(lm, side) {
  const n = lm.t_s.length;
  const get = (j) => {
    const x = px(lm, `${side}_${j}`, "x"), y = px(lm, `${side}_${j}`, "y");
    return Array.from({ length: n }, (_, i) => [x[i] - lm.img_w[i] / 2, y[i] - lm.img_h[i] / 2]);
  };
  const vis = lm[`${side}_knee_vis`].map((v, i) => Math.min(v, lm[`${side}_ankle_vis`][i]));
  return { hip: get("hip"), knee: get("knee"), ankle: get("ankle"), vis };
}

function pickSide(lm, height) {
  let deep = height.map((h) => h < DEEP_BELOW);
  if (!deep.some(Boolean)) deep = deep.map(() => true);
  let best = null, bestScore = -Infinity;
  for (const s of SIDES) {
    const v = legPoints(lm, s).vis.filter((_, i) => deep[i]);
    const score = median(v);
    if (score > bestScore || best === null) { best = s; bestScore = score; }
  }
  return best;
}

function cameraBehind(lm, side, height, vis) {
  let deep = height.map((h, i) => h < DEEP_BELOW && vis[i] > VIS_MIN);
  if (!deep.some(Boolean)) deep = vis.map((v) => v > VIS_MIN);
  const hz = lm[`${side}_hip_wz`], kz = lm[`${side}_knee_wz`];
  let n = 0, nearer = 0;
  deep.forEach((d, i) => { if (d) { n++; if (hz[i] < kz[i]) nearer++; } });
  const frac = n ? nearer / n : 0.5;
  return frac >= 0.5 ? { behind: true, agreement: frac } : { behind: false, agreement: 1 - frac };
}

const drift = (bend, k) => 1 - k * Math.min(1, Math.max(0, bend / DRIFT_FULL_DEG));

function planarAngle(th, sh, view) {
  return angleBetween(th[0] / view, th[1], sh[0] / view, sh[1]);
}

export function fitView(thigh, shin, ok, lenT, lenS) {
  const idx = ok.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  let best = [Infinity, 1.0];
  for (const view of VIEW_GRID) {
    const lt = [], ls = [];
    for (const i of idx) {
      const tx = thigh[i][0] / view, ty = thigh[i][1], sx = shin[i][0] / view, sy = shin[i][1];
      const bend = 180 - angleBetween(tx, ty, sx, sy);
      lt.push(Math.abs(Math.hypot(tx, ty) / (lenT * drift(bend, DRIFT_THIGH)) - 1));
      ls.push(Math.abs(Math.hypot(sx, sy) / (lenS * drift(bend, DRIFT_SHIN)) - 1));
    }
    const cost = median(lt) + median(ls);
    if (cost < best[0]) best = [cost, view];
  }
  return { view: best[1], cost: best[0] };
}

function verticalAngle(th, sh, lenT, lenS) {
  let angle = 120.0;
  for (let r = 0; r < 3; r++) {
    const bend = 180 - angle;
    const up = -th[1] / (lenT * drift(bend, DRIFT_THIGH));
    const down = sh[1] / (lenS * drift(bend, DRIFT_SHIN));
    const c = (v) => Math.min(1, Math.max(-1, v));
    angle = 180 - (Math.acos(c(up)) * 180) / Math.PI - (Math.acos(c(down)) * 180) / Math.PI;
  }
  return angle;
}

function onGrid(tRaw, angle, vis) {
  const masked = angle.map((a, i) => (vis[i] > VIS_MIN ? a : NaN));
  const filled = fillShortGaps(tRaw, masked);
  return smoothAndSpeed(resampleUniform(tRaw, filled).y).smooth;
}

export function kneeAngles(lm, sig) {
  const tRaw = lm.t_s;
  const height = interp(tRaw, sig.t, sig.smooth);
  const side = pickSide(lm, height);
  const { hip, knee, ankle, vis } = legPoints(lm, side);
  const ref = sig.refPx;
  const n = tRaw.length;
  const thigh = [], shin = [], ok = [];
  for (let i = 0; i < n; i++) {
    thigh.push([(hip[i][0] - knee[i][0]) / ref[i], (hip[i][1] - knee[i][1]) / ref[i]]);
    shin.push([(ankle[i][0] - knee[i][0]) / ref[i], (ankle[i][1] - knee[i][1]) / ref[i]]);
    ok.push(vis[i] > VIS_MIN && [...thigh[i], ...shin[i]].every(isNum));
  }
  let standing = ok.map((o, i) => o && height[i] > -STAND_NEAR);
  if (standing.filter(Boolean).length < 10) standing = ok.map((o, i) => o && tRaw[i] < tRaw[0] + STAND_S);
  const pick = (arr) => arr.filter((_, i) => standing[i]).map(([x, y]) => Math.hypot(x, y));
  const lenT = median(pick(thigh)), lenS = median(pick(shin));
  const { view, cost } = fitView(thigh, shin, ok, lenT, lenS);
  const { behind } = cameraBehind(lm, side, height, vis);

  const main = thigh.map((th, i) => planarAngle(th, shin[i], view));
  const vert = thigh.map((th, i) => verticalAngle(th, shin[i], lenT, lenS));
  return {
    side, view, viewDeg: (Math.acos(view) * 180) / Math.PI, viewCost: cost, behind,
    nStand: standing.filter(Boolean).length,
    knee: onGrid(tRaw, main, vis),
    kneeVert: onGrid(tRaw, vert, vis),
  };
}

// ---- step 6: per-rep numbers ----
function bottomIndex(rep, angle) {
  let best = -1, val = Infinity;
  for (let j = rep.start; j <= rep.end; j++) if (isNum(angle[j]) && angle[j] < val) { val = angle[j]; best = j; }
  return best;
}

export function analyze(lm) {
  if (lm.t_s.length < 30) return null;
  const sig = processSignal(lm);
  if (!sig.t.length) return null;
  const ka = kneeAngles(lm, sig);
  const reps = detectReps(lm, sig);
  const t = sig.t;
  const rows = reps.map((r, k) => {
    const row = { n: k + 1, rep: r, complete: r.complete, start: t[r.start], end: t[r.end] };
    if (r.complete) {
      row.durations = [t[r.pauseStart] - t[r.start], t[r.pauseEnd] - t[r.pauseStart], t[r.end] - t[r.pauseEnd]];
    }
    const i = bottomIndex(r, ka.knee);
    row.knee = i >= 0 ? ka.knee[i] : NaN;
    row.kneeAt = i >= 0 ? t[i] : null;
    row.kneeCheck = i >= 0 ? ka.kneeVert[i] : NaN;
    row.uncertain = isNum(row.knee) && isNum(row.kneeCheck) && Math.abs(row.knee - row.kneeCheck) > AGREE_DEG;
    return row;
  });
  const timed = rows.filter((r) => r.complete);
  const avg = timed.length ? [0, 1, 2].map((p) => mean(timed.map((r) => r.durations[p]))) : null;
  return { sig, ka, reps, rows, avg };
}

// Build the column object from a list of live frames.
// frame = { t, w, h, p: { left_hip: [x, y, vis, wz], ... } } (x, y normalised)
export function framesToColumns(frames) {
  const lm = { t_s: [], img_w: [], img_h: [] };
  for (const s of SIDES) for (const j of JOINTS) for (const c of ["x", "y", "vis", "wz"]) lm[`${s}_${j}_${c}`] = [];
  for (const f of frames) {
    lm.t_s.push(f.t); lm.img_w.push(f.w); lm.img_h.push(f.h);
    for (const s of SIDES) for (const j of JOINTS) {
      const v = f.p ? f.p[`${s}_${j}`] : null;
      ["x", "y", "vis", "wz"].forEach((c, k) => lm[`${s}_${j}_${c}`].push(v ? v[k] : NaN));
    }
  }
  return lm;
}

export { DOWN_AT, VIS_MIN };
