import { FilesetResolver, PoseLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/vision_bundle.mjs";
import { analyze, framesToColumns, VIS_MIN } from "./pipeline.js";
import { drawReport, drawReportImage } from "./chart.js";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm";
// "heavy" matches the Python pipeline and runs smoothly on recent phones.
// ?model=full is lighter, for older phones.
const MODEL_NAME = new URLSearchParams(location.search).get("model") === "full" ? "full" : "heavy";
const MODEL_MB = MODEL_NAME === "heavy" ? 30 : 9;
const MODEL = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${MODEL_NAME}/float16/1/pose_landmarker_${MODEL_NAME}.task`;
const IDX = { left_hip: 23, right_hip: 24, left_knee: 25, right_knee: 26, left_ankle: 27, right_ankle: 28 };
// Points kept per frame for drawing the skeleton on the saved video.
const DRAW_PTS = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
const DRAW = [[11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30]];
const MUXER = "https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/build/mp4-muxer.mjs";
const OUT_FPS = 30;
const PHASE_COLORS = { down: "#d62728", pause: "#2ca02c", up: "#9467bd" };
const FONT = 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

const $ = (id) => document.getElementById(id);
const show = (id) => {
  for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== id;
  window.scrollTo(0, 0);
};

let landmarker = null;
let stream = null, running = false, wakeLock = null;
let lastTs = 0, seen = 0, rec = null, recStart = 0;
let lastResult = null;
const video = $("preview");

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
// The preview is the camera feed itself, so it stays smooth. Pose runs on the
// side and never holds up what you see.
let mirrored = false;          // front camera: preview shown mirrored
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
  video.srcObject = stream;
  video.classList.toggle("mirror", mirrored);
  $("overlay").classList.toggle("mirror", mirrored);
  $("overlay").getContext("2d").clearRect(0, 0, $("overlay").width, $("overlay").height);
  await video.play();
  seen = 0;
  if (!rec) $("record").disabled = true; // until pose frames flow (see onFrame)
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
    const facing = l.includes("front") || l.includes("user") ? "user" : "environment";
    return { id: d.deviceId, label: d.label, facing };
  });
}

function renderControls() {
  const box = $("lenses");
  box.innerHTML = "";
  const named = cameras.filter((c) => c.facing === "environment")
    .map((c) => ({ ...c, name: lensName(c) })).filter((c) => c.name);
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
  const flip = $("flip");
  flip.hidden = !(cameras.some((c) => c.facing === "user") && cameras.length > 1);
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
    setHint(`Couldn't switch camera: ${e.message}`);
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
}

async function openCamera() {
  $("home-status").textContent = `Starting camera. The first time, the pose model (${MODEL_MB} MB) downloads too.`;
  $("open-camera").disabled = true;
  try {
    await Promise.all([startStream({ facingMode: "environment" }), loadModel()]);
    await listCameras(); // labels are only available after camera permission
    const id = stream.getVideoTracks()[0].getSettings?.().deviceId;
    const cam = cameras.find((c) => c.id === id);
    if (cam) {
      currentId = cam.id; mirrored = cam.facing === "user";
      video.classList.toggle("mirror", mirrored); $("overlay").classList.toggle("mirror", mirrored);
    }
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
  $("record").textContent = "Start";
  $("record").disabled = true;
  setHint("");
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
  video.srcObject = null;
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

  const frame = { t: ts / 1000, w, h, p: null, d: null };
  if (pose) {
    frame.p = {};
    for (const [name, i] of Object.entries(IDX)) {
      frame.p[name] = [pose[i].x, pose[i].y, pose[i].visibility ?? 0, world ? world[i].z : NaN];
    }
    frame.d = DRAW_PTS.flatMap((i) => [pose[i].x, pose[i].y]);
  }
  seen++;
  // The first few frames on a cold start can take seconds (GPU shader setup),
  // which would leave a hole at the start of a set. Allow Start once frames flow.
  if (!rec && seen >= 10 && $("record").disabled) $("record").disabled = false;
  if (rec) rec.push({ ...frame, t: frame.t - recStart });
  drawLive(frame);
  updateHint(frame);
}

// Live skeleton: a see-through layer over the camera feed. Only the lines are
// redrawn, so the preview itself stays smooth.
function drawLive(frame) {
  const c = $("overlay");
  if (c.width !== frame.w || c.height !== frame.h) { c.width = frame.w; c.height = frame.h; }
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  if (frame.d) drawSkeleton(ctx, frame.d, frame.w, frame.h, visibleSide(frame.p));
}

function visibleSide(p) {
  const v = (s) => Math.min(p[`${s}_knee`][2], p[`${s}_ankle`][2]);
  return v("left") >= v("right") ? "left" : "right";
}

function legVisible(p) {
  const v = (s) => Math.min(p[`${s}_knee`][2], p[`${s}_ankle`][2]);
  return Math.max(v("left"), v("right")) > VIS_MIN;
}

const clock = (secs) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;

function setHint(text) {
  const el = $("hint");
  if (el.textContent !== text) el.textContent = text;
}

function updateHint(frame) {
  if (!frame.p) setHint("Can't see you. Step back so your whole body is in frame.");
  else if (!legVisible(frame.p)) setHint("Can't see your knees and ankles clearly.");
  else if (rec) setHint(`Recording ${clock(lastTs / 1000 - recStart)}`);
  else setHint("Tap Start while standing, then do your set.");
}

// ---- recording ----
// The camera feed is recorded directly (the phone's hardware encoder, cheap).
// The tracking is added after Stop (see renderTracked).
let recorder = null, chunks = [], recorderStart = 0;

function pickVideoType() {
  if (!window.MediaRecorder) return null;
  for (const t of ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

function makeRecorder(src) {
  const type = pickVideoType();
  if (type === null) return null;
  try {
    return new MediaRecorder(src, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 6_000_000 });
  } catch {
    return null;
  }
}

function startRecorder() {
  recorder = makeRecorder(stream);
  if (!recorder) return; // no video then; the analysis still works
  chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  // One piece, no timeslice: iPhone builds a timeslice recording out of
  // fragments, and the result can report the wrong length and seek badly
  // (a 22 s set came out as a 10 s video).
  recorder.start();
  recorderStart = performance.now() / 1000;
}

function stopRecorder(r, parts) {
  if (!r || r.state === "inactive") return Promise.resolve(null);
  return new Promise((resolve) => {
    r.onstop = () => resolve(parts.length ? new Blob(parts, { type: r.mimeType || "video/mp4" }) : null);
    r.stop();
  });
}

async function toggleRecord() {
  if (!rec) {
    rec = [];
    recStart = lastTs / 1000;
    $("record").textContent = "Stop";
    renderControls(); // camera can't change mid-set
    startRecorder();
    return;
  }
  const frames = rec;
  $("record").disabled = true;
  const blob = await stopRecorder(recorder, chunks);
  // Video time 0 is when the recorder started; landmark times count from Start.
  const offset = recorder ? recorderStart - recStart : 0;
  rec = null;
  $("record").textContent = "Start";
  closeCamera();
  showResults(frames, blob, offset);
}

// ---- tracked video ----
// Replays the recording once, drawing the skeleton and a box with the knee
// angle, rep and phase onto each frame, and records that. No pose model here:
// it reuses the landmarks from filming and the final (view-corrected) angles,
// so the numbers match the report. Takes about as long as the set.
let renderToken = 0;

function lowerBound(arr, t) {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].t < t) lo = m + 1; else hi = m; }
  return lo;
}

function overlayAt(result, tau) {
  const t = result.sig.t;
  let angle = NaN;
  if (t.length && tau >= t[0] && tau <= t[t.length - 1]) {
    const k = Math.min(t.length - 2, Math.max(0, Math.floor((tau - t[0]) / (t[1] - t[0]))));
    const f = (tau - t[k]) / (t[k + 1] - t[k]);
    angle = result.ka.knee[k] + f * (result.ka.knee[k + 1] - result.ka.knee[k]);
  }
  let rep = null, phase = null;
  for (const row of result.rows) {
    const r = row.rep;
    if (tau >= t[r.start] && tau <= t[r.end]) {
      rep = row.n;
      phase = tau < t[r.pauseStart] ? "down" : tau < t[r.pauseEnd] ? "pause" : "up";
    }
  }
  const done = result.rows.filter((row) => t[row.rep.end] < tau).length;
  return { angle, rep, phase, done };
}

function drawSkeleton(ctx, d, w, h, side) {
  const s = Math.max(w, h) / 360;
  const P = (i) => { const k = DRAW_PTS.indexOf(i); return [d[2 * k] * w, d[2 * k + 1] * h]; };
  const seg = (a, b, color, width) => {
    const [ax, ay] = P(a), [bx, by] = P(b);
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  };
  for (const [a, b] of DRAW) seg(a, b, "rgba(255,255,255,0.9)", 2 * s);
  const [hp, kn, an] = side === "left" ? [23, 25, 27] : [24, 26, 28];
  seg(hp, kn, "#d62728", 3 * s); seg(kn, an, "#d62728", 3 * s);
  ctx.fillStyle = "#d62728";
  for (const i of [hp, kn, an]) { const [x, y] = P(i); ctx.beginPath(); ctx.arc(x, y, 3.5 * s, 0, 7); ctx.fill(); }
}

function drawBox(ctx, w, h, o) {
  const u = Math.min(w, h) / 100;
  const pad = 2.5 * u, x = 3 * u, y = 3 * u, bw = 40 * u, bh = 25 * u;
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fillRect(x, y, bw, bh);
  ctx.strokeStyle = "#000"; ctx.lineWidth = Math.max(1, 0.4 * u);
  ctx.strokeRect(x, y, bw, bh);
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000"; ctx.font = `700 ${12 * u}px ${FONT}`;
  ctx.fillText(Number.isFinite(o.angle) ? `${Math.round(o.angle)}°` : "--", x + pad, y + 13.5 * u);
  ctx.fillStyle = "#555"; ctx.font = `${4.2 * u}px ${FONT}`;
  ctx.fillText("knee", x + pad, y + 19 * u);
  ctx.font = `600 ${4.6 * u}px ${FONT}`;
  if (o.rep) {
    ctx.fillStyle = PHASE_COLORS[o.phase];
    ctx.fillRect(x + pad, y + bh - pad - 3.6 * u, 3.6 * u, 3.6 * u);
    ctx.fillStyle = "#000";
    ctx.fillText(`Rep ${o.rep}  ${o.phase}`, x + pad + 5.4 * u, y + bh - pad);
  } else {
    ctx.fillStyle = "#000";
    ctx.fillText(`Reps ${o.done}`, x + pad, y + bh - pad);
  }
}

async function renderTracked(rawBlob, frames, result, offset, onProgress, token) {
  const src = document.createElement("video");
  src.muted = true; src.playsInline = true; src.preload = "auto";
  // Kept in the page (iPhone only decodes videos that are in it), but invisible.
  src.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(src);
  const url = URL.createObjectURL(rawBlob);
  src.src = url;
  try {
    await new Promise((ok, fail) => { src.onloadeddata = ok; src.onerror = () => fail(new Error("can't read the recording")); });
    const w = src.videoWidth, h = src.videoHeight;
    const canvas = $("render-canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    const side = result?.ka.side ?? "left";
    const lastT = frames.length ? frames[frames.length - 1].t - offset : 0;
    const dur = Number.isFinite(src.duration) && src.duration > 0 ? src.duration : lastT;

    const paint = (mediaTime) => {
      const tau = mediaTime + offset; // landmark time
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(src, 0, 0, w, h);
      const i = lowerBound(frames, tau);
      const near = [frames[i - 1], frames[i]].filter(Boolean)
        .sort((a, b) => Math.abs(a.t - tau) - Math.abs(b.t - tau))[0];
      if (near?.d && Math.abs(near.t - tau) < 0.2) drawSkeleton(ctx, near.d, w, h, side);
      if (result) drawBox(ctx, w, h, overlayAt(result, tau));
    };

    const exact = await encodeFrameByFrame(src, canvas, paint, dur, onProgress, token);
    if (exact !== undefined) return exact;
    return await encodeRealtime(src, canvas, paint, dur, onProgress, token);
  } finally {
    URL.revokeObjectURL(url);
    src.remove();
  }
}

// Steady 30 fps: step through the recording one frame time at a time, draw,
// and hand each picture to the video encoder with its exact timestamp. How
// fast the phone gets through it doesn't change how the result plays.
// Returns undefined if this browser can't encode video this way.
async function encodeFrameByFrame(src, canvas, paint, dur, onProgress, token) {
  if (!window.VideoEncoder || !window.VideoFrame || !(dur > 0)) return undefined;
  const { width: w, height: h } = canvas;
  let config = null;
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42002a", "avc1.42001f"]) {
    const c = { codec, width: w, height: h, bitrate: 6_000_000, framerate: OUT_FPS, avc: { format: "avc" } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) { config = c; break; } } catch {}
  }
  if (!config) return undefined;
  let lib;
  try { lib = await import(MUXER); } catch { return undefined; }
  const muxer = new lib.Muxer({
    target: new lib.ArrayBufferTarget(),
    video: { codec: "avc", width: w, height: h, frameRate: OUT_FPS },
    fastStart: "in-memory",
  });
  let failed = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failed = e; } });
  enc.configure(config);

  const n = Math.max(1, Math.floor(dur * OUT_FPS));
  for (let k = 0; k < n; k++) {
    if (token !== renderToken) { enc.close(); return null; }
    if (failed) throw failed;
    const t = Math.min(k / OUT_FPS, dur - 0.001);
    await seek(src, t);
    paint(t);
    const frame = new VideoFrame(canvas, { timestamp: Math.round((k * 1e6) / OUT_FPS), duration: Math.round(1e6 / OUT_FPS) });
    enc.encode(frame, { keyFrame: k % 60 === 0 });
    frame.close();
    while (enc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 5));
    if (k % 3 === 0) onProgress(k / n);
  }
  await enc.flush();
  enc.close();
  if (failed) throw failed;
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: "video/mp4" });
}

// Jump to time t and wait until that frame can be drawn. Safari can fire
// "seeked" a moment before the new picture is ready, so also wait for the
// next frame callback where there is one (with a short cap).
function seek(v, t) {
  return new Promise((ok) => {
    let done = false;
    const finish = () => { if (!done) { done = true; ok(); } };
    v.addEventListener("seeked", () => {
      if (v.requestVideoFrameCallback) { v.requestVideoFrameCallback(finish); setTimeout(finish, 60); }
      else finish();
    }, { once: true });
    v.currentTime = t;
    setTimeout(finish, 1500); // never hang on a seek that doesn't land
  });
}

// Fallback for browsers without the video encoder: play the recording and
// record the canvas as it's drawn (can stutter).
async function encodeRealtime(src, canvas, paint, dur, onProgress, token) {
  const out = makeRecorder(canvas.captureStream(OUT_FPS));
  if (!out) throw new Error("this browser can't record video");
  paint(0);
  const parts = [];
  out.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  out.start(1000);
  const draw = (t) => { paint(t); onProgress(Math.min(1, t / (dur || 1))); };
  if (src.requestVideoFrameCallback) {
    const step = (now, meta) => { if (token !== renderToken) return; draw(meta.mediaTime); src.requestVideoFrameCallback(step); };
    src.requestVideoFrameCallback(step);
  } else {
    const step = () => { if (token !== renderToken || src.ended) return; draw(src.currentTime); requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  await src.play();
  await new Promise((ok) => {
    src.addEventListener("ended", ok, { once: true });
    const check = setInterval(() => { if (token !== renderToken || src.ended) { clearInterval(check); ok(); } }, 200);
  });
  src.pause();
  if (token !== renderToken) { out.stop(); return null; }
  return await stopRecorder(out, parts);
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

let saveFiles = { video: null, report: null };  // ready before the Save tap (iPhone needs that)

function stampNow() {
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
}

function videoFile(blob, stamp) {
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  return new File([blob], `squat-${stamp}.${ext}`, { type: blob.type.split(";")[0] });
}

function updateSaveButton() {
  $("save").disabled = !saveFiles.video && !saveFiles.report;
}

function showResults(frames, rawBlob = null, offset = 0) {
  window.squatLastFrames = frames; // for tests and debugging
  const result = frames.length >= 30 ? analyze(framesToColumns(frames)) : null;
  lastResult = result;
  show("results");
  const stamp = stampNow();
  saveFiles = { video: null, report: null };
  $("save-status").textContent = "";
  $("save").hidden = !rawBlob && !result;
  updateSaveButton();

  // Video: add the tracking now, in the background; the report shows meanwhile.
  const vid = $("res-video");
  if (vid.src) URL.revokeObjectURL(vid.src);
  vid.removeAttribute("src"); vid.hidden = true;
  $("render-box").hidden = !rawBlob;
  if (rawBlob) {
    const token = ++renderToken;
    $("render-status").textContent = "Adding the tracking to your video...";
    renderTracked(rawBlob, frames, result, offset, (p) => {
      if (token === renderToken) $("render-status").textContent = `Adding the tracking to your video: ${Math.round(p * 100)}%`;
    }, token).catch(() => null).then((tracked) => {
      if (token !== renderToken) return;
      const blob = tracked ?? rawBlob; // fall back to the plain recording
      saveFiles.video = videoFile(blob, stamp);
      vid.src = URL.createObjectURL(blob);
      vid.hidden = false;
      $("render-box").hidden = true;
      if (!tracked) $("save-status").textContent = "Couldn't add the tracking, so the plain video is saved.";
      updateSaveButton();
    });
  }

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
    chart.hidden = !result;
    if (result) drawReport(chart, result, chartWidth());
    return;
  }
  $("res-table").hidden = false;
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
  if (result.rows.some((r) => !r.complete)) note += " A rep is cut off when the tracking lost you partway through, so it can't be timed.";
  $("res-note").textContent = note;

  drawReport(chart, result, chartWidth());

  // The report as one picture for Photos: summary, table, chart.
  const table = [["Rep", "Down", "Pause", "Up", "Knee"]];
  for (const row of result.rows) {
    table.push(row.complete
      ? [String(row.n), ...row.durations.map(sec), kneeText(row)]
      : [String(row.n), "cut off", "", "", kneeText(row)]);
  }
  const foot = $("res-table").querySelector("tfoot");
  if (foot) table.push([...foot.querySelectorAll("td")].map((td) => td.textContent));
  const img = document.createElement("canvas");
  drawReportImage(img, result, {
    title: $("res-title").textContent,
    date: new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" }),
    avg: $("res-avg").textContent,
    table, hasFoot: !!foot,
    note,
  });
  img.toBlob((b) => {
    if (b) saveFiles.report = new File([b], `squat-${stamp}-report.png`, { type: "image/png" });
    updateSaveButton();
  }, "image/png");
}

const chartWidth = () => Math.min(640, document.documentElement.clientWidth) - 32 - 2;

// Websites can't write to Photos directly: the share sheet's "Save" does it.
// share() must be called straight from the tap on iPhone, so the files are
// prepared beforehand, and nothing is awaited before this call.
function saveToPhotos() {
  const files = [saveFiles.video, saveFiles.report].filter(Boolean);
  if (!files.length) return;
  if (!saveFiles.video && !$("render-box").hidden) {
    $("save-status").textContent = "The video is still being made. Saving the report only.";
  }
  if (navigator.canShare?.({ files })) {
    navigator.share({ files }).then(
      () => { $("save-status").textContent = "Saved."; },
      (e) => { if (e.name !== "AbortError") download(files); });
    return;
  }
  download(files);
}

function download(files) {
  for (const f of files) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  $("save-status").textContent = "Downloaded.";
}

// ---- wiring ----
$("open-camera").addEventListener("click", openCamera);
$("close-camera").addEventListener("click", () => {
  if (recorder?.state === "recording") recorder.stop();
  rec = null; closeCamera(); show("home");
});
$("record").addEventListener("click", toggleRecord);
$("flip").addEventListener("click", flipCamera);
$("zoom").addEventListener("change", setZoom);
$("zoom").addEventListener("input", () => { $("zoom-value").textContent = `${(+$("zoom").value).toFixed(1)}×`; });
$("new-set").addEventListener("click", () => { renderToken++; openCamera(); });
$("save").addEventListener("click", saveToPhotos);
window.addEventListener("resize", () => { if (lastResult && !$("results").hidden) drawReport($("chart"), lastResult, chartWidth()); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
