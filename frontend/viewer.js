// 3D viewer: the uploaded video and a 3D body side by side on one timeline.
// ES module (loaded on demand by app.js), using the vendored three.js r160.
//
// Data: /files/<name>/pose.json (src/recon_export.py): metres, y up, floor
// at y = 0, lifter facing +z, +x = the lifter's left. One frame per 1/30 s.

import * as THREE from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";

const BODY_R = 0.035;   // bone radius, metres
const JOINT_R = 0.045;
const HEAD_R = 0.11;
const TARGET_Y = 0.85;  // what the camera looks at (about hip height)
const DIST = 3.4;       // camera distance for the presets
const FAR_OPACITY = 0.4;

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Mount the viewer into `root`. Returns a cleanup function.
// start: seconds to open at; view: "camera" | "side" | "front" (default camera).
export function mountViewer(root, { pose, results, videoUrl, start = 0, view = null }) {
  const depthGoal = results.settings.depth;
  const fps = 1 / (pose.t[1] - pose.t[0]);
  const t0 = pose.t[0];
  const J = Object.fromEntries(pose.joints.map((n, i) => [n, i]));
  const near = pose.camera.side;  // the camera's side of the lifter is the measured one
  const side = pose.measured_side;
  const duration = pose.t[pose.t.length - 1];

  root.innerHTML = `
    <div class="viewer">
      <div class="v-pane v-video">
        <video playsinline muted preload="auto" src="${videoUrl}"></video>
        <div class="v-novideo" hidden>This browser can't play this video file (often iPhone HEVC .MOV
          outside Safari). The 3D view still plays.</div>
      </div>
      <div class="v-pane v-3d">
        <div class="v-label" hidden></div>
        <div class="v-views" role="group" aria-label="Camera">
          <button data-view="camera" class="on">Your camera</button>
          <button data-view="side">Side</button>
          <button data-view="front">Front</button>
          <button data-view="free">Free</button>
        </div>
      </div>
    </div>
    <div class="panel v-controls">
      <div class="v-row">
        <button class="btn v-play" aria-label="Play">▶</button>
        <span class="v-time">0.0 s</span>
        <span class="v-phase muted"></span>
        <span class="v-spacer"></span>
        <label class="v-rate small muted">Speed
          <select><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option></select>
        </label>
      </div>
      <div class="v-scrub">
        <div class="v-track">${phaseStrip(results, duration)}</div>
        <input type="range" min="0" max="${duration}" step="0.01" value="0" aria-label="Time">
      </div>
      <div class="v-reps">${pose.reps.map((r) => `<button class="btn secondary" data-t="${Math.max(0, r.start - 0.5)}">Rep ${r.n}</button>`).join("")}</div>
      <p class="small muted v-note">${esc(pose.note)} Knee angle shown is the ${esc(side)} leg's, as in the report.</p>
    </div>`;

  const video = root.querySelector("video");
  const box = root.querySelector(".v-3d");
  const label = root.querySelector(".v-label");
  const scrub = root.querySelector("input[type=range]");
  const playBtn = root.querySelector(".v-play");
  const timeEl = root.querySelector(".v-time");
  const phaseEl = root.querySelector(".v-phase");

  // ---------- clock: the video if it plays, else our own ----------
  // `pending` holds the start time until the video can seek (or turns out not to play).
  let useVideo = true, ownTime = start, ownPlaying = false, ownLast = 0, rate = 1;
  let pending = start || null;
  video.addEventListener("error", () => {
    useVideo = false;
    if (pending != null) { ownTime = pending; pending = null; }
    root.querySelector(".v-novideo").hidden = false;
    video.hidden = true;
  });
  video.addEventListener("loadedmetadata", () => {
    if (pending != null) { video.currentTime = pending; pending = null; }
  }, { once: true });
  const now = () => (pending != null ? pending : useVideo ? video.currentTime : ownTime);
  const playing = () => (useVideo ? !video.paused && !video.ended : ownPlaying);
  const seek = (t) => {
    t = Math.max(0, Math.min(duration, t));
    pending = null;
    if (useVideo) video.currentTime = t; else ownTime = t;
  };
  const setPlaying = (on) => {
    if (useVideo) { on ? video.play().catch(() => {}) : video.pause(); }
    else { ownPlaying = on; ownLast = performance.now(); }
  };
  playBtn.addEventListener("click", () => setPlaying(!playing()));
  scrub.addEventListener("input", () => { setPlaying(false); seek(+scrub.value); });
  root.querySelector(".v-rate select").addEventListener("change", (e) => {
    rate = +e.target.value; video.playbackRate = rate;
  });
  root.querySelectorAll(".v-reps button").forEach((b) => b.addEventListener("click", () => { seek(+b.dataset.t); setPlaying(true); }));

  // ---------- scene ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  box.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, TARGET_Y, 0);
  controls.enableDamping = true;
  controls.minDistance = 1.2;
  controls.maxDistance = 8;
  controls.maxPolarAngle = Math.PI * 0.55;  // don't go far under the floor

  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(2, 4, 3);
  scene.add(sun);

  const grid = new THREE.GridHelper(4, 16);
  scene.add(grid);

  const colors = {};
  const mats = {};
  const applyTheme = () => {
    for (const k of ["ecc", "pause", "con", "muted", "ok", "bad", "surface", "grid", "text"]) {
      colors[k] = new THREE.Color(css("--" + k) || "#888");
    }
    scene.background = colors.surface;
    grid.material.color = colors.grid;
    grid.material.vertexColors = false;
    for (const m of Object.values(mats)) m.needsUpdate = true;
  };
  const dark = matchMedia("(prefers-color-scheme: dark)");
  dark.addEventListener("change", applyTheme);
  applyTheme();

  // One material per (near/far): colour changes with the phase each frame.
  const mat = (far) => new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05,
    transparent: far, opacity: far ? FAR_OPACITY : 1 });
  mats.near = mat(false); mats.far = mat(true); mats.head = mat(false);

  const isNear = (name) => name === "head" || name.startsWith(near + "_");
  const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 14);
  const unitSph = new THREE.SphereGeometry(1, 18, 12);
  const bones = pose.bones.map(([a, b]) => {
    const m = new THREE.Mesh(unitCyl, isNear(a) && isNear(b) ? mats.near : mats.far);
    scene.add(m);
    return { a: J[a], b: J[b], m };
  });
  const joints = pose.joints.map((name, i) => {
    const head = name === "head";
    const m = new THREE.Mesh(unitSph, head ? mats.head : isNear(name) ? mats.near : mats.far);
    m.scale.setScalar(head ? HEAD_R : JOINT_R);
    scene.add(m);
    return { i, m, name };
  });

  // Knee angle arc on the measured leg, plus a horizontal "knee height" line.
  const arcMat = new THREE.LineBasicMaterial({ depthTest: false });
  const arc = new THREE.Line(new THREE.BufferGeometry(), arcMat);
  arc.renderOrder = 2;
  scene.add(arc);
  const levelMat = new THREE.LineDashedMaterial({ dashSize: 0.04, gapSize: 0.03, transparent: true, opacity: 0.6 });
  const level = new THREE.Line(new THREE.BufferGeometry(), levelMat);
  scene.add(level);

  const up = new THREE.Vector3(0, 1, 0);
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), mid = new THREE.Vector3(), dir = new THREE.Vector3();
  const P = (f, i) => new THREE.Vector3(...f.j[i]);

  function drawFrame(f) {
    const visible = !!f;
    for (const o of [...bones, ...joints]) o.m.visible = visible;
    arc.visible = level.visible = visible;
    label.hidden = !visible || f.knee == null;
    if (!visible) { phaseEl.textContent = "no body found"; return; }

    const phaseColor = f.phase ? colors[{ eccentric: "ecc", pause: "pause", concentric: "con" }[f.phase]] : colors.muted;
    for (const m of Object.values(mats)) m.color = phaseColor;
    phaseEl.textContent = f.phase ? `rep ${f.rep} · ${{ eccentric: "down", pause: "pause", concentric: "up" }[f.phase]}` : "";

    for (const b of bones) {
      va.fromArray(f.j[b.a]); vb.fromArray(f.j[b.b]);
      mid.addVectors(va, vb).multiplyScalar(0.5);
      dir.subVectors(vb, va);
      const len = dir.length();
      b.m.position.copy(mid);
      b.m.scale.set(BODY_R, len, BODY_R);
      b.m.quaternion.setFromUnitVectors(up, dir.normalize());
    }
    for (const o of joints) {
      o.m.position.fromArray(f.j[o.i]);
      // Low-confidence joints (hidden from the camera) draw smaller.
      const c = f.c[o.i] ?? 0;
      if (o.name !== "head") o.m.scale.setScalar(JOINT_R * (c < 0.5 ? 0.6 : 1));
    }

    // Arc from shin to thigh direction around the measured knee.
    const hip = P(f, J[`${side}_hip`]), knee = P(f, J[`${side}_knee`]), ankle = P(f, J[`${side}_ankle`]);
    const u = hip.clone().sub(knee).normalize(), w = ankle.clone().sub(knee).normalize();
    const ang = u.angleTo(w);
    const axis = new THREE.Vector3().crossVectors(w, u).normalize();
    const pts = [];
    for (let k = 0; k <= 24; k++) pts.push(knee.clone().add(w.clone().applyAxisAngle(axis, (ang * k) / 24).multiplyScalar(0.14)));
    arc.geometry.setFromPoints(pts);
    const deep = f.knee != null && f.knee <= depthGoal;
    arcMat.color = deep ? colors.ok : colors.text;

    level.geometry.setFromPoints([new THREE.Vector3(-0.5, knee.y, knee.z), new THREE.Vector3(0.5, knee.y, knee.z)]);
    level.computeLineDistances();
    levelMat.color = colors.muted;

    if (f.knee != null) {
      const s = knee.clone().add(u.clone().add(w).normalize().multiplyScalar(-0.22)).project(camera);
      const r = box.getBoundingClientRect();
      label.style.left = `${((s.x + 1) / 2) * r.width}px`;
      label.style.top = `${((1 - s.y) / 2) * r.height}px`;
      label.textContent = `${Math.round(f.knee)}°`;
      label.classList.toggle("deep", deep);
    }
  }

  // ---------- camera presets ----------
  const camDir = new THREE.Vector3(...pose.camera.dir).normalize();
  const sideX = near === "left" ? 1 : -1;
  const presets = {
    camera: camDir.clone().multiplyScalar(DIST).setY(TARGET_Y + 0.1),
    side: new THREE.Vector3(sideX * DIST, TARGET_Y + 0.1, 0),
    front: new THREE.Vector3(0, TARGET_Y + 0.25, DIST),
  };
  let tween = null;
  const goTo = (name) => {
    root.querySelectorAll(".v-views button").forEach((b) => b.classList.toggle("on", b.dataset.view === name));
    if (name === "free") return;
    tween = { from: camera.position.clone(), to: presets[name], start: performance.now() };
  };
  root.querySelectorAll(".v-views button").forEach((b) => b.addEventListener("click", () => goTo(b.dataset.view)));
  const first = presets[view] ? view : "camera";
  camera.position.copy(presets[first]);
  root.querySelectorAll(".v-views button").forEach((b) => b.classList.toggle("on", b.dataset.view === first));
  controls.addEventListener("start", () => {
    tween = null;
    root.querySelectorAll(".v-views button").forEach((b) => b.classList.toggle("on", b.dataset.view === "free"));
  });

  // ---------- size + loop ----------
  const resize = () => {
    const r = box.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(r.height, 1);
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(box);
  resize();

  let raf = 0;
  const loop = (ms) => {
    raf = requestAnimationFrame(loop);
    if (!useVideo && ownPlaying) {
      ownTime += ((ms - ownLast) / 1000) * rate;
      ownLast = ms;
      if (ownTime >= duration) { ownTime = duration; ownPlaying = false; }
    }
    if (tween) {
      const k = Math.min(1, (ms - tween.start) / 500), e = k * k * (3 - 2 * k);
      camera.position.lerpVectors(tween.from, tween.to, e);
      if (k >= 1) tween = null;
    }
    controls.update();
    const t = now();
    const idx = Math.max(0, Math.min(pose.frames.length - 1, Math.round((t - t0) * fps)));
    drawFrame(pose.frames[idx]);  // every tick: the camera may move even when paused
    if (document.activeElement !== scrub) scrub.value = t;
    timeEl.textContent = `${t.toFixed(1)} s`;
    playBtn.textContent = playing() ? "❚❚" : "▶";
    playBtn.setAttribute("aria-label", playing() ? "Pause" : "Play");
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    dark.removeEventListener("change", applyTheme);
    video.pause();
    video.removeAttribute("src");
    video.load();
    controls.dispose();
    renderer.dispose();
    unitCyl.dispose(); unitSph.dispose();
  };
}

// Coloured phase segments under the scrubber, from results.json's phases.
function phaseStrip(results, duration) {
  const css = { eccentric: "ecc", pause: "pause", concentric: "con" };
  return results.phases.filter((p) => p.t0 != null && p.t1 > p.t0).map((p) =>
    `<i style="left:${(p.t0 / duration) * 100}%;width:${((p.t1 - p.t0) / duration) * 100}%;background:var(--${css[p.phase]})"></i>`).join("");
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
