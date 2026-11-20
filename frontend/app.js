// Squat Coach frontend: plain JS, no build step. The 3D viewer uses three.js,
// vendored in vendor/three (nothing loaded from a CDN).
// Routes (hash-based, so the server only needs to serve one page):
//   #/            upload a video
//   #/job/<id>    progress while the server analyzes it
//   #/s/<name>    results for one session
//   #/s/<name>/3d the set in 3D next to the video (viewer.js, loaded on demand)
//   #/history     all past sessions

const app = document.getElementById("app");
const PHASES = ["eccentric", "pause", "concentric"];
const PHASE_CSS = { eccentric: "ecc", pause: "pause", concentric: "con" };
const PHASE_SHORT = { eccentric: "Down", pause: "Pause", concentric: "Up" };

let defaults = { target: [2, 2, 1], tolerance: 0.3, depth: 90 };
let cleanup = () => {};  // stops polling / observers when leaving a view

// ---------- helpers ----------

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (x, d = 2) => (x == null ? "–" : Number(x).toFixed(d));
const tempoStr = (t) => t.map((x) => +x).join("-");
// Uploads are saved as "2026-10-12_1530_my-squat"; show just "my-squat".
const niceName = (video) => String(video).replace(/^\d{4}-\d{2}-\d{2}_\d{4}_/, "");

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { msg = (await res.json()).detail || msg; } catch {}
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return res.json();
}

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem("squat.settings"));
    if (s && s.target?.length === 3) return s;
  } catch {}
  return { ...defaults };
}
function saveSettings(s) {
  try { localStorage.setItem("squat.settings", JSON.stringify(s)); } catch {}
}

function when(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function settingsFields(s) {
  return `
    <div class="fields">
      <div class="wide">
        <span class="small muted">Target tempo (seconds)</span>
        <label>Down <input name="t0" type="number" inputmode="decimal" step="0.1" min="0" value="${s.target[0]}"></label>
        <label>Pause <input name="t1" type="number" inputmode="decimal" step="0.1" min="0" value="${s.target[1]}"></label>
        <label>Up <input name="t2" type="number" inputmode="decimal" step="0.1" min="0" value="${s.target[2]}"></label>
      </div>
      <label>Tolerance (± s) <input name="tol" type="number" inputmode="decimal" step="0.05" min="0" value="${s.tolerance}"></label>
      <label>Depth goal (≤ °) <input name="depth" type="number" inputmode="numeric" step="1" min="30" max="180" value="${s.depth}"></label>
    </div>`;
}

function readSettings(root) {
  const v = (n) => parseFloat(root.querySelector(`[name=${n}]`).value);
  const s = { target: [v("t0"), v("t1"), v("t2")], tolerance: v("tol"), depth: v("depth") };
  const bad = s.target.some((x) => !(x >= 0)) || !(s.tolerance >= 0) || !(s.depth >= 30 && s.depth <= 180);
  return bad ? null : s;
}

function setNav(which) {
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === which));
}

// ---------- upload ----------

function renderUpload() {
  setNav("upload");
  const s = loadSettings();
  app.innerHTML = `
    <h1>Analyze a set</h1>
    <p class="sub">Upload a phone video of one set. You'll get each rep's tempo against your target
      and your knee angle at the bottom.</p>
    <div class="card">
      <label class="drop" id="drop">
        <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <strong>Choose a video</strong>
        <span class="muted small">or drop it here · MP4 or MOV</span>
        <span class="file" id="fname"></span>
        <input type="file" id="file" accept="video/*">
      </label>
      <details class="settings">
        <summary>Targets: ${tempoStr(s.target)} tempo · knee ≤ ${s.depth}°</summary>
        ${settingsFields(s)}
      </details>
      <button class="btn block" id="go" style="margin-top:14px" disabled>Analyze</button>
      <div id="err"></div>
    </div>
    <div class="card">
      <h2>Filming tips</h2>
      <ul class="tips">${(defaults.guide || []).map((g) => `<li><b>${esc(g.title)}.</b> ${esc(g.detail)}</li>`).join("")}</ul>
    </div>
    <div class="card" id="recent" hidden><h2>Recent</h2><ul class="sessions"></ul></div>`;

  const input = app.querySelector("#file");
  const drop = app.querySelector("#drop");
  const go = app.querySelector("#go");
  let file = null;
  const pick = (f) => {
    file = f || null;
    app.querySelector("#fname").textContent = file ? file.name : "";
    go.disabled = !file;
  };
  input.addEventListener("change", () => pick(input.files[0]));
  ["dragenter", "dragover"].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((e) => drop.addEventListener(e, () => drop.classList.remove("over")));
  drop.addEventListener("drop", (ev) => { ev.preventDefault(); pick(ev.dataTransfer.files[0]); });

  go.addEventListener("click", () => {
    const settings = readSettings(app);
    if (!settings) return showError("Check the targets: tempo ≥ 0, depth between 30° and 180°.");
    saveSettings(settings);
    upload(file, settings);
  });

  api("/api/sessions").then((list) => {
    if (!list.length) return;
    const box = app.querySelector("#recent");
    if (!box) return;
    box.hidden = false;
    box.querySelector("ul").innerHTML = list.slice(0, 3).map(sessionItem).join("");
  }).catch(() => {});
}

function showError(msg, where = "#err") {
  const box = app.querySelector(where);
  if (box) box.innerHTML = `<div class="error">${esc(msg)}</div>`;
}

function progressView({ stage, pct, message, busy }) {
  const order = ["upload", "pose", "report"];
  const names = { upload: "Upload", pose: "Find pose", report: "Report" };
  const i = order.indexOf(stage);
  const steps = order.map((s, k) =>
    `<span class="step ${k < i ? "done" : k === i ? "now" : ""}">${k < i ? "✓ " : ""}${names[s]}</span>`).join("");
  return `
    <h1>Analyzing your set</h1>
    <p class="sub">Pose detection takes about a minute per 25 seconds of video. You can leave this page open.</p>
    <div class="card">
      <div class="steps">${steps}</div>
      <div class="bar ${busy ? "busy" : ""}"><span style="width:${Math.round((pct || 0) * 100)}%"></span></div>
      <p class="small muted" style="margin:10px 0 0">${esc(message)}${!busy && pct != null ? ` · ${Math.round(pct * 100)}%` : ""}</p>
      <div id="err"></div>
    </div>`;
}

function upload(file, settings) {
  setNav("");
  app.innerHTML = progressView({ stage: "upload", pct: 0, message: "Uploading " + file.name });
  const form = new FormData();
  form.append("video", file);
  form.append("target", tempoStr(settings.target));
  form.append("tolerance", settings.tolerance);
  form.append("depth", settings.depth);

  // XMLHttpRequest (not fetch) because it reports upload progress; phone videos are big.
  const xhr = new XMLHttpRequest();
  xhr.open("POST", "/api/analyze");
  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      app.innerHTML = progressView({ stage: "upload", pct: e.loaded / e.total, message: "Uploading " + file.name });
    }
  };
  xhr.onload = () => {
    let body = {};
    try { body = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status >= 200 && xhr.status < 300 && body.job_id) {
      location.hash = "#/job/" + body.job_id;
    } else {
      app.innerHTML = progressView({ stage: "upload", pct: 0, message: "Upload failed" });
      showError(body.detail || `Upload failed (${xhr.status})`);
      app.querySelector(".card").insertAdjacentHTML("beforeend", `<a class="btn secondary" style="margin-top:12px;display:inline-block" href="#/">Try again</a>`);
    }
  };
  xhr.onerror = () => {
    showError("Couldn't reach the server. Is server.py still running?");
  };
  xhr.send(form);
  cleanup = () => xhr.abort();
}

// ---------- job progress ----------

function renderJob(id) {
  setNav("");
  app.innerHTML = progressView({ stage: "pose", busy: true, message: "Starting…" });
  let stopped = false;
  let timer;
  const poll = async () => {
    if (stopped) return;
    try {
      const j = await api("/api/jobs/" + id);
      if (stopped) return;
      if (j.status === "done") { location.hash = "#/s/" + j.session; return; }
      if (j.status === "error") {
        app.innerHTML = progressView({ stage: "report", pct: 0, message: "Stopped" });
        showError(j.message);
        app.querySelector(".card").insertAdjacentHTML("beforeend", `<a class="btn secondary" style="margin-top:12px;display:inline-block" href="#/">Try another video</a>`);
        if (j.quality) app.insertAdjacentHTML("beforeend", qualityCard(j.quality, false));
        return;
      }
      const stage = j.status === "report" ? "report" : "pose";
      app.innerHTML = progressView({
        stage, pct: j.progress, message: j.message,
        busy: j.status === "queued" || j.status === "report" || (stage === "pose" && !j.progress),
      });
    } catch (e) {
      app.innerHTML = progressView({ stage: "pose", pct: 0, message: "Lost track of the job" });
      showError(e.message.includes("Unknown job")
        ? "The server restarted, so this job was lost. Your video was saved; upload it again."
        : "Couldn't reach the server. Is server.py still running?");
      return;
    }
    timer = setTimeout(poll, 800);
  };
  poll();
  cleanup = () => { stopped = true; clearTimeout(timer); };
}

// ---------- 3D viewer ----------

async function renderViewer(name, { start = 0, view = null } = {}) {
  setNav("");
  app.innerHTML = `<p class="sub">Loading 3D…</p>`;
  let stopped = false, unmount = () => {};
  cleanup = () => { stopped = true; unmount(); };
  try {
    const enc = encodeURIComponent(name);
    const [results, pose, { mountViewer }] = await Promise.all([
      api(`/api/sessions/${enc}`),
      api(`/files/${enc}/pose.json`),
      import("/static/viewer.js"),
    ]);
    if (stopped) return;
    app.innerHTML = `
      <p class="sub" style="margin-bottom:6px"><a href="#/s/${enc}">← Results</a></p>
      <h1>${esc(niceName(results.video))} <small class="muted">in 3D</small></h1>
      <div id="viewer"></div>`;
    unmount = mountViewer(app.querySelector("#viewer"),
      { pose, results, videoUrl: `/api/sessions/${enc}/video`, start, view });
  } catch (e) {
    if (stopped) return;
    app.innerHTML = `<p class="sub"><a href="#/s/${encodeURIComponent(name)}">← Results</a></p>
      <div class="error">${esc(e.message.includes("404") ? "No 3D data for this set yet: change a target on the results page (or re-run main.py) to create it." : e.message)}</div>`;
  }
}

// ---------- clip check ----------

const MARK = { ok: "✓", warn: "!", fail: "✗", info: "i" };

// issuesOnly: just warnings + failures (results page); otherwise every check (refused clip).
function qualityCard(q, issuesOnly) {
  const checks = q.checks.filter((c) => !issuesOnly || c.status === "warn" || c.status === "fail");
  if (!checks.length) return "";
  return `
    <div class="card">
      <h2>Clip check <small>${issuesOnly ? "worth fixing next time" : "what to change when you film"}</small></h2>
      <ul class="checks">${checks.map((c) => `
        <li class="${c.status}"><span class="mark">${MARK[c.status]}</span>
          <div><b>${esc(c.label)}</b> <span class="muted">${esc(c.value)}</span>
          ${c.advice ? `<div class="small">${esc(c.advice)}</div>` : ""}</div></li>`).join("")}
      </ul>
    </div>`;
}

// ---------- results ----------

async function renderSession(name) {
  setNav("");
  app.innerHTML = `<p class="muted">Loading…</p>`;
  let r;
  try {
    r = await api("/api/sessions/" + encodeURIComponent(name));
  } catch (e) {
    app.innerHTML = `<div class="error">${esc(e.message)}</div>`;
    return;
  }
  drawSession(r);
}

function drawSession(r) {
  const st = r.settings;
  const timed = r.reps.filter((x) => x.complete).length;
  const measured = r.reps.filter((x) => x.deep !== null);
  const deepN = measured.filter((x) => x.deep).length;
  const depthClass = deepN === r.n_reps ? "good" : deepN === 0 ? "bad" : "warn";
  const f = r.focus;

  app.innerHTML = `
    <p class="sub" style="margin-bottom:6px"><a href="#/history">← All sessions</a></p>
    <h1>${esc(niceName(r.video))}</h1>
    <p class="sub">Target ${tempoStr(st.target)} s (±${st.tolerance}) · knee ≤ ${st.depth}°</p>
    ${r.files && r.files.pose_json ? `<a class="btn" style="display:inline-block;margin:0 0 16px" href="#/s/${encodeURIComponent(r.name)}/3d">View in 3D ▸</a>` : ""}

    <div class="stats">
      <div class="stat">
        <div class="label">Reps</div>
        <div class="value">${r.n_reps}</div>
        <div class="note">${timed === r.n_reps ? "all timed" : `${timed} timed`}</div>
      </div>
      <div class="stat ${depthClass}">
        <div class="label">Depth</div>
        <div class="value">${deepN === r.n_reps ? "All ✓" : `${deepN} / ${r.n_reps}`}</div>
        <div class="note">${measured.length < r.n_reps ? depthGaps(r, measured) : `knee ≤ ${st.depth}°`}</div>
      </div>
      <div class="stat focus ${f ? "bad" : "good"}">
        <div class="label">Work on</div>
        <div class="value">${f ? `${PHASE_SHORT[f.phase]} ${f.pct < 0 ? "too short" : "too long"}` : "On target"}</div>
        <div class="note">${f ? `${fmt(f.mean)} s vs ${+f.target} s · ${f.pct > 0 ? "+" : ""}${Math.round(f.pct)}%` : "all phases within tolerance"}</div>
      </div>
    </div>

    ${r.quality ? qualityCard(r.quality, true) : ""}

    <div class="card">
      <h2>Tempo per rep <small>seconds</small></h2>
      <div class="legend">
        <span><i style="background:var(--ecc)"></i>Down</span>
        <span><i style="background:var(--pause)"></i>Pause</span>
        <span><i style="background:var(--con)"></i>Up</span>
      </div>
      <div class="tempo">${tempoBars(r)}</div>
    </div>

    <div class="card">
      <h2>Over time <small>tap or hover for values</small></h2>
      <div class="chart" id="chart"></div>
    </div>

    <div class="card">
      <h2>Bottom of each rep</h2>
      <p class="small muted" style="margin:-6px 0 10px">Check the lines sit on your leg. Green = deep enough, red = not.</p>
      <div class="bottoms"><img src="/files/${encodeURIComponent(r.name)}/bottoms.jpg?v=${r.version}" alt="Deepest frame of each rep with the leg drawn on"></div>
    </div>

    <div class="card">
      <h2>Numbers</h2>
      <div class="table-wrap">${repTable(r)}</div>
    </div>

    <div class="card" id="resettings">
      <h2>Change targets</h2>
      <p class="small muted" style="margin:-6px 0 4px">Re-scores this set in a second or two; pose isn't re-run.</p>
      ${settingsFields(st)}
      <div class="row" style="margin-top:12px">
        <button class="btn" id="apply">Update</button>
        <span class="grow"></span>
      </div>
      <div id="err"></div>
    </div>

    <div class="card detail">
      <h2>How it was measured</h2>
      <dl>
        <dt>Leg</dt><dd>${esc(r.calibration.side)} (the more visible one)</dd>
        <dt>Camera</dt><dd>${r.calibration.view_deg == null ? (r.calibration.behind ? "behind you" : "in front of you") : `about ${Math.round(r.calibration.view_deg)}° off side-on`}</dd>
        <dt>Leg lengths</dt><dd>thigh ${fmt(r.calibration.len_thigh, 0)} px, shin ${fmt(r.calibration.len_shin, 0)} px, measured standing</dd>
        ${r.calibration.view_cost == null ? `<dt>Odd frames</dt><dd>${fmt(r.calibration.over_length * 100, 1)}% looked longer than calibrated</dd>` :
          `<dt>Fit</dt><dd>leg lengths consistent to ${fmt(r.calibration.view_cost * 100, 1)}%${r.calibration.view_cost > 0.08 ? " (high: angles less reliable)" : ""}</dd>`}
      </dl>
      <p style="margin:12px 0 0"><a href="/files/${encodeURIComponent(r.name)}/report.png?v=${r.version}" target="_blank">report.png</a> ·
        <a href="/files/${encodeURIComponent(r.name)}/report.txt?v=${r.version}" target="_blank">report.txt</a></p>
    </div>`;

  const chartBox = app.querySelector("#chart");
  const draw = () => drawChart(chartBox, r);
  draw();
  let raf;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
  ro.observe(chartBox);
  cleanup = () => ro.disconnect();

  app.querySelector("#apply").addEventListener("click", async (ev) => {
    const box = app.querySelector("#resettings");
    const s = readSettings(box);
    if (!s) return showError("Check the targets: tempo ≥ 0, depth between 30° and 180°.");
    ev.target.disabled = true;
    ev.target.textContent = "Updating…";
    try {
      const updated = await api(`/api/sessions/${encodeURIComponent(r.name)}/settings`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s),
      });
      saveSettings(s);
      cleanup();
      drawSession(updated);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      ev.target.disabled = false;
      ev.target.textContent = "Update";
      showError(e.message);
    }
  });
}

function depthGaps(r, measured) {
  const unsure = r.reps.filter((x) => x.deep === null && x.uncertain).length;
  const hidden = r.n_reps - measured.length - unsure;
  return [unsure && `${unsure} uncertain`, hidden && `${hidden} not visible`].filter(Boolean).join(" · ");
}

function kneeChip(rep, depth) {
  if (rep.knee == null) return `<span class="chip unk">knee hidden</span>`;
  if (rep.uncertain && rep.deep == null) {
    const [lo, hi] = [rep.knee, rep.knee_check].sort((a, b) => a - b);
    return `<span class="chip unk" title="Two measurements disagree on this rep">${Math.round(lo)}–${Math.round(hi)}° ?</span>`;
  }
  return `<span class="chip ${rep.deep ? "ok" : "bad"}">${Math.round(rep.knee)}° ${rep.deep ? "✓" : "✗"}</span>`;
}

function tempoBars(r) {
  const target = r.settings.target;
  const totals = r.reps.filter((x) => x.durations).map((x) => x.durations.reduce((a, b) => a + b, 0));
  const scale = Math.max(target.reduce((a, b) => a + b, 0), ...totals, 0.1);
  const segs = (d, labels) => PHASES.map((p, i) => {
    const w = (d[i] / scale) * 100;
    return `<div class="seg ${PHASE_CSS[p]}" style="width:${w}%" title="${PHASE_SHORT[p]} ${fmt(d[i])} s">${labels && d[i] / scale > 0.09 ? fmt(d[i], 1) : ""}</div>`;
  }).join("");
  let html = `<div class="who target">Target</div><div class="track target">${segs(target, true)}</div><div class="knee muted">≤ ${r.settings.depth}°</div>`;
  for (const rep of r.reps) {
    html += `<div class="who">Rep ${rep.n}</div>`;
    html += rep.durations
      ? `<div class="track">${segs(rep.durations, true)}</div>`
      : `<div class="cut">cut off by the start/end of the video</div>`;
    html += `<div class="knee">${kneeChip(rep)}</div>`;
  }
  return html;
}

function repTable(r) {
  const cell = (rep, i) => rep.durations
    ? `<td class="v-${rep.verdicts[i]}" title="${rep.verdicts[i]}">${fmt(rep.durations[i])}</td>`
    : `<td class="muted">–</td>`;
  const rows = r.reps.map((rep) => `
    <tr><td>${rep.n}</td>${[0, 1, 2].map((i) => cell(rep, i)).join("")}
      <td>${rep.knee == null ? "–" : Math.round(rep.knee) + "°"}</td>
      <td>${fmt(rep.start, 1)}–${fmt(rep.end, 1)} s</td></tr>`).join("");
  const avg = r.averages
    ? `<tr class="avg"><td>Avg</td>${r.averages.map((x) => `<td>${fmt(x)}</td>`).join("")}<td></td><td></td></tr>` : "";
  const t = r.settings.target;
  return `<table>
    <thead><tr><th>Rep</th><th>Down</th><th>Pause</th><th>Up</th><th>Knee</th><th>When</th></tr></thead>
    <tbody>
      <tr class="muted"><td>Target</td><td>${t[0]}</td><td>${t[1]}</td><td>${t[2]}</td><td>≤ ${r.settings.depth}°</td><td></td></tr>
      ${rows}${avg}
    </tbody></table>`;
}

// ---------- chart (hand-rolled SVG: hip height + knee angle, phases shaded) ----------

function drawChart(box, r) {
  const { t, height, knee } = r.series;
  const W = Math.max(box.clientWidth, 280);
  const narrow = W < 500;
  const m = { l: 38, r: 8, t: 8 };
  const panelH = narrow ? 130 : 160;
  const gap = 34;
  const H = m.t + panelH * 2 + gap + 22;
  const t0 = t[0], t1 = t[t.length - 1];
  const x = (v) => m.l + ((v - t0) / (t1 - t0)) * (W - m.l - m.r);

  const hVals = height.filter((v) => v != null);
  const hMin = Math.min(...hVals) - 0.05, hMax = 0.06;
  const yH = (v) => m.t + (1 - (v - hMin) / (hMax - hMin)) * panelH;
  const kTop = m.t + panelH + gap;
  const kMin = 40, kMax = 190;
  const yK = (v) => kTop + (1 - (v - kMin) / (kMax - kMin)) * panelH;

  const path = (vals, y) => {
    let d = "", pen = false;
    vals.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(t[i]).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  let s = "";
  // phases
  for (const p of r.phases) {
    const op = p.complete ? 0.18 : 0.07;
    for (const [top, h] of [[m.t, panelH], [kTop, panelH]]) {
      s += `<rect x="${x(p.t0)}" y="${top}" width="${Math.max(x(p.t1) - x(p.t0), 0.5)}" height="${h}" style="fill:var(--${PHASE_CSS[p.phase]})" opacity="${op}"/>`;
    }
  }
  // grid + labels
  const gridLine = (y, label) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" style="stroke:var(--grid)"/>` +
    `<text x="${m.l - 6}" y="${y + 4}" text-anchor="end">${label}</text>`;
  for (const v of [0, -0.2, -0.4, -0.6]) if (v >= hMin) s += gridLine(yH(v), v === 0 ? "0" : v.toFixed(1));
  for (const v of [60, 90, 120, 150, 180]) s += gridLine(yK(v), v + "°");
  s += `<text x="${m.l}" y="${m.t + 12}" dx="4" style="font-weight:600;fill:var(--text)">Hip height</text>`;
  s += `<text x="${m.l}" y="${kTop - 8}" dx="4" style="font-weight:600;fill:var(--text)">Knee angle</text>`;
  const step = (t1 - t0) > 40 ? 10 : 5;
  for (let v = Math.ceil(t0 / step) * step; v <= t1; v += step) {
    s += `<text x="${x(v)}" y="${H - 4}" text-anchor="middle">${v}s</text>`;
  }
  // depth goal
  s += `<line x1="${m.l}" x2="${W - m.r}" y1="${yK(r.settings.depth)}" y2="${yK(r.settings.depth)}" style="stroke:var(--bad)" stroke-dasharray="4 4"/>`;
  // lines
  s += `<path d="${path(height, yH)}" fill="none" style="stroke:var(--line)" stroke-width="2.2" stroke-linejoin="round"/>`;
  s += `<path d="${path(knee, yK)}" fill="none" style="stroke:var(--line)" stroke-width="2.2" stroke-linejoin="round"/>`;
  // each rep's deepest knee angle
  for (const rep of r.reps) {
    if (rep.knee == null) continue;
    let best = -1;
    t.forEach((tv, i) => {
      if (tv >= rep.start && tv <= rep.end && knee[i] != null && (best < 0 || knee[i] < knee[best])) best = i;
    });
    if (best < 0) continue;
    s += `<circle cx="${x(t[best])}" cy="${yK(knee[best])}" r="3.5" style="fill:var(--text)"/>`;
    s += `<text x="${x(t[best])}" y="${yK(knee[best]) + 16}" text-anchor="middle" style="fill:var(--text)">${Math.round(rep.knee)}°</text>`;
  }
  // hover
  s += `<line id="cursor" y1="${m.t}" y2="${kTop + panelH}" style="stroke:var(--muted)" stroke-width="1" opacity="0"/>`;
  s += `<rect id="hit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent"/>`;

  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img"
    aria-label="Hip height and knee angle over time with rep phases shaded">${s}</svg><div class="tip"></div>`;

  const svg = box.querySelector("svg");
  const cursor = svg.querySelector("#cursor");
  const tip = box.querySelector(".tip");
  const show = (clientX) => {
    const rect = svg.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * W;
    const tv = t0 + ((px - m.l) / (W - m.l - m.r)) * (t1 - t0);
    let i = Math.round(((tv - t0) / (t1 - t0)) * (t.length - 1));
    i = Math.max(0, Math.min(t.length - 1, i));
    const ph = r.phases.find((p) => t[i] >= p.t0 && t[i] <= p.t1);
    cursor.setAttribute("x1", x(t[i]));
    cursor.setAttribute("x2", x(t[i]));
    cursor.setAttribute("opacity", 1);
    tip.textContent = `${t[i].toFixed(1)} s` +
      (ph ? ` · rep ${ph.rep} ${PHASE_SHORT[ph.phase].toLowerCase()}` : "") +
      (knee[i] != null ? ` · knee ${Math.round(knee[i])}°` : " · knee hidden");
    tip.style.left = `${Math.min(Math.max((x(t[i]) / W) * rect.width, 70), rect.width - 70)}px`;
    tip.classList.add("show");
  };
  const hide = () => { cursor.setAttribute("opacity", 0); tip.classList.remove("show"); };
  svg.addEventListener("pointermove", (e) => show(e.clientX));
  svg.addEventListener("pointerdown", (e) => show(e.clientX));
  svg.addEventListener("pointerleave", hide);
}

// ---------- history ----------

function sessionItem(s) {
  const avg = s.averages ? ` · avg ${s.averages.map((x) => fmt(x, 1)).join(" / ")} s` : "";
  return `<li><a href="#/s/${encodeURIComponent(s.name)}">
    <span class="name">${esc(niceName(s.video))}</span><span class="when">${esc(when(s.updated))}</span>
    <span class="what">${s.n_reps} reps · ${s.all_deep ? "all deep enough" : "not all deep enough"} · ${esc(s.focus_text)}${avg}</span>
  </a></li>`;
}

async function renderHistory() {
  setNav("history");
  app.innerHTML = `<h1>History</h1><p class="sub">Every set you've analyzed, newest first.</p><div id="list" class="muted">Loading…</div>`;
  try {
    const list = await api("/api/sessions");
    app.querySelector("#list").outerHTML = list.length
      ? `<ul class="sessions">${list.map(sessionItem).join("")}</ul>`
      : `<div class="card empty">No sessions yet. <a href="#/">Analyze your first set</a>.</div>`;
  } catch (e) {
    app.querySelector("#list").innerHTML = `<div class="error">${esc(e.message)}</div>`;
  }
}

// ---------- router ----------

function route() {
  cleanup();
  cleanup = () => {};
  const h = location.hash.replace(/^#/, "") || "/";
  let m;
  if ((m = h.match(/^\/job\/([\w-]+)$/))) return renderJob(m[1]);
  if ((m = h.match(/^\/s\/(.+)\/3d(?:\?(.*))?$/))) {
    const q = new URLSearchParams(m[2] || "");  // ?t=6.4&view=side: open at a moment
    return renderViewer(decodeURIComponent(m[1]), { start: +q.get("t") || 0, view: q.get("view") });
  }
  if ((m = h.match(/^\/s\/(.+)$/))) return renderSession(decodeURIComponent(m[1]));
  if (h === "/history") return renderHistory();
  return renderUpload();
}

window.addEventListener("hashchange", route);
api("/api/defaults").then((d) => { defaults = d; }).catch(() => {}).finally(route);
