// The report chart (canvas version of report.png, without targets):
// top = hip height with down / pause / up shaded per rep,
// bottom = knee angle with each rep's lowest angle marked.

const COLORS = { down: "#d62728", pause: "#2ca02c", up: "#9467bd", line: "#1f77b4" };
const INK = "#000", GRID = "#e5e5e5", MUTED = "#666";

function niceTicks(lo, hi, n) {
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

function drawLine(ctx, xs, ys, X, Y) {
  ctx.beginPath();
  let pen = false;
  for (let i = 0; i < xs.length; i++) {
    if (!Number.isFinite(ys[i])) { pen = false; continue; }
    if (pen) ctx.lineTo(X(xs[i]), Y(ys[i])); else ctx.moveTo(X(xs[i]), Y(ys[i]));
    pen = true;
  }
  ctx.stroke();
}

export function drawReport(canvas, result, cssWidth) {
  const W = cssWidth, H = Math.round(cssWidth * 1.05);
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr; canvas.height = H * dpr;
  canvas.style.width = W + "px"; canvas.style.height = H + "px";
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);

  const { sig, ka, reps } = result;
  const t = sig.t;
  const font = 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
  const L = 44, R = 10, top1 = 54, gap = 46;
  const h1 = Math.round((H - top1 - gap - 34) * 0.55), h2 = H - top1 - gap - 34 - h1;
  const labelX = (x) => Math.min(W - R - 24, Math.max(L + 24, x)); // keep labels inside
  const top2 = top1 + h1 + gap;
  const t0 = t[0], t1 = t[t.length - 1];
  const X = (v) => L + ((v - t0) / (t1 - t0 || 1)) * (W - L - R);

  const finiteVals = (a) => a.filter(Number.isFinite);
  const hv = finiteVals(sig.smooth);
  const hLo = Math.min(-0.2, ...hv) - 0.12, hHi = 0.08;
  const Y1 = (v) => top1 + ((hHi - v) / (hHi - hLo)) * h1;
  const kLo = 40, kHi = 190;
  const Y2 = (v) => top2 + ((kHi - v) / (kHi - kLo)) * h2;

  const panel = (top, h, title, yTicks, Y, fmt) => {
    ctx.font = `600 13px ${font}`; ctx.fillStyle = INK; ctx.textAlign = "left";
    ctx.fillText(title, L, top - 10);
    ctx.font = `11px ${font}`; ctx.fillStyle = MUTED; ctx.textAlign = "right";
    ctx.strokeStyle = GRID; ctx.lineWidth = 1;
    for (const v of yTicks) {
      const y = Math.round(Y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke();
      ctx.fillText(fmt(v), L - 6, y + 4);
    }
    ctx.strokeStyle = INK;
    ctx.strokeRect(L + 0.5, top + 0.5, W - L - R - 1, h - 1);
  };

  // Phase shading under both panels.
  const spans = (r) => [["down", r.start, r.pauseStart], ["pause", r.pauseStart, r.pauseEnd], ["up", r.pauseEnd, r.end]];
  for (const r of reps) {
    for (const [name, a, b] of spans(r)) {
      ctx.globalAlpha = r.complete ? 0.2 : 0.08;
      ctx.fillStyle = COLORS[name];
      ctx.fillRect(X(t[a]), top1, X(t[b]) - X(t[a]), h1);
      ctx.fillRect(X(t[a]), top2, X(t[b]) - X(t[a]), h2);
    }
  }
  ctx.globalAlpha = 1;

  panel(top1, h1, "Hip height (leg lengths, 0 = standing)", niceTicks(hLo, hHi, 4), Y1, (v) => v.toFixed(1));
  panel(top2, h2, `Knee angle, ${ka.side} leg (180° = straight)`, niceTicks(kLo, kHi, 4), Y2, (v) => v + "°");

  ctx.save();
  ctx.beginPath(); ctx.rect(L, top1, W - L - R, h1); ctx.clip();
  ctx.strokeStyle = COLORS.line; ctx.lineWidth = 2;
  drawLine(ctx, t, sig.smooth, X, Y1);
  ctx.restore();

  ctx.save();
  ctx.beginPath(); ctx.rect(L, top2, W - L - R, h2); ctx.clip();
  ctx.strokeStyle = COLORS.line; ctx.lineWidth = 2;
  drawLine(ctx, t, ka.knee, X, Y2);
  ctx.restore();

  // Rep labels.
  ctx.font = `11px ${font}`; ctx.textAlign = "center";
  result.rows.forEach((row) => {
    const r = row.rep;
    const x = X(t[r.bottom]), y = Y1(r.depth);
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.arc(x, y, 3, 0, 2 * Math.PI); ctx.fill();
    const label = row.complete ? row.durations.map((d) => d.toFixed(1)).join("/") + " s" : "cut off";
    ctx.fillText(`rep ${row.n}`, labelX(x), Math.min(y + 16, top1 + h1 - 18));
    ctx.fillText(label, labelX(x), Math.min(y + 30, top1 + h1 - 5));
    if (Number.isFinite(row.knee)) {
      const kx = X(row.kneeAt), ky = Y2(row.knee);
      ctx.beginPath(); ctx.arc(kx, ky, 3, 0, 2 * Math.PI); ctx.fill();
      ctx.fillText(`${Math.round(row.knee)}°`, labelX(kx), Math.min(ky + 16, top2 + h2 - 5));
    }
  });

  // Time axis.
  ctx.fillStyle = MUTED; ctx.textAlign = "center"; ctx.font = `11px ${font}`;
  for (const v of niceTicks(t0, t1, 6)) ctx.fillText(`${v}`, X(v), top2 + h2 + 15);
  ctx.fillText("time (s)", (L + W - R) / 2, top2 + h2 + 30);

  // Legend, on its own line above the first panel title.
  ctx.textAlign = "left"; ctx.font = `12px ${font}`;
  let lx = L;
  for (const name of ["down", "pause", "up"]) {
    ctx.globalAlpha = 0.35; ctx.fillStyle = COLORS[name]; ctx.fillRect(lx, 8, 14, 12);
    ctx.globalAlpha = 1; ctx.fillStyle = INK; ctx.fillText(name, lx + 19, 18);
    lx += 72;
  }
}
