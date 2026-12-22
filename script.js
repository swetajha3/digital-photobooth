/* =====================================================================
 *  Snapsy Photobooth
 *  Everything happens on this device: camera, filters and compositing.
 * ===================================================================== */
(() => {
  "use strict";

  const { TEMPLATES, LAYOUTS, SWATCHES, STICKERS, buildCustomTemplate } = window.SNAPSY;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const DPR = Math.min(2, window.devicePixelRatio || 1);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ------------------------------------------------------------------
   *  State: one place for everything
   * ------------------------------------------------------------------ */
  const state = {
    mode: "template",               // 'template' | 'custom'
    templateId: TEMPLATES[0].id,
    layout: null,                   // 'solo' | 'duo' | 'trio' | 'quad'
    frameColor: "#F7D3DE",
    photos: [],                     // one canvas per slot, null = empty

    frameChosen: false,
    carouselIndex: 0,
    activeSlot: 0,                  // slot the next photo goes into (-1 = all full)
    filter: "none",
    countdown: 3,
    auto: false,
    sound: true,
    stickers: [],                   // { uid, sticker, x, y, size, rot } in template units
    caption: "",
    showDate: true,
  };

  let customCache = { key: "", tpl: null };
  function currentTemplate() {
    if (state.mode === "template") return TEMPLATES.find((t) => t.id === state.templateId) || TEMPLATES[0];
    const key = state.layout + state.frameColor;
    if (customCache.key !== key) customCache = { key, tpl: buildCustomTemplate(state.layout, state.frameColor) };
    return customCache.tpl;
  }
  const frameKey = () => (state.mode === "template" ? state.templateId : "custom:" + state.layout);
  const allFilled = () => state.photos.length > 0 && state.photos.every(Boolean);

  /* ------------------------------------------------------------------
   *  Small helpers
   * ------------------------------------------------------------------ */
  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { /* ignore */ }
      ta.remove();
      return ok;
    }
  }

  const fontsReady = Promise.race([
    Promise.all([
      document.fonts.load('400 40px "Sniglet"'),
      document.fonts.load('800 40px "Sniglet"'),
      document.fonts.load('600 20px "Quicksand"'),
      document.fonts.load('700 20px "Quicksand"'),
    ]),
    wait(2500),
  ]).catch(() => {});

  /* ------------------------------------------------------------------
   *  Sound (made with Web Audio, nothing to download)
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

  function beep(freq = 880, len = 0.12) {
    const ac = getAudio();
    if (!ac) return;
    const osc = ac.createOscillator(), gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.07, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + len);
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + len + 0.01);
  }

  function shutterSound() {
    const ac = getAudio();
    if (!ac) return;
    const len = Math.floor(ac.sampleRate * 0.14);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // two quick clicks, like a little mechanical shutter
      const env = t < 0.3 ? Math.pow(1 - t / 0.3, 3) : 0.55 * Math.pow(1 - (t - 0.3) / 0.7, 4);
      d[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), gain = ac.createGain();
    src.buffer = buf;
    bp.type = "bandpass";
    bp.frequency.value = 2400;
    bp.Q.value = 0.8;
    gain.gain.value = 0.6;
    src.connect(bp).connect(gain).connect(ac.destination);
    src.start();
  }

  /* ------------------------------------------------------------------
   *  Filters (same look in the live preview and in the saved photo)
   * ------------------------------------------------------------------ */
  const FILTERS = {
    none:    { name: "Natural", ops: [], dot: "#F3E6CF" },
    bw:      { name: "B&W", ops: [["grayscale", 1], ["contrast", 1.15], ["brightness", 1.03]], dot: "#8D8D8D" },
    warm:    { name: "Warm", ops: [["saturate", 1.2], ["contrast", 1.03]], tint: ["#FFB46B", 0.38, "soft-light"], dot: "#F5B57A" },
    cool:    { name: "Cool", ops: [["saturate", 0.95], ["contrast", 1.03], ["brightness", 1.03]], tint: ["#7FB2FF", 0.38, "soft-light"], dot: "#9CC3F2" },
    vintage: { name: "Vintage", ops: [["sepia", 0.35], ["contrast", 0.92], ["brightness", 1.06], ["saturate", 0.85]], tint: ["#F4D7A1", 0.28, "multiply"], dot: "#D9B98A" },
    glow:    { name: "Soft glow", ops: [["brightness", 1.06], ["saturate", 1.1], ["contrast", 0.95]], tint: ["#FFD1E0", 0.22, "screen"], glow: true, dot: "#F6C6D8" },
  };
  const cssFilter = (key) => FILTERS[key].ops.map(([n, v]) => `${n}(${v})`).join(" ") || "none";

  const supportsCtxFilter = (() => {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!("filter" in ctx)) return false;
    ctx.filter = "grayscale(1)";
    return ctx.filter === "grayscale(1)";
  })();

  // Pixel fallback for browsers without ctx.filter.
  function applyOps(d, ops) {
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i + 1], b = d[i + 2];
      for (const [n, v] of ops) {
        if (n === "grayscale" || n === "saturate") {
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const k = n === "grayscale" ? 1 - v : v;
          r = l + (r - l) * k; g = l + (g - l) * k; b = l + (b - l) * k;
        } else if (n === "sepia") {
          const sr = 0.393 * r + 0.769 * g + 0.189 * b, sg = 0.349 * r + 0.686 * g + 0.168 * b, sb = 0.272 * r + 0.534 * g + 0.131 * b;
          r += (sr - r) * v; g += (sg - g) * v; b += (sb - b) * v;
        } else if (n === "brightness") {
          r *= v; g *= v; b *= v;
        } else if (n === "contrast") {
          r = (r - 128) * v + 128; g = (g - 128) * v + 128; b = (b - 128) * v + 128;
        }
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = b; // Uint8ClampedArray clamps for us
    }
  }

  // Grab a frame from a video or image into a new canvas, with the filter baked in.
  function snapshot(source, sw, sh, mirror, filterKey) {
    const k = Math.min(1, 1600 / Math.max(sw, sh));
    const c = document.createElement("canvas");
    c.width = Math.round(sw * k);
    c.height = Math.round(sh * k);
    const ctx = c.getContext("2d");
    const f = FILTERS[filterKey];

    ctx.save();
    if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    if (f.ops.length && supportsCtxFilter) ctx.filter = cssFilter(filterKey);
    ctx.drawImage(source, 0, 0, c.width, c.height);
    ctx.restore();

    if (f.ops.length && !supportsCtxFilter) {
      const img = ctx.getImageData(0, 0, c.width, c.height);
      applyOps(img.data, f.ops);
      ctx.putImageData(img, 0, 0);
    }
    if (f.glow && supportsCtxFilter) {
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.globalCompositeOperation = "screen";
      ctx.filter = `blur(${Math.max(4, Math.round(c.width / 90))}px) brightness(1.15)`;
      ctx.drawImage(c, 0, 0);
      ctx.restore();
    }
    if (f.tint) {
      const [color, alpha, blend] = f.tint;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = blend;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.restore();
    }
    return c;
  }

  /* ------------------------------------------------------------------
   *  Compositor: template + photos + text + stickers on a <canvas>
   * ------------------------------------------------------------------ */
  const imgCache = new Map();
  const svgUrl = (svg) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  function svgImage(svg) {
    if (!svg) return Promise.resolve(null);
    let p = imgCache.get(svg);
    if (!p) {
      p = new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = svgUrl(svg);
      });
      imgCache.set(svg, p);
      if (imgCache.size > 80) imgCache.delete(imgCache.keys().next().value);
    }
    return p;
  }
  const stickerById = (id) => STICKERS.find((s) => s.id === id);

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function shapePath(ctx, slot, x, y, w, h, r) {
    ctx.beginPath();
    if (slot.shape === "oval") ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else roundRectPath(ctx, x, y, w, h, r);
  }

  // object-fit: cover
  function drawCover(ctx, img, x, y, w, h) {
    const iw = img.width, ih = img.height;
    const s = Math.max(w / iw, h / ih);
    const sw = w / s, sh = h / s;
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  }

  function drawPlaceholder(ctx, w, h) {
    ctx.fillStyle = "#F3E6CF";
    ctx.fillRect(-w / 2, -h / 2, w, h);
    const r = Math.min(w, h) * 0.2;
    ctx.strokeStyle = "#CDB396";
    ctx.fillStyle = "#CDB396";
    ctx.lineWidth = r * 0.09;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(-r * 0.35, -r * 0.12, r * 0.09, 0, Math.PI * 2); ctx.arc(r * 0.35, -r * 0.12, r * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, r * 0.15, r * 0.32, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = "#F2B8CD";
    ctx.beginPath(); ctx.ellipse(-r * 0.6, r * 0.22, r * 0.14, r * 0.08, 0, 0, Math.PI * 2); ctx.ellipse(r * 0.6, r * 0.22, r * 0.14, r * 0.08, 0, 0, Math.PI * 2); ctx.fill();
  }

  function drawSlot(ctx, slot, photo, opts) {
    const { w, h } = slot, r = slot.radius || 0, b = slot.border || 0;
    ctx.save();
    ctx.translate(slot.x + w / 2, slot.y + h / 2);
    if (slot.rotation) ctx.rotate((slot.rotation * Math.PI) / 180);

    if (b) {
      ctx.save();
      // shadowBlur ignores the transform, so scale it by hand
      ctx.shadowColor = "rgba(40, 20, 10, .25)";
      ctx.shadowBlur = 14 * opts.scale;
      ctx.shadowOffsetY = 5 * opts.scale;
      ctx.fillStyle = slot.borderColor || "#fff";
      shapePath(ctx, slot, -w / 2 - b, -h / 2 - b, w + 2 * b, h + 2 * b, r ? r + b : 4);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    shapePath(ctx, slot, -w / 2, -h / 2, w, h, r);
    ctx.clip();
    if (photo) drawCover(ctx, photo, -w / 2, -h / 2, w, h);
    else if (opts.placeholders) drawPlaceholder(ctx, w, h);
    ctx.restore();

    if (opts.highlight) {
      shapePath(ctx, slot, -w / 2, -h / 2, w, h, r);
      if (!photo) {
        ctx.fillStyle = "rgba(217, 115, 159, .28)";
        ctx.fill();
      }
      ctx.lineWidth = Math.max(8, w * 0.035);
      ctx.setLineDash([ctx.lineWidth * 2, ctx.lineWidth * 1.4]);
      ctx.strokeStyle = "#D9739F";
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawText(ctx, t) {
    const family = t.font === "body" ? '"Quicksand", "Nunito", sans-serif' : '"Sniglet", "Chewy", sans-serif';
    const weight = t.weight || (t.font === "body" ? 600 : 400);
    let size = t.size;
    ctx.save();
    ctx.translate(t.x, t.y);
    if (t.rotation) ctx.rotate((t.rotation * Math.PI) / 180);
    ctx.textAlign = t.align || "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = t.color;
    if (t.spacing && "letterSpacing" in ctx) ctx.letterSpacing = t.spacing + "px";
    ctx.font = `${weight} ${size}px ${family}`;
    if (t.maxW) {
      while (ctx.measureText(t.text).width > t.maxW && size > 12) {
        size -= 2;
        ctx.font = `${weight} ${size}px ${family}`;
      }
    }
    ctx.fillText(t.text, 0, 0);
    ctx.restore();
  }

  // Caption + date: one line if it fits, otherwise the date drops to a smaller second line.
  function drawStamp(ctx, stamp, { caption = "", date = "" }) {
    const both = caption && date;
    const line = [caption, date].filter(Boolean).join("  ·  ");
    if (!line) return;
    const family = stamp.font === "body" ? '"Quicksand", sans-serif' : '"Sniglet", sans-serif';
    ctx.save();
    ctx.font = `${stamp.font === "body" ? 600 : 400} ${stamp.size}px ${family}`;
    const fits = ctx.measureText(line).width * 0.8 <= stamp.maxW;
    ctx.restore();
    if (!both || fits) return drawText(ctx, { ...stamp, text: line });
    const rad = ((stamp.rotation || 0) * Math.PI) / 180;
    const off = (dy) => ({ x: stamp.x - Math.sin(rad) * dy, y: stamp.y + Math.cos(rad) * dy });
    drawText(ctx, { ...stamp, ...off(-stamp.size * 0.3), text: caption });
    drawText(ctx, { ...stamp, ...off(stamp.size * 0.52), text: date, size: Math.round(stamp.size * 0.52), font: "body", weight: 700 });
  }

  async function compose(tpl, opts = {}) {
    const { scale = 1, photos = [], placeholders = true, highlight = -1, stickers = [], stampText = { caption: tpl.stamp && tpl.stamp.text } } = opts;
    await fontsReady;
    const [bg, overlay, ...stickerImgs] = await Promise.all([
      svgImage(tpl.bg),
      svgImage(tpl.overlay),
      ...stickers.map((s) => svgImage(stickerById(s.sticker).svg)),
    ]);

    const c = document.createElement("canvas");
    c.width = Math.round(tpl.width * scale);
    c.height = Math.round(tpl.height * scale);
    const ctx = c.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingQuality = "high";

    if (bg) ctx.drawImage(bg, 0, 0, tpl.width, tpl.height);
    tpl.slots.forEach((slot, i) => drawSlot(ctx, slot, photos[i], { placeholders, highlight: i === highlight, scale }));
    if (overlay) ctx.drawImage(overlay, 0, 0, tpl.width, tpl.height);
    (tpl.texts || []).forEach((t) => drawText(ctx, t));
    if (tpl.stamp && stampText) drawStamp(ctx, tpl.stamp, stampText);

    stickers.forEach((s, i) => {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate((s.rot * Math.PI) / 180);
      ctx.drawImage(stickerImgs[i], -s.size / 2, -s.size / 2, s.size, s.size);
      ctx.restore();
    });
    return c;
  }

  const fitScale = (tpl, boxW, boxH) => Math.min(boxW / tpl.width, boxH / tpl.height) * DPR;

  function stampText() {
    const date = state.showDate
      ? new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
      : "";
    return { caption: state.caption.trim(), date };
  }

  /* ------------------------------------------------------------------
   *  Router
   * ------------------------------------------------------------------ */
  const ROUTES = {
    "/": "home", "/frame": "frame", "/build": "frame", "/capture": "capture",
    "/decorate": "decorate", "/about": "about", "/privacy": "privacy",
  };
  const TITLES = { home: "", frame: "Your Frame", capture: "Capture", decorate: "Decorate", about: "About", privacy: "Privacy" };
  let currentScreen = null;
  let firstRoute = true;

  function onRoute() {
    const path = location.hash.replace(/^#/, "") || "/";
    const screen = ROUTES[path] || "home";

    if (screen === "capture" && !state.frameChosen) return location.replace("#/frame");
    if (screen === "decorate" && !allFilled()) return location.replace(state.frameChosen ? "#/capture" : "#/frame");

    if (currentScreen === "capture" && screen !== "capture") {
      cancelShoot();
      stopCamera();
    }

    $$(".screen").forEach((s) => (s.hidden = s.dataset.screen !== screen));
    $$("#menu a").forEach((a) => {
      if (a.getAttribute("href") === "#" + path) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    closeMenu(false);
    document.title = (TITLES[screen] ? TITLES[screen] + " · " : "") + "Snapsy Photobooth";
    currentScreen = screen;

    if (screen === "frame") setTab(path === "/build" ? "custom" : "templates", false);
    if (screen === "capture") enterCapture();
    if (screen === "decorate") enterDecorate();

    if (!firstRoute) {
      window.scrollTo(0, 0);
      const heading = $(`[data-screen="${screen}"] h1, [data-screen="${screen}"] h2`);
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
    firstRoute = false;
  }

  /* ------------------------------------------------------------------
   *  Menu
   * ------------------------------------------------------------------ */
  const menuBtn = $("#menuBtn"), menu = $("#menu");
  function closeMenu(returnFocus) {
    if (menu.hidden) return;
    menu.hidden = true;
    menuBtn.setAttribute("aria-expanded", "false");
    if (returnFocus) menuBtn.focus();
  }
  menuBtn.addEventListener("click", () => {
    const open = menu.hidden;
    menu.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    if (open) menu.querySelector("a").focus();
  });
  document.addEventListener("click", (e) => {
    if (!menu.hidden && !e.target.closest(".menu-wrap")) closeMenu(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !menu.hidden) closeMenu(true);
  });

  /* ------------------------------------------------------------------
   *  2. Frame: tabs
   * ------------------------------------------------------------------ */
  const tabs = { templates: $("#tabTemplates"), custom: $("#tabCustom") };
  let activeTab = "templates";
  function setTab(name, updateHash = true) {
    activeTab = name;
    for (const [key, btn] of Object.entries(tabs)) {
      const on = key === name;
      btn.setAttribute("aria-selected", String(on));
      btn.tabIndex = on ? 0 : -1;
    }
    $("#panelTemplates").hidden = name !== "templates";
    $("#panelCustom").hidden = name !== "custom";
    if (updateHash) history.replaceState(null, "", name === "custom" ? "#/build" : "#/frame");
    if (name === "custom") renderCustomPreview();
  }
  tabs.templates.addEventListener("click", () => setTab("templates"));
  tabs.custom.addEventListener("click", () => setTab("custom"));
  $(".segmented").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const next = activeTab === "templates" ? "custom" : "templates";
    setTab(next);
    tabs[next].focus();
    e.preventDefault();
  });

  /* ------------------------------------------------------------------
   *  2a. Templates carousel
   * ------------------------------------------------------------------ */
  const stage = $("#carStage");
  const narrow = window.matchMedia("(max-width: 600px)");
  let cards = [];

  function buildCarousel() {
    stage.innerHTML = "";
    cards = TEMPLATES.map((t, i) => {
      const n = t.slots.length;
      const card = document.createElement("div");
      card.className = "car-card";
      card.innerHTML =
        (t.isNew ? '<span class="badge badge-new">New</span>' : "") +
        `<span class="badge badge-count">${n} ${n === 1 ? "pic" : "pics"}</span><div class="skeleton"></div>`;
      card.addEventListener("click", () => {
        if (!swipe.moved && i !== state.carouselIndex) goTo(i);
      });
      stage.append(card);
      return card;
    });
    layoutCarousel();

    // Draw the previews with the real compositor, so they match the result.
    TEMPLATES.forEach(async (t, i) => {
      const c = await compose(t, { scale: fitScale(t, 270, 400) });
      const img = new Image();
      img.alt = `${t.name} template preview`;
      img.src = c.toDataURL("image/png");
      cards[i].querySelector(".skeleton").replaceWith(img);
    });
  }

  function layoutCarousel() {
    const n = TEMPLATES.length, cur = state.carouselIndex;
    const step = narrow.matches ? 80 : 94;
    cards.forEach((card, i) => {
      let off = i - cur;
      if (off > n / 2) off -= n;
      if (off < -n / 2) off += n;
      const abs = Math.abs(off);
      card.style.transform = `translate(-50%, -50%) translateX(${off * step}%) scale(${abs ? 0.74 : 1})`;
      card.style.opacity = abs === 0 ? 1 : abs === 1 ? 0.5 : 0;
      card.style.zIndex = String(10 - abs);
      card.style.pointerEvents = abs <= 1 ? "auto" : "none";
      card.classList.toggle("is-center", abs === 0);
      card.setAttribute("aria-hidden", String(abs !== 0));
    });
    const t = TEMPLATES[cur];
    $("#carName").textContent = t.name;
    $("#carCount").textContent = `${cur + 1} / ${n}`;
  }

  function goTo(i) {
    const n = TEMPLATES.length;
    state.carouselIndex = ((i % n) + n) % n;
    layoutCarousel();
  }

  $("#carPrev").addEventListener("click", () => goTo(state.carouselIndex - 1));
  $("#carNext").addEventListener("click", () => goTo(state.carouselIndex + 1));
  narrow.addEventListener("change", layoutCarousel);

  // swipe
  const swipe = { x: 0, y: 0, id: null, moved: false };
  stage.addEventListener("pointerdown", (e) => {
    swipe.id = e.pointerId;
    swipe.x = e.clientX;
    swipe.y = e.clientY;
    swipe.moved = false;
  });
  stage.addEventListener("pointerup", (e) => {
    if (e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
    swipe.id = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      swipe.moved = true;
      goTo(state.carouselIndex + (dx < 0 ? 1 : -1));
      setTimeout(() => (swipe.moved = false), 50);
    }
  });
  stage.addEventListener("pointercancel", () => (swipe.id = null));

  document.addEventListener("keydown", (e) => {
    if (currentScreen !== "frame" || activeTab !== "templates") return;
    if (e.target.closest("input, textarea, .segmented, .menu")) return;
    if (e.key === "ArrowLeft") { goTo(state.carouselIndex - 1); e.preventDefault(); }
    if (e.key === "ArrowRight") { goTo(state.carouselIndex + 1); e.preventDefault(); }
  });

  $("#shareTemplate").addEventListener("click", async () => {
    const url = `${location.origin}${location.pathname}?template=${TEMPLATES[state.carouselIndex].id}`;
    toast((await copyText(url)) ? "Link copied! ✦" : url);
  });

  $("#useTemplate").addEventListener("click", () => {
    state.templateId = TEMPLATES[state.carouselIndex].id;
    chooseFrame("template");
  });

  /* ------------------------------------------------------------------
   *  2b. Build your own
   * ------------------------------------------------------------------ */
  const layoutGrid = $("#layoutGrid");
  layoutGrid.setAttribute("role", "radiogroup");
  layoutGrid.setAttribute("aria-label", "Layout");
  LAYOUTS.forEach((l) => {
    const b = document.createElement("button");
    b.className = "layout-card";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", "false");
    b.dataset.layout = l.id;
    b.innerHTML = `<span class="blocks" aria-hidden="true">${"<i></i>".repeat(l.count)}</span>${l.name}<small>${l.count} photo${l.count > 1 ? "s" : ""}</small>`;
    b.addEventListener("click", () => {
      state.layout = l.id;
      syncBuildUI();
    });
    layoutGrid.append(b);
  });

  const swatchBox = $("#swatches");
  swatchBox.setAttribute("role", "radiogroup");
  swatchBox.setAttribute("aria-label", "Frame color");
  SWATCHES.forEach(([name, hex]) => {
    const b = document.createElement("button");
    b.className = "swatch";
    b.style.background = hex;
    b.dataset.hex = hex;
    b.title = name;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-label", name);
    b.addEventListener("click", () => {
      state.frameColor = hex;
      syncBuildUI();
    });
    swatchBox.append(b);
  });

  // HSL sliders
  const hue = $("#hue"), sat = $("#sat"), light = $("#light");
  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const fn = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return "#" + [fn(0), fn(8), fn(4)].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function onSlider() {
    state.frameColor = hslToHex(+hue.value, +sat.value, +light.value);
    syncBuildUI();
  }
  [hue, sat, light].forEach((el) => el.addEventListener("input", onSlider));
  $("#slidersBtn").addEventListener("click", (e) => {
    const box = $("#sliders");
    box.hidden = !box.hidden;
    e.currentTarget.setAttribute("aria-expanded", String(!box.hidden));
    if (!box.hidden) onSlider();
  });

  function syncBuildUI() {
    $$(".layout-card").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.layout === state.layout)));
    $$(".swatch").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.hex === state.frameColor)));
    $("#sliderChip").style.background = state.frameColor;
    $("#sliderHex").textContent = state.frameColor;
    $("#customNext").disabled = !state.layout;
    renderCustomPreview();
  }

  let previewToken = 0;
  async function renderCustomPreview() {
    const box = $("#customPreview");
    if (!state.layout) {
      box.classList.remove("filled");
      box.innerHTML = '<span class="placeholder">Pick a layout</span>';
      $("#customCaption").innerHTML = "&nbsp;";
      return;
    }
    const my = ++previewToken;
    const tpl = buildCustomTemplate(state.layout, state.frameColor);
    const c = await compose(tpl, { scale: fitScale(tpl, 184, 394) });
    if (my !== previewToken) return;
    c.setAttribute("role", "img");
    c.setAttribute("aria-label", `${tpl.name} preview`);
    box.classList.add("filled");
    box.replaceChildren(c);
    const swatch = SWATCHES.find(([, hex]) => hex === state.frameColor);
    $("#customCaption").textContent = `${tpl.name} · ${swatch ? swatch[0] : state.frameColor}`;
  }

  $("#customNext").addEventListener("click", () => {
    if (state.layout) chooseFrame("custom");
  });

  function chooseFrame(mode) {
    const oldKey = state.frameChosen ? frameKey() : null;
    state.mode = mode;
    const tpl = currentTemplate();
    const n = tpl.slots.length;
    // Keep any photos already taken if the new frame holds the same number.
    if (state.photos.length !== n) state.photos = Array(n).fill(null);
    if (frameKey() !== oldKey) {
      state.stickers = [];
      state.caption = tpl.stamp.text;
    }
    state.frameChosen = true;
    state.activeSlot = nextEmpty(-1);
    location.hash = "#/capture";
  }

  /* ------------------------------------------------------------------
   *  3. Capture
   * ------------------------------------------------------------------ */
  const video = $("#video"), videoGlow = $("#videoGlow"), camFrame = $("#camFrame");
  const snapBtn = $("#snapBtn"), countdownEl = $("#countdown");
  let stream = null;

  function nextEmpty(from) {
    const n = state.photos.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k + n) % n;
      if (!state.photos[i]) return i;
    }
    return -1;
  }

  const cameraReady = () => !!stream && video.videoWidth > 0;

  const CAM_ERRORS = {
    denied: ["Camera's a little shy", "Camera access was blocked. You can allow it from the camera icon in your browser's address bar, then tap Try again. Or upload photos instead!"],
    missing: ["No camera found", "We couldn't find a camera on this device. You can still upload photos to fill your frame."],
    busy: ["Camera is busy", "Another app or tab might be using your camera. Close it and tap Try again, or upload photos."],
    insecure: ["Camera needs a secure page", "Browsers only allow the camera on https:// or localhost pages. Open Snapsy that way, or upload photos for now."],
    unsupported: ["No camera support", "This browser can't use the camera. Try a recent Chrome, Safari, Edge or Firefox, or upload photos."],
    other: ["Camera's napping", "Something went wrong starting the camera. Tap Try again, or upload photos instead."],
  };

  function showCamMessage(kind) {
    const [title, text] = CAM_ERRORS[kind] || CAM_ERRORS.other;
    $("#camMsgTitle").textContent = title;
    $("#camMsgText").textContent = text;
    $("#camMessage").hidden = false;
    updateCaptureControls();
  }

  async function startCamera() {
    $("#camMessage").hidden = true;
    if (stream) return;
    if (!window.isSecureContext) return showCamMessage("insecure");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return showCamMessage("unsupported");
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      if (currentScreen !== "capture") {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = s;
      video.srcObject = stream;
      videoGlow.srcObject = stream;
      video.onloadedmetadata = updateCaptureControls;
      await video.play().catch(() => {});
      videoGlow.play().catch(() => {});
    } catch (err) {
      const map = {
        NotAllowedError: "denied", SecurityError: "denied", PermissionDeniedError: "denied",
        NotFoundError: "missing", OverconstrainedError: "missing", DevicesNotFoundError: "missing",
        NotReadableError: "busy", TrackStartError: "busy", AbortError: "busy",
      };
      showCamMessage(map[err && err.name] || "other");
    }
    updateCaptureControls();
  }

  function stopCamera() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
    videoGlow.srcObject = null;
  }

  function applyLiveFilter() {
    const f = FILTERS[state.filter];
    video.style.filter = cssFilter(state.filter);
    videoGlow.style.filter = `blur(10px) brightness(1.15) ${f.ops.length ? cssFilter(state.filter) : ""}`;
    camFrame.classList.toggle("glow", !!f.glow);
    const tint = $("#camTint");
    if (f.tint) {
      tint.style.background = f.tint[0];
      tint.style.opacity = f.tint[1];
      tint.style.mixBlendMode = f.tint[2];
    } else {
      tint.style.opacity = 0;
    }
  }

  // filter chips
  const filterBox = $("#filters");
  Object.entries(FILTERS).forEach(([key, f]) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.setAttribute("role", "radio");
    b.dataset.filter = key;
    b.innerHTML = `<span class="dot" style="background:${f.dot}" aria-hidden="true"></span>${f.name}`;
    b.addEventListener("click", () => {
      state.filter = key;
      syncFilterChips();
      applyLiveFilter();
    });
    filterBox.append(b);
  });
  function syncFilterChips() {
    $$("#filters .chip").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.filter === state.filter)));
  }

  $$("#timerSeg button").forEach((b) =>
    b.addEventListener("click", () => {
      state.countdown = +b.dataset.sec;
      $$("#timerSeg button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    })
  );
  $("#autoMode").addEventListener("change", (e) => (state.auto = e.target.checked));
  $("#soundBtn").addEventListener("click", (e) => {
    state.sound = !state.sound;
    e.currentTarget.setAttribute("aria-pressed", String(state.sound));
    e.currentTarget.setAttribute("aria-label", state.sound ? "Sound on" : "Sound off");
  });

  // shooting
  let shootToken = 0, shooting = false;

  function setBusy(on) {
    shooting = on;
    snapBtn.classList.toggle("busy", on);
    snapBtn.setAttribute("aria-label", on ? "Stop countdown" : "Take photo");
    updateCaptureControls();
  }

  function cancelShoot() {
    shootToken++;
    countdownEl.textContent = "";
    if (shooting) setBusy(false);
  }

  async function runCountdown(seconds, token) {
    for (let i = seconds; i > 0; i--) {
      if (token !== shootToken) return false;
      countdownEl.innerHTML = `<span>${i}</span>`;
      beep(i === 1 ? 1040 : 780);
      await wait(1000);
    }
    countdownEl.textContent = "";
    return token === shootToken;
  }

  function flash() {
    const el = $("#flash");
    el.classList.remove("go");
    void el.offsetWidth; // restart the animation
    el.classList.add("go");
  }

  function takePhoto() {
    if (!cameraReady() || state.activeSlot < 0) return;
    flash();
    shutterSound();
    state.photos[state.activeSlot] = snapshot(video, video.videoWidth, video.videoHeight, true, state.filter);
    state.activeSlot = nextEmpty(state.activeSlot);
    renderCaptureSide();
  }

  async function onSnap() {
    if (shooting) return cancelShoot();
    if (!cameraReady()) return toast("The camera isn't ready yet");
    if (state.activeSlot < 0) return toast("All filled! Tap a photo to retake it");
    const my = ++shootToken;
    setBusy(true);
    while (my === shootToken) {
      if (!(await runCountdown(state.countdown, my))) break;
      takePhoto();
      if (!state.auto || state.activeSlot < 0) break;
      await wait(1200);
    }
    if (my === shootToken) setBusy(false);
  }
  snapBtn.addEventListener("click", onSnap);

  document.addEventListener("keydown", (e) => {
    if (currentScreen !== "capture" || e.code !== "Space") return;
    if (e.target.closest("button, input, a, select, textarea, [role='radio']")) return;
    e.preventDefault();
    onSnap();
  });

  // uploads
  const fileInput = $("#fileInput");
  const openUpload = () => fileInput.click();
  $("#uploadBtn").addEventListener("click", openUpload);
  $("#camUpload2").addEventListener("click", openUpload);
  $("#camRetry").addEventListener("click", () => {
    stopCamera();
    startCamera();
  });

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { resolve(img); URL.revokeObjectURL(url); };
      img.onerror = () => { reject(new Error("bad image")); URL.revokeObjectURL(url); };
      img.src = url;
    });
  }

  fileInput.addEventListener("change", async () => {
    const files = [...fileInput.files].filter((f) => f.type.startsWith("image/"));
    fileInput.value = "";
    if (!files.length) return;
    if (state.activeSlot < 0) state.activeSlot = 0; // all full: start replacing from the top
    let placed = 0, failed = 0;
    for (const file of files) {
      if (state.activeSlot < 0) break;
      try {
        const img = await loadImage(file);
        state.photos[state.activeSlot] = snapshot(img, img.naturalWidth, img.naturalHeight, false, state.filter);
        state.activeSlot = nextEmpty(state.activeSlot);
        placed++;
      } catch {
        failed++;
      }
    }
    renderCaptureSide();
    if (failed) toast(`Couldn't read ${failed} file${failed > 1 ? "s" : ""}`);
    else if (placed < files.length) toast(`Added ${placed}. Your frame only holds ${state.photos.length}`);
    else toast(`Added ${placed} photo${placed > 1 ? "s" : ""} ✦`);
  });

  // side panel: frame thumbnail + slot chips
  const thumbUrls = new WeakMap();
  function thumbUrl(photo) {
    if (!thumbUrls.has(photo)) {
      const c = document.createElement("canvas");
      c.width = c.height = 108;
      drawCover(c.getContext("2d"), photo, 0, 0, 108, 108);
      thumbUrls.set(photo, c.toDataURL("image/jpeg", 0.8));
    }
    return thumbUrls.get(photo);
  }

  let thumbToken = 0;
  async function renderCaptureSide() {
    const tpl = currentTemplate();
    const n = state.photos.length;
    const filled = state.photos.filter(Boolean).length;

    $("#captureSub").textContent = state.activeSlot >= 0
      ? `Photo ${state.activeSlot + 1} of ${n}${state.photos[state.activeSlot] ? " (retake)" : ""}`
      : `All ${n} done! Ready to decorate`;
    $("#toDecorate").disabled = filled < n;

    const chips = $("#slotChips");
    chips.innerHTML = "";
    state.photos.forEach((p, i) => {
      const b = document.createElement("button");
      b.className = "slot-chip" + (p ? " filled" : "") + (i === state.activeSlot ? " active" : "");
      b.setAttribute("aria-label", p ? `Photo ${i + 1}: retake` : `Photo ${i + 1}: empty, shoot this next`);
      b.setAttribute("aria-pressed", String(i === state.activeSlot));
      b.innerHTML = p ? `<img src="${thumbUrl(p)}" alt=""><span class="num">${i + 1}</span>` : `${i + 1}`;
      b.addEventListener("click", () => {
        if (shooting) cancelShoot();
        state.activeSlot = i;
        renderCaptureSide();
      });
      chips.append(b);
    });
    updateCaptureControls();

    const my = ++thumbToken;
    const c = await compose(tpl, { scale: fitScale(tpl, 220, narrow.matches ? 230 : 290), photos: state.photos, highlight: state.activeSlot, stampText: stampText() });
    if (my !== thumbToken) return;
    c.setAttribute("role", "img");
    c.setAttribute("aria-label", `${tpl.name}: ${filled} of ${n} photos taken`);
    $("#frameThumb").replaceChildren(c);
  }

  function updateCaptureControls() {
    snapBtn.disabled = !shooting && (!cameraReady() || state.activeSlot < 0);
  }

  function enterCapture() {
    syncFilterChips();
    applyLiveFilter();
    renderCaptureSide();
    startCamera();
  }

  $("#changeFrame").addEventListener("click", () => {
    location.hash = state.mode === "custom" ? "#/build" : "#/frame";
  });
  $("#clearAll").addEventListener("click", () => {
    cancelShoot();
    state.photos = state.photos.map(() => null);
    state.activeSlot = 0;
    renderCaptureSide();
  });
  $("#toDecorate").addEventListener("click", () => {
    if (allFilled()) location.hash = "#/decorate";
  });

  /* ------------------------------------------------------------------
   *  4. Decorate + download
   * ------------------------------------------------------------------ */
  const resultCanvas = $("#resultCanvas"), layer = $("#stickerLayer");
  let selectedUid = null, uidSeq = 0, resultToken = 0;

  async function renderResult() {
    const tpl = currentTemplate();
    const my = ++resultToken;
    const c = await compose(tpl, { scale: DPR, photos: state.photos, placeholders: false, stampText: stampText() });
    if (my !== resultToken) return;
    resultCanvas.width = c.width;
    resultCanvas.height = c.height;
    resultCanvas.getContext("2d").drawImage(c, 0, 0);
    resultCanvas.setAttribute("role", "img");
    resultCanvas.setAttribute("aria-label", `Your finished ${tpl.name}`);
  }

  function enterDecorate() {
    $("#caption").value = state.caption;
    $("#showDate").checked = state.showDate;
    renderResult();
    renderStickers();
  }

  // sticker tray
  STICKERS.forEach((s) => {
    const b = document.createElement("button");
    b.setAttribute("aria-label", `Add ${s.name.toLowerCase()} sticker`);
    b.innerHTML = `<img src="${svgUrl(s.svg)}" alt="">`;
    b.addEventListener("click", () => addSticker(s.id));
    $("#stickerTray").append(b);
  });

  function addSticker(id) {
    const tpl = currentTemplate();
    const jitter = () => (Math.random() - 0.5) * tpl.width * 0.3;
    const s = {
      uid: ++uidSeq, sticker: id,
      x: tpl.width / 2 + jitter(), y: tpl.height / 2 + jitter(),
      size: Math.round(tpl.width * 0.2), rot: Math.round((Math.random() - 0.5) * 24),
    };
    state.stickers.push(s);
    selectedUid = s.uid;
    renderStickers();
    layer.querySelector(`[data-uid="${s.uid}"]`).focus();
  }

  function placeSticker(el, s) {
    const tpl = currentTemplate();
    el.style.left = ((s.x - s.size / 2) / tpl.width) * 100 + "%";
    el.style.top = ((s.y - s.size / 2) / tpl.height) * 100 + "%";
    el.style.width = (s.size / tpl.width) * 100 + "%";
    el.style.height = (s.size / tpl.height) * 100 + "%";
    el.style.transform = `rotate(${s.rot}deg)`;
  }

  function renderStickers() {
    layer.innerHTML = "";
    state.stickers.forEach((s) => {
      const meta = stickerById(s.sticker);
      const el = document.createElement("div");
      el.className = "sticker" + (s.uid === selectedUid ? " selected" : "");
      el.dataset.uid = s.uid;
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", `${meta.name} sticker. Arrow keys move, plus and minus resize, square brackets rotate, Delete removes.`);
      el.innerHTML = `<img src="${svgUrl(meta.svg)}" alt=""><button class="remove" aria-label="Remove ${meta.name.toLowerCase()} sticker" tabindex="-1">×</button><span class="handle" aria-hidden="true"></span>`;
      placeSticker(el, s);
      layer.append(el);
    });
  }

  function select(uid) {
    selectedUid = uid;
    $$(".sticker", layer).forEach((el) => el.classList.toggle("selected", +el.dataset.uid === uid));
  }
  function removeSticker(uid) {
    state.stickers = state.stickers.filter((s) => s.uid !== uid);
    if (selectedUid === uid) selectedUid = null;
    renderStickers();
  }

  const drag = { mode: null, s: null, el: null };
  layer.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".sticker");
    if (!el) return select(null);
    if (e.target.closest(".remove")) return;
    const s = state.stickers.find((x) => x.uid === +el.dataset.uid);
    select(s.uid);
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const tpl = currentTemplate();
    const lr = layer.getBoundingClientRect();
    drag.el = el;
    drag.s = s;
    drag.k = tpl.width / lr.width;
    drag.start = { px: e.clientX, py: e.clientY, x: s.x, y: s.y, size: s.size, rot: s.rot };
    if (e.target.closest(".handle")) {
      const r = el.getBoundingClientRect();
      drag.mode = "resize";
      drag.cx = r.left + r.width / 2;
      drag.cy = r.top + r.height / 2;
      drag.start.dist = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) || 1;
      drag.start.angle = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
    } else {
      drag.mode = "move";
      el.classList.add("dragging");
    }
  });
  layer.addEventListener("pointermove", (e) => {
    if (!drag.mode) return;
    const { s, start } = drag, tpl = currentTemplate();
    if (drag.mode === "move") {
      s.x = Math.max(0, Math.min(tpl.width, start.x + (e.clientX - start.px) * drag.k));
      s.y = Math.max(0, Math.min(tpl.height, start.y + (e.clientY - start.py) * drag.k));
    } else {
      const dist = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy);
      const angle = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
      s.size = Math.max(tpl.width * 0.06, Math.min(tpl.width, start.size * (dist / start.dist)));
      s.rot = Math.round(start.rot + ((angle - start.angle) * 180) / Math.PI);
    }
    placeSticker(drag.el, s);
  });
  const endDrag = () => {
    if (drag.el) drag.el.classList.remove("dragging");
    drag.mode = null;
    drag.el = null;
  };
  layer.addEventListener("pointerup", endDrag);
  layer.addEventListener("pointercancel", endDrag);

  layer.addEventListener("click", (e) => {
    const rm = e.target.closest(".remove");
    if (rm) removeSticker(+rm.closest(".sticker").dataset.uid);
  });
  layer.addEventListener("focusin", (e) => {
    const el = e.target.closest(".sticker");
    if (el) select(+el.dataset.uid);
  });

  layer.addEventListener("keydown", (e) => {
    const el = e.target.closest(".sticker");
    if (!el) return;
    const s = state.stickers.find((x) => x.uid === +el.dataset.uid);
    const tpl = currentTemplate();
    const step = e.shiftKey ? 40 : 10;
    const keys = {
      ArrowLeft: () => (s.x = Math.max(0, s.x - step)),
      ArrowRight: () => (s.x = Math.min(tpl.width, s.x + step)),
      ArrowUp: () => (s.y = Math.max(0, s.y - step)),
      ArrowDown: () => (s.y = Math.min(tpl.height, s.y + step)),
      "+": () => (s.size = Math.min(tpl.width, s.size * 1.1)),
      "=": () => (s.size = Math.min(tpl.width, s.size * 1.1)),
      "-": () => (s.size = Math.max(tpl.width * 0.06, s.size / 1.1)),
      "[": () => (s.rot -= 10),
      "]": () => (s.rot += 10),
    };
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      const idx = state.stickers.indexOf(s);
      removeSticker(s.uid);
      const next = $$(".sticker", layer)[Math.min(idx, state.stickers.length - 1)];
      (next || $("#stickerTray button")).focus();
      return;
    }
    if (e.key === "Escape") { select(null); el.blur(); return; }
    if (keys[e.key]) {
      e.preventDefault();
      keys[e.key]();
      placeSticker(el, s);
    }
  });

  // text stamp
  let captionRaf = 0;
  $("#caption").addEventListener("input", (e) => {
    state.caption = e.target.value;
    cancelAnimationFrame(captionRaf);
    captionRaf = requestAnimationFrame(renderResult);
  });
  $("#showDate").addEventListener("change", (e) => {
    state.showDate = e.target.checked;
    renderResult();
  });

  // export
  async function exportBlob() {
    const tpl = currentTemplate();
    const c = await compose(tpl, { scale: 2, photos: state.photos, placeholders: false, stickers: state.stickers, stampText: stampText() });
    return new Promise((resolve) => c.toBlob(resolve, "image/png"));
  }
  const fileName = () => {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return `snapsy-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.png`;
  };
  function downloadBlob(blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  async function withBusy(btn, fn) {
    if (btn.disabled) return;
    btn.disabled = true;
    try { await fn(); } finally { btn.disabled = false; }
  }

  $("#downloadBtn").addEventListener("click", (e) =>
    withBusy(e.currentTarget, async () => {
      const blob = await exportBlob();
      if (!blob) return toast("Couldn't make the image, sorry!");
      downloadBlob(blob);
      toast("Saved! ✦");
    })
  );

  $("#shareBtn").addEventListener("click", (e) =>
    withBusy(e.currentTarget, async () => {
      const blob = await exportBlob();
      if (!blob) return toast("Couldn't make the image, sorry!");
      const file = new File([blob], fileName(), { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "My Snapsy strip" });
        } catch (err) {
          if (err.name !== "AbortError") toast("Sharing didn't work, try Download instead");
        }
      } else {
        downloadBlob(blob);
        toast("Sharing isn't available here, so we saved it instead");
      }
    })
  );

  $("#retakeBtn").addEventListener("click", () => {
    state.activeSlot = nextEmpty(-1);
    location.hash = "#/capture";
    toast("Tap any photo to retake it");
  });

  $("#startOverBtn").addEventListener("click", () => {
    if (!confirm("Start over? Your photos and stickers will be cleared.")) return;
    resetAll();
    location.hash = "#/";
  });

  function resetAll() {
    cancelShoot();
    Object.assign(state, { photos: [], stickers: [], frameChosen: false, activeSlot: 0, caption: "" });
    selectedUid = null;
  }

  /* ------------------------------------------------------------------
   *  Boot
   * ------------------------------------------------------------------ */
  const params = new URLSearchParams(location.search);
  const deep = params.get("template");
  if (deep) {
    const i = TEMPLATES.findIndex((t) => t.id === deep);
    if (i >= 0) {
      state.carouselIndex = i;
      state.templateId = deep;
      if (!location.hash || location.hash === "#/") history.replaceState(null, "", location.pathname + location.search + "#/frame");
    }
  }

  buildCarousel();
  syncBuildUI();
  window.addEventListener("hashchange", onRoute);
  onRoute();
})();
