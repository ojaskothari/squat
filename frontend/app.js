// Squat Coach frontend: plain JS, no build step. The 3D viewer uses three.js,
// vendored in vendor/three (nothing loaded from a CDN).
// Routes (hash-based, so the server only needs to serve one page):
//   #/            home: upload a video + recent sets
//   #/job/<id>    progress while the server analyzes it
//   #/s/<name>    results for one set
//   #/s/<name>/3d the set in 3D next to the video (viewer.js, loaded on demand)
//   #/history     all past sets (feed)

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
const enc = encodeURIComponent;
// Uploads are saved as "2026-10-12_1530_my-squat"; show just "my-squat".
const niceName = (video) => String(video).replace(/^\d{4}-\d{2}-\d{2}_\d{4}_/, "").replace(/\.(mov|mp4|m4v)$/i, "");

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
  if (isNaN(d)) return "";
  const day = d.toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
  return `${day} at ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function settingsFields(s) {
  return `
    <div class="fields">
      <label>Down (s) <input name="t0" type="number" inputmode="decimal" step="0.1" min="0" value="${s.target[0]}"></label>
      <label>Pause (s) <input name="t1" type="number" inputmode="decimal" step="0.1" min="0" value="${s.target[1]}"></label>
      <label>Up (s) <input name="t2" type="number" inputmode="decimal" step="0.1" min="0" value="${s.target[2]}"></label>
      <label>± (s) <input name="tol" type="number" inputmode="decimal" step="0.05" min="0" value="${s.tolerance}"></label>
      <label>Knee ≤ (°) <input name="depth" type="number" inputmode="numeric" step="1" min="30" max="180" value="${s.depth}"></label>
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

function showError(msg, where = "#err") {
  const box = app.querySelector(where);
  if (box) box.innerHTML = `<div class="error">${esc(msg)}</div>`;
}

// Hip-height trace as SVG paths (line + filled area), broken where hip height is unknown.
// h is "standing = 0, squatting < 0"; drawn so standing is near the top.
function tracePaths(t, h, W, H, pad = 8) {
  const vals = h.filter((v) => v != null);
  if (vals.length < 2) return { line: "", area: "" };
  const lo = Math.min(...vals), hi = Math.max(0.02, ...vals);
  const t0 = t[0], t1 = t[t.length - 1];
  const x = (v) => ((v - t0) / (t1 - t0 || 1)) * W;
  const y = (v) => pad + ((hi - v) / (hi - lo || 1)) * (H - 2 * pad);
  let line = "", area = "", seg = [];
  const flush = () => {
    if (seg.length > 1) {
      const d = seg.map(([a, b], k) => `${k ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");
      line += d;
      area += `${d}L${seg[seg.length - 1][0].toFixed(1)},${H}L${seg[0][0].toFixed(1)},${H}Z`;
    }
    seg = [];
  };
  t.forEach((tv, i) => (h[i] == null ? flush() : seg.push([x(tv), y(h[i])])));
  flush();
  return { line, area, x };
}

// ---------- home ----------

function renderUpload() {
  setNav("upload");
  const s = loadSettings();
  app.innerHTML = `
    <section class="hero" id="drop">
      <div class="wrap hero-in">
        <p class="eyebrow">Squat tempo &amp; depth</p>
        <h1 class="display">Every rep,<br>measured.</h1>
        <p class="lede">Film one set on your phone. See each rep's down, pause and up time,
          how deep you went, and a 3D replay of the whole set.</p>
        <div class="pick">
          <label class="btn lg" id="choose">Choose a video<input type="file" id="file" accept="video/*"></label>
          <button class="btn lg light" id="go" hidden>Analyze set</button>
          <span class="fname" id="fname">or drop it anywhere here · MP4 or MOV</span>
        </div>
        <p class="targets" id="tsum"></p>
        <div class="target-edit" id="tedit" hidden>${settingsFields(s)}</div>
        <div id="err"></div>
      </div>
    </section>
    <div class="wrap">
      <div class="split">
        <section>
          <div class="sec-head"><h2 class="h2">Recent sets</h2><a href="#/history">See all</a></div>
          <div class="feed" id="recent"><div class="panel empty">Your analyzed sets show up here.</div></div>
        </section>
        <aside class="panel">
          <h2 class="h2">Film it right</h2>
          <ol class="tips-list">${(defaults.guide || []).map((g) => `<li><b>${esc(g.title)}</b><span>${esc(g.detail)}</span></li>`).join("")}</ol>
        </aside>
      </div>
    </div>`;

  const hero = app.querySelector("#drop");
  const input = app.querySelector("#file");
  const go = app.querySelector("#go");
  const choose = app.querySelector("#choose");
  const tedit = app.querySelector("#tedit");
  let file = null;

  const summary = () => {
    const cur = readSettings(tedit) || s;
    app.querySelector("#tsum").innerHTML = `Targets <b>${tempoStr(cur.target)}</b> tempo · knee ≤ <b>${cur.depth}°</b> ·
      <button class="link" id="tbtn">${tedit.hidden ? "Change" : "Done"}</button>`;
    app.querySelector("#tbtn").addEventListener("click", () => { tedit.hidden = !tedit.hidden; summary(); });
  };
  summary();
  tedit.addEventListener("input", summary);

  const pick = (f) => {
    file = f || null;
    const name = app.querySelector("#fname");
    if (file) name.innerHTML = `<b>${esc(file.name)}</b> · ${(file.size / 1e6).toFixed(0)} MB`;
    go.hidden = !file;
    choose.firstChild.textContent = file ? "Choose another" : "Choose a video";
    choose.classList.toggle("ghost", !!file);
  };
  input.addEventListener("change", () => pick(input.files[0]));
  ["dragenter", "dragover"].forEach((e) => hero.addEventListener(e, (ev) => { ev.preventDefault(); hero.classList.add("over"); }));
  ["dragleave", "drop"].forEach((e) => hero.addEventListener(e, () => hero.classList.remove("over")));
  hero.addEventListener("drop", (ev) => { ev.preventDefault(); pick(ev.dataTransfer.files[0]); });

  go.addEventListener("click", () => {
    const settings = readSettings(tedit);
    if (!settings) { tedit.hidden = false; summary(); return showError("Check the targets: times ≥ 0, knee goal between 30° and 180°."); }
    saveSettings(settings);
    upload(file, settings);
  });

  api("/api/sessions").then((list) => {
    if (!list.length || !app.contains(hero)) return;
    app.querySelector("#recent").innerHTML = list.slice(0, 3).map(activityCard).join("");
    const last = list[0];
    if (!last.trace) return;
    const W = 1000, H = 170;
    const p = tracePaths(last.trace.t, last.trace.h, W, H, 14);
    hero.classList.add("has-trace");
    hero.insertAdjacentHTML("beforeend", `
      <div class="hero-trace" aria-hidden="true">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path class="area" d="${p.area}"/><path class="ln" d="${p.line}"/></svg>
        <span class="cap">Your last set: <a href="#/s/${enc(last.name)}">${esc(niceName(last.video))}</a> · hip height</span>
      </div>`);
  }).catch(() => {});
}

// Feed card for one set: title, big stats, hip-height trace, what to work on.
function activityCard(s) {
  const deepAll = s.n_deep === s.n_reps && s.n_reps > 0;
  const tr = s.trace;
  let trace = "";
  if (tr) {
    const W = 600, H = 96;
    const p = tracePaths(tr.t, tr.h, W, H, 10);
    const reps = tr.reps.map(([a, b]) => `<rect class="rep" x="${p.x(a)}" y="0" width="${Math.max(p.x(b) - p.x(a), 1)}" height="${H}"/>`).join("");
    trace = `<div class="act-trace"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${reps}<path class="area" d="${p.area}"/><path class="ln" d="${p.line}"/></svg></div>`;
  }
  const f = s.focus;
  return `
    <article class="act"><a href="#/s/${enc(s.name)}">
      <div class="act-head">
        <div><h3 class="act-title">${esc(niceName(s.video))}</h3>
          <p class="act-meta">${esc(when(s.updated))}${s.duration ? ` · ${Math.round(s.duration)} s clip` : ""}</p></div>
        <span class="badge ${deepAll ? "ok" : "bad"}">${deepAll ? "All deep" : `${s.n_deep ?? 0}/${s.n_reps} deep`}</span>
      </div>
      <dl class="act-stats">
        <div><dt>Reps</dt><dd>${s.n_reps}</dd></div>
        <div><dt>Deepest knee</dt><dd>${s.best_knee == null ? "–" : `${Math.round(s.best_knee)}°`}</dd></div>
        <div><dt>Avg tempo</dt><dd>${s.averages ? s.averages.map((x) => fmt(x, 1)).join("-") : "–"}<small>s</small></dd></div>
      </dl>
      ${trace}
      <p class="act-foot">${f ? `Work on <b>${PHASE_SHORT[f.phase].toLowerCase()} ${f.pct < 0 ? "too short" : "too long"}</b> · ${fmt(f.mean)} s vs ${+f.target} s`
        : `<b>On target</b> · every phase within tolerance`}</p>
    </a></article>`;
}

// ---------- upload + progress ----------

function progressView({ stage, pct, message, busy }) {
  const order = ["upload", "pose", "report"];
  const names = { upload: "Upload", pose: "Find pose", report: "Score reps" };
  const i = order.indexOf(stage);
  const steps = order.map((s, k) =>
    `<li class="step ${k < i ? "done" : k === i ? "now" : ""}"><b>0${k + 1}</b>${names[s]}${k < i ? " ✓" : ""}</li>`).join("");
  return `
    <div class="wrap"><div class="progress">
      <p class="eyebrow">Analyzing</p>
      <h1 class="title">Measuring every rep</h1>
      <p class="muted" style="margin:10px 0 0">Pose detection takes about a minute per 25 seconds of video. Keep this page open.</p>
      <ol class="steps">${steps}</ol>
      <div class="bar ${busy ? "busy" : ""}"><span style="width:${Math.round((pct || 0) * 100)}%"></span></div>
      <p class="msg">${esc(message)}${!busy && pct != null ? ` · ${Math.round(pct * 100)}%` : ""}</p>
      <div id="err"></div>
    </div></div>`;
}

function failActions(label) {
  app.querySelector(".progress").insertAdjacentHTML("beforeend",
    `<p style="margin-top:18px"><a class="btn" href="#/">${label}</a></p>`);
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
      failActions("Try again");
    }
  };
  xhr.onerror = () => showError("Couldn't reach the server. Is server.py still running?");
  xhr.send(form);
  cleanup = () => xhr.abort();
}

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
        if (j.quality) app.querySelector(".progress").insertAdjacentHTML("beforeend", `<div style="margin-top:24px">${qualityCard(j.quality, false)}</div>`);
        failActions("Try another video");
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
  app.innerHTML = `<div class="wrap"><p class="back">Loading 3D…</p></div>`;
  let stopped = false, unmount = () => {};
  cleanup = () => { stopped = true; unmount(); };
  try {
    const [results, pose, { mountViewer }] = await Promise.all([
      api(`/api/sessions/${enc(name)}`),
      api(`/files/${enc(name)}/pose.json`),
      import("/static/viewer.js"),
    ]);
    if (stopped) return;
    app.innerHTML = `
      <div class="wrap">
        <a class="back" href="#/s/${enc(name)}">← Back to the set</a>
        <div class="page-head"><div><p class="eyebrow">3D replay</p><h1 class="title">${esc(niceName(results.video))}</h1></div></div>
        <div id="viewer"></div>
      </div>`;
    unmount = mountViewer(app.querySelector("#viewer"),
      { pose, results, videoUrl: `/api/sessions/${enc(name)}/video`, start, view });
  } catch (e) {
    if (stopped) return;
    app.innerHTML = `<div class="wrap"><a class="back" href="#/s/${enc(name)}">← Back to the set</a>
      <div class="error">${esc(e.message.includes("404") ? "No 3D data for this set yet: change a target on the set's page (or re-run main.py) to create it." : e.message)}</div></div>`;
  }
}

// ---------- clip check ----------

const MARK = { ok: "✓", warn: "!", fail: "✕", info: "i" };

// issuesOnly: just warnings + failures (results page); otherwise every check (refused clip).
function qualityCard(q, issuesOnly) {
  const checks = q.checks.filter((c) => !issuesOnly || c.status === "warn" || c.status === "fail");
  if (!checks.length) return "";
  return `
    <section class="panel issues ${issuesOnly ? "" : "refused"}">
      <h2 class="h2">Clip check <small>${issuesOnly ? "worth fixing next time you film" : "what to change when you film"}</small></h2>
      <ul class="checks">${checks.map((c) => `
        <li class="${c.status}"><span class="mark">${MARK[c.status]}</span>
          <div><b>${esc(c.label)}</b> <span class="muted">${esc(c.value)}</span>
          ${c.advice ? `<div class="advice">${esc(c.advice)}</div>` : ""}</div></li>`).join("")}
      </ul>
    </section>`;
}

// ---------- results (one set) ----------

async function renderSession(name) {
  setNav("");
  app.innerHTML = `<div class="wrap"><p class="back">Loading…</p></div>`;
  let r;
  try {
    r = await api("/api/sessions/" + enc(name));
  } catch (e) {
    app.innerHTML = `<div class="wrap"><a class="back" href="#/history">← Your sets</a><div class="error">${esc(e.message)}</div></div>`;
    return;
  }
  drawSession(r);
}

function drawSession(r) {
  const st = r.settings;
  const measured = r.reps.filter((x) => x.deep !== null);
  const deepN = measured.filter((x) => x.deep).length;
  const depthClass = deepN === r.n_reps ? "good" : deepN === 0 ? "bad" : "warn";
  const knees = r.reps.map((x) => x.knee).filter((x) => x != null);
  const f = r.focus;
  const c = r.calibration;

  app.innerHTML = `
    <div class="wrap">
      <a class="back" href="#/history">← Your sets</a>
      <header class="page-head">
        <div>
          <p class="eyebrow">Squat set</p>
          <h1 class="title">${esc(niceName(r.video))}</h1>
          <p class="sub">Target ${tempoStr(st.target)} s (±${st.tolerance}) · knee ≤ ${st.depth}°</p>
        </div>
        <div class="actions">
          ${r.files && r.files.pose_json ? `<a class="btn" href="#/s/${enc(r.name)}/3d">View in 3D</a>` : ""}
          <button class="btn ghost" id="tbtn">Change targets</button>
        </div>
      </header>

      <section class="panel" id="resettings" hidden>
        <h2 class="h2">Change targets</h2>
        <p class="panel-note">Re-scores this set in a second or two; pose isn't re-run.</p>
        ${settingsFields(st)}
        <div class="actions" style="margin-top:14px"><button class="btn" id="apply">Update</button></div>
        <div id="err"></div>
      </section>

      <section class="statline">
        <div><div class="v">${r.n_reps}</div><div class="l">Reps</div></div>
        <div class="${depthClass}"><div class="v">${deepN}<small>/${r.n_reps}</small></div>
          <div class="l">${measured.length < r.n_reps ? `Deep enough · ${depthGaps(r, measured)}` : `Deep enough (≤ ${st.depth}°)`}</div></div>
        <div><div class="v">${knees.length ? Math.round(Math.min(...knees)) : "–"}<small>°</small></div><div class="l">Deepest knee</div></div>
        <div><div class="v">${r.averages ? r.averages.map((x) => fmt(x, 1)).join("-") : "–"}<small>s</small></div><div class="l">Avg tempo · target ${tempoStr(st.target)}</div></div>
        <div class="text ${f ? "bad" : "good"}"><div class="v">${f ? `${PHASE_SHORT[f.phase]} ${f.pct < 0 ? "too short" : "too long"}` : "On target"}</div>
          <div class="l">${f ? `Work on · ${fmt(f.mean)} s vs ${+f.target} s` : "Every phase within tolerance"}</div></div>
      </section>

      ${r.quality ? qualityCard(r.quality, true) : ""}

      <section class="panel">
        <div class="panel-head">
          <h2 class="h2">Splits</h2>
          <div class="legend"><span><i style="background:var(--ecc)"></i>Down</span><span><i style="background:var(--pause)"></i>Pause</span><span><i style="background:var(--con)"></i>Up</span></div>
        </div>
        ${splitsTable(r)}
      </section>

      <section class="panel">
        <div class="panel-head"><h2 class="h2">Analysis</h2><span class="small muted">Tap or hover for values</span></div>
        <div class="chart" id="chart"></div>
      </section>

      <section class="panel">
        <h2 class="h2">Bottom of each rep</h2>
        <p class="panel-note">Check the drawn lines sit on your leg. Green = deep enough, red = not.</p>
        <div class="bottoms"><img src="/files/${enc(r.name)}/bottoms.jpg?v=${r.version}" alt="Deepest frame of each rep with the leg drawn on"></div>
      </section>

      <section class="panel detail">
        <h2 class="h2">How it was measured</h2>
        <dl>
          <dt>Leg</dt><dd>${esc(c.side)} (the more visible one)</dd>
          <dt>Camera</dt><dd>${c.view_deg == null ? (c.behind ? "behind you" : "in front of you") : `about ${Math.round(c.view_deg)}° off side-on`}</dd>
          <dt>Leg lengths</dt><dd>thigh ${fmt(c.len_thigh, 0)} px, shin ${fmt(c.len_shin, 0)} px, measured standing</dd>
          ${c.view_cost == null ? `<dt>Odd frames</dt><dd>${fmt(c.over_length * 100, 1)}% looked longer than calibrated</dd>` :
            `<dt>Fit</dt><dd>leg lengths consistent to ${fmt(c.view_cost * 100, 1)}%${c.view_cost > 0.08 ? " (high: angles less reliable)" : ""}</dd>`}
        </dl>
        <p class="files"><a href="/files/${enc(r.name)}/report.png?v=${r.version}" target="_blank">report.png</a>
          <a href="/files/${enc(r.name)}/report.txt?v=${r.version}" target="_blank">report.txt</a></p>
      </section>
    </div>`;

  const chartBox = app.querySelector("#chart");
  const draw = () => drawChart(chartBox, r);
  draw();
  let raf;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
  ro.observe(chartBox);
  cleanup = () => ro.disconnect();

  const box = app.querySelector("#resettings");
  app.querySelector("#tbtn").addEventListener("click", () => {
    box.hidden = !box.hidden;
    if (!box.hidden) box.querySelector("input").focus();
  });
  app.querySelector("#apply").addEventListener("click", async (ev) => {
    const s = readSettings(box);
    if (!s) return showError("Check the targets: times ≥ 0, knee goal between 30° and 180°.");
    ev.target.disabled = true;
    ev.target.textContent = "Updating…";
    try {
      const updated = await api(`/api/sessions/${enc(r.name)}/settings`, {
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

function kneeCell(rep) {
  if (rep.knee == null) return `<span class="kn unk">hidden</span>`;
  if (rep.uncertain && rep.deep == null) {
    const [lo, hi] = [rep.knee, rep.knee_check].sort((a, b) => a - b);
    return `<span class="kn unk" title="Two measurements disagree on this rep">${Math.round(lo)}–${Math.round(hi)}° ?</span>`;
  }
  return `<span class="kn ${rep.deep ? "ok" : "bad"}">${Math.round(rep.knee)}° ${rep.deep ? "✓" : "✕"}</span>`;
}

function splitsTable(r) {
  const target = r.settings.target;
  const totals = r.reps.filter((x) => x.durations).map((x) => x.durations.reduce((a, b) => a + b, 0));
  const scale = Math.max(target.reduce((a, b) => a + b, 0), ...totals, 0.1);
  const bar = (d) => `<div class="track">${PHASES.map((p, i) => {
    const w = (d[i] / scale) * 100;
    return `<div class="seg ${PHASE_CSS[p]}" style="width:${w}%" title="${PHASE_SHORT[p]} ${fmt(d[i])} s">${d[i] / scale > 0.1 ? fmt(d[i], 1) : ""}</div>`;
  }).join("")}</div>`;
  const nums = (rep) => [0, 1, 2].map((i) => rep.durations
    ? `<td class="n v-${rep.verdicts[i]}" title="${rep.verdicts[i]}">${fmt(rep.durations[i])}</td>`
    : `<td class="n muted">–</td>`).join("");

  const rows = r.reps.map((rep) => `
    <tr><td>${rep.n}</td>
      <td class="tl">${rep.durations ? bar(rep.durations) : `<span class="cut">Cut off by the start or end of the video</span>`}</td>
      ${nums(rep)}<td>${kneeCell(rep)}</td></tr>`).join("");
  const avg = r.averages
    ? `<tr class="avg"><td>Avg</td><td class="tl"></td>${r.averages.map((x) => `<td class="n">${fmt(x)}</td>`).join("")}<td></td></tr>` : "";
  return `<table class="splits">
    <thead><tr><th>Rep</th><th class="tl">Tempo</th><th class="n">Down</th><th class="n">Pause</th><th class="n">Up</th><th>Knee</th></tr></thead>
    <tbody>
      <tr class="target"><td>Target</td><td class="tl">${bar(target)}</td>${target.map((x) => `<td class="n">${fmt(x)}</td>`).join("")}<td>≤ ${r.settings.depth}°</td></tr>
      ${rows}${avg}
    </tbody></table>`;
}

// ---------- chart (hand-rolled SVG: hip height profile, phase strip, knee angle) ----------

function drawChart(box, r) {
  const { t, height, knee } = r.series;
  const W = Math.max(box.clientWidth, 280);
  const narrow = W < 500;
  const m = { l: 40, r: 6 };
  const panelH = narrow ? 120 : 150;
  const hTop = 22;
  const stripY = hTop + panelH + 10;
  const kTop = stripY + 8 + 36;
  const H = kTop + panelH + 24;
  const t0 = t[0], t1 = t[t.length - 1];
  const x = (v) => m.l + ((v - t0) / (t1 - t0)) * (W - m.l - m.r);

  const hVals = height.filter((v) => v != null);
  const hMin = Math.min(...hVals) - 0.05, hMax = 0.06;
  const yH = (v) => hTop + (1 - (v - hMin) / (hMax - hMin)) * panelH;
  const kMin = 40, kMax = 190;
  const yK = (v) => kTop + (1 - (v - kMin) / (kMax - kMin)) * panelH;

  const segs = (vals, y) => {
    const out = [];
    let cur = [];
    vals.forEach((v, i) => {
      if (v == null) { if (cur.length) out.push(cur); cur = []; return; }
      cur.push([x(t[i]), y(v)]);
    });
    if (cur.length) out.push(cur);
    return out;
  };
  const d = (pts) => pts.map(([a, b], k) => `${k ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");

  let s = "";
  // rep spans as light bands behind both panels
  for (const rep of r.reps) {
    for (const [top, h] of [[hTop, panelH], [kTop, panelH]]) {
      s += `<rect x="${x(rep.start)}" y="${top}" width="${Math.max(x(rep.end) - x(rep.start), 1)}" height="${h}" style="fill:var(--surface-2)"/>`;
    }
  }
  // grid + labels
  const gridLine = (y, label) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" style="stroke:var(--grid)"/>` +
    `<text x="${m.l - 8}" y="${y + 4}" text-anchor="end">${label}</text>`;
  for (const v of [0, -0.2, -0.4, -0.6]) if (v >= hMin) s += gridLine(yH(v), v === 0 ? "0" : v.toFixed(1));
  for (const v of [60, 90, 120, 150, 180]) s += gridLine(yK(v), v + "°");
  s += `<text class="ttl" x="${m.l}" y="${hTop - 8}">Hip height <tspan style="font-weight:500;fill:var(--muted)">vs standing</tspan></text>`;
  s += `<text class="ttl" x="${m.l}" y="${kTop - 8}">Knee angle</text>`;

  // hip height as a filled profile
  for (const pts of segs(height, yH)) {
    if (pts.length < 2) continue;
    s += `<path d="${d(pts)}L${pts[pts.length - 1][0]},${hTop + panelH}L${pts[0][0]},${hTop + panelH}Z" style="fill:var(--faint)" opacity="0.35"/>`;
    s += `<path d="${d(pts)}" fill="none" style="stroke:var(--line)" stroke-width="1.8" stroke-linejoin="round"/>`;
  }
  // phase strip
  s += `<rect x="${m.l}" y="${stripY}" width="${W - m.l - m.r}" height="8" style="fill:var(--surface-2)"/>`;
  for (const p of r.phases) {
    s += `<rect x="${x(p.t0)}" y="${stripY}" width="${Math.max(x(p.t1) - x(p.t0), 0.5)}" height="8" style="fill:var(--${PHASE_CSS[p.phase]})" opacity="${p.complete ? 1 : 0.4}"/>`;
  }
  // depth goal
  const gy = yK(r.settings.depth);
  s += `<line x1="${m.l}" x2="${W - m.r}" y1="${gy}" y2="${gy}" style="stroke:var(--ok)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  s += `<text x="${W - m.r}" y="${gy - 6}" text-anchor="end" style="fill:var(--ok);font-weight:600">goal ≤ ${r.settings.depth}°</text>`;
  // knee line
  for (const pts of segs(knee, yK)) {
    if (pts.length > 1) s += `<path d="${d(pts)}" fill="none" style="stroke:var(--accent)" stroke-width="2.2" stroke-linejoin="round"/>`;
  }
  // each rep's deepest knee angle
  for (const rep of r.reps) {
    if (rep.knee == null) continue;
    let best = -1;
    t.forEach((tv, i) => {
      if (tv >= rep.start && tv <= rep.end && knee[i] != null && (best < 0 || knee[i] < knee[best])) best = i;
    });
    if (best < 0) continue;
    s += `<circle cx="${x(t[best])}" cy="${yK(knee[best])}" r="4" style="fill:var(--surface);stroke:var(--accent)" stroke-width="2"/>`;
    s += `<text x="${x(t[best])}" y="${yK(knee[best]) + 19}" text-anchor="middle" style="fill:var(--text);font-weight:700">${Math.round(rep.knee)}°</text>`;
  }
  // time axis
  const step = (t1 - t0) > 40 ? 10 : 5;
  for (let v = Math.ceil(t0 / step) * step; v <= t1; v += step) {
    s += `<text x="${x(v)}" y="${H - 4}" text-anchor="middle">${v}s</text>`;
  }
  // hover
  s += `<line id="cursor" y1="${hTop}" y2="${kTop + panelH}" style="stroke:var(--text)" stroke-width="1" opacity="0"/>`;
  s += `<rect id="hit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent"/>`;

  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img"
    aria-label="Hip height and knee angle over time, with rep phases">${s}</svg><div class="tip"></div>`;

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
    tip.style.left = `${Math.min(Math.max((x(t[i]) / W) * rect.width, 80), rect.width - 80)}px`;
    tip.classList.add("show");
  };
  const hide = () => { cursor.setAttribute("opacity", 0); tip.classList.remove("show"); };
  svg.addEventListener("pointermove", (e) => show(e.clientX));
  svg.addEventListener("pointerdown", (e) => show(e.clientX));
  svg.addEventListener("pointerleave", hide);
}

// ---------- history (feed) ----------

async function renderHistory() {
  setNav("history");
  app.innerHTML = `<div class="wrap"><div class="hist"><aside id="totals"></aside><section id="list"><p class="muted">Loading…</p></section></div></div>`;
  try {
    const list = await api("/api/sessions");
    if (!list.length) {
      app.querySelector(".hist").outerHTML = `<div class="panel empty" style="margin-top:36px">No sets yet. <a href="#/">Analyze your first set</a>.</div>`;
      return;
    }
    const reps = list.reduce((a, s) => a + s.n_reps, 0);
    const deep = list.reduce((a, s) => a + (s.n_deep || 0), 0);
    app.querySelector("#totals").outerHTML = `
      <aside class="totals panel">
        <h2 class="h2" style="margin-bottom:18px">Your sets</h2>
        <dl class="big">
          <div><dt>Sets</dt><dd>${list.length}</dd></div>
          <div><dt>Reps</dt><dd>${reps}</dd></div>
          <div><dt>Deep enough</dt><dd>${reps ? Math.round((deep / reps) * 100) : 0}<small>%</small></dd></div>
        </dl>
      </aside>`;
    app.querySelector("#list").innerHTML = `<div class="feed">${list.map(activityCard).join("")}</div>`;
  } catch (e) {
    app.querySelector("#list").innerHTML = `<div class="error">${esc(e.message)}</div>`;
  }
}

// ---------- router ----------

function route() {
  cleanup();
  cleanup = () => {};
  window.scrollTo(0, 0);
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

// Top-bar "Upload a set": on the home page, open the file picker straight away.
document.getElementById("cta").addEventListener("click", (e) => {
  const input = app.querySelector("#file");
  if (input) { e.preventDefault(); input.click(); }
});

window.addEventListener("hashchange", route);
api("/api/defaults").then((d) => { defaults = d; }).catch(() => {}).finally(route);
