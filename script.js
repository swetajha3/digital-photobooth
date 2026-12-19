"use strict";

/* ------------------------------------------------------------------ *
 *  Config
 * ------------------------------------------------------------------ */

// Each filter is a list of [operation, amount] pairs. They are turned into a
// CSS filter string for the live preview / canvas, and applied pixel-by-pixel
// on browsers that don't support CanvasRenderingContext2D.filter (older Safari).
//
// Booth filters also carry `fx`: print effects layered on top of the colour
// grade (grain, vignette, flash hotspot, light leak, faded blacks, tint, dust).
const FILTERS = {
  // — Booth specials —
  booth: {
    label: "Booth B&W", group: "booth",
    ops: [["grayscale", 1], ["contrast", 1.45], ["brightness", 1.05]],
    fx: { grain: 0.22, vignette: 0.5 },
  },
  flash: {
    label: "Flash", group: "booth",
    ops: [["brightness", 1.15], ["contrast", 1.3], ["saturate", 1.1]],
    fx: { flash: 0.4, vignette: 0.6 },
  },
  vintage: {
    label: "Vintage", group: "booth",
    ops: [["sepia", 0.45], ["contrast", 1.1], ["saturate", 0.8]],
    fx: { fade: "#3a2a1c", grain: 0.16, vignette: 0.4, dust: true },
  },
  leak: {
    label: "Light Leak", group: "booth",
    ops: [["saturate", 1.15], ["contrast", 1.05]],
    fx: { leak: 0.75, grain: 0.1 },
  },
  instant: {
    label: "Instant", group: "booth",
    ops: [["contrast", 0.9], ["saturate", 0.85], ["brightness", 1.06]],
    fx: { fade: "#24323a", tint: ["#f3cf98", 0.35], vignette: 0.25, grain: 0.08 },
  },

  // — Classic —
  normal: { label: "Original",  group: "classic", ops: [] },
  noir:   { label: "Noir",      group: "classic", ops: [["grayscale", 1], ["contrast", 1.3]] },
  warm:   { label: "Warm Film", group: "classic", ops: [["sepia", 0.25], ["saturate", 1.3]] },
  faded:  { label: "Faded",     group: "classic", ops: [["contrast", 0.85], ["brightness", 1.1], ["saturate", 0.75]] },
  sepia:  { label: "Sepia",     group: "classic", ops: [["sepia", 0.8]] },
  soft:   { label: "Soft",      group: "classic", ops: [["brightness", 1.1], ["saturate", 0.8]] },
  vivid:  { label: "Vivid",     group: "classic", ops: [["saturate", 1.45], ["contrast", 1.1]] },
};

const FILTER_GROUPS = [
  ["booth", "BOOTH SPECIALS"],
  ["classic", "CLASSICS"],
];

const STRIP_COLORS = {
  cream: { label: "Cream", bg: "#efe6d6", ink: "#3b322b" },
  ink:   { label: "Ink",   bg: "#1d1a17", ink: "#e8dfd2" },
  latte: { label: "Latte", bg: "#a88b6c", ink: "#1d1a17" },
  blush: { label: "Blush", bg: "#f2d6d3", ink: "#5a3a3a" },
  sage:  { label: "Sage",  bg: "#cfd8c4", ink: "#34402e" },
  sky:   { label: "Sky",   bg: "#cfdbe6", ink: "#2f3e4c" },
};

const PHOTO_RATIO = 4 / 3;

const cssFilter = (key) =>
  FILTERS[key].ops.length
    ? FILTERS[key].ops.map(([op, v]) => `${op}(${v})`).join(" ")
    : "none";

/* ------------------------------------------------------------------ *
 *  State
 * ------------------------------------------------------------------ */

const state = {
  frames: 0,
  filter: "instant",    // instant-film look by default
  timer: 3,
  mirror: true,
  sound: true,
  stripColor: "cream",
  caption: "Memory Booth",
  showDate: true,
  photos: [],          // raw (unfiltered) 4:3 canvases
  stream: null,
  cameraWanted: false, // user has turned the camera on at least once
  shooting: false,
  shootToken: 0,       // bumped to cancel an in-progress shoot
  gallery: [],         // every print taken this session (scrapbook)
  view: "strip",       // result page view: "strip" | "scrapbook"
  stripStyle: "instant", // result page strip: "instant" | "classic"
  stickers: [],        // magazine cutouts placed on the strip
};

/* ------------------------------------------------------------------ *
 *  DOM
 * ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);

const pages = document.querySelectorAll(".page");
const camera = $("camera");
const placeholder = $("camera-placeholder");
const cameraError = $("camera-error");
const enableCameraBtn = $("enable-camera");
const captureBtn = $("capture");
const continueBtn = $("continue");
const countdown = $("countdown");
const flash = $("flash");
const shotCounter = $("shot-counter");
const shotCurrent = $("shot-current");
const tray = $("shots-tray");
const finishPanel = $("finish-panel");
const boothHint = $("booth-hint");
const stripCanvas = $("strip-canvas");
const toast = $("toast");
const shutterLabel = $("shutter-label");
const flashWindow = $("flash-window");

/* ------------------------------------------------------------------ *
 *  Navigation
 * ------------------------------------------------------------------ */

function showPage(id) {
  const current = document.querySelector(".page:not([hidden])");
  if (current && current.id === "camera-section" && id !== "camera-section") {
    cancelShoot();
    stopCamera();
  }
  if (current && current.id === "result-section" && id !== "result-section") {
    freezeGallery();
  }

  pages.forEach((p) => (p.hidden = p.id !== id));
  window.scrollTo(0, 0);

  if (id === "camera-section") enterBooth();
  if (id === "result-section") {
    renderResult();
    selectedSticker = null;
    renderStickers();
  }
  if (id === "print-section") runPrintSequence();
}

document.querySelectorAll("[data-go]").forEach((btn) =>
  btn.addEventListener("click", () => showPage(btn.dataset.go))
);

$("start").addEventListener("click", () => showPage("grid-selection"));

/* ------------------------------------------------------------------ *
 *  Layout selection
 * ------------------------------------------------------------------ */

const strips = document.querySelectorAll(".strip-option");

strips.forEach((strip) => {
  strip.addEventListener("click", () => {
    strips.forEach((s) => {
      s.classList.toggle("selected", s === strip);
      s.setAttribute("aria-checked", String(s === strip));
    });
    state.frames = Number(strip.dataset.frames);
    continueBtn.disabled = false;
  });
});

continueBtn.addEventListener("click", () => {
  if (state.frames) showPage("camera-section");
});

/* ------------------------------------------------------------------ *
 *  Filters (two synced pickers: booth + result)
 * ------------------------------------------------------------------ */

// A small tile of grey noise, used for film grain on canvas and in CSS.
const noiseTile = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 160;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: c, url: c.toDataURL("image/png") };
})();

// CSS versions of the print effects, for the live camera, swatches and tray.
function fxLayers(fx) {
  if (!fx) return [];
  const layers = [];
  if (fx.fade) layers.push({ bg: fx.fade, blend: "lighten" });
  if (fx.tint) layers.push({ bg: fx.tint[0], blend: "soft-light", opacity: fx.tint[1] });
  if (fx.flash) {
    layers.push({
      bg: `radial-gradient(circle at 50% 42%, rgba(255,255,255,${fx.flash}), rgba(255,255,255,0) 55%)`,
      blend: "screen",
    });
  }
  if (fx.leak) {
    const a = fx.leak;
    layers.push({
      bg:
        `radial-gradient(circle at 0% 20%, rgba(255,90,40,${a}), rgba(255,170,60,${a / 2}) 30%, rgba(255,170,60,0) 65%),` +
        `radial-gradient(circle at 100% 100%, rgba(255,60,110,${a * 0.6}), rgba(255,60,110,0) 45%)`,
      blend: "screen",
    });
  }
  if (fx.vignette) {
    layers.push({ bg: `radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,${fx.vignette}) 100%)` });
  }
  if (fx.grain) {
    layers.push({ bg: `url(${noiseTile.url}) repeat`, size: "160px", blend: "overlay", opacity: fx.grain });
  }
  return layers;
}

function applyFxLayers(container, key) {
  container.querySelectorAll(".fx-layer").forEach((l) => l.remove());
  fxLayers(FILTERS[key].fx).forEach(({ bg, blend, opacity, size }) => {
    const layer = document.createElement("span");
    layer.className = "fx-layer";
    layer.style.background = bg;
    if (size) layer.style.backgroundSize = size;
    if (blend) layer.style.mixBlendMode = blend;
    if (opacity != null) layer.style.opacity = opacity;
    container.appendChild(layer);
  });
}

document.querySelectorAll("[data-filter-group]").forEach((group) => {
  FILTER_GROUPS.forEach(([groupKey, title]) => {
    const heading = document.createElement("p");
    heading.className = "filter-group-title";
    heading.textContent = title;
    const grid = document.createElement("div");
    grid.className = "filter-grid";

    Object.entries(FILTERS)
      .filter(([, f]) => f.group === groupKey)
      .forEach(([key, { label }]) => {
        const btn = document.createElement("button");
        btn.className = "filter-option";
        btn.dataset.filter = key;
        btn.innerHTML = `<span class="filter-preview"><span class="swatch-img"></span></span><span>${label}</span>`;
        btn.querySelector(".swatch-img").style.filter = cssFilter(key);
        applyFxLayers(btn.querySelector(".filter-preview"), key);
        btn.addEventListener("click", () => setFilter(key));
        grid.appendChild(btn);
      });

    group.append(heading, grid);
  });
});

function setFilter(key) {
  state.filter = key;
  document.querySelectorAll(".filter-option").forEach((b) => {
    const on = b.dataset.filter === key;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  const css = cssFilter(key);
  camera.style.filter = css;
  applyFxLayers($("camera-fx"), key);
  tray.querySelectorAll(".develop").forEach((dev) => {
    dev.querySelector("img").style.filter = css;
    applyFxLayers(dev, key);
  });
  if (!$("result-section").hidden) renderResult();
}

setFilter(state.filter);

/* ------------------------------------------------------------------ *
 *  Booth settings
 * ------------------------------------------------------------------ */

const timerButtons = document.querySelectorAll("#timer-options button");
timerButtons.forEach((btn) =>
  btn.addEventListener("click", () => {
    timerButtons.forEach((b) => b.classList.toggle("active", b === btn));
    state.timer = Number(btn.dataset.timer);
  })
);

$("mirror-toggle").addEventListener("change", (e) => {
  state.mirror = e.target.checked;
  camera.classList.toggle("mirrored", state.mirror);
});
camera.classList.toggle("mirrored", state.mirror);

$("sound-toggle").addEventListener("change", (e) => (state.sound = e.target.checked));

/* ------------------------------------------------------------------ *
 *  Camera
 * ------------------------------------------------------------------ */

function enterBooth() {
  $("frame-count").textContent = state.frames;
  shotCounter.hidden = true;
  countdown.textContent = "";
  resetTray();
  showFinishPanel(false);
  setControlsLocked(false);
  if (state.cameraWanted) startCamera();
}

async function startCamera() {
  cameraError.hidden = true;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showCameraError(
      "This browser can't reach a camera here. Open the booth over https:// or localhost in a modern browser."
    );
    return;
  }

  enableCameraBtn.disabled = true;
  enableCameraBtn.textContent = "Warming up…";

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 960 }, facingMode: "user" },
      audio: false,
    });

    // The user may have navigated away while the permission prompt was open.
    if ($("camera-section").hidden) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    state.stream = stream;
    state.cameraWanted = true;
    camera.srcObject = stream;
    // Don't await play(): it can stay pending (e.g. in a background tab).
    camera.play().catch(() => {});
    if (camera.readyState < 1 || !camera.videoWidth) {
      await new Promise((r) => camera.addEventListener("loadedmetadata", r, { once: true }));
    }

    placeholder.hidden = true;
    captureBtn.disabled = false;
    updateShutterLabel();
  } catch (err) {
    console.error("Camera access failed:", err);
    const msg =
      err && err.name === "NotAllowedError"
        ? "Camera permission was denied. Allow it in your browser's site settings and try again."
        : err && err.name === "NotFoundError"
        ? "No camera was found on this device."
        : "Couldn't start the camera. Is another app using it?";
    showCameraError(msg);
  } finally {
    enableCameraBtn.disabled = false;
    enableCameraBtn.textContent = "Turn on camera";
  }
}

function showCameraError(msg) {
  placeholder.hidden = false;
  cameraError.textContent = msg;
  cameraError.hidden = false;
  captureBtn.disabled = true;
  updateShutterLabel();
}

function stopCamera() {
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  camera.srcObject = null;
  placeholder.hidden = false;
  captureBtn.disabled = true;
  updateShutterLabel();
}

enableCameraBtn.addEventListener("click", startCamera);

/* ------------------------------------------------------------------ *
 *  Photoshoot
 * ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function resetTray() {
  state.photos = [];
  tray.innerHTML = "";
  for (let i = 0; i < state.frames; i++) {
    const slot = document.createElement("div");
    slot.className = "tray-slot";
    tray.appendChild(slot);
  }
}

function setControlsLocked(locked) {
  document
    .querySelectorAll("#camera-section .booth-controls button, #camera-section .booth-controls input, #camera-section .back-link")
    .forEach((el) => {
      if (el.id === "capture") return;
      el.disabled = locked;
    });
  captureBtn.disabled = locked || !state.stream;
  captureBtn.classList.toggle("is-shooting", locked);
  updateShutterLabel(locked);
}

function updateShutterLabel(shooting = state.shooting) {
  shutterLabel.textContent = shooting
    ? "Shooting…"
    : state.stream
    ? "Press to shoot"
    : "Turn on the camera";
}

function cancelShoot() {
  state.shootToken++;
  state.shooting = false;
  countdown.textContent = "";
}

function showFinishPanel(show) {
  finishPanel.hidden = !show;
  boothHint.hidden = show;
}

async function runShoot() {
  if (state.shooting || !state.stream) return;

  freezeGallery();
  state.stickers = [];
  state.shooting = true;
  const token = ++state.shootToken;
  const cancelled = () => token !== state.shootToken;

  resetTray();
  showFinishPanel(false);
  setControlsLocked(true);
  shotCounter.hidden = false;

  for (let i = 0; i < state.frames; i++) {
    shotCurrent.textContent = i + 1;

    for (let n = state.timer; n > 0; n--) {
      countdown.textContent = n;
      countdown.classList.remove("pop");
      void countdown.offsetWidth; // restart animation
      countdown.classList.add("pop");
      if (n <= 3) beep(n === 1 ? 880 : 660);
      await sleep(1000);
      if (cancelled()) return;
    }

    countdown.textContent = "";
    shutter();
    const shot = takePhoto();
    state.photos.push(shot);
    fillTraySlot(i, shot);
    setTimeout(() => playEjectSound(1.1), 250);

    await sleep(800);
    if (cancelled()) return;
  }

  // Session done: let the last print develop and wait for "Finish & Print".
  shotCounter.hidden = true;
  state.shooting = false;
  setControlsLocked(false);
  shutterLabel.textContent = "All done!";
  showFinishPanel(true);
  finishPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

$("finish-print").addEventListener("click", () => {
  if (state.shooting || state.photos.length < state.frames) return;
  addToGallery(state.photos);
  showPage("print-section");
});

$("reshoot").addEventListener("click", runShoot);

captureBtn.addEventListener("click", runShoot);

document.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || $("camera-section").hidden) return;
  const tag = e.target.tagName;
  if (tag === "INPUT" || tag === "BUTTON" || tag === "TEXTAREA") return;
  e.preventDefault();
  runShoot();
});

// Grab the current video frame, centre-cropped to 4:3, mirrored if needed.
// Stored unfiltered so the filter can still be changed afterwards.
function takePhoto() {
  const vw = camera.videoWidth;
  const vh = camera.videoHeight;

  let sw = vw, sh = vh;
  if (vw / vh > PHOTO_RATIO) sw = vh * PHOTO_RATIO;
  else sh = vw / PHOTO_RATIO;
  const sx = (vw - sw) / 2;
  const sy = (vh - sh) / 2;

  const scale = Math.min(1, 1280 / sw);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);

  const ctx = canvas.getContext("2d");
  if (state.mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(camera, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function fillTraySlot(index, shot) {
  const slot = tray.children[index];
  if (!slot) return;

  // A little instant print: frame > window > (develop > img + fx) + chemistry
  const print = document.createElement("div");
  print.className = "mini-print";
  print.style.setProperty("--tilt", `${(Math.random() - 0.5) * 8}deg`);
  print.innerHTML = `<div class="print-window"><div class="develop"></div><span class="chem"></span></div>`;

  const img = new Image();
  img.src = squareCrop(shot).toDataURL("image/jpeg", 0.75);
  img.alt = `Photo ${index + 1}`;
  img.style.filter = cssFilter(state.filter);
  const dev = print.querySelector(".develop");
  dev.appendChild(img);
  applyFxLayers(dev, state.filter);

  slot.appendChild(print);
  slot.classList.add("filled");
  if (index === 0) tray.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function shutter() {
  [flash, flashWindow, captureBtn].forEach((el) => {
    el.classList.remove("go");
    void el.offsetWidth;
    el.classList.add("go");
  });
  playShutterSound();
  if (navigator.vibrate) navigator.vibrate(25);
}

/* ------------------------------------------------------------------ *
 *  Sound (generated, no audio files needed)
 * ------------------------------------------------------------------ */

let audioCtx = null;
function getAudio() {
  if (!state.sound) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  audioCtx = audioCtx || new AC();
  if (audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

function beep(freq) {
  const ac = getAudio();
  if (!ac) return;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.08, ac.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.12);
  osc.connect(gain).connect(ac.destination);
  osc.start();
  osc.stop(ac.currentTime + 0.13);
}

// Shared white-noise buffer (2s), reused by the film sounds below.
let noiseBuffer = null;
function getNoise(ac) {
  if (noiseBuffer && noiseBuffer.sampleRate === ac.sampleRate) return noiseBuffer;
  const len = ac.sampleRate * 2;
  noiseBuffer = ac.createBuffer(1, len, ac.sampleRate);
  const d = noiseBuffer.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuffer;
}

// A short mechanical click / clunk made of filtered noise.
function mechClick(ac, out, when, { freq = 2200, q = 2, level = 0.5, decay = 0.025 } = {}) {
  const src = ac.createBufferSource();
  src.buffer = getNoise(ac);
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(level, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
  src.connect(bp).connect(g).connect(out);
  src.start(when, Math.random() * 1.5);
  src.stop(when + decay + 0.01);
}

// An instant film camera spitting out a print: a click as the gears engage,
// a buzzy geared motor with a ratchety tick, paper sliding through the
// rollers, then a clunk as the motor stops.
function playEjectSound(duration = 1.1, { finalClunk = true } = {}) {
  const ac = getAudio();
  if (!ac) return;
  duration = Math.max(0.4, duration); // keep the envelope stages in order
  const t = ac.currentTime + 0.01;
  const end = t + duration;

  const out = ac.createGain();
  out.gain.value = 0.9;
  out.connect(ac.destination);

  // Gears engaging
  mechClick(ac, out, t, { freq: 1800, q: 1.5, level: 0.35, decay: 0.03 });
  mechClick(ac, out, t + 0.035, { freq: 900, q: 1, level: 0.25, decay: 0.04 });

  // Motor: a square wave whose pitch spins up, sags under load, and spins down
  const motor = ac.createOscillator();
  motor.type = "square";
  motor.frequency.setValueAtTime(60, t);
  motor.frequency.exponentialRampToValueAtTime(150, t + 0.12);
  motor.frequency.linearRampToValueAtTime(132, t + duration * 0.6);
  motor.frequency.linearRampToValueAtTime(140, end - 0.08);
  motor.frequency.exponentialRampToValueAtTime(70, end);

  // Gear-tooth flutter: amplitude-modulate the motor for that "zzzrrt" grind
  const flutter = ac.createOscillator();
  flutter.type = "sawtooth";
  flutter.frequency.value = 38;
  const flutterDepth = ac.createGain();
  flutterDepth.gain.value = 0.45;
  const motorAmp = ac.createGain();
  motorAmp.gain.value = 0.55;
  flutter.connect(flutterDepth).connect(motorAmp.gain);

  const motorBp = ac.createBiquadFilter();
  motorBp.type = "bandpass";
  motorBp.frequency.value = 700;
  motorBp.Q.value = 0.9;
  const motorGain = ac.createGain();
  motorGain.gain.setValueAtTime(0.0001, t);
  motorGain.gain.exponentialRampToValueAtTime(0.07, t + 0.06);
  motorGain.gain.setValueAtTime(0.07, end - 0.07);
  motorGain.gain.exponentialRampToValueAtTime(0.0001, end);
  motor.connect(motorAmp).connect(motorBp).connect(motorGain).connect(out);

  // Paper sliding between the rollers: soft, papery hiss
  const paper = ac.createBufferSource();
  paper.buffer = getNoise(ac);
  paper.loop = true;
  const paperBp = ac.createBiquadFilter();
  paperBp.type = "bandpass";
  paperBp.frequency.setValueAtTime(2600, t);
  paperBp.frequency.linearRampToValueAtTime(3400, end);
  paperBp.Q.value = 0.7;
  const paperGain = ac.createGain();
  paperGain.gain.setValueAtTime(0.0001, t);
  paperGain.gain.exponentialRampToValueAtTime(0.05, t + 0.15);
  paperGain.gain.linearRampToValueAtTime(0.035, end - 0.1);
  paperGain.gain.exponentialRampToValueAtTime(0.0001, end + 0.05);
  paper.connect(paperBp).connect(paperGain).connect(out);

  // Ratchet ticks from the gear train, slightly irregular
  for (let s = t + 0.08; s < end - 0.06; s += 0.045 + Math.random() * 0.012) {
    mechClick(ac, out, s, { freq: 3200 + Math.random() * 800, q: 4, level: 0.06 + Math.random() * 0.03, decay: 0.012 });
  }

  // Motor stops: a dull clunk
  if (finalClunk) {
    mechClick(ac, out, end, { freq: 420, q: 1.2, level: 0.45, decay: 0.08 });
    mechClick(ac, out, end + 0.01, { freq: 2000, q: 2, level: 0.15, decay: 0.02 });
  }

  [motor, flutter, paper].forEach((n) => {
    n.start(t);
    n.stop(end + 0.12);
  });
}

function playShutterSound() {
  const ac = getAudio();
  if (!ac) return;
  const len = Math.floor(ac.sampleRate * 0.12);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const t = i / len;
    // two quick clicks, like a mechanical shutter
    const env = t < 0.35 ? Math.pow(1 - t / 0.35, 3) : 0.6 * Math.pow(1 - (t - 0.35) / 0.65, 4);
    data[i] = (Math.random() * 2 - 1) * env;
  }
  const src = ac.createBufferSource();
  const gain = ac.createGain();
  gain.gain.value = 0.35;
  src.buffer = buffer;
  src.connect(gain).connect(ac.destination);
  src.start();
}

/* ------------------------------------------------------------------ *
 *  Filters on canvas (with pixel fallback)
 * ------------------------------------------------------------------ */

const supportsCtxFilter = (() => {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!("filter" in ctx)) return false;
  ctx.filter = "grayscale(1)";
  return ctx.filter === "grayscale(1)";
})();

function drawFiltered(ctx, source, x, y, w, h, filterKey, seed = 1) {
  const { ops, fx } = FILTERS[filterKey];

  if (!ops.length) {
    ctx.drawImage(source, x, y, w, h);
  } else if (supportsCtxFilter) {
    ctx.save();
    ctx.filter = cssFilter(filterKey);
    ctx.drawImage(source, x, y, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(source, x, y, w, h);
    const img = ctx.getImageData(x, y, w, h);
    applyOps(img.data, ops);
    ctx.putImageData(img, x, y);
  }

  if (fx) drawFx(ctx, fx, x, y, w, h, seed);
}

// Small seeded RNG so dust specks stay put between re-renders.
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Print effects on canvas; mirrors fxLayers() so the download matches the preview.
function drawFx(ctx, fx, x, y, w, h, seed) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  const cx = x + w / 2;
  const cy = y + h / 2;
  const fill = (style, op = "source-over", alpha = 1) => {
    ctx.globalCompositeOperation = op;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = style;
    ctx.fillRect(x, y, w, h);
  };

  if (fx.fade) fill(fx.fade, "lighten");
  if (fx.tint) fill(fx.tint[0], "soft-light", fx.tint[1]);

  if (fx.flash) {
    const fy = y + h * 0.42;
    const r = Math.hypot(w / 2, Math.max(fy - y, y + h - fy)) * 0.55;
    const g = ctx.createRadialGradient(cx, fy, 0, cx, fy, r);
    g.addColorStop(0, `rgba(255,255,255,${fx.flash})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    fill(g, "screen");
  }

  if (fx.leak) {
    const a = fx.leak;
    const r1 = Math.hypot(w, h * 0.8);
    const g1 = ctx.createRadialGradient(x, y + h * 0.2, 0, x, y + h * 0.2, r1 * 0.65);
    g1.addColorStop(0, `rgba(255,90,40,${a})`);
    g1.addColorStop(0.46, `rgba(255,170,60,${a / 2})`);
    g1.addColorStop(1, "rgba(255,170,60,0)");
    fill(g1, "screen");

    const r2 = Math.hypot(w, h);
    const g2 = ctx.createRadialGradient(x + w, y + h, 0, x + w, y + h, r2 * 0.45);
    g2.addColorStop(0, `rgba(255,60,110,${a * 0.6})`);
    g2.addColorStop(1, "rgba(255,60,110,0)");
    fill(g2, "screen");
  }

  if (fx.vignette) {
    const r = Math.hypot(w, h) / 2;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0.45, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${fx.vignette})`);
    fill(g);
  }

  if (fx.grain) {
    const pattern = ctx.createPattern(noiseTile.canvas, "repeat");
    fill(pattern, "overlay", fx.grain);
  }

  if (fx.dust) {
    const rand = mulberry32(seed * 9973);
    const scale = w / 540;
    ctx.globalCompositeOperation = "source-over";
    for (let i = 0; i < 18; i++) {
      ctx.globalAlpha = 0.25 + rand() * 0.45;
      ctx.fillStyle = rand() > 0.35 ? "#f4ead8" : "#1a1410";
      ctx.beginPath();
      ctx.arc(x + rand() * w, y + rand() * h, (0.6 + rand() * 1.6) * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    // a couple of fine scratches
    ctx.strokeStyle = "#f4ead8";
    ctx.lineWidth = 0.8 * scale;
    for (let i = 0; i < 2; i++) {
      ctx.globalAlpha = 0.2 + rand() * 0.2;
      const sx = x + rand() * w;
      const sy = y + rand() * h * 0.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + (rand() - 0.5) * 30 * scale, sy + (40 + rand() * 80) * scale);
      ctx.stroke();
    }
  }

  ctx.restore();
}

// Pixel implementations that follow the CSS Filter Effects spec.
function applyOps(d, ops) {
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];

    for (const [op, a] of ops) {
      if (op === "brightness") {
        r *= a; g *= a; b *= a;
      } else if (op === "contrast") {
        r = (r - 128) * a + 128;
        g = (g - 128) * a + 128;
        b = (b - 128) * a + 128;
      } else if (op === "grayscale" || op === "saturate") {
        const s = op === "grayscale" ? 1 - a : a;
        const nr = (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b;
        const ng = (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b;
        const nb = (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b;
        r = nr; g = ng; b = nb;
      } else if (op === "sepia") {
        const k = 1 - a;
        const nr = (0.393 + 0.607 * k) * r + (0.769 - 0.769 * k) * g + (0.189 - 0.189 * k) * b;
        const ng = (0.349 - 0.349 * k) * r + (0.686 + 0.314 * k) * g + (0.168 - 0.168 * k) * b;
        const nb = (0.272 - 0.272 * k) * r + (0.534 - 0.534 * k) * g + (0.131 + 0.869 * k) * b;
        r = nr; g = ng; b = nb;
      }
      r = Math.min(255, Math.max(0, r));
      g = Math.min(255, Math.max(0, g));
      b = Math.min(255, Math.max(0, b));
    }

    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
}

/* ------------------------------------------------------------------ *
 *  Photostrip rendering
 * ------------------------------------------------------------------ */

const fontsReady = Promise.all([
  document.fonts?.load('italic 48px "Playfair Display"'),
  document.fonts?.load('16px "DM Mono"'),
  document.fonts?.load('500 40px "Caveat"'),
  document.fonts?.load('600 40px "Caveat"'),
  document.fonts?.load('600 40px "Playfair Display"'),
  document.fonts?.load('italic 600 40px "Playfair Display"'),
  document.fonts?.load('500 16px "DM Mono"'),
]).catch(() => {});

function drawStrip(canvas) {
  const photos = state.photos;
  const n = photos.length;
  if (!n) return;

  const cols = n === 6 ? 2 : 1;
  const rows = Math.ceil(n / cols);
  const pw = cols === 2 ? 420 : 540;
  const ph = Math.round(pw / PHOTO_RATIO);
  const pad = 40;
  const gap = 16;
  const footer = state.showDate ? 150 : 120;

  canvas.width = pad * 2 + cols * pw + (cols - 1) * gap;
  canvas.height = pad + rows * ph + (rows - 1) * gap + footer;

  const ctx = canvas.getContext("2d");
  const { bg, ink } = STRIP_COLORS[state.stripColor];

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  photos.forEach((photo, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (pw + gap);
    const y = pad + row * (ph + gap);
    drawFiltered(ctx, photo, x, y, pw, ph, state.filter, i + 1);
  });

  const footerTop = pad + rows * ph + (rows - 1) * gap;
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const caption = state.caption.trim();
  if (caption) {
    ctx.font = 'italic 46px "Playfair Display", Georgia, serif';
    ctx.fillText(caption, canvas.width / 2, footerTop + 62, canvas.width - pad * 2);
  }

  if (state.showDate) {
    ctx.font = '16px "DM Mono", monospace';
    if ("letterSpacing" in ctx) ctx.letterSpacing = "4px";
    ctx.globalAlpha = 0.7;
    ctx.fillText(formatDate(new Date()), canvas.width / 2, footerTop + (caption ? 112 : 70));
    ctx.globalAlpha = 1;
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  }
}

/* ------------------------------------------------------------------ *
 *  Instant prints
 * ------------------------------------------------------------------ */

// Centre-crop a 4:3 shot to the square window of an instant print.
const squareCache = new WeakMap();
function squareCrop(src) {
  if (squareCache.has(src)) return squareCache.get(src);
  const size = Math.min(src.width, src.height);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  c.getContext("2d").drawImage(src, (src.width - size) / 2, (src.height - size) / 2, size, size, 0, 0, size, size);
  squareCache.set(src, c);
  return c;
}

const PRINT = { w: 600, side: 36, top: 36, bottom: 156 };
PRINT.win = PRINT.w - PRINT.side * 2;
PRINT.h = PRINT.top + PRINT.win + PRINT.bottom;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// The photo inside an instant print: film stock, base instant-film
// character, uneven chemical edge and a recessed window. Scales with size.
function drawPrintWindow(ctx, src, x, y, w, h, filterKey, seed, rand) {
  drawFiltered(ctx, src, x, y, w, h, filterKey, seed);
  drawFx(ctx, { tint: ["#f1d3a1", 0.18], vignette: 0.18, grain: 0.05 }, x, y, w, h, seed);

  const u = w / 528; // unit, relative to the single-print window size

  // Chemical spread: slightly uneven, lighter band along the top/bottom edge
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.globalCompositeOperation = "screen";
  for (const edge of ["top", "bottom"]) {
    const y0 = edge === "top" ? y : y + h;
    const depth = (10 + rand() * 14) * u;
    const g = ctx.createLinearGradient(0, y0, 0, edge === "top" ? y0 + depth : y0 - depth);
    g.addColorStop(0, "rgba(240,220,190,0.35)");
    g.addColorStop(1, "rgba(240,220,190,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, edge === "top" ? y0 : y0 - depth, w, depth);
  }
  ctx.restore();

  // Recessed window: thin dark edge + inner shadow from the top
  ctx.save();
  ctx.strokeStyle = "rgba(70,52,34,0.35)";
  ctx.lineWidth = 1.5 * u;
  ctx.strokeRect(x - 0.75 * u, y - 0.75 * u, w + 1.5 * u, h + 1.5 * u);
  const inner = ctx.createLinearGradient(0, y, 0, y + 14 * u);
  inner.addColorStop(0, "rgba(40,28,18,0.28)");
  inner.addColorStop(1, "rgba(40,28,18,0)");
  ctx.fillStyle = inner;
  ctx.fillRect(x, y, w, 14 * u);
  ctx.restore();
}

// Warm ivory paper with fibre texture, clipped to softly rounded corners.
// Leaves the clip active: caller must ctx.restore().
function drawPrintPaper(ctx, w, h, radius) {
  roundRect(ctx, 0, 0, w, h, radius);
  ctx.save();
  ctx.clip();
  const paper = ctx.createLinearGradient(0, 0, w, h);
  paper.addColorStop(0, "#fbf7ee");
  paper.addColorStop(0.55, "#f5efe3");
  paper.addColorStop(1, "#ece3d2");
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 0.05;
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = ctx.createPattern(noiseTile.canvas, "repeat");
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

// The full session as one long instant-style photo strip, at the photos'
// native resolution and aspect ratio (no cropping, no downscaling).
function drawInstantStrip(photos, filterKey) {
  const pw = Math.max(...photos.map((p) => p.width));
  const scaleOf = (p) => pw / p.width;
  const heights = photos.map((p) => Math.round(p.height * scaleOf(p)));
  const side = Math.round(pw * 0.07);
  const gap = Math.round(pw * 0.045);
  const top = side;
  const bottom = Math.round(pw * 0.36);
  const w = pw + side * 2;
  const h = top + heights.reduce((a, b) => a + b, 0) + gap * (photos.length - 1) + bottom;
  const u = pw / 528;
  const rand = mulberry32(4242 + photos.length);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  drawPrintPaper(ctx, w, h, 8 * u);

  let y = top;
  photos.forEach((photo, i) => {
    drawPrintWindow(ctx, photo, side, y, pw, heights[i], filterKey, i + 1, rand);
    y += heights[i] + gap;
  });

  // Specks on the paper
  for (let i = 0; i < 8 + photos.length * 4; i++) {
    ctx.globalAlpha = 0.12 + rand() * 0.2;
    ctx.fillStyle = "#7a6650";
    ctx.beginPath();
    const inGap = rand() > 0.5;
    const px = inGap ? side + rand() * pw : rand() > 0.5 ? rand() * side : w - rand() * side;
    const py = rand() * h;
    ctx.arc(px, py, (0.6 + rand() * 1.2) * u, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Handwritten note and date on the thick bottom border
  const footTop = h - bottom;
  const caption = state.caption.trim();
  ctx.save();
  ctx.translate(w / 2, footTop + bottom * 0.42);
  ctx.rotate((rand() - 0.5) * 0.04);
  ctx.fillStyle = "#4a3c30";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (caption) {
    ctx.font = `600 ${Math.round(50 * u)}px "Caveat", "Segoe Print", cursive`;
    ctx.fillText(caption, 0, 0, pw - 20 * u);
  }
  if (state.showDate) {
    ctx.globalAlpha = 0.7;
    ctx.font = `500 ${Math.round(30 * u)}px "Caveat", "Segoe Print", cursive`;
    ctx.fillText(formatHandDate(new Date()), 0, caption ? 48 * u : 0);
  }
  ctx.restore();

  // Tiny booth mark
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = "#6f6253";
  ctx.font = `${Math.round(12 * u)}px "DM Mono", monospace`;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(`MB. · ${String(photos.length).padStart(2, "0")} POSES`, w - side, h - side * 0.7);
  ctx.globalAlpha = 1;

  ctx.restore(); // paper clip
  return canvas;
}

// Draw one photo as a physical-looking instant print (frame, recessed
// window, film treatment, paper texture, a few imperfections, handwriting).
function drawInstantPrint(entry) {
  const { w, h, side, top, win } = PRINT;
  const filterKey = entry.filter || state.filter;
  const rand = mulberry32(entry.seed * 7919);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  // Paper: warm ivory, slightly uneven, softly rounded corners
  drawPrintPaper(ctx, w, h, 7);

  drawPrintWindow(ctx, squareCrop(entry.canvas), side, top, win, win, filterKey, entry.seed, rand);

  // Imperfections: specks on the frame and a faint smudge
  for (let i = 0; i < 10; i++) {
    ctx.globalAlpha = 0.12 + rand() * 0.2;
    ctx.fillStyle = "#7a6650";
    ctx.beginPath();
    const onBottom = rand() > 0.4;
    const px = rand() * w;
    const py = onBottom ? top + win + 12 + rand() * (h - top - win - 24) : rand() * top;
    ctx.arc(px, py, 0.6 + rand() * 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const sx = w * (0.15 + rand() * 0.7);
  const sy = h - 40 - rand() * 40;
  const smudge = ctx.createRadialGradient(sx, sy, 0, sx, sy, 34);
  smudge.addColorStop(0, "rgba(150,125,95,0.08)");
  smudge.addColorStop(1, "rgba(150,125,95,0)");
  ctx.globalAlpha = 1;
  ctx.fillStyle = smudge;
  ctx.fillRect(sx - 40, sy - 40, 80, 80);

  // Handwritten note on the bottom border
  const caption = state.caption.trim();
  const noteY = top + win + 72;
  ctx.save();
  ctx.translate(w / 2, noteY);
  ctx.rotate((rand() - 0.5) * 0.05);
  ctx.fillStyle = "#4a3c30";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (caption) {
    ctx.font = '600 46px "Caveat", "Segoe Print", cursive';
    ctx.fillText(caption, 0, 0, win - 20);
  }
  if (state.showDate) {
    ctx.globalAlpha = 0.7;
    ctx.font = '500 28px "Caveat", "Segoe Print", cursive';
    ctx.fillText(formatHandDate(new Date(entry.takenAt)), 0, caption ? 44 : 0);
  }
  ctx.restore();

  ctx.restore(); // paper clip
  return canvas;
}

function formatHandDate(d) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toLowerCase();
}

/* ------------------------------------------------------------------ *
 *  Scrapbook (every print from this session)
 * ------------------------------------------------------------------ */

function addToGallery(photos) {
  const now = Date.now();
  photos.forEach((canvas) => {
    state.gallery.push({
      canvas,
      filter: null, // follows the live filter until the user moves on
      seed: state.gallery.length + 1,
      takenAt: now,
      tilt: (Math.random() - 0.5) * 7,
      tapeTilt: (Math.random() - 0.5) * 10,
    });
  });
}

// Prints from earlier shoots keep the film stock they were developed with.
function freezeGallery() {
  state.gallery.forEach((e) => {
    if (!e.filter) e.filter = state.filter;
  });
}

const scrapbookGrid = $("scrapbook-grid");

function renderScrapbook() {
  scrapbookGrid.innerHTML = "";
  const entries = [...state.gallery].reverse();
  $("scrapbook-count").textContent =
    `${entries.length} PRINT${entries.length === 1 ? "" : "S"} THIS SESSION`;

  entries.forEach((entry, i) => {
    const fig = document.createElement("figure");
    fig.className = "scrap-item";
    fig.style.setProperty("--tilt", `${entry.tilt}deg`);
    fig.style.setProperty("--tape-tilt", `${entry.tapeTilt}deg`);
    fig.style.animationDelay = `${Math.min(i, 8) * 60}ms`;

    const print = drawInstantPrint(entry);
    print.setAttribute("role", "img");
    print.setAttribute("aria-label", `Instant print ${entry.seed}`);

    const save = document.createElement("button");
    save.className = "save-print";
    save.innerHTML = `Save print <span aria-hidden="true">↓</span>`;
    save.addEventListener("click", () => downloadPrint(print, entry.seed));

    const tape = document.createElement("span");
    tape.className = "tape";

    fig.append(tape, print, save);
    scrapbookGrid.appendChild(fig);
  });
}

function downloadPrint(canvas, n) {
  canvas.toBlob((blob) => {
    if (!blob) return showToast("Something went wrong — try again.");
    saveBlob(blob, `memory-booth-print-${n}.png`);
    showToast("Print saved to your album.");
  }, "image/png");
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = filename;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ *
 *  Processing & printing (page 05)
 * ------------------------------------------------------------------ */

const printSection = $("print-section");
const processing = $("processing");
const printStage = $("print-stage");
const stripFeed = $("strip-feed");
const stripPaper = $("strip-paper");
const instantStrip = $("instant-strip");
const printerDisplay = $("printer-display");
const printerLamp = $("printer-lamp");
const revealPanel = $("reveal");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let printToken = 0;
let printing = false;

// A low machine hum while the booth works. Returns a stop function.
function startHum() {
  const ac = getAudio();
  if (!ac) return () => {};
  const t = ac.currentTime;
  const gain = ac.createGain();
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 260;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.03, t + 0.6);
  const oscs = [55, 110.5].map((f, i) => {
    const o = ac.createOscillator();
    o.type = i ? "triangle" : "sine";
    o.frequency.value = f;
    o.connect(lp);
    o.start(t);
    return o;
  });
  lp.connect(gain).connect(ac.destination);
  return () => {
    const now = ac.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    oscs.forEach((o) => o.stop(now + 0.55));
  };
}

function setPrinterStatus(text, lamp) {
  printerDisplay.textContent = text;
  printerLamp.dataset.state = lamp;
}

async function runPrintSequence() {
  const token = ++printToken;
  const alive = () => token === printToken && !printSection.hidden;
  printing = true;

  const photos = state.photos.slice();
  const filterKey = state.filter;

  // Reset both steps
  processing.hidden = false;
  processing.classList.remove("done");
  printStage.hidden = true;
  printStage.classList.remove("lit");
  revealPanel.hidden = true;
  revealPanel.classList.remove("show");
  stripPaper.getAnimations().forEach((a) => a.cancel());
  stripPaper.classList.remove("landed");

  // ---- Step 1: darkroom. The session's own frames, as negatives ----
  const track = $("film-track");
  track.innerHTML = "";
  photos.forEach((p, i) => {
    const frame = document.createElement("div");
    frame.className = "film-frame";
    frame.style.setProperty("--d", `${0.5 + i * 0.55}s`);
    const img = new Image();
    img.src = p.toDataURL("image/jpeg", 0.7);
    img.alt = "";
    img.style.filter = cssFilter(filterKey);
    frame.appendChild(img);
    track.appendChild(frame);
  });

  const lines = [
    "Developing your memories…",
    "Fixing the colours…",
    "Your little moments are being printed.",
  ];
  const textEl = $("processing-text");
  const meter = $("processing-meter");
  const processTime = reducedMotion ? 1200 : Math.max(4200, 1400 + photos.length * 650);
  meter.style.transition = "none";
  meter.style.width = "0%";
  void meter.offsetWidth;
  meter.style.transition = `width ${processTime}ms cubic-bezier(.4,.1,.3,1)`;
  meter.style.width = "100%";

  // Render the real strip while the darkroom plays (fonts first, for the note)
  await fontsReady;
  const printed = drawInstantStrip(photos, filterKey);
  instantStrip.width = printed.width;
  instantStrip.height = printed.height;
  instantStrip.getContext("2d").drawImage(printed, 0, 0);

  const stopHum = startHum();
  for (let i = 0; i < lines.length; i++) {
    textEl.classList.remove("swap");
    void textEl.offsetWidth;
    textEl.textContent = lines[i];
    textEl.classList.add("swap");
    await sleep(processTime / lines.length);
    if (!alive()) return stopHum();
  }

  // Cinematic hand-off: darkroom fades out, the studio lights come up
  processing.classList.add("done");
  await sleep(reducedMotion ? 50 : 700);
  if (!alive()) return stopHum();
  processing.hidden = true;
  printStage.hidden = false;
  setPrinterStatus("PRINTING", "busy");
  sizeStripFeed();
  void printStage.offsetWidth;
  printStage.classList.add("lit");
  window.scrollTo(0, 0);
  await sleep(reducedMotion ? 50 : 900);
  if (!alive()) return stopHum();

  // ---- Step 2: the strip feeds out of the slot, one frame at a time ----
  await feedStrip(photos.length, alive);
  stopHum();
  if (!alive()) return;

  stripPaper.classList.add("landed");
  setPrinterStatus("READY", "ready");

  // ---- Step 3: let it be admired, then reveal ----
  await sleep(reducedMotion ? 100 : 1100);
  if (!alive()) return;
  printing = false;
  revealPanel.hidden = false;
  void revealPanel.offsetWidth;
  revealPanel.classList.add("show");
  if (window.matchMedia("(max-width: 900px)").matches) {
    revealPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

// Fit the strip's on-screen size to the viewport (the canvas itself stays at
// full resolution; only its display size changes).
function sizeStripFeed() {
  const aspect = instantStrip.width / instantStrip.height;
  const mobile = window.innerWidth <= 700;
  const maxW = mobile ? Math.min(window.innerWidth * 0.58, 230) : 250;
  const minW = mobile ? 130 : 160;
  const room = window.innerHeight - (mobile ? 260 : 240);
  const width = Math.max(minW, Math.min(maxW, room * aspect));
  instantStrip.style.width = `${width}px`;
  instantStrip.style.height = `${width / aspect}px`;
  stripFeed.style.height = `${width / aspect + 30}px`;
  stripFeed.style.setProperty("--strip-w", `${width}px`);
}

window.addEventListener("resize", () => {
  if (!printStage.hidden) sizeStripFeed();
});

// The motor pushes the strip out in steps (one per frame + the footer),
// with a little wobble, pauses between pushes and a whirr each time.
async function feedStrip(frames, alive) {
  const steps = frames + 1;
  const stepTime = reducedMotion ? 120 : 1050;
  const pause = reducedMotion ? 0 : 380;
  const total = steps * (stepTime + pause);
  const keyframes = [{ transform: "translateY(-100%) rotate(0deg)", offset: 0 }];
  let t = 0;
  for (let i = 1; i <= steps; i++) {
    const pct = -100 + (100 * i) / steps;
    const wob = i % 2 ? 0.35 : -0.35;
    t += stepTime;
    keyframes.push({ transform: `translateY(${pct}%) rotate(${i === steps ? 0 : wob}deg)`, offset: t / total, easing: "ease-in-out" });
    t += pause;
    if (i < steps) keyframes.push({ transform: `translateY(${pct}%) rotate(${wob}deg)`, offset: t / total, easing: "cubic-bezier(.5,0,.3,1)" });
  }
  keyframes[keyframes.length - 1].offset = 1;
  keyframes[0].easing = "cubic-bezier(.5,0,.3,1)";

  const anim = stripPaper.animate(keyframes, { duration: total, fill: "forwards" });

  // whirr on each push, and keep the emerging end in view on short screens
  let lastStep = -1;
  const follow = () => {
    if (!alive() || anim.playState === "finished") return;
    const step = Math.floor(((anim.currentTime || 0) / total) * steps);
    if (step !== lastStep && step < steps) {
      lastStep = step;
      playEjectSound(stepTime / 1000);
    }
    const bottom = stripPaper.getBoundingClientRect().bottom;
    const over = bottom - window.innerHeight + 40;
    if (over > 0) window.scrollBy(0, Math.min(over, 6));
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);

  try {
    await anim.finished;
  } catch {
    /* cancelled */
  }
}

function instantStripFilename() {
  return `memory-booth-strip-${new Date().toISOString().slice(0, 10)}.png`;
}

$("download-instant").addEventListener("click", () => {
  if (printing) return;
  instantStrip.toBlob((blob) => {
    if (!blob) return showToast("Something went wrong — try again.");
    saveBlob(blob, instantStripFilename());
    showToast("Saved! A little piece of today.");
  }, "image/png");
});

$("print-retake").addEventListener("click", () => !printing && showPage("camera-section"));
$("print-new").addEventListener("click", () => {
  if (printing) return;
  state.photos = [];
  state.stickers = [];
  showPage("grid-selection");
});
$("print-customise").addEventListener("click", () => !printing && showPage("result-section"));

/* ------------------------------------------------------------------ *
 *  Result views
 * ------------------------------------------------------------------ */

let resultRenderPending = false;
async function renderResult() {
  if (resultRenderPending) return;
  resultRenderPending = true;
  await fontsReady;
  resultRenderPending = false;
  if (state.view === "scrapbook") renderScrapbook();
  else drawStripBase();
}

// The strip preview on the result page (stickers sit on top as DOM, and are
// only baked in on export).
function drawStripBase() {
  if (!state.photos.length) return;
  if (state.stripStyle === "instant") {
    const c = drawInstantStrip(state.photos, state.filter);
    stripCanvas.width = c.width;
    stripCanvas.height = c.height;
    stripCanvas.getContext("2d").drawImage(c, 0, 0);
  } else {
    drawStrip(stripCanvas);
  }
}

const viewButtons = document.querySelectorAll("#view-toggle button");
viewButtons.forEach((btn) =>
  btn.addEventListener("click", () => setView(btn.dataset.view))
);

function setView(view) {
  state.view = view;
  viewButtons.forEach((b) => {
    const on = b.dataset.view === view;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
  });
  $("view-strip").hidden = view !== "strip";
  $("scrapbook").hidden = view !== "scrapbook";
  $("result-preview").classList.toggle("is-scrapbook", view === "scrapbook");
  renderResult();
}

// Faint paper fibre texture for the ivory pages.
(() => {
  const c = document.createElement("canvas");
  c.width = c.height = 180;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = 110; img.data[i + 1] = 86; img.data[i + 2] = 55;
    img.data[i + 3] = Math.random() * 22;
  }
  ctx.putImageData(img, 0, 0);
  document.documentElement.style.setProperty("--paper-noise", `url(${c.toDataURL("image/png")})`);
})();

function formatDate(d) {
  return d
    .toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    .toUpperCase();
}

/* ------------------------------------------------------------------ *
 *  Result page controls
 * ------------------------------------------------------------------ */

const swatchWrap = $("strip-colors");
Object.entries(STRIP_COLORS).forEach(([key, { label, bg }]) => {
  const btn = document.createElement("button");
  btn.className = "swatch";
  btn.dataset.color = key;
  btn.title = label;
  btn.setAttribute("aria-label", `${label} strip`);
  btn.style.background = bg;
  btn.classList.toggle("active", key === state.stripColor);
  btn.addEventListener("click", () => {
    state.stripColor = key;
    swatchWrap.querySelectorAll(".swatch").forEach((s) => s.classList.toggle("active", s === btn));
    renderResult();
  });
  swatchWrap.appendChild(btn);
});

let captionTimer;
$("caption-input").addEventListener("input", (e) => {
  state.caption = e.target.value;
  clearTimeout(captionTimer);
  captionTimer = setTimeout(renderResult, 140);
});

const styleButtons = document.querySelectorAll("#strip-style button");
styleButtons.forEach((btn) =>
  btn.addEventListener("click", () => {
    state.stripStyle = btn.dataset.style;
    styleButtons.forEach((b) => b.classList.toggle("active", b === btn));
    swatchWrap.hidden = state.stripStyle !== "classic";
    if (state.view !== "strip") setView("strip");
    else renderResult();
  })
);

$("date-toggle").addEventListener("change", (e) => {
  state.showDate = e.target.checked;
  renderResult();
});

function stripFilename() {
  return `memory-booth-${new Date().toISOString().slice(0, 10)}.png`;
}

// The finished strip at full resolution, with any cutouts glued on.
async function stripBlob() {
  await fontsReady;
  drawStripBase();
  const out = composeWithStickers(stripCanvas);
  return new Promise((resolve) => out.toBlob(resolve, "image/png"));
}

$("download").addEventListener("click", async () => {
  const blob = await stripBlob();
  if (!blob) return showToast("Something went wrong — try again.");
  saveBlob(blob, stripFilename());
  showToast("Saved! A little something to keep.");
});

const shareBtn = $("share");
const canShareFiles =
  !!navigator.canShare &&
  navigator.canShare({ files: [new File([""], "x.png", { type: "image/png" })] });
shareBtn.hidden = !canShareFiles;

shareBtn.addEventListener("click", async () => {
  const blob = await stripBlob();
  if (!blob) return;
  try {
    await navigator.share({
      files: [new File([blob], stripFilename(), { type: "image/png" })],
      title: "Memory Booth",
    });
  } catch (err) {
    if (err.name !== "AbortError") showToast("Sharing isn't available right now.");
  }
});

$("retake").addEventListener("click", () => showPage("camera-section"));
$("restart").addEventListener("click", () => {
  state.photos = [];
  state.stickers = [];
  showPage("grid-selection");
});

/* ------------------------------------------------------------------ *
 *  Magazine cutouts
 *  One canvas renderer for every cutout, so collage decorations,
 *  sticker previews and the downloaded strip all look identical.
 * ------------------------------------------------------------------ */

const INK = "#2f2723";
const CUTOUTS = [
  { id: "cheese",   type: "word",  text: "SAY CHEESE!",   font: '900 {s}px "Arial Black", Impact, sans-serif', size: 26, fg: "#fbf3e2", bg: "#b5573c" },
  { id: "bestday",  type: "word",  text: "best day ever", font: 'italic 600 {s}px "Playfair Display", Georgia, serif', size: 30, fg: INK, bg: "#f1ead9", rule: true },
  { id: "xoxo",     type: "word",  text: "xoxo",          font: '600 {s}px "Caveat", cursive', size: 44, fg: "#b5573c", bg: "#f6dcd5" },
  { id: "pose",     type: "word",  text: "STRIKE A POSE", font: '500 {s}px "DM Mono", monospace', size: 20, fg: INK, bg: "#e3b448" },
  { id: "smile",    type: "word",  text: "Smile :)",      font: 'italic {s}px Georgia, "Times New Roman", serif', size: 32, fg: "#f1ead9", bg: INK },
  { id: "bff",      type: "word",  text: "BFF",           font: '900 {s}px Impact, "Arial Black", sans-serif', size: 42, fg: INK, bg: "#9caf88" },
  { id: "memories", type: "word",  text: "memories",      font: '600 {s}px "Caveat", cursive', size: 40, fg: "#2f3e4c", bg: "#cfdbe6" },
  { id: "issue",    type: "word",  text: "VOL. 1 · NO. 26", font: '500 {s}px "DM Mono", monospace', size: 15, fg: "#5a4a3b", bg: "#ece6da", rule: true },
  { id: "star",     type: "shape", shape: "star",    bg: "#e9c25a", fg: "#b5573c" },
  { id: "heart",    type: "shape", shape: "heart",   bg: "#eab0aa", fg: "#b5573c" },
  { id: "wow",      type: "shape", shape: "burst",   bg: "#b5573c", fg: "#7d3524", text: "WOW!", textColor: "#fbf3e2" },
  { id: "sparkle",  type: "shape", shape: "sparkle", bg: "#cfdbe6", fg: "#5d7891" },
];
const cutoutById = Object.fromEntries(CUTOUTS.map((c) => [c.id, c]));

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

// A torn/scissor-cut outline: a rectangle with slightly wandering edges.
function cutPath(ctx, x, y, w, h, rand, jag) {
  const pts = [];
  const along = (x0, y0, x1, y1, n) => {
    for (let i = 0; i < n; i++) {
      const t = i / n;
      pts.push([x0 + (x1 - x0) * t + (rand() - 0.5) * jag, y0 + (y1 - y0) * t + (rand() - 0.5) * jag]);
    }
  };
  const nx = Math.max(3, Math.round(w / 40));
  const ny = Math.max(2, Math.round(h / 40));
  along(x, y, x + w, y, nx);
  along(x + w, y, x + w, y + h, ny);
  along(x + w, y + h, x, y + h, nx);
  along(x, y + h, x, y, ny);
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
}

function shapePath(ctx, shape, cx, cy, r) {
  ctx.beginPath();
  if (shape === "star" || shape === "burst" || shape === "sparkle") {
    const spikes = shape === "star" ? 5 : shape === "burst" ? 14 : 4;
    const inner = shape === "star" ? 0.45 : shape === "burst" ? 0.78 : 0.32;
    for (let i = 0; i < spikes * 2; i++) {
      const a = (Math.PI * i) / spikes - Math.PI / 2;
      const rr = i % 2 ? r * inner : r;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (shape === "sparkle" && i % 2) {
        ctx.quadraticCurveTo(cx, cy, px, py);
      } else {
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
    }
  } else if (shape === "heart") {
    const s = r / 1.05;
    ctx.moveTo(cx, cy + s * 0.9);
    ctx.bezierCurveTo(cx - s * 1.3, cy + s * 0.05, cx - s * 0.85, cy - s * 1.05, cx, cy - s * 0.45);
    ctx.bezierCurveTo(cx + s * 0.85, cy - s * 1.05, cx + s * 1.3, cy + s * 0.05, cx, cy + s * 0.9);
  }
  ctx.closePath();
}

// Magazine-style halftone dots, bigger toward one corner.
function halftone(ctx, x, y, w, h, color, step) {
  ctx.fillStyle = color;
  for (let yy = y; yy < y + h + step; yy += step) {
    for (let xx = x + ((yy - y) / step % 2 ? step / 2 : 0); xx < x + w + step; xx += step) {
      const t = ((xx - x) / w + (yy - y) / h) / 2;
      const rr = step * 0.46 * (0.25 + 0.75 * t);
      ctx.beginPath();
      ctx.arc(xx, yy, rr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

const cutoutCache = new Map();
function renderCutout(def, scale = 2) {
  const key = `${def.id}@${scale}`;
  if (cutoutCache.has(key)) return cutoutCache.get(key);
  const rand = mulberry32(hashStr(def.id));
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");

  if (def.type === "word") {
    const size = def.size * scale;
    const font = def.font.replace("{s}", size);
    ctx.font = font;
    const tw = ctx.measureText(def.text).width;
    const padX = size * 0.42;
    const padY = size * 0.32;
    const m = 4 * scale; // room for the jagged edge
    c.width = Math.ceil(tw + padX * 2 + m * 2);
    c.height = Math.ceil(size * 1.05 + padY * 2 + (def.rule ? size * 0.25 : 0) + m * 2);

    cutPath(ctx, m, m, c.width - m * 2, c.height - m * 2, rand, 3 * scale);
    ctx.fillStyle = def.bg;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.08;
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = ctx.createPattern(noiseTile.canvas, "repeat");
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.restore();

    ctx.font = font;
    ctx.fillStyle = def.fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const ty = m + padY + size * 0.52;
    ctx.fillText(def.text, c.width / 2, ty);
    if (def.rule) {
      ctx.fillRect(m + padX, ty + size * 0.62, c.width - (m + padX) * 2, Math.max(1, scale));
    }
  } else {
    const r = 56 * scale;
    const pad = 10 * scale;
    c.width = c.height = Math.ceil(r * 2 + pad * 2);
    const cx = c.width / 2;
    const cy = c.height / 2;

    // white paper margin left by the scissors
    shapePath(ctx, def.shape, cx, cy, r);
    ctx.lineJoin = "round";
    ctx.lineWidth = 9 * scale;
    ctx.strokeStyle = "#fbf7ee";
    ctx.stroke();
    ctx.fillStyle = def.bg;
    ctx.fill();

    ctx.save();
    shapePath(ctx, def.shape, cx, cy, r);
    ctx.clip();
    halftone(ctx, cx - r, cy - r, r * 2, r * 2, def.fg, 7 * scale);
    ctx.globalAlpha = 0.08;
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = ctx.createPattern(noiseTile.canvas, "repeat");
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.restore();

    if (def.text) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.18);
      ctx.font = `900 ${Math.round(r * 0.5)}px Impact, "Arial Black", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 5 * scale;
      ctx.strokeStyle = def.fg;
      ctx.strokeText(def.text, 0, 0);
      ctx.fillStyle = def.textColor;
      ctx.fillText(def.text, 0, 0);
      ctx.restore();
    }
  }

  cutoutCache.set(key, c);
  return c;
}

const cutoutUrlCache = new Map();
function cutoutUrl(def) {
  if (!cutoutUrlCache.has(def.id)) cutoutUrlCache.set(def.id, renderCutout(def, 2).toDataURL("image/png"));
  return cutoutUrlCache.get(def.id);
}

/* ---------- 1. Ransom-note headings ---------- */

const RANSOM_STYLES = [
  { bg: "#f4ecd9", fg: INK,       font: '"Playfair Display", serif', weight: 600, size: 1.05 },
  { bg: INK,       fg: "#f4ecd9", font: '"DM Mono", monospace',      weight: 500, size: 0.85, upper: true },
  { bg: "#b5573c", fg: "#fbf3e2", font: "Georgia, serif",            italic: true, size: 1 },
  { bg: "#e3b448", fg: INK,       font: '"Arial Black", Impact, sans-serif', weight: 900, size: 0.85, upper: true },
  { bg: "#fbf7ee", fg: "#b5573c", font: '"Times New Roman", serif',   weight: 700, size: 1.05 },
  { bg: "#9caf88", fg: "#24301f", font: '"Courier New", monospace',   weight: 700, size: 0.95 },
  { bg: "#e6a5a0", fg: "#3b2222", font: '"Playfair Display", serif', italic: true, size: 1.05 },
  { bg: "#cfdbe6", fg: "#2f3e4c", font: '"Caveat", cursive',          weight: 600, size: 1.25 },
  { bg: "#ece6da", fg: "#111111", font: 'Impact, "Arial Black", sans-serif', size: 0.95, upper: true },
];
const RANSOM_ACCENT = [2, 3, 6, 4, 0];

function ransomify(el) {
  const mode = el.dataset.ransom;
  const label = el.textContent.replace(/\s+/g, " ").trim();
  el.setAttribute("aria-label", label);
  el.classList.add("ransom");
  const rand = mulberry32(hashStr(label));
  let last = -1;
  let n = 0;
  const r = (a, b) => (a + rand() * (b - a)).toFixed(1);

  const build = (text, accent) => {
    const frag = document.createDocumentFragment();
    text.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) return frag.append(" ");
      const word = document.createElement("span");
      word.className = "ransom-word";
      word.setAttribute("aria-hidden", "true");
      for (const ch of part) {
        const pool = accent ? RANSOM_ACCENT : RANSOM_STYLES.map((_, i) => i);
        let k;
        do k = pool[Math.floor(rand() * pool.length)]; while (k === last && pool.length > 1);
        last = k;
        const st = RANSOM_STYLES[k];
        const l = document.createElement("span");
        l.className = "ransom-letter";
        l.textContent = st.upper ? ch.toUpperCase() : rand() > 0.75 ? ch.toUpperCase() : ch;
        Object.assign(l.style, {
          background: st.bg,
          color: st.fg,
          fontFamily: st.font,
          fontWeight: st.weight || 400,
          fontStyle: st.italic ? "italic" : "normal",
          fontSize: `calc(var(--rs) * ${(st.size * (0.9 + rand() * 0.2)).toFixed(2)})`,
          clipPath: `polygon(${r(0, 7)}% ${r(0, 8)}%, ${r(40, 60)}% ${r(0, 5)}%, ${r(93, 100)}% ${r(0, 9)}%, ${r(95, 100)}% ${r(40, 60)}%, ${r(92, 100)}% ${r(92, 100)}%, ${r(40, 60)}% ${r(95, 100)}%, ${r(0, 7)}% ${r(91, 100)}%, ${r(0, 5)}% ${r(40, 60)}%)`,
          animationDelay: `${0.15 + n++ * 0.035}s`,
        });
        l.style.setProperty("--rot", `${r(-7, 7)}deg`);
        l.style.setProperty("--dy", `${r(-0.06, 0.06)}em`);
        word.appendChild(l);
      }
      frag.append(word);
    });
    return frag;
  };

  [...el.childNodes].forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (mode === "all" && node.textContent.trim()) node.replaceWith(build(node.textContent, false));
    } else if (node.nodeName !== "BR") {
      node.replaceChildren(build(node.textContent, true));
    }
  });
}

/* ---------- 2. Collage decorations ---------- */

// Positions are % of the page; `w` is the display width in px. `mob` gives
// a separate small-screen placement; pieces without one hide on phones.
const COLLAGES = {
  landing: [
    { id: "cheese",  top: 15, left: 40, w: 150, rot: -7, mob: { top: 46, right: 3, w: 104 } },
    { id: "star",    top: 27, left: 47, w: 70,  rot: 12 },
    { id: "bestday", bottom: 19, left: 37, w: 170, rot: 4 },
    { id: "wow",     top: 17, right: 24, w: 92,  rot: -10, mob: { top: 69, left: 2, w: 66 } },
    { id: "heart",   bottom: 15, right: 7, w: 64, rot: 14, mob: { bottom: 11, left: 8, w: 44 } },
    { id: "issue",   top: 13, right: 6, w: 120, rot: 3 },
    { id: "xoxo",    bottom: 13, left: 6, w: 90, rot: -9 },
  ],
  layout: [
    { id: "pose",     top: 14, right: 12, w: 170, rot: 5, mob: { top: 7, right: 5, w: 120 } },
    { id: "sparkle",  top: 26, right: 27, w: 58,  rot: -8 },
    { id: "memories", bottom: 18, right: 9, w: 130, rot: -6 },
    { id: "star",     bottom: 30, right: 23, w: 56, rot: 18, mob: { top: 24, right: 6, w: 44 } },
  ],
  print: [
    { id: "smile",   top: 20, left: 8,  w: 120, rot: -8 },
    { id: "heart",   top: 36, left: 15, w: 60,  rot: 10, mob: { top: 33, left: 3, w: 42 } },
    { id: "issue",   top: 9,  right: 9, w: 120, rot: 4 },
    { id: "sparkle", bottom: 16, right: 16, w: 54, rot: -12, mob: { top: 45, right: 3, w: 40 } },
    { id: "bff",     bottom: 22, left: 10, w: 80, rot: 7 },
  ],
};

const smallScreen = window.matchMedia("(max-width: 900px)");

function buildCollages() {
  const mobile = smallScreen.matches;
  document.querySelectorAll("[data-collage]").forEach((layer) => {
    layer.innerHTML = "";
    (COLLAGES[layer.dataset.collage] || []).forEach((p, i) => {
      const pos = mobile ? p.mob : p;
      if (!pos) return;
      const img = new Image();
      img.src = cutoutUrl(cutoutById[p.id]);
      img.alt = "";
      img.className = "collage-piece";
      ["top", "bottom", "left", "right"].forEach((k) => {
        if (pos[k] != null) img.style[k] = `${pos[k]}%`;
      });
      img.style.width = `${pos.w}px`;
      img.style.setProperty("--rot", `${p.rot}deg`);
      img.style.animationDelay = `${0.5 + i * 0.12}s`;
      layer.appendChild(img);
    });
  });
}

smallScreen.addEventListener("change", () => fontsReady.then(buildCollages));

/* ---------- 3. Cutout stickers on the strip ---------- */

const stickerLayer = $("sticker-layer");
const stickerTray = $("sticker-tray");
const toolButtons = document.querySelectorAll("#sticker-tools button");
let selectedSticker = null;

function buildStickerTray() {
  stickerTray.innerHTML = "";
  CUTOUTS.forEach((def) => {
    const btn = document.createElement("button");
    btn.className = "tray-cutout";
    btn.setAttribute("aria-label", `Add ${def.text || def.shape} cutout`);
    const img = new Image();
    img.src = cutoutUrl(def);
    img.alt = "";
    btn.appendChild(img);
    btn.addEventListener("click", () => addSticker(def.id));
    stickerTray.appendChild(btn);
  });
}

function addSticker(id) {
  if (state.view !== "strip") setView("strip");
  const def = cutoutById[id];
  const sticker = {
    uid: Math.random().toString(36).slice(2),
    id,
    x: 0.5 + (Math.random() - 0.5) * 0.3,
    y: 0.25 + Math.random() * 0.5,
    w: def.type === "word" ? 0.5 : 0.3,
    rot: Math.round((Math.random() - 0.5) * 24),
  };
  state.stickers.push(sticker);
  selectedSticker = sticker.uid;
  renderStickers();
  stickerLayer.querySelector(`[data-uid="${sticker.uid}"]`)?.focus({ preventScroll: true });
  const r = $("strip-stage").getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight * 0.6) {
    $("strip-stage").scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

function renderStickers() {
  stickerLayer.innerHTML = "";
  state.stickers.forEach((s) => {
    const el = document.createElement("button");
    el.className = "sticker" + (s.uid === selectedSticker ? " selected" : "");
    el.dataset.uid = s.uid;
    el.setAttribute("aria-label", `${cutoutById[s.id].text || cutoutById[s.id].shape} cutout. Arrow keys move it, Delete removes it.`);
    placeSticker(el, s);
    const img = new Image();
    img.src = cutoutUrl(cutoutById[s.id]);
    img.alt = "";
    img.draggable = false;
    el.appendChild(img);
    enableDrag(el, s);
    stickerLayer.appendChild(el);
  });
  updateStickerTools();
}

function placeSticker(el, s) {
  el.style.left = `${s.x * 100}%`;
  el.style.top = `${s.y * 100}%`;
  el.style.width = `${s.w * 100}%`;
  el.style.setProperty("--r", `${s.rot}deg`);
}

function enableDrag(el, s) {
  let start = null;
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    selectSticker(s.uid);
    const rect = stickerLayer.getBoundingClientRect();
    start = { px: e.clientX, py: e.clientY, x: s.x, y: s.y, w: rect.width, h: rect.height };
    el.setPointerCapture(e.pointerId);
    el.classList.add("dragging");
  });
  el.addEventListener("pointermove", (e) => {
    if (!start) return;
    s.x = Math.min(1, Math.max(0, start.x + (e.clientX - start.px) / start.w));
    s.y = Math.min(1, Math.max(0, start.y + (e.clientY - start.py) / start.h));
    placeSticker(el, s);
  });
  const end = () => {
    start = null;
    el.classList.remove("dragging");
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("focus", () => selectSticker(s.uid));
  el.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      s.x = Math.min(1, Math.max(0, s.x + moves[e.key][0]));
      s.y = Math.min(1, Math.max(0, s.y + moves[e.key][1]));
      placeSticker(el, s);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      stickerTool("remove");
    }
  });
}

function selectSticker(uid) {
  selectedSticker = uid;
  stickerLayer.querySelectorAll(".sticker").forEach((el) => el.classList.toggle("selected", el.dataset.uid === uid));
  updateStickerTools();
}

function updateStickerTools() {
  const s = state.stickers.find((x) => x.uid === selectedSticker);
  toolButtons.forEach((b) => (b.disabled = !s));
  $("sticker-tools-label").textContent = s
    ? `Editing “${cutoutById[s.id].text || cutoutById[s.id].shape}”`
    : state.stickers.length
    ? "Pick a cutout to edit it"
    : "Your strip is waiting for some flair";
  $("clear-stickers").hidden = !state.stickers.length;
}

function stickerTool(tool) {
  const s = state.stickers.find((x) => x.uid === selectedSticker);
  if (!s) return;
  if (tool === "rotl") s.rot -= 15;
  if (tool === "rotr") s.rot += 15;
  if (tool === "smaller") s.w = Math.max(0.1, s.w * 0.85);
  if (tool === "bigger") s.w = Math.min(1.2, s.w * 1.18);
  if (tool === "remove") {
    state.stickers = state.stickers.filter((x) => x !== s);
    selectedSticker = null;
    return renderStickers();
  }
  const el = stickerLayer.querySelector(`[data-uid="${s.uid}"]`);
  if (el) placeSticker(el, s);
}

toolButtons.forEach((b) => b.addEventListener("click", () => stickerTool(b.dataset.tool)));
$("clear-stickers").addEventListener("click", () => {
  state.stickers = [];
  selectedSticker = null;
  renderStickers();
});
stickerLayer.addEventListener("pointerdown", (e) => {
  if (e.target === stickerLayer) selectSticker(null);
});

// Bake the stickers onto a copy of the strip at its full resolution.
function composeWithStickers(base) {
  if (!state.stickers.length) return base;
  const out = document.createElement("canvas");
  out.width = base.width;
  out.height = base.height;
  const ctx = out.getContext("2d");
  ctx.drawImage(base, 0, 0);
  state.stickers.forEach((s) => {
    const def = cutoutById[s.id];
    const tw = s.w * out.width;
    const baseW = renderCutout(def, 1).width;
    const art = renderCutout(def, Math.min(8, Math.max(1, Math.ceil(tw / baseW))));
    const th = (tw * art.height) / art.width;
    ctx.save();
    ctx.translate(s.x * out.width, s.y * out.height);
    ctx.rotate((s.rot * Math.PI) / 180);
    ctx.shadowColor = "rgba(40, 25, 10, 0.3)";
    ctx.shadowBlur = tw * 0.04;
    ctx.shadowOffsetY = tw * 0.02;
    ctx.drawImage(art, -tw / 2, -th / 2, tw, th);
    ctx.restore();
  });
  return out;
}

// Build everything once the fonts the cutouts use are ready.
document.querySelectorAll("[data-ransom]").forEach(ransomify);
fontsReady.then(() => {
  buildCollages();
  buildStickerTray();
  renderStickers();
});

/* ------------------------------------------------------------------ *
 *  Toast
 * ------------------------------------------------------------------ */

let toastTimer;
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

window.addEventListener("pagehide", stopCamera);
