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
    fx: { fade: "#24323a", tint: ["#f3cf98", 0.35], vignette: 0.25 },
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
  filter: "normal",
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
const developing = $("developing");
const stripCanvas = $("strip-canvas");
const toast = $("toast");

/* ------------------------------------------------------------------ *
 *  Navigation
 * ------------------------------------------------------------------ */

function showPage(id) {
  const current = document.querySelector(".page:not([hidden])");
  if (current && current.id === "camera-section" && id !== "camera-section") {
    cancelShoot();
    stopCamera();
  }

  pages.forEach((p) => (p.hidden = p.id !== id));
  window.scrollTo(0, 0);

  if (id === "camera-section") enterBooth();
  if (id === "result-section") renderStrip();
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
  tray.querySelectorAll(".tray-slot.filled").forEach((slot) => {
    slot.querySelector("img").style.filter = css;
    applyFxLayers(slot, key);
  });
  if (!$("result-section").hidden) renderStrip();
}

setFilter("normal");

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
}

function stopCamera() {
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  camera.srcObject = null;
  placeholder.hidden = false;
  captureBtn.disabled = true;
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
  captureBtn.firstChild.textContent = locked ? "Shooting… " : "Start photoshoot ";
}

function cancelShoot() {
  state.shootToken++;
  state.shooting = false;
  countdown.textContent = "";
  developing.hidden = true;
}

async function runShoot() {
  if (state.shooting || !state.stream) return;

  state.shooting = true;
  const token = ++state.shootToken;
  const cancelled = () => token !== state.shootToken;

  resetTray();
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

    await sleep(800);
    if (cancelled()) return;
  }

  shotCounter.hidden = true;
  developing.hidden = false;
  stopCamera();
  await sleep(2200);
  if (cancelled()) return;

  developing.hidden = true;
  state.shooting = false;
  showPage("result-section");
}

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
  const img = new Image();
  img.src = shot.toDataURL("image/jpeg", 0.7);
  img.alt = `Photo ${index + 1}`;
  img.style.filter = cssFilter(state.filter);
  slot.appendChild(img);
  applyFxLayers(slot, state.filter);
  slot.classList.add("filled");
}

function shutter() {
  flash.classList.remove("go");
  void flash.offsetWidth;
  flash.classList.add("go");
  playShutterSound();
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
]).catch(() => {});

let renderQueued = false;
async function renderStrip() {
  if (renderQueued) return;
  renderQueued = true;
  await fontsReady;
  renderQueued = false;
  drawStrip(stripCanvas);
}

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
    renderStrip();
  });
  swatchWrap.appendChild(btn);
});

$("caption-input").addEventListener("input", (e) => {
  state.caption = e.target.value;
  renderStrip();
});

$("date-toggle").addEventListener("change", (e) => {
  state.showDate = e.target.checked;
  renderStrip();
});

function stripFilename() {
  return `memory-booth-${new Date().toISOString().slice(0, 10)}.png`;
}

function stripBlob() {
  return new Promise((resolve) => stripCanvas.toBlob(resolve, "image/png"));
}

$("download").addEventListener("click", async () => {
  await renderStrip();
  const blob = await stripBlob();
  if (!blob) return showToast("Something went wrong — try again.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = stripFilename();
  link.href = url;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  showPage("grid-selection");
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
