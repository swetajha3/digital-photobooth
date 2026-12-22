/* =====================================================================
 *  Snapsy: template + sticker data
 *
 *  Every template is plain data. To add one, push another object onto
 *  TEMPLATES with:
 *    id, name, isNew       identity + "NEW" badge
 *    width, height         canvas size in design units (download = 2x)
 *    bg                    SVG string drawn underneath the photos
 *    overlay   (optional)  SVG string drawn on top of the photos
 *    slots                 [{ x, y, w, h, rotation, shape, radius,
 *                             border, borderColor }]  (x/y = top-left)
 *    texts     (optional)  fixed words drawn with the web fonts
 *    stamp                 where the caption / date goes + default text
 *  All artwork here is original and drawn in code.
 * ===================================================================== */

(function () {
  "use strict";

  /* ---------- tiny SVG helpers ---------- */

  const svgDoc = (w, h, body, defs = "") =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    (defs ? `<defs>${defs}</defs>` : "") + body + `</svg>`;

  // Seeded RNG so sparkles and spots look the same every time.
  function rng(seed) {
    let a = seed;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const f = (n) => Math.round(n * 10) / 10;

  function starPath(cx, cy, outer, inner, points = 5, rot = -90) {
    let d = "";
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 ? inner : outer;
      const a = ((rot + (i * 180) / points) * Math.PI) / 180;
      d += (i ? "L" : "M") + f(cx + r * Math.cos(a)) + " " + f(cy + r * Math.sin(a));
    }
    return d + "Z";
  }

  // A soft four-point twinkle.
  const sparkle = (cx, cy, r) =>
    `M${f(cx)} ${f(cy - r)}Q${f(cx)} ${f(cy)} ${f(cx + r)} ${f(cy)}Q${f(cx)} ${f(cy)} ${f(cx)} ${f(cy + r)}` +
    `Q${f(cx)} ${f(cy)} ${f(cx - r)} ${f(cy)}Q${f(cx)} ${f(cy)} ${f(cx)} ${f(cy - r)}Z`;

  const cloud = (cx, cy, s, fill = "#fff", op = 0.95) =>
    `<g fill="${fill}" opacity="${op}" transform="translate(${cx} ${cy}) scale(${s})">` +
    `<circle cx="-40" cy="8" r="26"/><circle cx="-10" cy="-10" r="34"/><circle cx="28" cy="0" r="28"/>` +
    `<circle cx="52" cy="14" r="18"/><rect x="-62" y="10" width="130" height="26" rx="13"/></g>`;

  const bowShape = (fill = "#D9739F", stroke = "#B4527E") =>
    `<g fill="${fill}" stroke="${stroke}" stroke-width="5" stroke-linejoin="round">` +
    `<path d="M-6 10 L-40 84 L-22 74 L-12 94 L8 14 Z"/><path d="M6 10 L40 84 L22 74 L12 94 L-8 14 Z"/>` +
    `<path d="M0 0 C-30 -44 -92 -42 -90 0 C-92 42 -30 44 0 0 Z"/>` +
    `<path d="M0 0 C30 -44 92 -42 90 0 C92 42 30 44 0 0 Z"/>` +
    `<path d="M-60 -10 C-48 -4 -30 -2 -14 0 M60 -10 C48 -4 30 -2 14 0" fill="none" opacity=".45"/>` +
    `<rect x="-16" y="-18" width="32" height="36" rx="12"/></g>`;

  const heartPath =
    "M50 86 C20 66 8 48 14 32 C20 16 42 14 50 30 C58 14 80 16 86 32 C92 48 80 66 50 86 Z";

  /* ================================================================
   *  Templates
   * ================================================================ */

  const TEMPLATES = [];

  /* 1. Christmas tree: six ornament photos in a triangle */
  (() => {
    const W = 800, H = 1100, r = rng(7);
    let dots = "";
    for (let i = 0; i < 150; i++) {
      dots += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.8 + r() * 2.6)}" fill="${r() < 0.65 ? "#F6D77A" : "#FFF4D6"}" opacity="${(0.3 + r() * 0.6).toFixed(2)}"/>`;
    }
    for (let i = 0; i < 18; i++) {
      dots += `<path d="${sparkle(r() * W, r() * H * 0.9, 6 + r() * 11)}" fill="#F6D77A" opacity=".9"/>`;
    }
    const garland = (d) => `<path d="${d}" fill="none" stroke="#F6D77A" stroke-width="6" stroke-linecap="round" stroke-dasharray="1 16"/>`;
    const bg = svgDoc(W, H,
      `<rect width="${W}" height="${H}" fill="url(#g)"/>${dots}` +
      `<rect x="362" y="870" width="76" height="80" rx="8" fill="#6B3F22"/>` +
      `<path d="M400 120 L60 905 L740 905 Z" fill="#2C7A4B"/>` +
      `<path d="M400 70 L225 390 L575 390 Z" fill="#3E9A5E"/>` +
      `<path d="M400 250 L140 650 L660 650 Z" fill="#3E9A5E"/>` +
      `<path d="M400 470 L45 905 L755 905 Z" fill="#3E9A5E"/>` +
      garland("M260 360 Q400 410 545 350") + garland("M180 620 Q400 690 625 600") + garland("M90 870 Q400 940 715 860") +
      `<path d="M-20 1000 Q200 920 400 950 Q620 915 820 990 L820 1120 L-20 1120 Z" fill="#FAF3D6"/>` +
      `<path d="${starPath(400, 92, 56, 24)}" fill="#F6D77A" stroke="#E2AE3C" stroke-width="6" stroke-linejoin="round"/>`,
      `<radialGradient id="g" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#2F6B45"/><stop offset="1" stop-color="#0F2E1D"/></radialGradient>`
    );
    const s = 190, b = 12, c = "#FFFBF0";
    TEMPLATES.push({
      id: "christmas-tree", name: "Christmas Tree", isNew: true, width: W, height: H, bg,
      slots: [
        { x: 305, y: 160, w: s, h: s, rotation: -3, border: b, borderColor: c },
        { x: 175, y: 405, w: s, h: s, rotation: 4, border: b, borderColor: c },
        { x: 435, y: 405, w: s, h: s, rotation: -4, border: b, borderColor: c },
        { x: 60, y: 655, w: s, h: s, rotation: -5, border: b, borderColor: c },
        { x: 305, y: 665, w: s, h: s, rotation: 2, border: b, borderColor: c },
        { x: 550, y: 655, w: s, h: s, rotation: 5, border: b, borderColor: c },
      ],
      stamp: { x: 400, y: 1040, size: 56, color: "#A5243B", maxW: 640, text: "merry & bright" },
    });
  })();

  /* 2. Classic 3-photo strip on a leopard print */
  (() => {
    const W = 600, H = 1800, r = rng(21);
    let spots = "";
    for (let i = 0; i < 120; i++) {
      const cx = r() * (W + 60) - 30, cy = r() * (H + 60) - 30, sc = 0.7 + r() * 0.8, rot = r() * 180;
      spots += `<g transform="translate(${f(cx)} ${f(cy)}) rotate(${f(rot)}) scale(${sc.toFixed(2)})">` +
        `<ellipse rx="15" ry="11" fill="#C9874A"/>`;
      const blobs = 4 + Math.floor(r() * 2);
      for (let k = 0; k < blobs; k++) {
        const a = (k / blobs) * Math.PI * 2 + r() * 0.5;
        spots += `<ellipse cx="${f(Math.cos(a) * 19)}" cy="${f(Math.sin(a) * 15)}" rx="${f(6 + r() * 3)}" ry="4.5" transform="rotate(${f((a * 180) / Math.PI + 90)} ${f(Math.cos(a) * 19)} ${f(Math.sin(a) * 15)})" fill="#3A2617"/>`;
      }
      spots += `</g>`;
    }
    const bg = svgDoc(W, H,
      `<rect width="${W}" height="${H}" fill="#E3B577"/>${spots}` +
      `<rect x="80" y="1600" width="440" height="150" rx="75" fill="#FAF3D6" stroke="#3A2617" stroke-width="4"/>`
    );
    TEMPLATES.push({
      id: "wild-strip", name: "Wild Strip", width: W, height: H, bg,
      slots: [50, 560, 1070].map((y) => ({ x: 50, y, w: 500, h: 470, radius: 8, border: 8, borderColor: "#FAF3D6" })),
      stamp: { x: 300, y: 1676, size: 52, color: "#8C6B5D", maxW: 380, text: "wild ones" },
    });
  })();

  /* 3. Clothesline under a blue sky */
  (() => {
    const W = 1200, H = 820;
    const bg = svgDoc(W, H,
      `<rect width="${W}" height="${H}" fill="url(#sky)"/>` +
      `<circle cx="1110" cy="80" r="52" fill="#FFE58A"/><circle cx="1110" cy="80" r="76" fill="#FFE58A" opacity=".3"/>` +
      cloud(170, 90, 1.1) + cloud(560, 60, 0.8) + cloud(860, 120, 1) + cloud(330, 640, 0.9, "#fff", 0.8) + cloud(1000, 620, 1.2, "#fff", 0.8) +
      `<path d="M0 150 Q600 260 1200 150" fill="none" stroke="#8A6A50" stroke-width="5"/>` +
      `<path d="M0 760 Q100 730 200 755 T400 750 T600 755 T800 745 T1000 755 T1200 745 L1200 820 L0 820 Z" fill="#A8D99A"/>`,
      `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#93CCF0"/><stop offset="1" stop-color="#DDF2FB"/></linearGradient>`
    );
    const pin = (x, y, rot) =>
      `<g transform="translate(${x} ${y}) rotate(${rot})">` +
      `<rect x="-6" y="-26" width="16" height="62" rx="5" fill="#C99257" stroke="#8C6238" stroke-width="2.5"/>` +
      `<rect x="-14" y="-26" width="16" height="62" rx="5" fill="#DDAA6E" stroke="#8C6238" stroke-width="2.5"/>` +
      `<rect x="-16" y="-2" width="28" height="9" rx="4" fill="#B8BEC6" stroke="#7E858F" stroke-width="2"/></g>`;
    const overlay = svgDoc(W, H, pin(250, 196, -5) + pin(600, 230, 2) + pin(950, 196, 5));
    const p = { w: 300, h: 320, border: 16, borderColor: "#FFFDF6" };
    TEMPLATES.push({
      id: "clothesline", name: "Sunny Clothesline", width: W, height: H, bg, overlay,
      slots: [
        { ...p, x: 100, y: 200, rotation: -5 },
        { ...p, x: 450, y: 234, rotation: 2 },
        { ...p, x: 800, y: 200, rotation: 5 },
      ],
      stamp: { x: 600, y: 690, size: 60, color: "#D9739F", maxW: 900, text: "hang out with me" },
    });
  })();

  /* 4. Fridge door with magnets and sticky notes */
  (() => {
    const W = 900, H = 1240;
    const note = (x, y, w, h, rot, fill) =>
      `<g transform="rotate(${rot} ${x + w / 2} ${y + h / 2})"><rect x="${x + 6}" y="${y + 8}" width="${w}" height="${h}" fill="#000" opacity=".08"/>` +
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/><rect x="${x}" y="${y}" width="${w}" height="26" fill="#000" opacity=".05"/></g>`;
    const bg = svgDoc(W, H,
      `<rect width="${W}" height="${H}" fill="url(#door)"/>` +
      `<rect x="16" y="16" width="${W - 32}" height="${H - 32}" rx="34" fill="none" stroke="#97C9B2" stroke-width="4"/>` +
      `<rect x="852" y="150" width="22" height="440" rx="11" fill="#EAF6F0" stroke="#8FBFA9" stroke-width="3"/>` +
      note(40, 905, 210, 175, -6, "#F9C7D8") + note(660, 890, 190, 175, 5, "#C6E2F7") + note(290, 985, 330, 190, -2, "#FBE9A0"),
      `<linearGradient id="door" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C6E8D8"/><stop offset="1" stop-color="#A8D5C0"/></linearGradient>`
    );
    const magnet = (x, y, fill, dark) =>
      `<ellipse cx="${x + 3}" cy="${y + 8}" rx="24" ry="22" fill="#000" opacity=".15"/>` +
      `<circle cx="${x}" cy="${y}" r="24" fill="${fill}" stroke="${dark}" stroke-width="3"/>` +
      `<ellipse cx="${x - 8}" cy="${y - 9}" rx="8" ry="5" fill="#fff" opacity=".6"/>`;
    const overlay = svgDoc(W, H,
      magnet(240, 104, "#EE86AE", "#C2577F") + magnet(640, 92, "#7FB6E8", "#4F86B8") +
      magnet(250, 526, "#F6D35E", "#C9A22F") + magnet(650, 566, "#E86A5B", "#B4473A")
    );
    const p = { border: 14, borderColor: "#FFFDF6" };
    TEMPLATES.push({
      id: "fridge-door", name: "Fridge Door", width: W, height: H, bg, overlay,
      slots: [
        { ...p, x: 80, y: 100, w: 320, h: 300, rotation: -4 },
        { ...p, x: 480, y: 90, w: 320, h: 330, rotation: 3 },
        { ...p, x: 90, y: 520, w: 320, h: 340, rotation: 3 },
        { ...p, x: 490, y: 560, w: 320, h: 300, rotation: -3 },
      ],
      texts: [
        { text: "buy milk!", x: 145, y: 1000, size: 34, font: "display", color: "#B4527E", rotation: -6 },
        { text: "♡ u", x: 755, y: 985, size: 46, font: "display", color: "#4F86B8", rotation: 5 },
      ],
      stamp: { x: 455, y: 1085, size: 46, color: "#8C6B5D", maxW: 290, text: "fridge famous", rotation: -2 },
    });
  })();

  /* 5. Wanted poster */
  (() => {
    const W = 800, H = 1100, r = rng(5);
    let specks = "";
    for (let i = 0; i < 160; i++) {
      specks += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.6 + r() * 2.2)}" fill="#7A5230" opacity="${(0.08 + r() * 0.15).toFixed(2)}"/>`;
    }
    const nail = (x, y) => `<circle cx="${x}" cy="${y}" r="10" fill="#8E8A85" stroke="#5E5A56" stroke-width="3"/><circle cx="${x - 3}" cy="${y - 3}" r="3" fill="#fff" opacity=".6"/>`;
    const bg = svgDoc(W, H,
      `<rect width="${W}" height="${H}" fill="#EBD5A4"/>${specks}<rect width="${W}" height="${H}" fill="url(#burn)"/>` +
      `<rect x="128" y="218" width="544" height="494" fill="none" stroke="#5B3A24" stroke-width="7"/>` +
      `<path d="M90 830 L710 830 M90 838 L710 838" stroke="#5B3A24" stroke-width="3"/>` +
      nail(44, 44) + nail(756, 44) + nail(44, 1056) + nail(756, 1056),
      `<radialGradient id="burn" cx="50%" cy="50%" r="72%"><stop offset=".6" stop-color="#B98A4E" stop-opacity="0"/><stop offset="1" stop-color="#8A5A2B" stop-opacity=".7"/></radialGradient>`
    );
    TEMPLATES.push({
      id: "wanted-poster", name: "Wanted Poster", width: W, height: H, bg,
      slots: [{ x: 140, y: 230, w: 520, h: 470 }],
      texts: [
        { text: "WANTED", x: 400, y: 132, size: 132, font: "display", color: "#5B3A24" },
        { text: "DEAD OR ADORABLE", x: 400, y: 778, size: 50, font: "display", color: "#5B3A24" },
        { text: "REWARD", x: 400, y: 900, size: 38, font: "body", weight: 700, color: "#5B3A24", spacing: 10 },
        { text: "last seen: smiling", x: 400, y: 1040, size: 28, font: "body", weight: 600, color: "#7A5230" },
      ],
      stamp: { x: 400, y: 965, size: 56, color: "#8B2E2E", maxW: 620, text: "1,000,000 hugs" },
    });
  })();

  /* 6. Pastel lace and ribbon */
  (() => {
    const W = 800, H = 1000;
    let lace = "", dots = "";
    const px = 70, py = 90, pw = 660, ph = 840, step = 34;
    for (let x = px + 10; x <= px + pw - 10; x += step) {
      lace += `<circle cx="${x}" cy="${py}" r="19"/><circle cx="${x}" cy="${py + ph}" r="19"/>`;
    }
    for (let y = py + 10; y <= py + ph - 10; y += step) {
      lace += `<circle cx="${px}" cy="${y}" r="19"/><circle cx="${px + pw}" cy="${y}" r="19"/>`;
    }
    let holes = lace.replace(/r="19"/g, 'r="4.5"');
    for (let y = 20; y < H; y += 40) for (let x = (y / 40) % 2 ? 20 : 40; x < W; x += 40) dots += `<circle cx="${x}" cy="${y}" r="4"/>`;
    const smallHeart = (x, y, s, rot) => `<path d="${heartPath}" transform="translate(${x} ${y}) scale(${s}) rotate(${rot} 50 50)" fill="#F2A7C3"/>`;
    const bg = svgDoc(W, H,
      `<rect width="${W}" height="${H}" fill="#F8D7E3"/><g fill="#fff" opacity=".45">${dots}</g>` +
      `<g fill="#FFF8F0">${lace}<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="6"/></g>` +
      `<g fill="#F8D7E3">${holes}</g>` +
      `<rect x="${px + 24}" y="${py + 24}" width="${pw - 48}" height="${ph - 48}" rx="20" fill="none" stroke="#EDA9C4" stroke-width="3" stroke-dasharray="10 9"/>` +
      smallHeart(110, 800, 0.38, -14) + smallHeart(650, 800, 0.38, 14) + smallHeart(120, 130, 0.3, -10) + smallHeart(645, 130, 0.3, 10)
    );
    const overlay = svgDoc(W, H, `<g transform="translate(400 182)">${bowShape()}</g>`);
    TEMPLATES.push({
      id: "lace-ribbon", name: "Lace & Ribbon", width: W, height: H, bg, overlay,
      slots: [{ x: 170, y: 190, w: 460, h: 570, shape: "oval", border: 12, borderColor: "#F4B8CD" }],
      stamp: { x: 400, y: 850, size: 54, color: "#D9739F", maxW: 520, text: "made with love" },
    });
  })();

  /* 7. Cute camera and stars, two photos */
  (() => {
    const W = 600, H = 1500, r = rng(11);
    let stars = "";
    for (let i = 0; i < 34; i++) {
      const x = r() * W, y = r() * H, s = 7 + r() * 12;
      stars += r() < 0.55
        ? `<path d="${starPath(x, y, s, s * 0.45, 5, -90 + r() * 40)}" fill="#F6D77A" stroke="#E2B94C" stroke-width="2" stroke-linejoin="round"/>`
        : `<path d="${sparkle(x, y, s)}" fill="#fff" opacity=".85"/>`;
    }
    const bg = svgDoc(W, H,
      `<rect width="${W}" height="${H}" fill="#DCCFF3"/>${stars}` +
      `<g stroke="#8C6B5D" stroke-width="5" stroke-linejoin="round">` +
      `<rect x="222" y="58" width="62" height="34" rx="10" fill="#FAF3D6"/>` +
      `<rect x="190" y="80" width="220" height="146" rx="32" fill="#FAF3D6"/>` +
      `<circle cx="300" cy="154" r="46" fill="#8C6B5D"/>` +
      `<rect x="358" y="98" width="32" height="20" rx="6" fill="#F6D77A"/></g>` +
      `<circle cx="300" cy="154" r="28" fill="#5C4339"/><circle cx="290" cy="143" r="9" fill="#fff" opacity=".8"/>` +
      `<ellipse cx="226" cy="190" rx="13" ry="8" fill="#F2A7C3"/><ellipse cx="374" cy="190" rx="13" ry="8" fill="#F2A7C3"/>` +
      `<path d="${sparkle(150, 90, 18)}" fill="#F6D77A"/><path d="${sparkle(458, 210, 14)}" fill="#F6D77A"/>` +
      `<rect x="120" y="1325" width="360" height="100" rx="50" fill="#FAF3D6"/>`
    );
    TEMPLATES.push({
      id: "star-camera", name: "Star Camera", width: W, height: H, bg,
      slots: [
        { x: 60, y: 268, w: 480, h: 480, radius: 30, border: 10, borderColor: "#FAF3D6" },
        { x: 60, y: 790, w: 480, h: 480, radius: 30, border: 10, borderColor: "#FAF3D6" },
      ],
      stamp: { x: 300, y: 1376, size: 50, color: "#D9739F", maxW: 320, text: "say cheese!" },
    });
  })();

  /* 8. Chat screen mockup */
  (() => {
    const W = 700, H = 1300;
    let dots = "";
    for (let y = 30; y < H; y += 60) for (let x = (y / 60) % 2 ? 30 : 60; x < W; x += 60) dots += `<circle cx="${x}" cy="${y}" r="5"/>`;
    const bubble = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>`;
    const bg = svgDoc(W, H,
      `<rect width="${W}" height="${H}" fill="#F6E3EA"/><g fill="#fff" opacity=".6">${dots}</g>` +
      `<rect x="40" y="30" width="620" height="1240" rx="72" fill="#2E2632"/>` +
      `<g clip-path="url(#screen)"><rect x="58" y="48" width="584" height="1204" fill="#FFF8EE"/>` +
      `<rect x="58" y="48" width="584" height="132" fill="#FBE3EC"/><path d="M58 180 H642" stroke="#EFC6D6" stroke-width="3"/></g>` +
      `<rect x="290" y="62" width="120" height="28" rx="14" fill="#2E2632"/>` +
      `<circle cx="118" cy="132" r="28" fill="#D9739F"/><circle cx="110" cy="128" r="3.5" fill="#FAF3D6"/><circle cx="126" cy="128" r="3.5" fill="#FAF3D6"/>` +
      `<path d="M110 140 Q118 147 126 140" fill="none" stroke="#FAF3D6" stroke-width="3" stroke-linecap="round"/>` +
      bubble(86, 205, 250, 64, "#EFE7DA") + bubble(86, 658, 330, 64, "#EFE7DA") + bubble(440, 1088, 180, 58, "#F4A9C6") +
      `<rect x="80" y="1165" width="474" height="62" rx="31" fill="#fff" stroke="#EAD9CF" stroke-width="3"/>` +
      `<circle cx="596" cy="1196" r="30" fill="#D9739F"/><path d="M584 1196 H606 M597 1186 L607 1196 L597 1206" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<clipPath id="screen"><rect x="58" y="48" width="584" height="1204" rx="54"/></clipPath>`
    );
    TEMPLATES.push({
      id: "chat-screen", name: "Chat Bubbles", isNew: true, width: W, height: H, bg,
      slots: [
        { x: 290, y: 292, w: 330, h: 340, radius: 30, border: 8, borderColor: "#F4A9C6" },
        { x: 94, y: 744, w: 330, h: 330, radius: 30, border: 8, borderColor: "#EFE7DA" },
      ],
      texts: [
        { text: "bestie ♡", x: 162, y: 122, size: 32, font: "display", color: "#5A4048", align: "left" },
        { text: "online", x: 162, y: 154, size: 20, font: "body", weight: 600, color: "#8C6B5D", align: "left" },
        { text: "are u free??", x: 110, y: 238, size: 26, font: "body", weight: 600, color: "#5A4048", align: "left" },
        { text: "omg we look so cute", x: 110, y: 691, size: 26, font: "body", weight: 600, color: "#5A4048", align: "left" },
        { text: "framing this", x: 530, y: 1118, size: 24, font: "body", weight: 700, color: "#fff" },
      ],
      stamp: { x: 108, y: 1197, size: 28, color: "#8C6B5D", maxW: 420, align: "left", font: "body", text: "best day ever" },
    });
  })();

  /* 9. Party grid, six photos */
  (() => {
    const W = 900, H = 1320, r = rng(3);
    const cols = ["#F2A7C3", "#9FD0F0", "#A8DCC4", "#F6D77A", "#CDB9EE", "#F59C88"];
    let confetti = "";
    for (let i = 0; i < 170; i++) {
      const x = f(r() * W), y = f(r() * H), c = cols[Math.floor(r() * cols.length)], rot = f(r() * 180);
      confetti += r() < 0.5
        ? `<rect x="${x}" y="${y}" width="${f(8 + r() * 10)}" height="${f(4 + r() * 5)}" rx="2" fill="${c}" transform="rotate(${rot} ${x} ${y})"/>`
        : `<circle cx="${x}" cy="${y}" r="${f(3 + r() * 5)}" fill="${c}"/>`;
    }
    const bg = svgDoc(W, H, `<rect width="${W}" height="${H}" fill="#FBEFC5"/>${confetti}`);
    const slots = [];
    for (let row = 0; row < 3; row++) for (let col = 0; col < 2; col++) {
      slots.push({ x: 70 + col * 400, y: 70 + row * 360, w: 360, h: 330, radius: 16, border: 10, borderColor: "#FFFDF6", rotation: (row + col) % 2 ? 1.5 : -1.5 });
    }
    TEMPLATES.push({
      id: "party-grid", name: "Party Grid", isNew: true, width: W, height: H, bg, slots,
      stamp: { x: 450, y: 1215, size: 70, color: "#D9739F", maxW: 760, text: "party people" },
    });
  })();

  /* 10. Film roll, four frames */
  (() => {
    const W = 560, H = 1800;
    let holes = "";
    for (let y = 18; y < H; y += 64) holes += `<rect x="14" y="${y}" width="24" height="36" rx="6"/><rect x="${W - 38}" y="${y}" width="24" height="36" rx="6"/>`;
    const bg = svgDoc(W, H, `<rect width="${W}" height="${H}" fill="#1E1B1B"/><g fill="#F3E9D2" opacity=".92">${holes}</g>`);
    const ys = [60, 450, 840, 1230];
    TEMPLATES.push({
      id: "film-roll", name: "Film Roll", width: W, height: H, bg,
      slots: ys.map((y) => ({ x: 70, y, w: 420, h: 340, radius: 4 })),
      texts: ys.map((y, i) => ({ text: `${i * 2 + 1}A  ▸`, x: 72, y: y + 365, size: 18, font: "body", weight: 700, color: "#E9A24D", align: "left" })),
      stamp: { x: 280, y: 1680, size: 52, color: "#F3C66B", maxW: 400, text: "frame by frame" },
    });
  })();

  /* ================================================================
   *  Build-your-own layouts
   * ================================================================ */

  const LAYOUTS = [
    { id: "solo", name: "Solo", count: 1 },
    { id: "duo", name: "Duo", count: 2 },
    { id: "trio", name: "Trio", count: 3 },
    { id: "quad", name: "Quad", count: 4 },
  ];

  function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function buildCustomTemplate(layoutId, color) {
    const layout = LAYOUTS.find((l) => l.id === layoutId) || LAYOUTS[2];
    const n = layout.count, W = 600, M = 40, gap = 26, footer = 150;
    const ph = n === 1 ? 640 : 390;
    const H = M + n * ph + (n - 1) * gap + footer;
    const dark = luminance(color) < 0.32;
    const slots = [];
    for (let i = 0; i < n; i++) slots.push({ x: M, y: M + i * (ph + gap), w: W - 2 * M, h: ph, radius: 8 });
    return {
      id: "custom", name: layout.name + " Strip", width: W, height: H,
      bg: svgDoc(W, H, `<rect width="${W}" height="${H}" fill="${color}"/>`),
      slots,
      stamp: { x: W / 2, y: H - footer / 2 - 4, size: 48, color: dark ? "#FAF3D6" : "#6B5249", maxW: 500, text: "snapsy ♡" },
    };
  }

  const SWATCHES = [
    ["White", "#FFFFFF"], ["Light grey", "#E6E3DF"], ["Baby pink", "#F7D3DE"], ["Hot pink", "#E5559A"],
    ["Sage", "#B7C9A8"], ["Mint", "#BFE8D6"], ["Sky blue", "#BFDDF2"], ["Lavender", "#D6C8EE"],
    ["Butter yellow", "#F8E6A0"], ["Slate", "#6E7B8B"], ["Mocha", "#9B7B66"], ["Black", "#1F1B1B"],
    ["Olive", "#7D7F45"], ["Dusty rose", "#C99AA0"], ["Espresso", "#4A3328"], ["Plum", "#6E3B5E"],
    ["Navy", "#263A5E"], ["Forest green", "#2F5040"],
  ];

  /* ================================================================
   *  Stickers (100 x 100 SVGs)
   * ================================================================ */

  const st = (body) => svgDoc(100, 100, body);
  const STICKERS = [
    { id: "star", name: "Star", svg: st(
      `<path d="${starPath(50, 54, 44, 21)}" fill="#F6D77A" stroke="#E2AE3C" stroke-width="6" stroke-linejoin="round"/>` +
      `<circle cx="42" cy="54" r="3.5" fill="#6B4A3A"/><circle cx="58" cy="54" r="3.5" fill="#6B4A3A"/>` +
      `<path d="M45 62 Q50 67 55 62" fill="none" stroke="#6B4A3A" stroke-width="3" stroke-linecap="round"/>` +
      `<ellipse cx="36" cy="61" rx="4" ry="2.5" fill="#F2A7C3"/><ellipse cx="64" cy="61" rx="4" ry="2.5" fill="#F2A7C3"/>`) },
    { id: "heart", name: "Heart", svg: st(
      `<path d="${heartPath}" fill="#EE86AE" stroke="#C9578A" stroke-width="5" stroke-linejoin="round"/>` +
      `<ellipse cx="30" cy="34" rx="7" ry="4.5" transform="rotate(-35 30 34)" fill="#fff" opacity=".7"/>`) },
    { id: "bow", name: "Bow", svg: st(`<g transform="translate(50 42) scale(.46)">${bowShape("#F2A7C3", "#D9739F")}</g>`) },
    { id: "sparkle", name: "Sparkle", svg: st(
      `<path d="${sparkle(44, 52, 40)}" fill="#FFF1A8" stroke="#E9C04A" stroke-width="4" stroke-linejoin="round"/>` +
      `<path d="${sparkle(80, 20, 14)}" fill="#FFF1A8" stroke="#E9C04A" stroke-width="3" stroke-linejoin="round"/>`) },
    { id: "cloud", name: "Cloud", svg: st(
      `<g transform="translate(48 46) scale(.68)">${cloud(0, 0, 1, "#A9CFEA", 1)}</g>` +
      `<g transform="translate(48 46) scale(.62)">${cloud(0, 0, 1, "#fff", 1)}</g>` +
      `<circle cx="42" cy="54" r="3" fill="#6B4A3A"/><circle cx="58" cy="54" r="3" fill="#6B4A3A"/><path d="M46 60 Q50 64 54 60" fill="none" stroke="#6B4A3A" stroke-width="2.5" stroke-linecap="round"/>`) },
    { id: "flower", name: "Flower", svg: st(
      [0, 60, 120, 180, 240, 300].map((a) => `<ellipse cx="50" cy="26" rx="15" ry="22" fill="#fff" stroke="#EBBACD" stroke-width="4" transform="rotate(${a} 50 50)"/>`).join("") +
      `<circle cx="50" cy="50" r="15" fill="#F6D77A" stroke="#E2AE3C" stroke-width="4"/>`) },
    { id: "cherry", name: "Cherries", svg: st(
      `<path d="M34 64 Q40 34 62 14 M68 62 Q64 34 62 14" fill="none" stroke="#5E8A4A" stroke-width="5" stroke-linecap="round"/>` +
      `<path d="M62 14 Q78 4 88 16 Q74 24 62 14 Z" fill="#8CC274" stroke="#5E8A4A" stroke-width="3"/>` +
      `<circle cx="32" cy="72" r="17" fill="#E2475C" stroke="#A92D40" stroke-width="4"/><circle cx="68" cy="70" r="17" fill="#E2475C" stroke="#A92D40" stroke-width="4"/>` +
      `<circle cx="26" cy="66" r="4" fill="#fff" opacity=".7"/><circle cx="62" cy="64" r="4" fill="#fff" opacity=".7"/>`) },
    { id: "smiley", name: "Smiley", svg: st(
      `<circle cx="50" cy="50" r="42" fill="#F9DE6E" stroke="#E2AE3C" stroke-width="5"/>` +
      `<path d="M34 42 Q38 36 42 42 M58 42 Q62 36 66 42" fill="none" stroke="#6B4A3A" stroke-width="4" stroke-linecap="round"/>` +
      `<path d="M34 58 Q50 76 66 58" fill="#fff" stroke="#6B4A3A" stroke-width="4" stroke-linejoin="round"/>` +
      `<ellipse cx="27" cy="56" rx="6" ry="4" fill="#F2A7C3"/><ellipse cx="73" cy="56" rx="6" ry="4" fill="#F2A7C3"/>`) },
  ];

  window.SNAPSY = { TEMPLATES, LAYOUTS, SWATCHES, STICKERS, buildCustomTemplate, luminance };
})();
