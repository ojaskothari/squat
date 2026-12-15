import { FilesetResolver, PoseLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/vision_bundle.mjs";
import { analyze, framesToColumns, JOINTS, VIS_MIN } from "./pipeline.js";
import { drawReport } from "./chart.js";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm";
// "heavy" matches the Python pipeline and runs smoothly on recent phones.
// ?model=full is lighter, for older phones.
const MODEL_NAME = new URLSearchParams(location.search).get("model") === "full" ? "full" : "heavy";
const MODEL_MB = MODEL_NAME === "heavy" ? 30 : 9;
const MODEL = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${MODEL_NAME}/float16/1/pose_landmarker_${MODEL_NAME}.task`;
const IDX = { left_hip: 23, right_hip: 24, left_knee: 25, right_knee: 26, left_ankle: 27, right_ankle: 28 };
const DRAW = [[11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30]];
const LIVE_KEEP_S = 12;       // live buffer used to estimate leg side and camera angle
const UPDATE_MS = 700;        // how often to re-run the analysis while filming

const $ = (id) => document.getElementById(id);
const show = (id) => {
  for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== id;
  window.scrollTo(0, 0);
};

let landmarker = null;
let stream = null, video = null, running = false, wakeLock = null;
let lastTs = 0, live = [], rec = null, recStart = 0;
let est = { side: null, view: 1 };   // from the latest analysis
let shownAngle = null, lastUpdate = 0, lastResult = null;

// ---- model ----
async function loadModel() {
  if (landmarker) return landmarker;
  const files = await FilesetResolver.forVisionTasks(WASM);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: "VIDEO",
    numPoses: 1,
  });
  try {
    landmarker = await PoseLandmarker.createFromOptions(files, opts("GPU"));
  } catch (e) {
    landmarker = await PoseLandmarker.createFromOptions(files, opts("CPU"));
  }
  return landmarker;
}

// ---- camera ----
let mirrored = false;          // front camera: preview drawn mirrored
let cameras = [];              // [{id, label, facing}] once permission is granted
let currentId = null;

const VIDEO_SIZE = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };

// cam: the camera we asked for, if we picked one. Trust that over what the
// browser reports back, which isn't reliable on every browser.
async function startStream(video_constraints, cam = null) {
  stream?.getTracks().forEach((t) => t.stop()); // phones allow one camera at a time
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...VIDEO_SIZE, ...video_constraints } });
  const settings = stream.getVideoTracks()[0].getSettings?.() ?? {};
  currentId = cam?.id ?? settings.deviceId ?? null;
  const facing = cam?.facing ?? cameras.find((c) => c.id === currentId)?.facing ?? settings.facingMode;
  mirrored = facing === "user";
  if (!video) {
    video = document.createElement("video");
    video.playsInline = true; video.muted = true;
  }
  video.srcObject = stream;
  await video.play();
  resetLive();
}

function resetLive() {
  live = []; est = { side: null, view: 1 }; shownAngle = null;
  $("angle").textContent = "--";
  if (!rec) $("record").disabled = true; // until frames flow again (see onFrame)
}

// Lenses from device labels. iPhone: "Back Ultra Wide Camera", "Back Camera",
// "Back Telephoto Camera", "Front Camera". Virtual multi-lens devices
// ("Dual", "Triple") are skipped: the plain lenses are clearer to pick from.
function lensName(c) {
  const l = c.label.toLowerCase();
  if (c.facing === "user" || l.includes("front")) return null;
  if (l.includes("dual") || l.includes("triple")) return null;
  if (l.includes("ultra")) return "0.5×";
  if (l.includes("tele")) return "Zoom";
  if (l.includes("back")) return "1×";
  return null;
}

async function listCameras() {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
  cameras = devices.map((d) => {
    const l = d.label.toLowerCase();
    const facing = l.includes("front") || l.includes("user") || l.includes("facing front") ? "user" : "environment";
    return { id: d.deviceId, label: d.label, facing };
  });
}

function renderControls() {
  const box = $("lenses");
  box.innerHTML = "";
  const back = cameras.filter((c) => c.facing === "environment");
  const named = back.map((c) => ({ ...c, name: lensName(c) })).filter((c) => c.name);
  const order = { "0.5×": 0, "1×": 1, "Zoom": 2 };
  named.sort((a, b) => order[a.name] - order[b.name]);
  if (!mirrored && named.length > 1) {
    for (const c of named) {
      const b = document.createElement("button");
      b.textContent = c.name;
      b.className = c.id === currentId ? "lens on" : "lens";
      b.disabled = !!rec;
      b.addEventListener("click", () => switchTo({ deviceId: { exact: c.id } }, c));
      box.appendChild(b);
    }
  }
  const hasFront = cameras.some((c) => c.facing === "user");
  const flip = $("flip");
  flip.hidden = !(hasFront && cameras.length > 1);
  flip.disabled = !!rec;

  // Zoom slider, where the browser lets us zoom the current camera.
  const track = stream?.getVideoTracks()[0];
  const zoom = track?.getCapabilities?.().zoom;
  const slider = $("zoom");
  if (zoom && zoom.max > zoom.min) {
    slider.min = zoom.min; slider.max = zoom.max; slider.step = zoom.step || 0.1;
    slider.value = track.getSettings().zoom ?? zoom.min;
    slider.disabled = !!rec;
    $("zoom-row").hidden = false;
    $("zoom-value").textContent = `${(+slider.value).toFixed(1)}×`;
  } else {
    $("zoom-row").hidden = true;
  }
  $("controls").hidden = box.children.length === 0 && flip.hidden && $("zoom-row").hidden;
}

async function switchTo(constraints, cam = null) {
  if (rec) return;
  try {
    await startStream(constraints, cam);
  } catch (e) {
    $("hint").textContent = `Couldn't switch camera: ${e.message}`;
  }
  renderControls();
}

function flipCamera() {
  const want = mirrored ? "environment" : "user";
  const cam = cameras.find((c) => c.facing === want && (want === "user" || lensName(c) === "1×"))
    ?? cameras.find((c) => c.facing === want);
  switchTo(cam ? { deviceId: { exact: cam.id } } : { facingMode: want }, cam ?? { id: null, facing: want });
}

async function setZoom() {
  const v = +$("zoom").value;
  $("zoom-value").textContent = `${v.toFixed(1)}×`;
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: v }] }); } catch {}
  resetLive(); // the view changed: re-measure standing leg lengths
}

async function openCamera() {
  $("home-status").textContent = `Starting camera. The first time, the pose model (${MODEL_MB} MB) downloads too.`;
  $("open-camera").disabled = true;
  try {
    await Promise.all([startStream({ facingMode: "environment" }), loadModel()]);
    await listCameras(); // labels are only available after camera permission
    const id = stream.getVideoTracks()[0].getSettings?.().deviceId;
    const cam = cameras.find((c) => c.id === id);
    if (cam) { currentId = cam.id; mirrored = cam.facing === "user"; }
  } catch (e) {
    $("home-status").textContent = e.name === "NotAllowedError"
      ? "Camera access was blocked. Allow it in your browser settings and try again."
      : `Couldn't start: ${e.message}`;
    $("open-camera").disabled = false;
    return;
  }
  $("home-status").textContent = "";
  $("open-camera").disabled = false;

  rec = null;
  $("reps").textContent = "0";
  $("record").textContent = "Start";
  resetLive();
  show("camera");
  renderControls();
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  running = true;
  loop(++loopId);
}

function closeCamera() {
  running = false;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
}

// Each open starts a new loop id; a callback left over from an earlier
// open (same video element) sees a stale id and stops, so only one runs.
let loopId = 0;
function loop(id) {
  if (!running || id !== loopId) return;
  const next = (meta) => { if (running && id === loopId) { onFrame(meta); loop(id); } };
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback((now, meta) => next(meta));
  else requestAnimationFrame(() => next(null));
}

function onFrame(meta) {
  if (!video.videoWidth) return;
  const w = video.videoWidth, h = video.videoHeight;
  // Time the frame by when the camera captured it, not when we got round to
  // it: processing delays would otherwise smear the phase timings.
  let ts = meta?.captureTime ?? meta?.expectedDisplayTime ?? performance.now();
  if (ts <= lastTs) ts = lastTs + 1;
  lastTs = ts;
  const res = landmarker.detectForVideo(video, ts);
  const pose = res.landmarks?.[0];
  const world = res.worldLandmarks?.[0];

  const frame = { t: ts / 1000, w, h, p: null };
  if (pose) {
    frame.p = {};
    for (const [name, i] of Object.entries(IDX)) {
      frame.p[name] = [pose[i].x, pose[i].y, pose[i].visibility ?? 0, world ? world[i].z : NaN];
    }
  }
  live.push(frame);
  // The first few frames on a cold start can take seconds (GPU shader setup),
  // which would leave a hole at the start of a set. Allow Start once frames flow.
  if (!rec && live.length >= 10 && $("record").disabled) $("record").disabled = false;
  while (live.length && live[0].t < frame.t - LIVE_KEEP_S) live.shift();
  if (rec) rec.push({ ...frame, t: frame.t - recStart });

  draw(pose, w, h);
  updateReadout(frame);
}

function draw(pose, w, h) {
  const c = $("view");
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext("2d");
  // Front camera: show it like a mirror. Landmarks stay in camera coordinates.
  ctx.setTransform(mirrored ? -1 : 1, 0, 0, 1, mirrored ? w : 0, 0);
  ctx.drawImage(video, 0, 0, w, h);
  if (!pose) return;
  const s = Math.max(w, h) / 360;
  const seg = (a, b, color, width) => {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(pose[a].x * w, pose[a].y * h); ctx.lineTo(pose[b].x * w, pose[b].y * h); ctx.stroke();
  };
  for (const [a, b] of DRAW) seg(a, b, "rgba(255,255,255,0.9)", 2 * s);
  const side = est.side ?? pickVisibleSide(pose);
  const [hp, kn, an] = side === "left" ? [23, 25, 27] : [24, 26, 28];
  seg(hp, kn, "#d62728", 3 * s); seg(kn, an, "#d62728", 3 * s);
  ctx.fillStyle = "#d62728";
  for (const i of [hp, kn, an]) { ctx.beginPath(); ctx.arc(pose[i].x * w, pose[i].y * h, 3.5 * s, 0, 7); ctx.fill(); }
}

function pickVisibleSide(pose) {
  const v = (k, a) => Math.min(pose[k].visibility ?? 0, pose[a].visibility ?? 0);
  return v(25, 27) >= v(26, 28) ? "left" : "right";
}

// Knee angle for one frame, with the camera-angle correction from the latest analysis.
function frameAngle(frame) {
  if (!frame.p) return null;
  const side = est.side ?? (Math.min(frame.p.left_knee[2], frame.p.left_ankle[2]) >= Math.min(frame.p.right_knee[2], frame.p.right_ankle[2]) ? "left" : "right");
  const [hip, knee, ankle] = JOINTS.map((j) => frame.p[`${side}_${j}`]);
  if (Math.min(knee[2], ankle[2]) <= VIS_MIN) return null;
  const P = (q) => [q[0] * frame.w, q[1] * frame.h];
  const [H, K, A] = [P(hip), P(knee), P(ankle)];
  const tx = (H[0] - K[0]) / est.view, ty = H[1] - K[1], sx = (A[0] - K[0]) / est.view, sy = A[1] - K[1];
  const c = (tx * sx + ty * sy) / (Math.hypot(tx, ty) * Math.hypot(sx, sy));
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

function updateReadout(frame) {
  const a = frameAngle(frame);
  if (a === null) {
    $("angle").textContent = "--";
    shownAngle = null;
  } else {
    shownAngle = shownAngle === null ? a : shownAngle + 0.5 * (a - shownAngle);
    $("angle").textContent = `${Math.round(shownAngle)}°`;
  }

  if (!frame.p) $("hint").textContent = "Can't see you. Step back so your whole body is in frame.";
  else if (a === null) $("hint").textContent = "Can't see your knees and ankles clearly.";
  else if (!rec) $("hint").textContent = "Tap Start while standing, then do your set.";
  else $("hint").textContent = "";

  const now = performance.now();
  if (now - lastUpdate < UPDATE_MS) return;
  lastUpdate = now;
  const frames = rec && rec.length > 60 ? rec : live;
  const r = analyze(framesToColumns(frames));
  if (r && Number.isFinite(r.ka.view)) est = { side: r.ka.side, view: r.ka.view };
  if (rec && r) $("reps").textContent = String(r.rows.length);
}

// ---- recording ----
function toggleRecord() {
  if (!rec) {
    rec = [];
    recStart = lastTs / 1000;
    $("record").textContent = "Stop";
    $("reps").textContent = "0";
    renderControls(); // camera can't change mid-set
    return;
  }
  const frames = rec;
  rec = null;
  $("record").textContent = "Start";
  closeCamera();
  showResults(frames);
}

// ---- results ----
const sec = (x) => x.toFixed(1);
const kneeText = (row) => {
  if (!Number.isFinite(row.knee)) return "?";
  if (row.uncertain) {
    const [lo, hi] = [row.knee, row.kneeCheck].sort((a, b) => a - b);
    return `${Math.round(lo)}-${Math.round(hi)}°`;
  }
  return `${Math.round(row.knee)}°`;
};

function showResults(frames) {
  window.squatLastFrames = frames; // for tests and debugging
  const result = frames.length >= 30 ? analyze(framesToColumns(frames)) : null;
  lastResult = result;
  show("results");
  const body = $("res-table").querySelector("tbody");
  body.innerHTML = "";
  $("res-table").querySelector("tfoot")?.remove();
  const chart = $("chart");

  if (!result || !result.rows.length) {
    $("res-title").textContent = "No reps found";
    $("res-avg").textContent = !result
      ? "The clip was too short to analyze."
      : "A rep counts once your hips drop by at least 15% of your leg length. Check that your whole body stays in frame.";
    $("res-table").hidden = true;
    $("res-note").textContent = "";
    $("save-chart").hidden = !result;
    chart.hidden = !result;
    if (result) drawReport(chart, result, chartWidth());
    return;
  }
  $("res-table").hidden = false;
  $("save-chart").hidden = false;
  chart.hidden = false;

  const n = result.rows.length;
  $("res-title").textContent = `${n} rep${n === 1 ? "" : "s"}`;
  const timed = result.rows.filter((r) => r.complete).length;
  $("res-avg").textContent = result.avg
    ? `Average of ${timed} timed rep${timed === 1 ? "" : "s"}: ${sec(result.avg[0])} s down, ${sec(result.avg[1])} s pause, ${sec(result.avg[2])} s up.`
    : "No rep was filmed from start to finish, so none could be timed.";

  for (const row of result.rows) {
    const tr = document.createElement("tr");
    const timing = row.complete
      ? row.durations.map((d) => `<td>${sec(d)}</td>`).join("")
      : `<td class="cut" colspan="3">cut off</td>`;
    tr.innerHTML = `<td>${row.n}</td>${timing}<td>${kneeText(row)}</td>`;
    body.appendChild(tr);
  }
  if (result.avg && timed > 1) {
    const foot = document.createElement("tfoot");
    const knees = result.rows.map((r) => r.knee).filter(Number.isFinite);
    foot.innerHTML = `<tr><td>Avg</td>${result.avg.map((d) => `<td>${sec(d)}</td>`).join("")}` +
      `<td>${knees.length ? Math.round(knees.reduce((a, b) => a + b, 0) / knees.length) + "°" : ""}</td></tr>`;
    $("res-table").appendChild(foot);
  }

  const ka = result.ka;
  let note = `Times are in seconds. Knee is the smallest knee angle in the rep, measured on your ${ka.side} leg; `;
  note += ka.viewDeg < 10 ? "the camera was close to side-on." : `the camera was about ${Math.round(ka.viewDeg)}° from side-on.`;
  if (result.rows.some((r) => r.uncertain)) note += " A range means two ways of measuring the angle disagreed at the bottom of that rep.";
  if (result.rows.some((r) => !r.complete)) note += " A rep is cut off when it was already moving as filming started or stopped.";
  $("res-note").textContent = note;

  drawReport(chart, result, chartWidth());
}

const chartWidth = () => Math.min(640, document.documentElement.clientWidth) - 32 - 2;

async function saveChart() {
  const blob = await new Promise((r) => $("chart").toBlob(r, "image/png"));
  const name = `squat-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.png`;
  const file = new File([blob], name, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- wiring ----
$("open-camera").addEventListener("click", openCamera);
$("close-camera").addEventListener("click", () => { rec = null; closeCamera(); show("home"); });
$("record").addEventListener("click", toggleRecord);
$("flip").addEventListener("click", flipCamera);
$("zoom").addEventListener("change", setZoom);
$("zoom").addEventListener("input", () => { $("zoom-value").textContent = `${(+$("zoom").value).toFixed(1)}×`; });
$("new-set").addEventListener("click", openCamera);
$("save-chart").addEventListener("click", saveChart);
window.addEventListener("resize", () => { if (lastResult && !$("results").hidden) drawReport($("chart"), lastResult, chartWidth()); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
