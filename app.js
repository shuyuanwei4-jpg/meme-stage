(function () {
"use strict";
const modules = Object.create(null);

/* ========================== LAYOUT & SAFE AREA ========================== */
modules["layout"] = (function () {
  function buildNumber(options) {
    const env = options && options.miniToolEnv;
    const raw = env && env.buildVersion;
    if (!/^[1-9]\d{6,}$/.test(String(raw))) return null;
    const number = Number(raw);
    return Number.isSafeInteger(number) ? Math.floor(number / 1000) : null;
  }

  function fitLayout(onViewportChange) {
    const style = document.documentElement.style;
    const viewport = window.visualViewport;
    function fitHeight() {
      if (viewport && viewport.scale !== 1) return;
      const height = viewport ? viewport.height : window.innerHeight;
      if (height > 0) style.setProperty('--game-height', Math.round(height) + 'px');
      document.body.style.top = (viewport ? Math.round(viewport.offsetTop) : 0) + 'px';
      if (onViewportChange) onViewportChange();
    }
    fitHeight();
    window.addEventListener('resize', fitHeight);
    if (viewport) {
      viewport.addEventListener('resize', fitHeight);
      viewport.addEventListener('scroll', fitHeight);
    }

    const xhs = window.xhs;
    const sdk = xhs && xhs.miniTool;
    if (!sdk || typeof sdk.getWindowInfo !== 'function') return;
    async function clientVersion() {
      const version = buildNumber(xhs.launchOptions);
      if (version !== null || typeof sdk.getLaunchOptions !== 'function') return version;
      try { return buildNumber(await sdk.getLaunchOptions()); }
      catch (error) { return null; }
    }
    const version = clientVersion();
    let sequence = 0;
    async function fitSafeArea() {
      const request = ++sequence;
      if ((await version) < 9490) return;
      try {
        const info = await sdk.getWindowInfo();
        if (request !== sequence || !info || !info.safeArea) return;
        const area = info.safeArea, buttons = info.menuButtons || {};
        const visible = rect => rect && rect.width > 0 && rect.height > 0 && Number.isFinite(rect.bottom);
        const rects = visible(buttons.capsule) ? [buttons.capsule] : [buttons.back, buttons.me, buttons.share].filter(visible);
        const insets = {
          top: rects.reduce((top, rect) => Math.max(top, rect.bottom), area.top),
          left: area.left, right: info.windowWidth - area.right, bottom: info.windowHeight - area.bottom
        };
        Object.keys(insets).forEach(side => {
          const value = insets[side];
          if (Number.isFinite(value) && value >= 0) style.setProperty('--content-' + side, value + 'px');
        });
        if (onViewportChange) onViewportChange();
      } catch (error) { /* fallback */ }
    }
    let timer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(fitSafeArea, 150);
    });
    fitSafeArea();
  }

  return { fitLayout };
})();

/* ========================== ASSETS & PIN VISUAL ========================== */
modules["pin-visual"] = (function () {
  function initPinArt(canvas) {
    const sheet = new Image();
    const pinFallback = new Image();
    const penImg = new Image();
    const wokImg = new Image();
    const cyberImg = new Image();
    const flipOpenImg = new Image();
    const flipClosedImg = new Image();

    pinFallback.src = './assets/pin.webp';
    penImg.src = './assets/pen.png';
    wokImg.src = './assets/wok.png';
    cyberImg.src = './assets/cyber-console.png';
    flipOpenImg.src = './assets/flip-phone-open.png';
    flipClosedImg.src = './assets/flip-phone-closed.png';

    let phase = 0, frame = 0, ready = false;
    function draw(value) {
      phase = value;
      if (!ready) return;
      const rotation = Math.round(value * 12 / (2 * Math.PI));
      const next = (rotation % 12 + 12) % 12;
      if (next === frame) return;
      frame = next;
      canvas.style.backgroundPosition = 'center ' + (frame * 100 / 11) + '%';
    }
    sheet.onload = () => {
      canvas.style.backgroundImage = 'url("./assets/rolling-pin-turns.webp")';
      canvas.style.backgroundSize = '100% 1200%';
      canvas.style.backgroundRepeat = 'no-repeat';
      ready = true;
      frame = -1;
      draw(phase);
    };
    sheet.src = './assets/rolling-pin-turns.webp';

    return {
      draw,
      getFrame: () => (ready ? frame : 0),
      isSheetReady: () => ready,
      assets: { sheet, pinFallback, penImg, wokImg, cyberImg, flipOpenImg, flipClosedImg },
    };
  }
  return { initPinArt };
})();

/* ========================== TAMAGOTCHI PIXEL PET ENGINE ========================== */
modules["tamagotchi"] = (function () {
  const ACTIONS = ["jump", "dance", "eat", "sleep", "dizzy", "love", "shy", "ufo", "cool"];
  const MOOD_LABELS = {
    idle: "HAPPY",
    jump: "BOING!",
    dance: "DANCE♪",
    eat: "YUM♥",
    sleep: "Zzz..",
    dizzy: "SPIN!",
    love: "LOVE♥",
    shy: "SHY✦",
    ufo: "BEAM!",
    cool: "COOL★",
  };

  function createTamagotchi(canvas, onBeep) {
    const ctx = canvas.getContext("2d");
    // Exact 3:4 portrait grid (36 x 48 square pixels x4 = 144 x 192) matching real flip phone LCD -> ZERO distortion!
    const S = 4;
    const GW = 36, GH = 48;

    let state = "idle";
    let stateStart = 0;
    let stateDuration = 0;
    let petX = 18;
    let dir = 1;
    let happiness = 4;
    let lastActionIdx = -1;
    let particles = [];

    function px(x, y, w, h, color) {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x) * S, Math.round(y) * S, Math.round(w) * S, Math.round(h) * S);
    }

    function spawnParticles(kind, cx, cy) {
      particles = [];
      for (let i = 0; i < 6; i++) {
        particles.push({
          kind,
          x: cx + (Math.random() - 0.5) * 14,
          y: cy - 6 - Math.random() * 8,
          vx: (Math.random() - 0.5) * 0.24,
          vy: -0.20 - Math.random() * 0.16,
          life: 1,
        });
      }
    }

    function triggerAction(requested) {
      let next = requested;
      if (!next || next === "random") {
        let idx = Math.floor(Math.random() * ACTIONS.length);
        if (idx === lastActionIdx) idx = (idx + 1) % ACTIONS.length;
        lastActionIdx = idx;
        next = ACTIONS[idx];
      }
      state = next;
      stateStart = performance.now();
      stateDuration = next === "sleep" ? 3600 : 2600;
      happiness = Math.min(5, happiness + 1);
      spawnParticles(next, petX, 27);
      if (onBeep) onBeep(next);
      return next;
    }

    function drawMiniHeart(x, y, color) {
      px(x, y, 1, 1, color); px(x + 2, y, 1, 1, color);
      px(x, y + 1, 3, 1, color); px(x + 1, y + 2, 1, 1, color);
    }
    function drawMiniStar(x, y, color) {
      px(x + 1, y, 1, 3, color); px(x, y + 1, 3, 1, color);
    }
    function drawNote(x, y, color) {
      px(x + 1, y, 2, 1, color); px(x + 1, y, 1, 3, color); px(x, y + 2, 2, 1, color);
    }
    function drawCake(x, y) {
      px(x + 1, y - 1, 1, 1, "#ff4d8d");
      px(x, y, 3, 1, "#ffffff");
      px(x, y + 1, 3, 2, "#2f4a3c");
    }
    function drawCloud(x, y) {
      px(x + 1, y, 4, 1, "rgba(255, 255, 255, 0.72)");
      px(x, y + 1, 6, 2, "rgba(255, 255, 255, 0.72)");
    }

    function drawPetSprite(cx, cy, t, mode, elapsed) {
      const ink = "#1e332a";
      const mid = "#3c6151";
      const pink = "#e85495";
      const white = "#ecfff4";

      let ox = 0, oy = 0, squishX = 0, squishY = 0;
      if (mode === "idle") {
        oy = Math.sin(t * 5) > 0.35 ? -1 : 0;
      } else if (mode === "jump") {
        const phase = (elapsed / 420) % 1;
        oy = -Math.round(Math.sin(phase * Math.PI) * 9);
        squishY = oy < -3 ? 1 : 0;
      } else if (mode === "dance") {
        ox = Math.round(Math.sin(t * 14) * 3);
        oy = Math.abs(Math.cos(t * 14)) > 0.5 ? -2 : 0;
      } else if (mode === "dizzy") {
        ox = Math.round(Math.cos(t * 18) * 3);
        oy = Math.round(Math.sin(t * 18) * 2) - 1;
      } else if (mode === "ufo") {
        oy = -Math.round(4 + Math.sin(t * 9) * 3);
        ctx.fillStyle = "rgba(40, 120, 96, 0.22)";
        ctx.fillRect((cx - 5) * S, 13 * S, 10 * S, 24 * S);
        px(cx - 4, 11, 8, 2, ink);
        px(cx - 2, 10, 4, 1, mid);
        px(cx - 3, 12, 1, 1, white); px(cx, 12, 1, 1, white); px(cx + 2, 12, 1, 1, white);
      } else if (mode === "sleep") {
        oy = 2; squishX = 1; squishY = -1;
      } else if (mode === "eat") {
        oy = Math.sin(t * 16) > 0 ? -1 : 0;
        drawCake(cx + 7, cy + 5);
      } else if (mode === "love") {
        oy = Math.sin(t * 12) > 0 ? -2 : 0;
      } else if (mode === "shy") {
        ox = Math.sin(t * 20) > 0 ? 1 : -1;
      }

      const x = Math.round(cx + ox);
      const y = Math.round(cy + oy);

      // Ground shadow at y=39
      px(x - 5, 39, 10, 1, "rgba(30, 51, 42, 0.22)");

      // Ears (square-pixel cute rabbit/cat ears)
      const earBob = mode === "dance" && Math.sin(t * 14) > 0 ? -1 : 0;
      px(x - 5, y - 5 + earBob, 2, 3, ink);
      px(x + 3, y - 5 - earBob, 2, 3, ink);
      px(x - 4, y - 4 + earBob, 1, 1, pink);
      px(x + 3, y - 4 - earBob, 1, 1, pink);

      // Chubby balanced body (12x9 logical pixels)
      const bw = 12 + squishX * 2;
      const bh = 9 + squishY;
      const bx = x - Math.floor(bw / 2);
      const by = y - 2;
      px(bx + 1, by - 1, bw - 2, 1, ink);
      px(bx, by, bw, bh, ink);
      px(bx + 1, by + bh, bw - 2, 1, ink);
      px(bx + 1, by, bw - 2, bh, white);
      px(bx + 1, by + bh - 2, bw - 2, 2, "#b8dcc8");

      // Tiny arms
      const armUp = mode === "jump" || mode === "dance" || mode === "love";
      px(bx - 1, by + (armUp ? 1 : 3), 1, 2, ink);
      px(bx + bw, by + (armUp ? 1 : 3), 1, 2, ink);

      // Feet
      const step = mode === "idle" || mode === "dance" ? (Math.sin(t * 10) > 0 ? 1 : 0) : 0;
      px(x - 3, by + bh + 1 - step, 2, 1, ink);
      px(x + 1, by + bh + 1 - (1 - step), 2, 1, ink);

      // Rosy pixel cheeks
      px(x - 4, by + 5, 2, 1, pink);
      px(x + 2, by + 5, 2, 1, pink);

      // Facial expressions
      const blink = mode === "idle" && (Math.floor(t * 2.5) % 9 === 0);
      if (mode === "sleep") {
        px(x - 3, by + 3, 2, 1, ink); px(x + 1, by + 3, 2, 1, ink);
        px(x, by + 5, 1, 1, ink);
        const zy = Math.round(by - 5 - ((t * 3) % 5));
        px(x + 6, zy, 3, 1, ink); px(x + 7, zy + 1, 1, 1, ink); px(x + 6, zy + 2, 3, 1, ink);
      } else if (mode === "cool") {
        px(x - 4, by + 2, 8, 2, ink);
        px(x - 3, by + 2, 1, 1, white); px(x + 1, by + 2, 1, 1, white);
        px(x - 1, by + 5, 2, 1, ink);
      } else if (mode === "dizzy") {
        px(x - 3, by + 2, 1, 1, ink); px(x - 2, by + 3, 1, 1, ink);
        px(x + 2, by + 2, 1, 1, ink); px(x + 1, by + 3, 1, 1, ink);
        px(x - 1, by + 5, 2, 1, ink);
      } else if (mode === "love" || mode === "jump") {
        px(x - 3, by + 2, 2, 1, ink); px(x + 1, by + 2, 2, 1, ink);
        px(x - 1, by + 4, 2, 2, pink);
      } else if (mode === "eat") {
        px(x - 3, by + 2, 1, 2, ink); px(x + 2, by + 2, 1, 2, ink);
        const chomp = Math.sin(t * 18) > 0;
        px(x - 1, by + 4, 2, chomp ? 2 : 1, ink);
      } else if (mode === "shy") {
        px(x - 3, by + 3, 2, 2, white); px(x - 3, by + 3, 2, 1, ink);
        px(x + 1, by + 3, 2, 2, white); px(x + 1, by + 3, 2, 1, ink);
        px(x - 2, by + 2, 1, 1, ink); px(x + 1, by + 2, 1, 1, ink);
      } else {
        if (blink) { px(x - 3, by + 3, 2, 1, ink); px(x + 1, by + 3, 2, 1, ink); }
        else { px(x - 3, by + 2, 1, 2, ink); px(x + 2, by + 2, 1, 2, ink); }
        px(x - 1, by + 5, 2, 1, ink);
      }
    }

    function render(nowMs) {
      const t = nowMs * 0.001;
      const elapsed = nowMs - stateStart;
      if (state !== "idle" && elapsed > stateDuration) state = "idle";

      if (state === "idle") {
        petX += dir * 0.05;
        if (petX > 25) { petX = 25; dir = -1; }
        if (petX < 11) { petX = 11; dir = 1; }
      }

      // Retro backlit Tamagotchi LCD background
      ctx.fillStyle = "#c9e7d6";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle square-pixel LCD dot-matrix grid
      ctx.fillStyle = "rgba(30, 51, 42, 0.05)";
      for (let gx = 0; gx < GW; gx++) ctx.fillRect(gx * S, 0, 1, canvas.height);
      for (let gy = 0; gy < GH; gy++) ctx.fillRect(0, gy * S, canvas.width, 1);

      // Top HUD status bar
      ctx.fillStyle = "rgba(30, 51, 42, 0.10)";
      ctx.fillRect(0, 0, canvas.width, 6 * S);
      for (let h = 0; h < Math.min(4, happiness); h++) {
        drawMiniHeart(2 + h * 4, 2, "#e85495");
      }
      ctx.fillStyle = "#1e332a";
      ctx.font = '700 10px "Pixel EN", ui-monospace, monospace';
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(MOOD_LABELS[state] || "HAPPY", canvas.width - 6, 12);

      // Cute drifting pixel clouds & tiny sky stars
      const cloudShift = Math.floor((t * 1.4) % 42) - 6;
      drawCloud(cloudShift, 9);
      drawCloud((cloudShift + 20) % 42 - 6, 13);
      if (Math.sin(t * 3) > 0) drawMiniStar(30, 10, "rgba(42, 122, 98, 0.45)");

      // Room floor & cozy pixel potted plant + tiny fence details
      px(0, 40, GW, 1, "rgba(30, 51, 42, 0.28)");
      px(0, 41, GW, 7, "rgba(30, 51, 42, 0.08)");
      // Checkerboard floor dots
      for (let fx = 2; fx < GW - 2; fx += 4) px(fx, 43, 2, 1, "rgba(30, 51, 42, 0.12)");
      // Tiny pixel potted plant on left corner
      px(2, 37, 3, 3, "#3c6151");
      px(3, 35, 1, 2, "#1e332a");
      px(2, 35, 1, 1, "#2a7a62");
      px(4, 34, 1, 1, "#2a7a62");
      // Tiny pixel heart cushion on right corner
      drawMiniHeart(31, 37, "rgba(232, 84, 149, 0.55)");

      // Draw 1:1 square-pixel Tamagotchi pet
      drawPetSprite(petX, 29, t, state, elapsed);

      // Floating pixel particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx; p.y += p.vy; p.life -= 0.022;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        if (p.kind === "love" || p.kind === "eat") drawMiniHeart(p.x, p.y, "#e85495");
        else if (p.kind === "dance") drawNote(p.x, p.y, "#1e332a");
        else drawMiniStar(p.x, p.y, "#2a7a62");
      }
    }

    return { render, triggerAction, getState: () => state };
  }

  return { createTamagotchi };
})();

/* ========================== PROCEDURAL BACKGROUND RENDERER (6 STYLES) ========================== */
modules["bg-renderer"] = (function () {
  function createPaperGrain() {
    const c = document.createElement("canvas");
    c.width = 180;
    c.height = 180;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(180, 180);
    const d = img.data;
    let seed = 4219;
    for (let i = 0; i < d.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const v = (seed >>> 24) & 255;
      const delta = (v - 128) * 0.14;
      d[i] = Math.max(0, Math.min(255, 240 + delta));
      d[i + 1] = Math.max(0, Math.min(255, 232 + delta));
      d[i + 2] = Math.max(0, Math.min(255, 214 + delta));
      d[i + 3] = 52;
    }
    ctx.putImageData(img, 0, 0);
    ctx.strokeStyle = "rgba(142, 124, 96, 0.09)";
    ctx.lineWidth = 0.8;
    for (let k = 0; k < 42; k++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const x = (seed >>> 16) % 180;
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const y = (seed >>> 16) % 180;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + ((k % 7) - 3) * 3, y + ((k % 5) - 2) * 2);
      ctx.stroke();
    }
    return c;
  }

  function drawVintagePostmark(c, cx, cy, scale) {
    c.save();
    c.translate(cx, cy);
    c.rotate(-13 * Math.PI / 180);
    c.scale(scale, scale);

    const ink = "rgba(154, 62, 52, 0.34)";
    const inkSoft = "rgba(154, 62, 52, 0.22)";

    // Perforated vintage stamp outline softly behind the left side of the postmark
    c.save();
    c.strokeStyle = inkSoft;
    c.lineWidth = 1.2;
    c.setLineDash([3, 3]);
    c.strokeRect(-42, -34, 48, 58);
    c.setLineDash([]);
    c.strokeRect(-37, -29, 38, 48);
    // Tiny vintage stamp emblem inside
    c.fillStyle = inkSoft;
    c.font = '600 7px -apple-system, serif';
    c.textAlign = "center";
    c.fillText("POST", -18, -16);
    c.font = '700 13px "WenYueGuTi", Georgia, serif';
    c.fillText("信", -18, 2);
    c.font = '500 6.5px ui-monospace, monospace';
    c.fillText("80¢", -18, 14);
    c.restore();

    // Circular double-ring rubber postmark seal
    const rx = 18, ry = 4, R = 32;
    c.strokeStyle = ink;
    c.lineWidth = 2;
    c.beginPath(); c.arc(rx, ry, R, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 1;
    c.beginPath(); c.arc(rx, ry, R - 4.5, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(rx, ry, R - 13, 0, Math.PI * 2); c.stroke();

    // Horizontal date bar across center of seal
    c.fillStyle = ink;
    c.fillRect(rx - 22, ry - 7.5, 44, 1);
    c.fillRect(rx - 22, ry + 6.5, 44, 1);

    const now = new Date();
    const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, "0")}.${String(now.getDate()).padStart(2, "0")}`;
    c.font = '700 8.5px ui-monospace, "SF Mono", monospace';
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(dateStr, rx, ry + 0.5);

    // Curved top & bottom seal text
    c.font = '700 6.8px -apple-system, sans-serif';
    c.fillText("AIR MAIL", rx, ry - 20.5);
    c.fillText("SPECIAL POST", rx, ry + 21);

    // 5 wavy postal cancellation lines extending to the right
    c.strokeStyle = inkSoft;
    c.lineWidth = 1.4;
    for (let row = -2; row <= 2; row++) {
      const y0 = ry + row * 6.8;
      c.beginPath();
      for (let x = 0; x <= 68; x += 4) {
        const px = rx + R + 4 + x;
        const py = y0 + Math.sin(x * 0.28) * 2.2;
        if (x === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.stroke();
    }

    c.restore();
  }

  function createBgRenderer(canvas) {
    const ctx = canvas.getContext("2d");
    const grainTile = createPaperGrain();

    let style = "solid";
    let solidHex = "#FFFFFF";
    let isDarkTint = false;
    let width = 1, height = 1, dpr = 1;

    let targetMx = 0.5, targetMy = 0.45, mx = 0.5, my = 0.45;
    let pointerHueShift = 0, targetHueShift = 0;
    let dirty = true;

    function drawToContext(c, w, h, nowMs) {
      const t = nowMs * 0.001;

      if (style === "solid") {
        c.fillStyle = solidHex;
        c.fillRect(0, 0, w, h);
        return;
      }

      if (style === "grid") {
        c.fillStyle = solidHex;
        c.fillRect(0, 0, w, h);
        const minor = Math.max(14, Math.min(20, Math.round(Math.min(w, h) / 42)));
        const major = minor * 5;
        c.lineWidth = 1;
        c.strokeStyle = isDarkTint ? "rgba(255,255,255,0.06)" : "rgba(28,34,42,0.055)";
        c.beginPath();
        for (let x = 0.5; x < w; x += minor) { c.moveTo(x, 0); c.lineTo(x, h); }
        for (let y = 0.5; y < h; y += minor) { c.moveTo(0, y); c.lineTo(w, y); }
        c.stroke();
        c.strokeStyle = isDarkTint ? "rgba(255,255,255,0.12)" : "rgba(28,34,42,0.105)";
        c.beginPath();
        for (let x = 0.5; x < w; x += major) { c.moveTo(x, 0); c.lineTo(x, h); }
        for (let y = 0.5; y < h; y += major) { c.moveTo(0, y); c.lineTo(w, y); }
        c.stroke();
        return;
      }

      if (style === "letter") {
        // Authentic warm cotton stationery letter paper
        const baseGrad = c.createLinearGradient(0, 0, w, h);
        baseGrad.addColorStop(0, "#f9f4e8");
        baseGrad.addColorStop(0.5, "#f4ecdc");
        baseGrad.addColorStop(1, "#ede2cd");
        c.fillStyle = baseGrad;
        c.fillRect(0, 0, w, h);

        // Rich tactile paper grain
        const pat = c.createPattern(grainTile, "repeat");
        if (pat) {
          c.fillStyle = pat;
          c.fillRect(0, 0, w, h);
        }

        // Subtle horizontal fold crease across the middle of the letter sheet
        const foldY = Math.round(h * 0.50);
        const foldGrad = c.createLinearGradient(0, foldY - 12, 0, foldY + 12);
        foldGrad.addColorStop(0, "rgba(140, 122, 96, 0)");
        foldGrad.addColorStop(0.47, "rgba(130, 112, 84, 0.065)");
        foldGrad.addColorStop(0.52, "rgba(255, 252, 244, 0.28)");
        foldGrad.addColorStop(1, "rgba(140, 122, 96, 0)");
        c.fillStyle = foldGrad;
        c.fillRect(0, foldY - 12, w, 24);

        // Aged warm paper edge vignette
        const vig = c.createRadialGradient(w * 0.5, h * 0.48, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.76);
        vig.addColorStop(0, "rgba(255, 252, 245, 0)");
        vig.addColorStop(1, "rgba(148, 124, 92, 0.16)");
        c.fillStyle = vig;
        c.fillRect(0, 0, w, h);

        // Outer fine stationery double-frame border
        const padX = Math.max(22, Math.min(58, w * 0.065));
        const padTop = Math.max(24, Math.min(48, h * 0.05));
        const padBot = Math.max(24, Math.min(48, h * 0.05));
        c.strokeStyle = "rgba(136, 118, 94, 0.24)";
        c.lineWidth = 1;
        c.strokeRect(padX + 0.5, padTop + 0.5, w - padX * 2 - 1, h - padTop - padBot - 1);

        // Ruled stationery writing lines
        const headerY = Math.max(padTop + 74, h * 0.15);
        const lineGap = Math.max(28, Math.min(38, Math.round(h / 22)));
        c.strokeStyle = "rgba(154, 72, 60, 0.24)";
        c.beginPath();
        c.moveTo(padX + 14, headerY);
        c.lineTo(w - padX - 14, headerY);
        c.stroke();
        c.strokeStyle = "rgba(154, 72, 60, 0.11)";
        c.beginPath();
        c.moveTo(padX + 14, headerY + 3.5);
        c.lineTo(w - padX - 14, headerY + 3.5);
        c.stroke();

        c.strokeStyle = "rgba(128, 114, 92, 0.18)";
        c.beginPath();
        for (let y = headerY + lineGap; y < h - padBot - 18; y += lineGap) {
          const py = Math.round(y) + 0.5;
          c.moveTo(padX + 14, py);
          c.lineTo(w - padX - 14, py);
        }
        c.stroke();

        // Subtle left red-sepia margin line
        c.strokeStyle = "rgba(176, 98, 86, 0.17)";
        c.beginPath();
        c.moveTo(padX + 34.5, headerY);
        c.lineTo(padX + 34.5, h - padBot - 14);
        c.stroke();

        // Top-left vintage postmark watermark stamp (邮戳水印章)
        const stampScale = Math.max(0.75, Math.min(1.18, Math.min(w, h) / 680));
        drawVintagePostmark(c, padX + 68 * stampScale, padTop + 56 * stampScale, stampScale);
        return;
      }

      if (style === "mesh") {
        const hueBase = (pointerHueShift + t * 8) % 360;
        c.fillStyle = `hsl(${(hueBase + 220) % 360}, 52%, 96%)`;
        c.fillRect(0, 0, w, h);

        const maxR = Math.max(w, h);
        const blobs = [
          { x: w * (0.18 + mx * 0.45 + Math.sin(t * 0.55) * 0.06), y: h * (0.20 + my * 0.36 + Math.cos(t * 0.45) * 0.05), r: maxR * 0.62, h: (hueBase + 330) % 360, s: 90, l: 78, a: 0.78 },
          { x: w * (0.86 - mx * 0.38 + Math.cos(t * 0.5) * 0.05), y: h * (0.24 + (1 - my) * 0.34 + Math.sin(t * 0.42) * 0.06), r: maxR * 0.60, h: (hueBase + 195) % 360, s: 92, l: 77, a: 0.74 },
          { x: w * (0.50 + (mx - 0.5) * 0.55 + Math.sin(t * 0.4) * 0.07), y: h * (0.78 - my * 0.28 + Math.cos(t * 0.52) * 0.05), r: maxR * 0.64, h: (hueBase + 46) % 360, s: 92, l: 80, a: 0.70 },
          { x: w * (mx * 0.85 + 0.075), y: h * (my * 0.85 + 0.075), r: maxR * 0.44, h: (hueBase + 268) % 360, s: 88, l: 76, a: 0.58 },
        ];
        for (let i = 0; i < blobs.length; i++) {
          const b = blobs[i];
          const g = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
          g.addColorStop(0, `hsla(${b.h}, ${b.s}%, ${b.l}%, ${b.a})`);
          g.addColorStop(0.55, `hsla(${(b.h + 18) % 360}, ${b.s - 8}%, ${b.l + 6}%, ${b.a * 0.38})`);
          g.addColorStop(1, `hsla(${b.h}, ${b.s}%, 96%, 0)`);
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
        }
        return;
      }

      if (style === "cyber") {
        // Vibrant Cyberpunk Electric Yellow #FFF600!
        c.fillStyle = "#FFF600";
        c.fillRect(0, 0, w, h);

        // Crisp subtle cyber HUD technical grid in dark ink
        const step = Math.max(24, Math.min(36, Math.round(Math.min(w, h) / 24)));
        c.strokeStyle = "rgba(17, 17, 17, 0.075)";
        c.lineWidth = 1;
        c.beginPath();
        for (let x = 0.5; x < w; x += step) { c.moveTo(x, 0); c.lineTo(x, h); }
        for (let y = 0.5; y < h; y += step) { c.moveTo(0, y); c.lineTo(w, y); }
        c.stroke();

        // Minimal Cyberpunk 2077 corner HUD brackets & hazard stripes
        c.strokeStyle = "rgba(17, 17, 17, 0.42)";
        c.lineWidth = 2;
        const m = 18, len = 18;
        c.beginPath();
        c.moveTo(m, m + len); c.lineTo(m, m); c.lineTo(m + len, m);
        c.moveTo(w - m - len, h - m); c.lineTo(w - m, h - m); c.lineTo(w - m, h - m - len);
        c.stroke();

        c.fillStyle = "rgba(17, 17, 17, 0.42)";
        c.font = '700 10px ui-monospace, "SF Mono", monospace';
        c.textAlign = "left";
        c.textBaseline = "top";
        c.fillText("CYBERDECK // 2077", m + 8, m + 6);
        return;
      }

      if (style === "y2k") {
        // Korean Y2K dusty leather-pink (#E5A8B8) + smaller refined white big & small polka dots
        c.fillStyle = "#E5A8B8";
        c.fillRect(0, 0, w, h);

        const cell = Math.max(46, Math.min(64, Math.round(Math.min(w, h) / 13)));
        const bigR = Math.max(3, Math.round(cell * 0.072));
        const smallR = Math.max(1.8, Math.round(cell * 0.036));

        c.fillStyle = "rgba(255, 255, 255, 0.90)";
        for (let row = -1; row <= Math.ceil(h / cell) + 1; row++) {
          for (let col = -1; col <= Math.ceil(w / cell) + 1; col++) {
            const ox = (row % 2 === 0 ? 0 : cell * 0.5);
            const bx = col * cell + ox;
            const by = row * cell;
            // Refined smaller large white polka dot
            c.beginPath();
            c.arc(bx, by, bigR, 0, Math.PI * 2);
            c.fill();

            // Delicate small white polka dots
            c.beginPath();
            c.arc(bx + cell * 0.5, by + cell * 0.22, smallR, 0, Math.PI * 2);
            c.fill();

            c.beginPath();
            c.arc(bx + cell * 0.24, by + cell * 0.58, Math.max(1.4, smallR * 0.78), 0, Math.PI * 2);
            c.fill();
          }
        }
      }
    }

    function resize(nextW, nextH) {
      width = Math.max(1, nextW);
      height = Math.max(1, nextH);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      dirty = true;
    }
    function setStyle(nextStyle) { style = nextStyle; dirty = true; }
    function setSolidColor(hex, dark) { solidHex = hex; isDarkTint = dark; dirty = true; }
    function onPointerMove(nx, ny) {
      targetMx = Math.max(0, Math.min(1, nx));
      targetMy = Math.max(0, Math.min(1, ny));
      targetHueShift = (targetMx * 240 + targetMy * 140) % 360;
      if (style === "mesh") dirty = true;
    }

    function tick(nowMs) {
      if (style === "mesh") {
        mx += (targetMx - mx) * 0.08;
        my += (targetMy - my) * 0.08;
        let dh = targetHueShift - pointerHueShift;
        if (dh > 180) dh -= 360;
        if (dh < -180) dh += 360;
        pointerHueShift = (pointerHueShift + dh * 0.06 + 360) % 360;
        dirty = true;
      }
      if (!dirty) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawToContext(ctx, width, height, nowMs);
      ctx.restore();
      dirty = false;
    }

    return { resize, setStyle, setSolidColor, onPointerMove, tick, getStyle: () => style, drawToContext };
  }

  return { createBgRenderer };
})();

/* ========================== SOUND ========================== */
modules["sound"] = (function () {
  const score = [
    [64, 67, 71, 69,  64, 62, 60, 59], [60, 64, 67, 69,  71, 67, 64, 62],
    [64, 67, 71, 74,  72, 69, 67, 64], [62, 65, 69, 67,  64, 60, 59, 57],
    [60, 64, 69, 71,  72, 71, 67, 64], [62, 67, 69, 74,  71, 69, 67, 62],
    [64, 67, 71, 76,  74, 72, 69, 67], [64, 62, 60, 64,  59, 60, 57, 57],
  ].reduce((notes, bar) => notes.concat(bar), []);
  const sixteenth = 60 / 82 / 4;

  let audio, keysBus, noteIndex = 0;
  let beatEnabled = null, beatState = "off", rollLevel = 0, rollRate = 1, idleRollTimer;
  const beatPlayback = document.createDocumentFragment();

  function reportBeat(state) {
    if (beatState === state) return;
    beatState = state;
    beatPlayback.dispatchEvent(new CustomEvent("change", { detail: state }));
  }

  const beat = {}, roller = {}, beatGain = 5, synthRate = 22050;

  function makeBeat() {
    const quarter = 60 / 82;
    const loop = audio.createBuffer(1, Math.round(synthRate * quarter * 4), synthRate);
    const samples = loop.getChannelData(0);
    function stroke(at, hz, sweep, decay, duration, peak, attack, thirdPartial) {
      const start = Math.round(at * quarter * synthRate);
      for (let i = 0; i < Math.round(duration * synthRate); i++) {
        const t = i / synthRate;
        const phase = 2 * Math.PI * hz * (1 - Math.exp(-sweep * t)) / sweep;
        const envelope = Math.min(1, t / attack) * Math.exp(-Math.max(0, t - attack) / decay);
        samples[start + i] += peak * envelope * (Math.sin(phase) + thirdPartial * Math.sin(3 * phase));
      }
    }
    for (const at of [0, 2.275]) stroke(at, 131, 5.05, .022, .18, .092, .0045, .014);
    for (const at of [1, 3]) stroke(at, 770, 11.1, .0091, .078, .055, .0030, .19);
    for (const at of [.5, 1.5, 2.5, 3.5]) stroke(at, 3050, 14.9, .006, .047, .024, .0034, .02);
    return loop;
  }

  function makeWood() {
    const duration = 2.375;
    const loop = audio.createBuffer(1, Math.round(synthRate * duration), synthRate);
    const samples = loop.getChannelData(0);
    const pressure = [0,.16,.055,.10,.046,.026,.045,.13,.09,.062,.041,.11,.043,.012,.009,.13,
      .16,.067,.062,.044,.014,.025,.12,.077,.093,.10,.018,.01,.069,.17,.038,.017,0];
    function resonance(hz, damping) {
      const coeff = 2 * damping * Math.cos(2 * Math.PI * hz / synthRate);
      let y1 = 0, y2 = 0;
      return ex => { const y = ex + coeff * y1 - damping * damping * y2; y2 = y1; y1 = y; return y; };
    }
    const barrel = resonance(418, .958), table = resonance(571, .951);
    let seed = 8273;
    for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const noise = seed / 2147483648;
      const position = i * (pressure.length - 1) / samples.length;
      const idx = Math.floor(position);
      const vol = pressure[idx] + (pressure[idx + 1] - pressure[idx]) * (position - idx);
      samples[i] = .8 * Math.tanh(vol * (.11 * barrel(noise) + .067 * table(noise) + .28 * noise));
    }
    return loop;
  }

  function updateLevel(clip, level, attack, release, rate = 1) {
    if (!clip.buffer || !audio) return;
    if (level === 0 && (!clip.source || clip.stopTimer)) return;
    if (!clip.source) {
      const source = audio.createBufferSource();
      const gain = audio.createGain();
      source.buffer = clip.buffer; source.loop = true; gain.gain.value = 0; source.playbackRate.value = rate;
      source.connect(gain).connect(audio.destination);
      source.onended = () => { source.disconnect(); gain.disconnect(); };
      clip.source = source; clip.gain = gain;
      source.start();
    }
    clearTimeout(clip.stopTimer); clip.stopTimer = null;
    const time = audio.currentTime;
    clip.source.playbackRate.setTargetAtTime(rate, time, .055);
    clip.gain.gain.setTargetAtTime(level, time, level ? attack : release);
    if (level === 0) {
      clip.stopTimer = setTimeout(() => {
        if (clip.source) clip.source.stop();
        clip.source = null; clip.stopTimer = null;
      }, release * 7000);
    }
  }

  function updateMix() {
    updateLevel(roller, rollLevel, .023, .052, rollRate);
    const playing = beatEnabled && audio && audio.state === "running" && !document.hidden;
    updateLevel(beat, playing ? beatGain : 0, .18, .07);
    if (!beatEnabled || document.hidden) reportBeat("off");
    else if (playing && beat.source) reportBeat("playing");
  }

  function activateAudio() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (document.hidden) return;
    if (beatEnabled === null) beatEnabled = true;
    if (!Audio) { if (beatEnabled) reportBeat("error"); return; }
    if (!audio) {
      try { audio = new Audio(); } catch (error) { if (beatEnabled) reportBeat("error"); return; }
      audio.addEventListener("statechange", () => {
        if (audio.state === "running") updateMix();
        else if (beatEnabled && !document.hidden) reportBeat("error");
      });
    }
    if (beatEnabled && beatState !== "playing") reportBeat("loading");
    if (audio.state !== "running") audio.resume().then(updateMix, () => { if (beatEnabled && !document.hidden) reportBeat("error"); });
    if (!roller.buffer) roller.buffer = makeWood();
    if (beatEnabled && !beat.buffer) beat.buffer = makeBeat();
    updateMix();
  }

  function toggleBeat() {
    beatEnabled = beatState !== "playing" && beatState !== "loading";
    if (beatEnabled) activateAudio();
    else { reportBeat("off"); updateLevel(beat, 0, .18, .07); }
  }

  function setRollingSpeed(pxPerSec) {
    clearTimeout(idleRollTimer);
    const speed = document.hidden ? 0 : Math.max(0, pxPerSec);
    const amount = Math.min(1, speed / 900);
    rollLevel = speed > 0 ? .22 + amount * .36 : 0;
    rollRate = .84 + .28 * amount;
    updateLevel(roller, rollLevel, .023, .052, rollRate);
    if (speed > 0) idleRollTimer = setTimeout(() => setRollingSpeed(0), 110);
  }

  document.addEventListener("visibilitychange", () => {
    if (!audio) return;
    if (document.hidden) {
      reportBeat("off"); setRollingSpeed(0);
      for (const clip of [roller, beat]) {
        clearTimeout(clip.stopTimer); clip.stopTimer = null;
        if (clip.source) { clip.source.stop(); clip.source = null; }
      }
      audio.suspend().catch(() => {});
    } else activateAudio();
  });

  function createKeysBus() {
    const bus = audio.createDynamicsCompressor();
    bus.threshold.value = -17; bus.ratio.value = 3; bus.connect(audio.destination);
    const delay = audio.createDelay(1); delay.delayTime.value = sixteenth;
    const tone = audio.createBiquadFilter(); tone.type = "lowpass"; tone.frequency.value = 1800;
    const wet = audio.createGain(); wet.gain.value = .16;
    bus.connect(delay).connect(tone).connect(wet).connect(audio.destination);
    return bus;
  }

  function playNote() {
    activateAudio();
    if (!audio || document.hidden) return;
    if (!keysBus) keysBus = createKeysBus();
    const index = noteIndex;
    noteIndex = (index + 1) % score.length;
    const hz = 440 * 2 ** ((score[index] - 69) / 12);
    const now = audio.currentTime;
    const dur = (index % 8 === 7 ? 4 : 2.5) * sixteenth;
    const voice = audio.createOscillator(), mod = audio.createOscillator();
    const depth = audio.createGain(), env = audio.createGain();
    voice.frequency.value = hz; mod.frequency.value = 2 * hz;
    depth.gain.setValueAtTime(hz * 1.7, now);
    depth.gain.exponentialRampToValueAtTime(hz * .12, now + .15);
    mod.connect(depth).connect(voice.frequency);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(index % 4 === 0 ? .18 : .15, now + .012);
    env.gain.exponentialRampToValueAtTime(.065, now + .11);
    env.gain.exponentialRampToValueAtTime(.0001, now + dur);
    voice.connect(env).connect(keysBus);
    voice.onended = () => { voice.disconnect(); mod.disconnect(); depth.disconnect(); env.disconnect(); };
    mod.start(now); voice.start(now); mod.stop(now + dur); voice.stop(now + dur);
  }

  function playPanSound() {
    activateAudio();
    if (!audio || document.hidden) return;
    const now = audio.currentTime;
    const master = audio.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.68, now + 0.025);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);
    master.connect(audio.destination);
    const noise = audio.createBufferSource();
    const buf = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const samples = buf.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    noise.buffer = buf;
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass"; filter.frequency.setValueAtTime(300, now);
    filter.frequency.exponentialRampToValueAtTime(1500, now + 0.24);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.9);
    const wg = audio.createGain();
    wg.gain.setValueAtTime(0.0001, now);
    wg.gain.exponentialRampToValueAtTime(0.09, now + 0.12);
    wg.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
    noise.connect(filter).connect(wg).connect(master);
    noise.start(now); noise.stop(now + 1);
    noise.onended = () => { noise.disconnect(); filter.disconnect(); wg.disconnect(); master.disconnect(); };
  }

  function playCyberShakeSound() {
    activateAudio();
    if (!audio || document.hidden) return;
    const now = audio.currentTime;
    [180, 320, 240, 520, 740].forEach((f, idx) => {
      const osc = audio.createOscillator(), g = audio.createGain();
      osc.type = "square";
      const t0 = now + idx * 0.055;
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 1.4, t0 + 0.05);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.075, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
      osc.connect(g).connect(audio.destination);
      osc.start(t0); osc.stop(t0 + 0.075);
      osc.onended = () => { osc.disconnect(); g.disconnect(); };
    });
  }

  function playFlipClickSound(opening) {
    activateAudio();
    if (!audio || document.hidden) return;
    const now = audio.currentTime;
    const freqs = opening ? [520, 880, 1175] : [680, 340];
    freqs.forEach((hz, i) => {
      const osc = audio.createOscillator(), g = audio.createGain();
      osc.type = "triangle";
      const t0 = now + i * 0.055;
      osc.frequency.setValueAtTime(hz, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.11, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
      osc.connect(g).connect(audio.destination);
      osc.start(t0); osc.stop(t0 + 0.12);
      osc.onended = () => { osc.disconnect(); g.disconnect(); };
    });
  }

  function playPetBeep(action) {
    activateAudio();
    if (!audio || document.hidden) return;
    const now = audio.currentTime;
    const melodies = {
      jump: [660, 880, 1320],
      dance: [784, 988, 784, 1175],
      eat: [523, 659, 784],
      sleep: [523, 392, 330],
      dizzy: [988, 740, 1109, 622],
      love: [880, 1046, 1318, 1568],
      shy: [659, 784, 659],
      ufo: [440, 880, 1760, 880],
      cool: [587, 587, 880],
    };
    const seq = melodies[action] || [784, 1046];
    seq.forEach((hz, i) => {
      const osc = audio.createOscillator(), g = audio.createGain();
      osc.type = "square";
      const t0 = now + i * 0.07;
      osc.frequency.setValueAtTime(hz, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.055, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
      osc.connect(g).connect(audio.destination);
      osc.start(t0); osc.stop(t0 + 0.095);
      osc.onended = () => { osc.disconnect(); g.disconnect(); };
    });
  }

  return {
    beatPlayback, activateAudio, toggleBeat, setRollingSpeed,
    playNote, playPanSound, playCyberShakeSound, playFlipClickSound, playPetBeep,
  };
})();

/* ========================== INTERNET MEMES / 热梗 ========================== */
modules["phrases"] = (function () {
  const zhMemes = [
    "尊嘟假嘟 o.O", "泰酷辣！", "汗流浃背了吧老弟", "命运的齿轮开始转动",
    "遥遥领先！", "脆皮大学生", "显眼包本包", "精神状态非常稳定",
    "电子榨菜配一切", "泼天的富贵何时轮到我", "听劝，这就去改", "别管我了，先发疯",
    "班味儿太重了", "已读乱回", "淡淡的死感", "水灵灵地出现了",
    "City 不 City 啊？", "硬控我三分钟", "偷感很重", "人生是旷野，不是轨道",
    "咖啡续命，摸鱼回血", "退！退！退！", "栓Q了家人们", "哈基米南北绿豆",
    "窝囊费也是费", "拒绝精神内耗", "优雅，永不过时", "好好好，这么玩是吧",
    "谁懂啊家人们", "真的会谢", "社恐原地消失", "下次一定！",
    "芜湖起飞", "懂的都懂", "问题不大，先睡一觉", "主打一个松弛感",
    "情绪价值拉满", "纯爱战神应声倒地", "笑死，根本停不下来", "这泼天的流量",
    "太有生活了", "熬最晚的夜，敷最贵的膜",
  ];
  const enMemes = [
    "no thoughts just vibes", "It is what it is.", "main character energy", "touch grass",
    "let him cook", "delulu is the solulu", "This is fine.", "skill issue",
    "rent free in my head", "bombastic side eye", "Core memory unlocked", "bro really said that",
    "not me doing this again", "NPC behavior", "zero context needed", "brain not braining",
    "lowkey highkey", "caught in 4K", "Emotional Damage!", "trust the process",
    "say less", "vibe check passed", "based and real", "plot twist",
    "404 motivation not found", "unhinged energy", "no cap fr fr", "understood the assignment",
    "Roman Empire moment", "We are so back", "It’s so over", "big mood",
    "just a chill guy", "peak fiction", "certified classic", "Absolute Cinema",
    "out of pocket", "send help pls", "loading... please wait", "slay all day",
  ];

  // MS Outlook (1996 Symbol font) valid PUA glyph codepoints
  const OUTLOOK_GLYPHS = ["\uF041", "\uF042", "\uF043", "\uF044", "\uF045", "\uF046", "\uF047", "\uF049", "\uF04A", "\uF04D", "\uF04E"];
  function toOutlookSymbols(str) {
    let out = "";
    for (const ch of str) {
      if (/\s/.test(ch)) out += " ";
      else out += OUTLOOK_GLYPHS[ch.codePointAt(0) % OUTLOOK_GLYPHS.length];
    }
    return out;
  }

  function shuffle(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  let zhDeck = [], enDeck = [], langPattern = [];
  function nextPhrase() {
    if (!langPattern.length) langPattern = shuffle(["en", "zh-CN", "en", "zh-CN", "en", "zh-CN"]);
    const lang = langPattern.pop();
    if (lang === "zh-CN") {
      if (!zhDeck.length) zhDeck = shuffle(zhMemes);
      return { lang: "zh-CN", text: zhDeck.pop() };
    }
    if (!enDeck.length) enDeck = shuffle(enMemes);
    return { lang: "en", text: enDeck.pop() };
  }

  return { nextPhrase, toOutlookSymbols };
})();

/* ========================== COMMENT FILTER ========================== */
modules["comment-filter"] = (function () {
  const chineseTerms = [
    "色情", "淫秽", "淫乱", "淫荡", "淫片", "黄片", "裸聊", "裸照", "约炮", "做爱", "性交",
    "强奸", "轮奸", "性侵", "性虐", "招嫖", "嫖娼", "卖淫", "援交", "幼女色情",
    "杀人", "杀了你", "杀死你", "杀光", "屠杀", "虐杀", "肢解", "分尸", "砍死", "捅死", "灭门", "斩首",
    "毒品", "贩毒", "制毒", "吸毒", "冰毒", "海洛因", "买枪", "卖枪", "贩枪", "炸弹制作",
    "赌博", "赌钱", "地下赌场", "洗钱", "贩卖人口", "人口贩卖", "电信诈骗",
  ];
  const englishTerms = [
    "porn", "porno", "pornography", "pornographic", "child porn", "nudes", "sexting", "sex trafficking",
    "fuck", "fucking", "rape", "raping", "gang rape", "behead", "beheading", "dismember", "dismemberment",
    "kill you", "kill yourself", "murder", "mass murder", "sell drugs", "buy drugs", "buy cocaine",
    "buy heroin", "sell meth", "drug trafficking", "human trafficking", "illegal gambling", "money laundering",
  ];
  const simplified = {
    穢: "秽", 亂: "乱", 蕩: "荡", 黃: "黄", 約: "约", 愛: "爱", 強: "强", 姦: "奸", 輪: "轮",
    賣: "卖", 殺: "杀", 屍: "尸", 滅: "灭", 門: "门", 斬: "斩", 販: "贩", 製: "制", 買: "买",
    槍: "枪", 彈: "弹", 賭: "赌", 錢: "钱", 場: "场", 電: "电", 詐: "诈", 騙: "骗",
  };
  const gap = "[\\s\\p{P}\\p{Cf}\\p{Mn}]*";
  const chinese = chineseTerms.sort((a, b) => b.length - a.length).map(t => [...t].join(gap));
  const english = englishTerms.sort((a, b) => b.length - a.length).map(t =>
    t.split(" ").map(w => [...w].join("[\\p{Cf}]*")).join("[\\s\\p{P}\\p{Cf}]+")
  );
  let blocked;
  try {
    blocked = new RegExp(chinese.join("|") + "|\\b(?:" + english.join("|") + ")\\b", "giu");
  } catch (e) {
    blocked = new RegExp(chineseTerms.join("|") + "|\\b(?:" + englishTerms.join("|") + ")\\b", "gi");
  }
  function filterComment(value) {
    const text = value.trim();
    if (!text) return "";
    const comparable = text.replace(/[^\x00-\x7F]/gu, char => {
      const code = char.codePointAt(0);
      if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0);
      return simplified[char] || char;
    });
    let output = "", start = 0, match;
    blocked.lastIndex = 0;
    while ((match = blocked.exec(comparable))) {
      output += text.slice(start, match.index) + "•••";
      start = match.index + match[0].length;
    }
    return output + text.slice(start);
  }
  return { filterComment };
})();

/* ========================== FPS MONITOR ========================== */
modules["refresh"] = (function () {
  function monitorFrameRate(refresh) {
    const cooldown = 5 * 60 * 1000;
    let previousWindow = null, frames = 0, slowWindows = 0, lastRefresh = -Infinity;
    function reset() { previousWindow = null; frames = 0; slowWindows = 0; }
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("pageshow", reset);
    return function sample(now) {
      if (document.hidden) return;
      if (previousWindow === null) { previousWindow = now; return; }
      frames++;
      const elapsed = now - previousWindow;
      if (elapsed < 1000) return;
      slowWindows = frames * 1000 / elapsed < 14 ? slowWindows + 1 : 0;
      frames = 0; previousWindow = now;
      if (slowWindows < 10) return;
      slowWindows = 0;
      if (now - lastRefresh < cooldown) return;
      lastRefresh = now;
      refresh();
    };
  }
  return { monitorFrameRate };
})();

/* ========================== PHYSICS SCENE ========================== */
modules["scene"] = (function () {
  const initialAngle = 38 * Math.PI / 180;
  const penInitialAngle = -24 * Math.PI / 180;
  const stepMs = 1000 / 60;
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

  const hanCharacters = '[\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\u{20000}-\\u{2ee5f}\\u{2f800}-\\u{2fa1f}\\u{30000}-\\u{3347f}々〇]';
  const latinCharacters = '[A-Za-z0-9\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u02af\\u1e00-\\u1eff\\uff10-\\uff19\\uff21-\\uff3a\\uff41-\\uff5a]';
  const accents = '[\\u0300-\\u036f\\u1ab0-\\u1aff\\u1dc0-\\u1dff\\ufe20-\\ufe2f]*';
  const latinLetter = latinCharacters + accents;
  const latinWord = '(?:' + latinLetter + ')+(?:[\'’‑–-](?:' + latinLetter + ')+)*';
  const splitWords = new RegExp(hanCharacters + accents + '|' + latinWord, 'gu');
  const splitLetters = new RegExp(latinLetter, 'gu');
  const containsHan = new RegExp(hanCharacters, 'u');
  const containsLatin = new RegExp(latinCharacters);

  const wokKeyframes = [
    { t: 0.00, tyVh: 0,     deg: 0 },
    { t: 0.20, tyVh: 1.4,   deg: -1.6 },
    { t: 0.40, tyVh: -4.8,  deg: 5.0 },
    { t: 0.56, tyVh: -2.8,  deg: 3.0 },
    { t: 0.76, tyVh: 0.8,   deg: -0.8 },
    { t: 0.90, tyVh: -0.35, deg: 0.35 },
    { t: 1.00, tyVh: 0,     deg: 0 },
  ];

  function sampleWokShake(now, startTime) {
    if (!startTime) return { tyVh: 0, deg: 0, active: false };
    const u = (now - startTime) / 980;
    if (u <= 0 || u >= 1) return { tyVh: 0, deg: 0, active: false };
    for (let i = 0; i < wokKeyframes.length - 1; i++) {
      const a = wokKeyframes[i], b = wokKeyframes[i + 1];
      if (u >= a.t && u <= b.t) {
        const local = (u - a.t) / (b.t - a.t);
        const s = local * local * (3 - 2 * local);
        return { tyVh: a.tyVh + (b.tyVh - a.tyVh) * s, deg: a.deg + (b.deg - a.deg) * s, active: true };
      }
    }
    return { tyVh: 0, deg: 0, active: false };
  }

  function sampleCyberShake(now, startTime) {
    if (!startTime) return { dx: 0, dy: 0, deg: 0, active: false };
    const elapsed = now - startTime;
    const dur = 680;
    if (elapsed <= 0 || elapsed >= dur) return { dx: 0, dy: 0, deg: 0, active: false };
    const decay = 1 - elapsed / dur;
    const w = elapsed * 0.055;
    return {
      dx: Math.sin(w * 1.9) * 16 * decay,
      dy: Math.cos(w * 2.3) * 11 * decay - Math.sin((elapsed / dur) * Math.PI) * 14,
      deg: Math.sin(w * 1.6) * 5.2 * decay,
      active: true,
    };
  }

  function startScene({
    scene, pin, itemsLayer, panWhiteLayer, cyberWhiteLayer, panImage, panTrigger, panBowlTrigger,
    cyberWrap, cyberTrigger, flipPhoneStage, tamaCanvas, tamagotchi,
    nextPhrase, toOutlookSymbols, playNote, playPanSound, playCyberShakeSound, playFlipClickSound,
    pinVisual, bgRenderer, onFrame, setRollingSpeed, shouldIgnoreTap
  }) {
    const { Engine, Body, Bodies, Composite, Bounds, Collision, Sleeping } = window.Matter;
    const engine = Engine.create({ enableSleeping: true, positionIterations: 8, velocityIterations: 6 });
    const items = [];
    const maxItems = 150;

    let currentTheme = "pin";     // 'pin' | 'wok' | 'pen' | 'y2k-phone' | 'none'
    let currentBgStyle = "solid"; // 'solid' | 'cyber' | 'mesh' | 'grid' | 'letter' | 'y2k'
    let currentFont = "default";
    let flipPhoneOpen = true;
    let width = 0, height = 0, pinWidth = 0, pinHeight = 0;
    let pinX = 0, pinY = 0, pinAngle = initialAngle, phase = 0;
    let lastMotion = null;
    let walls = [], pinParts = [], wokWalls = [], cyberWalls = [], flipWalls = [];
    let cyberWallsReleasedUntil = 0;
    let drag = null, roll = null;
    let wokShakeStart = 0;
    let cyberShakeStart = 0;
    let previousTime = 0, accumulator = 0, frameId;

    const phraseBodies = new Map();
    const fixed = { isStatic: true, friction: .48, restitution: .12 };
    const material = { friction: .48, frictionStatic: .65, restitution: .16, frictionAir: .008, sleepThreshold: 45 };

    function hasDraggableProp() {
      return currentBgStyle !== "cyber" && (currentTheme === "pin" || currentTheme === "pen");
    }

    function getCyberConsoleRect() {
      const cw = Math.min(width * (width <= 640 ? 0.94 : 0.86), 720);
      const ch = cw * (502 / 1093);
      const cx = width * 0.5;
      const cy = height * (width <= 640 ? 0.50 : 0.53);
      return {
        left: cx - cw / 2, top: cy - ch / 2, w: cw, h: ch,
        screenLeft: cx - cw / 2 + cw * 0.215,
        screenRight: cx - cw / 2 + cw * 0.785,
        screenTop: cy - ch / 2 + ch * 0.095,
        screenBottom: cy - ch / 2 + ch * 0.875,
      };
    }

    function syncCyberClipPath(cs) {
      if (currentBgStyle !== "cyber") return;
      const r = getCyberConsoleRect();
      const dx = cs ? cs.dx : 0, dy = cs ? cs.dy : 0;
      const top = Math.max(0, r.screenTop + dy);
      const right = Math.max(0, width - (r.screenRight + dx));
      const bottom = Math.max(0, height - (r.screenBottom + dy));
      const left = Math.max(0, r.screenLeft + dx);
      cyberWhiteLayer.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round 10px)`;
    }

    function displayStringFor(origText) {
      return currentFont === "outlook" ? toOutlookSymbols(origText) : origText;
    }

    function makeTextItem(text, lang, visitor, unit = 'phrase') {
      const display = displayStringFor(text);
      const element = document.createElement('span');
      element.className = unit === 'phrase' ? 'phrase' : 'phrase fragment';
      element.lang = lang;
      element.dataset.origText = text;
      if (visitor) {
        element.classList.add('visitor-comment');
        element.dir = 'auto';
      }
      element.draggable = false;
      element.textContent = display;
      itemsLayer.append(element);

      const whiteElement = element.cloneNode(true);
      whiteElement.classList.add('phrase--white');
      whiteElement.setAttribute('aria-hidden', 'true');
      panWhiteLayer.append(whiteElement);

      const cyberElement = element.cloneNode(true);
      cyberElement.classList.add('phrase--cyber');
      cyberElement.setAttribute('aria-hidden', 'true');
      cyberWhiteLayer.append(cyberElement);

      const w = Math.max(2, element.offsetWidth), h = Math.max(2, element.offsetHeight);
      const item = {
        element, whiteElement, cyberElement, w, h, unit, visitor,
        body: Bodies.rectangle(0, 0, w, h, material),
      };
      phraseBodies.set(element, item);
      if (measurePhrases) measurePhrases.observe(element);
      return item;
    }

    function addItem(item) {
      items.push(item);
      Composite.add(engine.world, item.body);
      showItem(item);
    }

    function removeItem(index) {
      const item = items.splice(index, 1)[0];
      Composite.remove(engine.world, item.body);
      if (item.element) {
        if (measurePhrases) measurePhrases.unobserve(item.element);
        phraseBodies.delete(item.element);
        item.element.remove();
      }
      if (item.whiteElement) item.whiteElement.remove();
      if (item.cyberElement) item.cyberElement.remove();
    }

    function pruneOldItems() {
      while (items.length > maxItems) removeItem(0);
    }

    function splitForRolling(text, unit) {
      const pieces = [];
      const pattern = unit === 'word' ? splitLetters : splitWords;
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(text))) {
        const last = pieces[pieces.length - 1];
        if (last) last.end = match.index;
        pieces.push({ start: last ? match.index : 0, end: text.length });
        if (pieces.length === 40) {
          pieces[pieces.length - 1].remainder = true;
          break;
        }
      }
      return pieces.map(({ start, end, remainder }) => {
        const value = text.slice(start, end);
        const trimmed = value.trim(), leading = value.search(/\S/);
        return { text: trimmed, start: start + leading, end: start + leading + trimmed.length, remainder };
      });
    }

    function showItem(item) {
      const { x, y } = item.body.position;
      const angle = item.body.angle;
      if (item.lastX === x && item.lastY === y && item.lastAngle === angle) return;
      const transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${angle}rad)`;
      item.element.style.transform = transform;
      if (item.whiteElement) item.whiteElement.style.transform = transform;
      if (item.cyberElement) item.cyberElement.style.transform = transform;
      item.lastX = x; item.lastY = y; item.lastAngle = angle;
    }

    function keepInside(body) {
      const dx = Math.max(0, -body.bounds.min.x) - Math.max(0, body.bounds.max.x - width);
      const dy = Math.min(0, height - body.bounds.max.y);
      if (dx || dy) Body.translate(body, { x: dx, y: dy });
    }

    function measureText(target) {
      const item = phraseBodies.get(target);
      if (!item) return;
      const newW = Math.max(2, target.offsetWidth), newH = Math.max(2, target.offsetHeight);
      if (newW === item.w && newH === item.h) return;
      const angle = item.body.angle;
      Body.setAngle(item.body, 0);
      Body.scale(item.body, newW / item.w, newH / item.h);
      Body.setAngle(item.body, angle);
      item.w = newW; item.h = newH;
      keepInside(item.body);
      Sleeping.set(item.body, false);
    }

    const measurePhrases = typeof ResizeObserver === 'function'
      ? new ResizeObserver(entries => entries.forEach(entry => measureText(entry.target))) : null;

    function remeasureAll() {
      phraseBodies.forEach(item => measureText(item.element));
    }

    function setFontMode(font) {
      currentFont = font;
      document.body.dataset.font = font;
      for (const item of items) {
        const orig = item.element.dataset.origText || item.element.textContent;
        const disp = displayStringFor(orig);
        item.element.textContent = disp;
        if (item.whiteElement) item.whiteElement.textContent = disp;
        if (item.cyberElement) item.cyberElement.textContent = disp;
      }
      requestAnimationFrame(remeasureAll);
    }

    function placePinParts() {
      const ux = Math.cos(pinAngle), uy = Math.sin(pinAngle);
      for (const { body, offsetX } of pinParts) {
        Body.setAngle(body, pinAngle);
        Body.setPosition(body, { x: pinX + offsetX * ux, y: pinY + offsetX * uy });
      }
    }

    function paintPin() {
      if (!hasDraggableProp()) return;
      pin.style.left = pinX + 'px';
      pin.style.top = pinY + 'px';
      pin.style.transform = `translate(-50%,-50%) rotate(${pinAngle}rad)`;
      if (currentTheme === 'pin' && pinVisual) pinVisual.draw(phase);
    }

    function rebuildCyberWalls(active) {
      for (const w of cyberWalls) Composite.remove(engine.world, w);
      cyberWalls = [];
      if (!active || currentBgStyle !== "cyber") return;
      const r = getCyberConsoleRect();
      const sw = r.screenRight - r.screenLeft;
      const sh = r.screenBottom - r.screenTop;
      const opts = { isStatic: true, friction: 0.55, restitution: 0.25 };
      const floor = Bodies.rectangle((r.screenLeft + r.screenRight) / 2, r.screenBottom + 6, sw + 8, 16, opts);
      const wallH = sh * 0.72;
      const wallCenterY = r.screenBottom - wallH / 2;
      const leftWall = Bodies.rectangle(r.screenLeft - 6, wallCenterY, 14, wallH, opts);
      const rightWall = Bodies.rectangle(r.screenRight + 6, wallCenterY, 14, wallH, opts);
      cyberWalls = [floor, leftWall, rightWall];
      Composite.add(engine.world, cyberWalls);
    }

    function rebuildFlipPhoneCollider() {
      for (const w of flipWalls) Composite.remove(engine.world, w);
      flipWalls = [];
      if (currentBgStyle === "cyber" || currentTheme !== "y2k-phone") return;
      const stageW = width <= 640
        ? Math.min(315, Math.max(235, width * 0.68))
        : Math.min(410, Math.max(275, height * 0.41));
      const stageH = stageW * (915 / 462);
      // With +21.5% optical shift on #flip-phone-stage, the silver phone body is dead-center at width * 0.5!
      const bodyW = stageW * 0.56;
      const bodyX = width * 0.5;
      const bodyH = flipPhoneOpen ? stageH * 0.96 : stageW * (495 / 473) * 0.96;
      const bodyY = flipPhoneOpen ? height * 0.5 : height * 0.5 + stageH * 0.21;
      const body = Bodies.rectangle(bodyX, bodyY, bodyW, bodyH, {
        isStatic: true, friction: 0.45, restitution: 0.3, chamfer: { radius: 26 },
      });
      flipWalls = [body];
      Composite.add(engine.world, flipWalls);
    }

    function rebuildColliders() {
      for (const body of [...walls, ...pinParts.map(p => p.body), ...wokWalls, ...cyberWalls, ...flipWalls]) {
        Composite.remove(engine.world, body);
      }
      walls = []; pinParts = []; wokWalls = []; cyberWalls = []; flipWalls = [];

      walls = [
        Bodies.rectangle(width / 2, height + 40, width + 160, 80, fixed),
        Bodies.rectangle(-40, 0, 80, height * 4, fixed),
        Bodies.rectangle(width + 40, 0, 80, height * 4, fixed),
      ];

      if (currentBgStyle === "cyber") {
        Composite.add(engine.world, walls);
        rebuildCyberWalls(true);
        syncCyberClipPath(null);
      } else if (currentTheme === "pin") {
        pinWidth = Math.min(width * (width <= 640 ? .92 : .76), height * 1.16, 800);
        pinHeight = pinWidth * 320 / 2124;
        pin.style.width = pinWidth + 'px';
        pin.style.height = pinHeight + 'px';
        pinParts = [[.57, .15, -.005], [.99, .064, 0]].map(([l, d, ox]) => ({
          offsetX: ox * pinWidth,
          body: Bodies.rectangle(0, 0, l * pinWidth, d * pinWidth,
            Object.assign({}, fixed, { angle: pinAngle, chamfer: { radius: pinWidth * .018 } })),
        }));
        placePinParts();
        Composite.add(engine.world, [...walls, ...pinParts.map(p => p.body)]);
      } else if (currentTheme === "pen") {
        pinWidth = Math.min(width * (width <= 640 ? .88 : .72), height * 1.08, 760);
        pinHeight = pinWidth * 143 / 1249;
        pin.style.width = pinWidth + 'px';
        pin.style.height = pinHeight + 'px';
        pinParts = [[.82, .112, -.08], [.20, .062, .39]].map(([l, d, ox]) => ({
          offsetX: ox * pinWidth,
          body: Bodies.rectangle(0, 0, l * pinWidth, d * pinWidth,
            Object.assign({}, fixed, { angle: pinAngle, chamfer: { radius: pinWidth * .016 } })),
        }));
        placePinParts();
        Composite.add(engine.world, [...walls, ...pinParts.map(p => p.body)]);
      } else if (currentTheme === "y2k-phone") {
        Composite.add(engine.world, walls);
        rebuildFlipPhoneCollider();
      } else if (currentTheme === "wok") {
        const wallOpts = { isStatic: true, friction: 0.62, restitution: 0.28 };
        const isMobile = width <= 640;
        wokWalls = [
          Bodies.rectangle(width * (isMobile ? 0.44 : 0.45), height * (isMobile ? 0.96 : 0.965), width * (isMobile ? 0.72 : 0.62), 28, wallOpts),
          Bodies.rectangle(width * (isMobile ? 0.06 : 0.11), height * (isMobile ? 0.87 : 0.86), width * (isMobile ? 0.34 : 0.28), 22, Object.assign({}, wallOpts, { angle: 0.78 })),
          Bodies.rectangle(width * (isMobile ? 0.82 : 0.78), height * (isMobile ? 0.87 : 0.86), width * (isMobile ? 0.34 : 0.28), 22, Object.assign({}, wallOpts, { angle: -0.78 })),
        ];
        Composite.add(engine.world, [...walls, ...wokWalls]);
      } else {
        Composite.add(engine.world, walls);
      }

      for (const { body } of items) Sleeping.set(body, false);
      paintPin();
    }

    function resize() {
      const nextW = scene.clientWidth, nextH = scene.clientHeight;
      if (!nextW || !nextH || (width === nextW && height === nextH)) return;
      pinX = width ? pinX * nextW / width : nextW * .52;
      pinY = height ? pinY * nextH / height : nextH * .46;
      const scaleX = width ? nextW / width : 1, scaleY = height ? nextH / height : 1;
      width = nextW; height = nextH;
      cancelDrag(); roll = null;
      if (bgRenderer) bgRenderer.resize(width, height);
      rebuildColliders();
      for (const { body } of items) {
        Body.setPosition(body, { x: body.position.x * scaleX, y: body.position.y * scaleY });
        keepInside(body);
        Sleeping.set(body, false);
      }
      if (!measurePhrases) remeasureAll();
    }

    function drop(lane) {
      playNote();
      const { text, lang } = nextPhrase();
      const item = makeTextItem(text, lang, false);
      dropItem(item, lane);
    }

    function dropComment(text) {
      if (!text.trim()) return;
      const lang = /[\u3040-\u30ff]/u.test(text) ? 'ja'
        : containsHan.test(text) ? 'zh-CN' : 'en';
      const item = makeTextItem(text, lang, true);
      playNote();
      dropItem(item, width * .5, true);
    }

    function dropItem(item, lane, fromAbove = false) {
      const { body } = item;
      const halfW = body.bounds.max.x, halfH = body.bounds.max.y;
      let x = halfW * 2 >= width ? width / 2 : clamp(lane, halfW + 4, width - halfW - 4);
      let y = fromAbove ? -halfH - 2 : halfH + 2;

      if (currentBgStyle === "cyber") {
        const r = getCyberConsoleRect();
        const pad = Math.min(halfW + 6, (r.screenRight - r.screenLeft) * 0.40);
        x = clamp(lane, r.screenLeft + pad, r.screenRight - pad);
        y = r.screenTop + halfH + 4;
      }

      const occupied = items.filter(({ body: other }) =>
        other.bounds.max.x >= x - halfW && other.bounds.min.x <= x + halfW
        && other.bounds.min.y <= y + halfH + 2);
      for (const { body: other } of occupied) y = Math.min(y, other.bounds.min.y - halfH - 3);
      Body.setPosition(body, { x, y });
      Body.setVelocity(body, { x: 0, y: 1.9 });
      addItem(item);
      pruneOldItems();
    }

    function wakeTouchingPin() {
      for (const { body } of items) {
        if (!body.isSleeping) continue;
        const nearby = {
          min: { x: body.bounds.min.x - 2, y: body.bounds.min.y - 2 },
          max: { x: body.bounds.max.x + 2, y: body.bounds.max.y + 2 },
        };
        if (pinParts.some(part => Bounds.overlaps(part.body.bounds, nearby))) Sleeping.set(body, false);
      }
    }

    function scatter(index, item, nx, ny, sweep) {
      const { element, body } = item;
      const orig = element.dataset.origText || element.textContent;
      const pieces = splitForRolling(orig, item.unit);
      const nextUnit = text => item.unit === 'phrase' && containsLatin.test(text) ? 'word' : 'glyph';
      if (pieces.length < 2) {
        item.unit = nextUnit(orig);
        item.lastSplitRoll = sweep;
        element.classList.add('fragment');
        if (item.whiteElement) item.whiteElement.classList.add('fragment');
        if (item.cyberElement) item.cyberElement.classList.add('fragment');
        return false;
      }
      element.style.transform = 'none';
      const bounds = element.getBoundingClientRect();
      const offsets = pieces.map((piece, i) => ({
        x: ((i + 0.5) / pieces.length - 0.5) * bounds.width,
        y: 0,
      }));
      removeItem(index);

      const cos = Math.cos(body.angle), sin = Math.sin(body.angle);
      for (const [i, piece] of pieces.entries()) {
        const childUnit = piece.remainder ? item.unit : nextUnit(piece.text);
        const child = makeTextItem(piece.text, element.lang, item.visitor, childUnit);
        child.lastSplitRoll = sweep;
        const side = 2 * i / (pieces.length - 1) - 1;
        Body.setPosition(child.body, {
          x: body.position.x + offsets[i].x * cos - offsets[i].y * sin,
          y: body.position.y + offsets[i].x * sin + offsets[i].y * cos,
        });
        Body.setAngle(child.body, body.angle);
        const push = 5 + Math.random() * 3.5, fan = side * 6.5;
        let vx = body.velocity.x * .35 + nx * push - ny * fan;
        let vy = body.velocity.y * .35 + ny * push + nx * fan - 3.2;
        if (child.body.position.x < 60) vx = Math.abs(vx);
        if (child.body.position.x > width - 60) vx = -Math.abs(vx);
        if (child.body.position.y > height - 75) vy = Math.min(vy, -6 - Math.random() * 4);
        Body.setVelocity(child.body, { x: vx, y: vy });
        Body.setAngularVelocity(child.body, side * .12 + (Math.random() - .5) * .08);
        keepInside(child.body);
        addItem(child);
      }
      return true;
    }

    function stopMotionSound() {
      if (lastMotion !== null && setRollingSpeed) setRollingSpeed(0);
      lastMotion = null;
    }

    function movePin(targetX, targetY, elapsedMs = stepMs, sweep = null, targetAngle = pinAngle) {
      if (!hasDraggableProp()) return;
      const margin = Math.min(24, pinWidth * .12);
      const toX = clamp(targetX, margin, width - margin), toY = clamp(targetY, margin, height - margin);
      const dx = toX - pinX, dy = toY - pinY;
      const turn = Math.atan2(Math.sin(targetAngle - pinAngle), Math.cos(targetAngle - pinAngle));
      const distance = Math.hypot(dx, dy) + Math.abs(turn) * pinWidth / 2;
      if (distance < .025) return;
      wakeTouchingPin();
      const steps = Math.ceil(distance / Math.max(2, Math.min(12, pinWidth * .026)));
      const sx = dx / steps, sy = dy / steps, da = turn / steps;
      const elapsed = Math.max(8, elapsedMs);
      lastMotion = performance.now();
      if (setRollingSpeed) setRollingSpeed(distance * 1000 / elapsed);
      const displaced = new Set();
      for (let i = 0; i < steps; i++) {
        pinX += sx; pinY += sy; pinAngle += da;
        placePinParts();
        for (const { body: solid } of pinParts) {
          for (let index = items.length - 1; index >= 0; index--) {
            const item = items[index], { body } = item;
            if (!Bounds.overlaps(solid.bounds, body.bounds)) continue;
            const contact = Collision.collides(solid, body);
            if (!contact) continue;
            Sleeping.set(body, false);
            const sign = contact.bodyA === body ? 1 : -1;
            const nx = contact.normal.x * sign, ny = contact.normal.y * sign;
            if (sweep && item.element && item.unit !== 'glyph' && item.lastSplitRoll !== sweep
              && scatter(index, item, nx, ny, sweep)) {
              displaced.delete(item);
              continue;
            }
            Body.translate(body, { x: nx * (contact.depth + .25), y: ny * (contact.depth + .25) });
            const contactX = dx - turn * (body.position.y - pinY);
            const contactY = dy + turn * (body.position.x - pinX);
            const impulse = clamp((nx * contactX + ny * contactY) * stepMs / elapsed, 0, 13);
            const along = Body.getVelocity(body);
            const kick = Math.max(0, impulse - along.x * nx - along.y * ny);
            Body.setVelocity(body, { x: along.x + nx * kick, y: along.y + ny * kick });
            keepInside(body);
            displaced.add(item);
          }
        }
      }
      if (currentTheme === 'pin') phase += (-dx * Math.sin(pinAngle) + dy * Math.cos(pinAngle)) / (pinWidth * .074);
      for (const item of displaced) showItem(item);
      pruneOldItems();
      paintPin();
    }

    function tapRoll() {
      if (!hasDraggableProp()) return;
      const normal = { x: -Math.sin(pinAngle), y: Math.cos(pinAngle) };
      const distance = clamp(pinWidth * .48, 85, 220);
      const direction = Math.random() < .5 ? -1 : 1;
      const targets = [direction, -direction].map(sign => ({
        x: clamp(pinX + normal.x * distance * sign, 18, width - 18),
        y: clamp(pinY + normal.y * distance * sign, 18, height - 18),
      }));
      const target = targets.find(pt => Math.hypot(pt.x - pinX, pt.y - pinY) > distance * .67) || targets[0];
      roll = { start: performance.now(), x: pinX, y: pinY, dx: target.x - pinX, dy: target.y - pinY };
    }

    // ---- Flip Phone Clamshell Toggle & Tamagotchi Pet Interaction ----
    function toggleFlipPhone() {
      if (currentTheme !== "y2k-phone" || currentBgStyle === "cyber") return;
      flipPhoneOpen = !flipPhoneOpen;
      flipPhoneStage.dataset.open = String(flipPhoneOpen);
      playFlipClickSound(flipPhoneOpen);
      rebuildFlipPhoneCollider();

      // Playfully bump nearby meme words when flipping the phone!
      const cx = width * 0.5, cy = height * 0.5;
      for (const item of items) {
        const dx = item.body.position.x - cx, dy = item.body.position.y - cy;
        if (Math.hypot(dx, dy) < 260) {
          Sleeping.set(item.body, false);
          Body.setVelocity(item.body, { x: (dx >= 0 ? 1 : -1) * (4 + Math.random() * 6), y: -(7 + Math.random() * 5) });
        }
      }
      if (flipPhoneOpen && tamagotchi) tamagotchi.triggerAction("jump");
    }

    flipPhoneStage.addEventListener("click", event => {
      event.stopPropagation();
      if (shouldIgnoreTap && shouldIgnoreTap()) return;

      // Clicking the Tamagotchi LCD screen directly -> random fun pet animation!
      if (event.target === tamaCanvas) {
        if (flipPhoneOpen && tamagotchi) tamagotchi.triggerAction("random");
        return;
      }
      const petBtn = event.target.closest("[data-pet-action]");
      if (petBtn) {
        if (!flipPhoneOpen) { toggleFlipPhone(); return; }
        if (tamagotchi) tamagotchi.triggerAction(petBtn.dataset.petAction);
        return;
      }
      if (event.target.closest("[data-flip-toggle]")) {
        toggleFlipPhone();
      }
    });

    // ---- Cyberpunk Console Shake ----
    function shakeCyberConsole() {
      if (currentBgStyle !== "cyber") return;
      playCyberShakeSound();
      cyberShakeStart = performance.now();
      rebuildCyberWalls(false);
      cyberWallsReleasedUntil = cyberShakeStart + 640;

      const r = getCyberConsoleRect();
      const centerX = (r.screenLeft + r.screenRight) / 2;
      const centerY = (r.screenTop + r.screenBottom) / 2;
      const sweepToken = { cyberShake: cyberShakeStart };

      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        Sleeping.set(item.body, false);
        const dx = item.body.position.x - centerX, dy = item.body.position.y - centerY;
        const angleOut = Math.atan2(dy - 90, dx + (Math.random() - 0.5) * 80);
        const nx = Math.cos(angleOut), ny = Math.sin(angleOut) - 0.55;
        if (item.unit === 'phrase' && scatter(i, item, nx * 1.4, ny * 1.4, sweepToken)) continue;
        const speed = 13 + Math.random() * 9;
        Body.setVelocity(item.body, { x: (Math.random() - 0.5) * 18 + nx * speed * 0.6, y: -(12 + Math.random() * 10) });
        Body.setAngularVelocity(item.body, (Math.random() - 0.5) * 0.24);
      }
      pruneOldItems();
    }

    cyberTrigger.addEventListener('click', event => {
      event.stopPropagation();
      if (shouldIgnoreTap && shouldIgnoreTap()) return;
      shakeCyberConsole();
    });

    // ---- Wok Toss ----
    function tossPan() {
      if (currentTheme !== 'wok' || currentBgStyle === "cyber") return;
      playPanSound();
      wokShakeStart = performance.now();
      const panFrames = [
        { transform: "translate(-50%, 0) rotate(0deg)" },
        { transform: "translate(-50%, 1.4vh) rotate(-1.6deg)", offset: 0.2 },
        { transform: "translate(-50%, -4.8vh) rotate(5deg)", offset: 0.4 },
        { transform: "translate(-50%, -2.8vh) rotate(3deg)", offset: 0.56 },
        { transform: "translate(-50%, 0.8vh) rotate(-0.8deg)", offset: 0.76 },
        { transform: "translate(-50%, -0.35vh) rotate(0.35deg)", offset: 0.9 },
        { transform: "translate(-50%, 0) rotate(0deg)" },
      ];
      const bowlFrames = panFrames.map(f => ({
        transform: f.transform.replace(/^translate\(-50%,\s*([^)]+)\)/, "translateY($1)"),
        offset: f.offset,
      }));
      if (panImage.animate) {
        panImage.animate(panFrames, { duration: 980, easing: "cubic-bezier(.2,.72,.26,1)" });
        panWhiteLayer.animate(bowlFrames, { duration: 980, easing: "cubic-bezier(.2,.72,.26,1)" });
      }
      const sweepToken = { wokToss: wokShakeStart };
      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        Sleeping.set(item.body, false);
        if (item.unit === 'phrase' && scatter(i, item, 0, -1.25, sweepToken)) continue;
        Body.setVelocity(item.body, { x: (Math.random() - 0.5) * 14, y: -(11 + Math.random() * 8) });
        Body.setAngularVelocity(item.body, (Math.random() - 0.5) * 0.16);
      }
      pruneOldItems();
    }

    panTrigger.addEventListener('click', event => { event.stopPropagation(); if (!shouldIgnoreTap || !shouldIgnoreTap()) tossPan(); });
    panBowlTrigger.addEventListener('click', event => { event.stopPropagation(); if (!shouldIgnoreTap || !shouldIgnoreTap()) tossPan(); });

    document.addEventListener('pointerdown', event => {
      if (drag && drag.touch && event.pointerType === 'touch' && !event.isPrimary) cancelDrag();
    }, true);

    scene.addEventListener('pointerdown', event => {
      if (drag || !event.isPrimary || event.button !== 0 ||
          event.target.closest('#pan-trigger, #pan-bowl-trigger, #cyber-trigger, #flip-phone-stage, .phrase')) return;
      if (shouldIgnoreTap && shouldIgnoreTap()) return;
      const hasProp = hasDraggableProp();
      const onPin = hasProp && pin.contains(event.target);
      if (onPin) { event.preventDefault(); pin.focus({ preventScroll: true }); roll = null; }
      const touch = event.pointerType !== 'mouse';
      drag = {
        id: event.pointerId, x: event.clientX, y: event.clientY, lastY: event.clientY, pinX, pinY,
        onPin, touch, mode: '', time: event.timeStamp,
      };
      (onPin ? pin : scene).setPointerCapture(event.pointerId);
    });

    function followPointer(event) {
      if (!drag || event.pointerId !== drag.id) return;
      const x = event.clientX - drag.x, y = event.clientY - drag.y;
      const hasProp = hasDraggableProp();
      if (!drag.mode) {
        if (Math.hypot(x, y) < (drag.touch ? 7 : 3)) return;
        if (hasProp && drag.onPin && (!drag.touch || Math.abs(x) > Math.abs(y))) drag.mode = 'move';
        else drag.mode = (hasProp && drag.touch) ? 'turn' : 'ignore';
        if (drag.mode !== 'ignore') { scene.dataset.dragging = ''; roll = null; }
      }
      const elapsed = event.timeStamp - drag.time;
      if (drag.mode === 'turn') {
        const turn = clamp((drag.lastY - event.clientY) * .65, -120, 120) * Math.PI / 180;
        movePin(pinX, pinY, elapsed, drag, pinAngle + turn);
      } else if (drag.mode === 'move') {
        movePin(drag.pinX + x, drag.pinY + y, elapsed);
      }
      drag.lastY = event.clientY; drag.time = event.timeStamp;
    }

    scene.addEventListener('pointermove', followPointer);
    scene.addEventListener('pointerup', event => {
      if (!drag || event.pointerId !== drag.id) return;
      followPointer(event);
      const tap = !drag.mode, onPin = drag.onPin;
      cancelDrag();
      if (!tap) return;
      if (onPin) tapRoll();
      else {
        const rect = scene.getBoundingClientRect();
        drop(event.clientX - rect.left);
      }
    });

    function cancelDrag() { drag = null; delete scene.dataset.dragging; stopMotionSound(); }
    function cancelPointer(event) { if (drag && drag.id === event.pointerId) cancelDrag(); }
    scene.addEventListener('lostpointercapture', cancelPointer);
    scene.addEventListener('pointercancel', cancelPointer);
    pin.addEventListener('click', event => { if (!event.detail) tapRoll(); });

    scene.addEventListener('wheel', event => {
      if (!hasDraggableProp()) return;
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      const mode = event.deltaMode;
      const unit = mode === 1 ? 16 : mode === 2 ? height : 1;
      const degrees = clamp(-event.deltaY * unit * .12, -45, 45);
      roll = null; cancelDrag();
      movePin(pinX, pinY, stepMs, null, pinAngle + degrees * Math.PI / 180);
    }, { passive: false });

    pin.addEventListener('keydown', event => {
      const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!directions[event.key]) return;
      event.preventDefault(); roll = null;
      const [x, y] = directions[event.key];
      if (event.shiftKey && x) movePin(pinX, pinY, stepMs, null, pinAngle + x * Math.PI / 15);
      else movePin(pinX + x * 30, pinY + y * 30);
    });

    scene.addEventListener('keydown', event => {
      if (event.target !== scene || ![' ', 'Enter'].includes(event.key)) return;
      event.preventDefault();
      if (!event.repeat) drop(width * .5);
    });

    function frame(timestamp) {
      const elapsed = previousTime ? Math.max(0, timestamp - previousTime) : stepMs;
      previousTime = timestamp;

      if (bgRenderer) bgRenderer.tick(timestamp);
      if (currentTheme === "y2k-phone" && currentBgStyle !== "cyber" && tamagotchi) {
        tamagotchi.render(timestamp);
      }

      if (currentBgStyle === "cyber") {
        const cs = sampleCyberShake(timestamp, cyberShakeStart);
        if (cs.active) {
          cyberWrap.style.transform = `translate(calc(-50% + ${cs.dx.toFixed(1)}px), calc(-50% + ${cs.dy.toFixed(1)}px)) rotate(${cs.deg.toFixed(2)}deg)`;
          syncCyberClipPath(cs);
        } else if (cyberShakeStart) {
          cyberWrap.style.transform = "translate(-50%, -50%)";
          syncCyberClipPath(null);
          cyberShakeStart = 0;
        }
        if (cyberWallsReleasedUntil && timestamp >= cyberWallsReleasedUntil) {
          cyberWallsReleasedUntil = 0;
          rebuildCyberWalls(true);
        }
      }

      if (roll) {
        const t = clamp((timestamp - roll.start) / 440, 0, 1);
        const progress = 1 - (1 - t) ** 3;
        movePin(roll.x + progress * roll.dx, roll.y + progress * roll.dy, elapsed, roll);
        if (t >= 1) { roll = null; stopMotionSound(); }
      }
      if (lastMotion !== null && timestamp - lastMotion > 100) stopMotionSound();

      accumulator = Math.min(accumulator + elapsed, 4 * stepMs);
      while (accumulator >= stepMs) { Engine.update(engine, stepMs); accumulator -= stepMs; }
      for (const item of items) showItem(item);
      if (onFrame) onFrame(timestamp);
      frameId = requestAnimationFrame(frame);
    }

    document.addEventListener('visibilitychange', () => {
      cancelAnimationFrame(frameId);
      previousTime = accumulator = 0;
      cancelDrag(); roll = null;
      if (!document.hidden) frameId = requestAnimationFrame(frame);
    });

    resize();
    if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(scene);
    else {
      window.addEventListener('resize', resize);
      if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
    }
    if (document.fonts) {
      document.fonts.ready.then(remeasureAll);
      document.fonts.addEventListener('loadingdone', remeasureAll);
    }
    if (!document.hidden) frameId = requestAnimationFrame(frame);

    function setTheme(theme) {
      currentTheme = theme;
      document.body.dataset.theme = theme;
      cancelDrag(); roll = null;
      pinX = width * .52; pinY = height * .44;
      pinAngle = theme === "pen" ? penInitialAngle : initialAngle;
      phase = 0;
      if (theme === "y2k-phone") {
        flipPhoneOpen = true;
        flipPhoneStage.dataset.open = "true";
      }
      rebuildColliders();
    }

    function setBgStyle(style) {
      currentBgStyle = style;
      document.body.dataset.bgStyle = style;
      if (bgRenderer) bgRenderer.setStyle(style);
      cyberWallsReleasedUntil = 0; cyberShakeStart = 0;
      cyberWrap.style.transform = "translate(-50%, -50%)";
      rebuildColliders();
    }

    function clearScene() {
      cancelDrag(); roll = null;
      while (items.length) removeItem(items.length - 1);
      pinX = width * .52; pinY = height * .44;
      pinAngle = currentTheme === "pen" ? penInitialAngle : initialAngle;
      phase = 0;
      rebuildColliders();
    }

    function getSnapshotState() {
      return {
        width, height,
        theme: currentTheme,
        bgStyle: currentBgStyle,
        flipPhoneOpen,
        tamaCanvas,
        pinX, pinY, pinAngle, pinWidth, pinHeight,
        pinFrame: pinVisual ? pinVisual.getFrame() : 0,
        isSheetReady: pinVisual ? pinVisual.isSheetReady() : false,
        assets: pinVisual ? pinVisual.assets : {},
        wokShake: sampleWokShake(performance.now(), wokShakeStart),
        cyberShake: sampleCyberShake(performance.now(), cyberShakeStart),
        cyberRect: getCyberConsoleRect(),
        items,
      };
    }

    return {
      drop, dropComment, clearScene, setTheme, setBgStyle, setFontMode,
      remeasureAll, getSnapshotState, resize, tossPan, shakeCyberConsole, toggleFlipPhone,
    };
  }

  return { startScene };
})();

/* ========================== CANVAS EXPORTER (PNG / JPG / GIF / VIDEO) ========================== */
modules["exporter"] = (function () {
  function drawWrappedLines(ctx, text, maxWidth) {
    const words = Array.from(text), lines = [];
    let current = "";
    for (let i = 0; i < words.length; i++) {
      const next = current + words[i];
      if (current && ctx.measureText(next).width > maxWidth + 1) { lines.push(current); current = words[i]; }
      else current = next;
    }
    if (current) lines.push(current);
    return lines.length ? lines : [text];
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawFlipPhoneOnCanvas(ctx, w, h, state) {
    const stageW = w <= 640
      ? Math.min(315, Math.max(235, w * 0.68))
      : Math.min(410, Math.max(275, h * 0.41));
    const stageH = stageW * (915 / 462);
    // Match +21.5% optical horizontal centering so phone body is dead-center in exports too
    const left = w * 0.5 - stageW / 2 + stageW * 0.215;
    const top = h * 0.5 - stageH / 2;

    ctx.save();
    ctx.shadowColor = "rgba(132, 48, 86, 0.28)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 14;

    if (state.flipPhoneOpen) {
      const openImg = state.assets.flipOpenImg;
      if (openImg && openImg.complete) {
        ctx.drawImage(openImg, left, top, stageW, stageH);
      }
      ctx.shadowColor = "transparent";
      if (state.tamaCanvas) {
        const lx = left + stageW * 0.096;
        const ly = top + stageH * 0.134;
        const lw = stageW * 0.386;
        const lh = stageH * 0.258;
        ctx.save();
        roundRectPath(ctx, lx, ly, lw, lh, 4);
        ctx.clip();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(state.tamaCanvas, lx, ly, lw, lh);
        ctx.restore();
      }
    } else {
      const closedImg = state.assets.flipClosedImg;
      if (closedImg && closedImg.complete) {
        const cw = stageW * 1.06;
        const ch = cw * (495 / 473);
        const cx = w * 0.5 - cw / 2 + stageW * 0.215;
        const cy = top + stageH * 0.98 - ch;
        ctx.drawImage(closedImg, cx, cy, cw, ch);
      }
    }
    ctx.restore();
  }

  function renderStageToContext(ctx, canvasW, canvasH, state, bgRenderer) {
    const w = state.width, h = state.height;
    const scaleX = canvasW / w, scaleY = canvasH / h;

    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    // 1. Background
    if (bgRenderer) bgRenderer.drawToContext(ctx, w, h, performance.now());
    else { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h); }

    const isMobile = w <= 640;

    // 2A. Cyberpunk Game Console
    if (state.bgStyle === "cyber" && state.assets.cyberImg && state.assets.cyberImg.complete) {
      const r = state.cyberRect;
      const cs = state.cyberShake || { dx: 0, dy: 0, deg: 0 };
      const cx = r.left + r.w / 2, cy = r.top + r.h / 2;
      ctx.save();
      ctx.translate(cx + cs.dx, cy + cs.dy);
      ctx.rotate(cs.deg * Math.PI / 180);
      ctx.shadowColor = "rgba(17, 17, 17, 0.34)";
      ctx.shadowBlur = 24; ctx.shadowOffsetY = 14;
      ctx.drawImage(state.assets.cyberImg, -r.w / 2, -r.h / 2, r.w, r.h);
      ctx.restore();
    }

    // 2B. Iron Wok
    if (state.bgStyle !== "cyber" && state.theme === "wok" && state.assets.wokImg && state.assets.wokImg.complete) {
      const img = state.assets.wokImg;
      const panW = w * (isMobile ? 1.80 : 1.15), panH = h * (isMobile ? 0.75 : 0.90);
      const panLeft = w * 0.5 - panW / 2, panTop = h * (isMobile ? 0.42 : 0.32);
      const ox = panLeft + panW * 0.94, oy = panTop + panH * 0.14;
      const shake = state.wokShake || { tyVh: 0, deg: 0 };
      ctx.save();
      ctx.translate(ox, oy); ctx.rotate(shake.deg * Math.PI / 180); ctx.translate(-ox, -oy);
      ctx.translate(0, (shake.tyVh / 100) * h);
      ctx.drawImage(img, panLeft, panTop, panW, panH);
      ctx.restore();
    }

    function drawPhrases(forceColor, glow) {
      for (let i = 0; i < state.items.length; i++) {
        const item = state.items[i], el = item.element;
        const style = getComputedStyle(el);
        const fontSize = parseFloat(style.fontSize) || 24;
        const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.2;
        const text = el.textContent;
        const { x, y } = item.body.position;
        const angle = item.body.angle;

        ctx.save();
        ctx.translate(x, y); ctx.rotate(angle);
        ctx.font = `${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
        ctx.fillStyle = forceColor || style.color;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        if (glow) { ctx.shadowColor = "rgba(0, 240, 255, 0.50)"; ctx.shadowBlur = 10; }
        if (item.visitor && item.h > lineHeight * 1.45) {
          const lines = drawWrappedLines(ctx, text, item.w);
          const startY = -((lines.length - 1) * lineHeight) / 2;
          for (let li = 0; li < lines.length; li++) ctx.fillText(lines[li], 0, startY + li * lineHeight);
        } else {
          ctx.fillText(text, 0, 0);
        }
        ctx.restore();
      }
    }

    // 3. Normal phrases
    drawPhrases(null, false);

    // 4A. Clipped neon-white phrases INSIDE Cyberpunk CRT screen
    if (state.bgStyle === "cyber") {
      const r = state.cyberRect;
      const cs = state.cyberShake || { dx: 0, dy: 0 };
      ctx.save();
      roundRectPath(ctx, r.screenLeft + cs.dx, r.screenTop + cs.dy, r.screenRight - r.screenLeft, r.screenBottom - r.screenTop, 10);
      ctx.clip();
      drawPhrases("#ecfeff", true);
      ctx.restore();
    }

    // 4B. Clipped white phrases INSIDE Iron Wok bowl
    if (state.bgStyle !== "cyber" && state.theme === "wok") {
      const shake = state.wokShake || { tyVh: 0, deg: 0 };
      const originX = w * (isMobile ? 1.29 : 1.00), originY = h * (isMobile ? 0.525 : 0.445);
      const cx = w * (isMobile ? 0.41 : 0.4425), cy = h * (isMobile ? 0.828 : 0.811);
      const rx = w * (isMobile ? 0.76 : 0.48), ry = h * (isMobile ? 0.18 : 0.21);
      ctx.save();
      ctx.beginPath();
      ctx.save();
      ctx.translate(originX, originY); ctx.rotate(shake.deg * Math.PI / 180); ctx.translate(-originX, -originY);
      ctx.translate(0, (shake.tyVh / 100) * h);
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.restore();
      ctx.clip();
      drawPhrases("#ffffff", false);
      ctx.restore();
    }

    // 5. Rolling Pin / Fountain Pen / Silver Flip Phone on top
    if (state.bgStyle !== "cyber") {
      if (state.theme === "pin") {
        ctx.save();
        ctx.translate(state.pinX, state.pinY); ctx.rotate(state.pinAngle);
        ctx.shadowColor = "rgba(59, 37, 13, 0.18)"; ctx.shadowBlur = 6; ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 5;
        if (state.isSheetReady && state.assets.sheet && state.assets.sheet.complete) {
          const sheet = state.assets.sheet, frameH = sheet.naturalHeight / 12;
          ctx.drawImage(sheet, 0, state.pinFrame * frameH, sheet.naturalWidth, frameH, -state.pinWidth / 2, -state.pinHeight / 2, state.pinWidth, state.pinHeight);
        } else if (state.assets.pinFallback && state.assets.pinFallback.complete) {
          ctx.drawImage(state.assets.pinFallback, -state.pinWidth / 2, -state.pinHeight / 2, state.pinWidth, state.pinHeight);
        }
        ctx.restore();
      } else if (state.theme === "pen" && state.assets.penImg && state.assets.penImg.complete) {
        ctx.save();
        ctx.translate(state.pinX, state.pinY); ctx.rotate(state.pinAngle);
        ctx.shadowColor = "rgba(20, 20, 22, 0.24)"; ctx.shadowBlur = 8; ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 6;
        ctx.drawImage(state.assets.penImg, -state.pinWidth / 2, -state.pinHeight / 2, state.pinWidth, state.pinHeight);
        ctx.restore();
      } else if (state.theme === "y2k-phone") {
        drawFlipPhoneOnCanvas(ctx, w, h, state);
      }
    }

    ctx.restore();
  }

  function timestampName(ext) {
    const d = new Date();
    const pad = n => String(n).padStart(2, "0");
    return `meme-stage-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function exportImage(format, getSnapshotState, bgRenderer, getExportDimensions) {
    return new Promise((resolve, reject) => {
      const state = getSnapshotState();
      const target = getExportDimensions(state.width, state.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(target.width));
      canvas.height = Math.max(1, Math.round(target.height));
      const ctx = canvas.getContext("2d");
      renderStageToContext(ctx, canvas.width, canvas.height, state, bgRenderer);
      canvas.toBlob(blob => {
        if (!blob) { reject(new Error("Export failed")); return; }
        downloadBlob(blob, timestampName(format));
        resolve({ width: canvas.width, height: canvas.height });
      }, format === "jpg" ? "image/jpeg" : "image/png", format === "jpg" ? 0.92 : undefined);
    });
  }

  function createGifRecorder(getSnapshotState, bgRenderer, { onTick, onEncoding, onDone, onError }) {
    let recording = false, timer = null, startTime = 0, frames = [], recW = 0, recH = 0;
    const maxDurationMs = 3500, intervalMs = 67;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    function captureFrame() {
      const state = getSnapshotState();
      renderStageToContext(ctx, recW, recH, state, bgRenderer);
      frames.push(new Uint8ClampedArray(ctx.getImageData(0, 0, recW, recH).data));
      const elapsed = performance.now() - startTime;
      if (onTick) onTick(Math.max(0, (maxDurationMs - elapsed) / 1000));
      if (elapsed >= maxDurationMs || frames.length >= 52) stop();
    }

    function start() {
      if (recording) return;
      const state = getSnapshotState();
      const ratio = Math.min(1, 480 / Math.max(state.width, state.height));
      recW = Math.max(2, Math.round(state.width * ratio / 2) * 2);
      recH = Math.max(2, Math.round(state.height * ratio / 2) * 2);
      canvas.width = recW; canvas.height = recH;
      frames = []; recording = true; startTime = performance.now();
      captureFrame();
      timer = setInterval(captureFrame, intervalMs);
    }

    function stop() {
      if (!recording) return;
      recording = false; clearInterval(timer); timer = null;
      if (!frames.length) { if (onError) onError(new Error("No frames")); return; }
      if (onEncoding) onEncoding();
      setTimeout(() => {
        try {
          const blob = window.MiniGifEncoder.encodeGIF(recW, recH, frames, intervalMs);
          downloadBlob(blob, timestampName("gif"));
          frames = [];
          if (onDone) onDone();
        } catch (err) { frames = []; if (onError) onError(err); }
      }, 30);
    }
    return { start, stop, isRecording: () => recording };
  }

  // ---- High-res 30fps Video Recorder (MP4 / WebM via MediaRecorder) ----
  function createVideoRecorder(getSnapshotState, bgRenderer, getExportDimensions, { onTick, onDone, onError }) {
    let recording = false, recorder = null, rafId = 0, startTime = 0, chunks = [];
    let recW = 0, recH = 0, chosenMime = "video/webm", chosenExt = "webm";
    const maxDurationMs = 30000;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    function pickSupportedCodec() {
      if (typeof MediaRecorder === "undefined") return null;
      const candidates = [
        { mime: "video/mp4;codecs=avc1.42E01E", ext: "mp4" },
        { mime: "video/mp4", ext: "mp4" },
        { mime: "video/webm;codecs=vp9", ext: "webm" },
        { mime: "video/webm;codecs=vp8", ext: "webm" },
        { mime: "video/webm", ext: "webm" },
      ];
      for (const c of candidates) {
        if (MediaRecorder.isTypeSupported(c.mime)) return c;
      }
      return { mime: "", ext: "webm" };
    }

    function renderLoop() {
      if (!recording) return;
      const state = getSnapshotState();
      renderStageToContext(ctx, recW, recH, state, bgRenderer);
      const elapsedSec = (performance.now() - startTime) / 1000;
      if (onTick) onTick(elapsedSec);
      if (elapsedSec * 1000 >= maxDurationMs) { stop(); return; }
      rafId = requestAnimationFrame(renderLoop);
    }

    function start() {
      if (recording) return;
      const codec = pickSupportedCodec();
      if (!codec || typeof canvas.captureStream !== "function") {
        if (onError) onError(new Error("当前浏览器不支持视频录制"));
        return;
      }
      const state = getSnapshotState();
      const target = getExportDimensions(state.width, state.height);
      const scale = Math.min(1, 1080 / Math.max(target.width, target.height));
      recW = Math.max(2, Math.round(target.width * scale / 2) * 2);
      recH = Math.max(2, Math.round(target.height * scale / 2) * 2);
      canvas.width = recW; canvas.height = recH;
      renderStageToContext(ctx, recW, recH, state, bgRenderer);

      chosenMime = codec.mime || "video/webm";
      chosenExt = codec.ext;
      chunks = [];
      try {
        const stream = canvas.captureStream(30);
        const options = codec.mime ? { mimeType: codec.mime, videoBitsPerSecond: 4500000 } : { videoBitsPerSecond: 4500000 };
        recorder = new MediaRecorder(stream, options);
      } catch (err) {
        if (onError) onError(err);
        return;
      }

      recorder.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: chosenMime });
        chunks = [];
        downloadBlob(blob, timestampName(chosenExt));
        if (onDone) onDone(chosenExt.toUpperCase(), recW, recH);
      };
      recorder.onerror = err => {
        recording = false; cancelAnimationFrame(rafId);
        if (onError) onError(err);
      };

      recording = true;
      startTime = performance.now();
      recorder.start(200);
      rafId = requestAnimationFrame(renderLoop);
    }

    function stop() {
      if (!recording) return;
      recording = false;
      cancelAnimationFrame(rafId);
      if (recorder && recorder.state !== "inactive") recorder.stop();
    }

    return { start, stop, isRecording: () => recording };
  }

  return { exportImage, createGifRecorder, createVideoRecorder };
})();

/* ========================== COLOR PICKER UI ========================== */
modules["color-ui"] = (function () {
  const presets = [
    { name: "纯白", hex: "#FFFFFF" }, { name: "暖宣", hex: "#F6F2E9" },
    { name: "雾灰", hex: "#EAEAE6" }, { name: "奶油黄", hex: "#FDF5CE" },
    { name: "薄荷青", hex: "#E3F3EE" }, { name: "晴空蓝", hex: "#E5EFFA" },
    { name: "樱花粉", hex: "#F9E8EE" }, { name: "包豪斯黄", hex: "#FFF600" },
    { name: "钴蓝", hex: "#1A3A6E" }, { name: "墨黑", hex: "#17171A" },
  ];

  function hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360;
    const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    return [h, max === 0 ? 0 : d / max, max];
  }
  function rgbToHex(r, g, b) { return "#" + [r, g, b].map(n => n.toString(16).padStart(2, "0")).join("").toUpperCase(); }
  function hexToRgb(hex) {
    let clean = String(hex || "").trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{3}$/.test(clean)) clean = clean.split("").map(c => c + c).join("");
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
  }
  function isDarkColor(r, g, b) { return (0.299 * r + 0.587 * g + 0.114 * b) < 138; }

  function initColorPicker(onColorChange) {
    const presetContainer = document.getElementById("bg-presets");
    const wheelCanvas = document.getElementById("color-wheel");
    const wheelWrap = wheelCanvas.parentElement;
    const wheelCursor = document.getElementById("wheel-cursor");
    const hueBar = document.getElementById("hue-bar"), hueThumb = document.getElementById("hue-thumb");
    const satBar = document.getElementById("sat-bar"), satThumb = document.getElementById("sat-thumb");
    const valBar = document.getElementById("val-bar"), valThumb = document.getElementById("val-thumb");
    const hueVal = document.getElementById("hue-val"), satVal = document.getElementById("sat-val"), valVal = document.getElementById("val-val");
    const hexInput = document.getElementById("hex-input"), previewDot = document.getElementById("color-preview-dot");
    const resetBtn = document.getElementById("reset-bg");

    let h = 0, s = 0, v = 1, currentHex = "#FFFFFF";

    const swatchButtons = presets.map(({ name, hex }) => {
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "swatch-btn";
      btn.style.backgroundColor = hex; btn.title = `${name} ${hex}`;
      btn.setAttribute("aria-label", `${name} ${hex}`); btn.dataset.hex = hex;
      btn.addEventListener("click", () => setFromHex(hex));
      presetContainer.appendChild(btn);
      return btn;
    });

    const wheelCtx = wheelCanvas.getContext("2d");
    const size = wheelCanvas.width, radius = size / 2;
    function drawWheel() {
      const img = wheelCtx.createImageData(size, size), data = img.data;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = x - radius + 0.5, dy = y - radius + 0.5, dist = Math.hypot(dx, dy);
          const idx = (y * size + x) * 4;
          if (dist <= radius) {
            const angle = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
            const [r, g, b] = hsvToRgb(angle, Math.min(1, dist / radius), v);
            data[idx] = r; data[idx + 1] = g; data[idx + 2] = b;
            data[idx + 3] = dist > radius - 1 ? Math.round((radius - dist) * 255) : 255;
          } else data[idx + 3] = 0;
        }
      }
      wheelCtx.putImageData(img, 0, 0);
    }

    function syncUI(updateHexInput = true) {
      const [r, g, b] = hsvToRgb(h, s, v);
      currentHex = rgbToHex(r, g, b);
      const rad = h * Math.PI / 180;
      wheelCursor.style.left = `${50 + Math.cos(rad) * s * 50}%`;
      wheelCursor.style.top = `${50 + Math.sin(rad) * s * 50}%`;
      wheelCursor.style.backgroundColor = currentHex;
      const [hr, hg, hb] = hsvToRgb(h, 1, v), [vr, vg, vb] = hsvToRgb(h, s, 1), [sr0, sg0, sb0] = hsvToRgb(h, 0, v);
      hueThumb.style.left = `${(h / 360) * 100}%`; hueThumb.style.backgroundColor = `hsl(${Math.round(h)},100%,50%)`;
      satBar.style.background = `linear-gradient(to right, rgb(${sr0},${sg0},${sb0}), rgb(${hr},${hg},${hb}))`;
      satThumb.style.left = `${s * 100}%`; satThumb.style.backgroundColor = currentHex;
      valBar.style.background = `linear-gradient(to right, #000, rgb(${vr},${vg},${vb}))`;
      valThumb.style.left = `${v * 100}%`; valThumb.style.backgroundColor = currentHex;
      hueVal.textContent = `${Math.round(h)}°`; satVal.textContent = `${Math.round(s * 100)}%`; valVal.textContent = `${Math.round(v * 100)}%`;
      previewDot.style.backgroundColor = currentHex;
      if (updateHexInput) hexInput.value = currentHex;
      swatchButtons.forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.hex === currentHex)));
      onColorChange(currentHex, isDarkColor(r, g, b));
    }

    function setFromHex(hex, updateInput = true) {
      const rgb = hexToRgb(hex); if (!rgb) return;
      const [nh, ns, nv] = rgbToHsv(rgb[0], rgb[1], rgb[2]);
      if (ns > 0.001) h = nh;
      s = ns; v = nv; drawWheel(); syncUI(updateInput);
    }
    function pickWheel(event) {
      const rect = wheelWrap.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2), dy = event.clientY - (rect.top + rect.height / 2);
      h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
      s = Math.min(1, Math.hypot(dx, dy) / (rect.width / 2));
      syncUI(true);
    }
    wheelWrap.addEventListener("pointerdown", e => { e.preventDefault(); wheelWrap.setPointerCapture(e.pointerId); pickWheel(e); });
    wheelWrap.addEventListener("pointermove", e => { if (wheelWrap.hasPointerCapture(e.pointerId)) pickWheel(e); });
    function bindBar(bar, onRatio, redraw) {
      function upd(e) {
        const rect = bar.getBoundingClientRect();
        onRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
        if (redraw) drawWheel();
        syncUI(true);
      }
      bar.addEventListener("pointerdown", e => { e.preventDefault(); bar.setPointerCapture(e.pointerId); upd(e); });
      bar.addEventListener("pointermove", e => { if (bar.hasPointerCapture(e.pointerId)) upd(e); });
    }
    bindBar(hueBar, r => { h = r * 360; if (s < 0.04) s = 0.72; }, false);
    bindBar(satBar, r => { s = r; }, false);
    bindBar(valBar, r => { v = r; }, true);
    hexInput.addEventListener("input", () => {
      const vStr = hexInput.value.trim();
      const formatted = vStr.startsWith("#") ? vStr : "#" + vStr;
      if (hexToRgb(formatted)) setFromHex(formatted, false);
    });
    hexInput.addEventListener("blur", () => { hexInput.value = currentHex; });
    resetBtn.addEventListener("click", () => setFromHex("#FFFFFF"));

    drawWheel(); syncUI(true);
    return { getHex: () => currentHex, setHex: hex => setFromHex(hex, true) };
  }
  return { initColorPicker };
})();

/* ========================== MAIN APP BOOTSTRAP ========================== */
modules["app"] = (function () {
  const { startScene } = modules["scene"];
  const { initPinArt } = modules["pin-visual"];
  const { createTamagotchi } = modules["tamagotchi"];
  const { createBgRenderer } = modules["bg-renderer"];
  const { nextPhrase, toOutlookSymbols } = modules["phrases"];
  const {
    activateAudio, beatPlayback, playNote, toggleBeat, setRollingSpeed,
    playPanSound, playCyberShakeSound, playFlipClickSound, playPetBeep,
  } = modules["sound"];
  const { monitorFrameRate } = modules["refresh"];
  const { filterComment } = modules["comment-filter"];
  const { fitLayout } = modules["layout"];
  const { exportImage, createGifRecorder, createVideoRecorder } = modules["exporter"];
  const { initColorPicker } = modules["color-ui"];

  const viewportEl = document.getElementById("stage-viewport");
  const sceneEl = document.getElementById("scene");
  const bgCanvas = document.getElementById("bg-canvas");
  const beatButton = document.getElementById("beat");
  const refreshButton = document.getElementById("refresh");
  const togglePanelBtn = document.getElementById("toggle-panel");
  const toggleExportBtn = document.getElementById("toggle-export");
  const adjustPanel = document.getElementById("adjust-panel");
  const exportPanel = document.getElementById("export-panel");
  const recStatusBtn = document.getElementById("rec-status");
  const recStatusText = document.getElementById("rec-status-text");
  const toastEl = document.getElementById("toast");
  const hint = document.getElementById("gesture-hint");
  const canvasBadge = document.getElementById("canvas-badge");
  const canvasBadgeText = document.getElementById("canvas-badge-text");
  const colorPickerSections = document.getElementById("color-picker-sections");
  const bgStyleNote = document.getElementById("bg-style-note");
  const tamaCanvas = document.getElementById("tama-canvas");
  const subscreenClock = document.getElementById("subscreen-clock");

  // Keep closed flip-phone outer clock live
  function updateClock() {
    const d = new Date();
    if (subscreenClock) {
      subscreenClock.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    }
  }
  updateClock();
  setInterval(updateClock, 15000);

  // Eagerly warm up all 5 bundled fonts so switching is instantaneous!
  if (document.fonts && typeof document.fonts.load === "function") {
    ['24px "Bauhaus 93"', '20px "PuHuiTi"', '20px "Pixel EN"', '20px "Pixel ZH"',
     '22px "WenYueGuTi"', '700 28px "Amatic SC"', '24px "MS Outlook"']
      .forEach(spec => document.fonts.load(spec).catch(() => {}));
  }

  let toastTimer = 0;
  function showToast(msg) {
    clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2400);
  }

  // ---- Canvas Sizing ----
  let canvasSpec = { mode: "auto", width: 0, height: 0, label: "全屏适配" };
  let stageRef = null;
  function applyCanvasFrameLayout() {
    if (canvasSpec.mode === "auto") {
      document.body.dataset.canvasMode = "auto";
      sceneEl.style.width = "100%"; sceneEl.style.height = "100%";
      canvasBadge.hidden = true;
    } else {
      document.body.dataset.canvasMode = "fixed";
      const vw = viewportEl.clientWidth || window.innerWidth;
      const vh = viewportEl.clientHeight || window.innerHeight;
      const padTop = vw <= 640 ? 64 : 66, padBottom = vw <= 640 ? 74 : 78, padX = vw <= 640 ? 16 : 36;
      const availW = Math.max(180, vw - padX * 2), availH = Math.max(180, vh - padTop - padBottom);
      const ratio = canvasSpec.width / canvasSpec.height;
      let fitW = availW, fitH = fitW / ratio;
      if (fitH > availH) { fitH = availH; fitW = fitH * ratio; }
      sceneEl.style.width = `${Math.round(fitW)}px`;
      sceneEl.style.height = `${Math.round(fitH)}px`;
      canvasBadgeText.textContent = `${canvasSpec.width} × ${canvasSpec.height}`;
      canvasBadge.hidden = false;
    }
    if (stageRef) stageRef.resize();
  }
  fitLayout(applyCanvasFrameLayout);

  // ---- Panels & Mobile Bottom Sheet ----
  let justClosedPanelAt = 0;
  function closePanels() {
    const wasOpen = !adjustPanel.hidden || !exportPanel.hidden;
    adjustPanel.hidden = true; exportPanel.hidden = true;
    togglePanelBtn.setAttribute("aria-expanded", "false");
    toggleExportBtn.setAttribute("aria-expanded", "false");
    if (wasOpen) justClosedPanelAt = performance.now();
  }
  function openPanel(which) {
    const showAdjust = which === "adjust" && adjustPanel.hidden;
    const showExport = which === "export" && exportPanel.hidden;
    adjustPanel.hidden = !showAdjust; exportPanel.hidden = !showExport;
    togglePanelBtn.setAttribute("aria-expanded", String(showAdjust));
    toggleExportBtn.setAttribute("aria-expanded", String(showExport));
  }
  togglePanelBtn.addEventListener("click", e => { e.stopPropagation(); openPanel("adjust"); });
  toggleExportBtn.addEventListener("click", e => { e.stopPropagation(); openPanel("export"); });
  document.querySelectorAll("[data-close-panel], .sheet-grabber").forEach(btn => {
    btn.addEventListener("click", e => { e.stopPropagation(); closePanels(); });
  });
  document.querySelectorAll(".sheet-chrome").forEach(chrome => {
    let startY = 0, tracking = false;
    chrome.addEventListener("pointerdown", e => { startY = e.clientY; tracking = true; });
    chrome.addEventListener("pointermove", e => { if (tracking && e.clientY - startY > 42) { tracking = false; closePanels(); } });
    chrome.addEventListener("pointerup", () => { tracking = false; });
    chrome.addEventListener("pointercancel", () => { tracking = false; });
  });
  document.addEventListener("pointerdown", e => {
    if (adjustPanel.hidden && exportPanel.hidden) return;
    if (e.target.closest("#adjust-panel, #export-panel, #top-controls")) return;
    closePanels();
  }, true);
  document.addEventListener("keydown", e => { if (e.key === "Escape") closePanels(); });

  const tabs = [...adjustPanel.querySelectorAll(".panel-tab")];
  const panes = [...adjustPanel.querySelectorAll(".panel-pane")];
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      const name = tab.dataset.tab;
      tabs.forEach(t => t.setAttribute("aria-selected", String(t === tab)));
      panes.forEach(p => { p.hidden = p.dataset.pane !== name; });
    });
  });

  // ---- Audio ----
  function beginSound(e) {
    if (e.target.closest("#refresh, #beat, #top-controls, #adjust-panel, #export-panel, #rec-status")) return;
    if (e.type === "keydown" && ![" ", "Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    activateAudio();
  }
  sceneEl.addEventListener("pointerdown", beginSound, { capture: true });
  sceneEl.addEventListener("click", beginSound, { capture: true });
  sceneEl.addEventListener("keydown", beginSound, { capture: true });
  beatButton.addEventListener("click", toggleBeat);
  beatPlayback.addEventListener("change", ({ detail: state }) => {
    beatButton.setAttribute("aria-pressed", String(state === "playing"));
    beatButton.setAttribute("aria-busy", String(state === "loading"));
    beatButton.title = { off: "开启背景音乐", loading: "正在加载音乐", playing: "关闭背景音乐", error: "播放失败" }[state];
  });

  const bgRenderer = createBgRenderer(bgCanvas);
  const pinVisual = initPinArt(document.querySelector("#pin-art"));
  const tamagotchi = createTamagotchi(tamaCanvas, playPetBeep);
  const checkFrame = monitorFrameRate(() => {
    if (document.activeElement !== document.querySelector("#comment-input")) stage.clearScene();
  });

  const stage = startScene({
    scene: sceneEl,
    pin: document.querySelector("#pin"),
    itemsLayer: document.querySelector("#items"),
    panWhiteLayer: document.querySelector("#pan-white-text"),
    cyberWhiteLayer: document.querySelector("#cyber-white-text"),
    panImage: document.querySelector("#pan-image"),
    panTrigger: document.querySelector("#pan-trigger"),
    panBowlTrigger: document.querySelector("#pan-bowl-trigger"),
    cyberWrap: document.querySelector("#cyber-console-wrap"),
    cyberTrigger: document.querySelector("#cyber-trigger"),
    flipPhoneStage: document.querySelector("#flip-phone-stage"),
    tamaCanvas,
    tamagotchi,
    pinVisual,
    bgRenderer,
    nextPhrase,
    toOutlookSymbols,
    playNote,
    playPanSound,
    playCyberShakeSound,
    playFlipClickSound,
    setRollingSpeed,
    shouldIgnoreTap: () => (performance.now() - justClosedPanelAt) < 220,
    onFrame(timestamp) { checkFrame(timestamp); },
  });
  stageRef = stage;

  window.addEventListener("pointermove", e => {
    const rect = sceneEl.getBoundingClientRect();
    if (rect.width && rect.height) bgRenderer.onPointerMove((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  }, { passive: true });

  // ---- Color Picker & Ink Contrast ----
  let solidHex = "#FFFFFF", solidIsDark = false, activeBgStyle = "solid", activeTheme = "pin";
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');

  function syncInkAndThemeColor() {
    if (activeBgStyle === "cyber") {
      document.body.dataset.ink = "dark"; // crisp black ink on #FFF600 electric yellow
      if (themeColorMeta) themeColorMeta.content = "#FFF600";
    } else if (activeBgStyle === "solid" || activeBgStyle === "grid") {
      document.body.dataset.ink = solidIsDark ? "light" : "dark";
      if (themeColorMeta) themeColorMeta.content = solidHex;
    } else {
      document.body.dataset.ink = "dark";
      if (themeColorMeta) themeColorMeta.content = activeBgStyle === "letter" ? "#f4ecdc" : activeBgStyle === "y2k" ? "#E5A8B8" : "#eef4ff";
    }
  }

  initColorPicker((hex, isDark) => {
    solidHex = hex; solidIsDark = isDark;
    document.documentElement.style.setProperty("--stage-bg", hex);
    bgRenderer.setSolidColor(hex, isDark);
    syncInkAndThemeColor();
  });

  // ---- 6 Background Styles ----
  const bgNotes = {
    solid: "纯色画布 · 可自由调色",
    cyber: "明黄 #FFF600 · 点击游戏机摇晃甩字",
    mesh: "随鼠标移动实时变幻色相",
    grid: "低透明细密建筑网格 · 可调底色",
    letter: "真实棉质信纸 · 左上角复古邮戳",
    y2k: "皮粉大小白波点 · 银色翻盖拓麻歌子手机",
  };
  const themeHints = {
    pin: "轻点空白落下热梗。拖动或滚轮转动擀面杖，轻点杖身散开文字。",
    wok: "轻点空白落下热梗。点击铁锅或锅柄颠锅，文字在锅中飞起散开。",
    pen: "轻点空白落下热梗。拖动或滚轮转动钢笔，轻点笔身挥扫散开文字。",
    "y2k-phone": "点击翻盖手机可开合，点屏幕里的像素小宠物或按键可触发随机互动！",
    none: "轻点空白落下随机中英文热梗，自由堆叠排版并导出作品。",
  };

  const bgStyleBtns = [...adjustPanel.querySelectorAll("[data-bg-choice]")];
  const themeBtns = [...adjustPanel.querySelectorAll("[data-theme-choice]")];

  function selectTheme(choice) {
    activeTheme = choice;
    stage.setTheme(choice);
    themeBtns.forEach(b => b.setAttribute("aria-checked", String(b.dataset.themeChoice === choice)));
    if (activeBgStyle !== "cyber") hint.textContent = themeHints[choice] || themeHints.pin;
  }

  function selectBgStyle(style) {
    activeBgStyle = style;
    bgStyleBtns.forEach(b => b.setAttribute("aria-checked", String(b.dataset.bgChoice === style)));
    bgStyleNote.textContent = bgNotes[style] || "";
    colorPickerSections.hidden = !(style === "solid" || style === "grid");
    stage.setBgStyle(style);

    if (style === "y2k") {
      selectTheme("y2k-phone");
    } else if (style === "cyber") {
      hint.textContent = "赛博朋克模式 · 轻点让热梗掉进游戏机，点击游戏机摇晃甩出文字！";
    } else if (style === "mesh") {
      hint.textContent = "弥散渐变模式 · 移动鼠标观察背景色彩随光标流动变化。";
    } else if (style === "letter") {
      hint.textContent = "一封来信 · 搭配「文悦古体仿宋」字体更有书信韵味。";
    } else {
      hint.textContent = themeHints[activeTheme] || themeHints.pin;
    }
    syncInkAndThemeColor();
  }

  bgStyleBtns.forEach(btn => btn.addEventListener("click", () => selectBgStyle(btn.dataset.bgChoice)));
  themeBtns.forEach(btn => btn.addEventListener("click", () => {
    if (activeBgStyle === "cyber") selectBgStyle("solid");
    selectTheme(btn.dataset.themeChoice);
  }));

  // ---- 5 Verified Fonts & Font Size Slider ----
  const fontSizeSlider = document.getElementById("font-size-slider");
  const fontSizeVal = document.getElementById("font-size-val");
  const resetFontSizeBtn = document.getElementById("reset-font-size");

  function setFontScalePercent(pct) {
    const clamped = Math.max(60, Math.min(180, Math.round(Number(pct) || 100)));
    const scale = clamped / 100;
    const fillPct = ((clamped - 60) / (180 - 60)) * 100;
    document.documentElement.style.setProperty("--font-scale", String(scale));
    fontSizeSlider.value = String(clamped);
    fontSizeSlider.style.setProperty("--slider-pct", `${fillPct}%`);
    fontSizeVal.textContent = `${clamped}%`;
    requestAnimationFrame(() => stage.remeasureAll());
  }
  fontSizeSlider.addEventListener("input", () => setFontScalePercent(fontSizeSlider.value));
  resetFontSizeBtn.addEventListener("click", () => setFontScalePercent(100));
  setFontScalePercent(100);

  const fontBtns = [...adjustPanel.querySelectorAll("[data-font-choice]")];
  fontBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const choice = btn.dataset.fontChoice;
      fontBtns.forEach(b => b.setAttribute("aria-checked", String(b === btn)));
      stage.setFontMode(choice);
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => requestAnimationFrame(() => stage.remeasureAll()));
      }
    });
  });

  // ---- Canvas Presets & Custom Size ----
  const presetBtns = [...adjustPanel.querySelectorAll("[data-canvas-preset]")];
  const canvasWInput = document.getElementById("canvas-w-input");
  const canvasHInput = document.getElementById("canvas-h-input");
  const swapCanvasBtn = document.getElementById("swap-canvas");
  const applyCanvasBtn = document.getElementById("apply-canvas-size");
  const canvasCurrentSpec = document.getElementById("canvas-current-spec");

  function setCanvasPreset(key) {
    presetBtns.forEach(b => b.setAttribute("aria-checked", String(b.dataset.canvasPreset === key)));
    if (key === "auto") {
      canvasSpec = { mode: "auto", width: 0, height: 0, label: "全屏适配" };
      canvasCurrentSpec.textContent = "全屏适配";
    } else {
      const [w, h] = key.split("x").map(Number);
      canvasSpec = { mode: "fixed", width: w, height: h, label: `${w} × ${h}` };
      canvasWInput.value = String(w); canvasHInput.value = String(h);
      canvasCurrentSpec.textContent = `${w} × ${h}`;
    }
    applyCanvasFrameLayout();
  }
  presetBtns.forEach(btn => btn.addEventListener("click", () => setCanvasPreset(btn.dataset.canvasPreset)));
  swapCanvasBtn.addEventListener("click", () => {
    const tmp = canvasWInput.value; canvasWInput.value = canvasHInput.value; canvasHInput.value = tmp;
  });
  applyCanvasBtn.addEventListener("click", () => {
    const w = Math.max(320, Math.min(3840, Math.round(Number(canvasWInput.value) || 1080)));
    const h = Math.max(320, Math.min(3840, Math.round(Number(canvasHInput.value) || 1440)));
    canvasWInput.value = String(w); canvasHInput.value = String(h);
    const matchKey = `${w}x${h}`;
    presetBtns.forEach(b => b.setAttribute("aria-checked", String(b.dataset.canvasPreset === matchKey)));
    canvasSpec = { mode: "fixed", width: w, height: h, label: `${w} × ${h}` };
    canvasCurrentSpec.textContent = `${w} × ${h}`;
    applyCanvasFrameLayout();
    showToast(`画布已设为 ${w} × ${h}`);
  });

  // ---- Clear Stage ----
  refreshButton.addEventListener("click", () => { stage.clearScene(); showToast("已清空画面"); });

  // ---- PNG / JPG / GIF / VIDEO Export ----
  const exportPngBtn = document.getElementById("export-png");
  const exportJpgBtn = document.getElementById("export-jpg");
  const exportGifBtn = document.getElementById("export-gif");
  const exportVideoBtn = document.getElementById("export-video");

  function getExportDimensions(stageW, stageH) {
    if (canvasSpec.mode === "fixed") return { width: canvasSpec.width, height: canvasSpec.height };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return { width: Math.round(stageW * dpr), height: Math.round(stageH * dpr) };
  }

  exportPngBtn.addEventListener("click", async () => {
    closePanels();
    try {
      const res = await exportImage("png", stage.getSnapshotState, bgRenderer, getExportDimensions);
      showToast(`PNG 已导出 (${res.width}×${res.height})`);
    } catch (e) { showToast("PNG 导出失败"); }
  });

  exportJpgBtn.addEventListener("click", async () => {
    closePanels();
    try {
      const res = await exportImage("jpg", stage.getSnapshotState, bgRenderer, getExportDimensions);
      showToast(`JPG 已导出 (${res.width}×${res.height})`);
    } catch (e) { showToast("JPG 导出失败"); }
  });

  let activeRecStop = null;
  function setRecBusy(busy) {
    exportGifBtn.disabled = busy;
    exportVideoBtn.disabled = busy;
  }

  const gifRecorder = createGifRecorder(stage.getSnapshotState, bgRenderer, {
    onTick(remain) { recStatusText.textContent = `录制 GIF ${remain.toFixed(1)}s · 点击结束`; },
    onEncoding() { recStatusText.textContent = "正在生成 GIF…"; recStatusBtn.disabled = true; },
    onDone() {
      recStatusBtn.hidden = true; recStatusBtn.disabled = false; activeRecStop = null; setRecBusy(false);
      showToast("GIF 动图已导出");
    },
    onError() {
      recStatusBtn.hidden = true; recStatusBtn.disabled = false; activeRecStop = null; setRecBusy(false);
      showToast("GIF 生成失败");
    },
  });

  const videoRecorder = createVideoRecorder(stage.getSnapshotState, bgRenderer, getExportDimensions, {
    onTick(sec) {
      const s = Math.floor(sec);
      const mm = String(Math.floor(s / 60)).padStart(2, "0");
      const ss = String(s % 60).padStart(2, "0");
      recStatusText.textContent = `录制视频 ${mm}:${ss} · 点击停止并导出`;
    },
    onDone(ext, w, h) {
      recStatusBtn.hidden = true; recStatusBtn.disabled = false; activeRecStop = null; setRecBusy(false);
      showToast(`${ext} 视频已导出 (${w}×${h})`);
    },
    onError(err) {
      recStatusBtn.hidden = true; recStatusBtn.disabled = false; activeRecStop = null; setRecBusy(false);
      showToast((err && err.message) || "视频录制失败");
    },
  });

  exportGifBtn.addEventListener("click", () => {
    closePanels();
    if (gifRecorder.isRecording() || videoRecorder.isRecording()) return;
    setRecBusy(true);
    recStatusBtn.disabled = false; recStatusBtn.hidden = false;
    recStatusText.textContent = "录制 GIF 3.5s · 点击结束";
    activeRecStop = () => gifRecorder.stop();
    gifRecorder.start();
  });

  exportVideoBtn.addEventListener("click", () => {
    closePanels();
    if (gifRecorder.isRecording() || videoRecorder.isRecording()) return;
    setRecBusy(true);
    recStatusBtn.disabled = false; recStatusBtn.hidden = false;
    recStatusText.textContent = "录制视频 00:00 · 点击停止并导出";
    activeRecStop = () => videoRecorder.stop();
    videoRecorder.start();
  });

  recStatusBtn.addEventListener("click", e => {
    e.stopPropagation();
    if (activeRecStop) activeRecStop();
  });

  // ---- Custom Input Form ----
  const commentForm = document.getElementById("comment-form");
  const commentInput = document.getElementById("comment-input");
  const clearInputBtn = document.getElementById("clear-input");
  const commentStatus = document.getElementById("comment-status");
  let composing = false, confirmingCandidate = false;

  commentInput.addEventListener("compositionstart", () => { composing = true; });
  commentInput.addEventListener("compositionend", () => { composing = false; });
  commentInput.addEventListener("keydown", e => {
    if (e.key === "Enter" && (e.isComposing || e.keyCode === 229 || composing)) {
      confirmingCandidate = true;
      setTimeout(() => { confirmingCandidate = false; }, 0);
    }
  });
  commentInput.addEventListener("input", () => {
    commentStatus.textContent = "";
    clearInputBtn.hidden = !commentInput.value.length;
  });
  clearInputBtn.addEventListener("click", () => {
    commentInput.value = ""; clearInputBtn.hidden = true; commentInput.focus();
  });
  commentForm.addEventListener("submit", e => {
    e.preventDefault();
    if (composing || confirmingCandidate) return;
    const text = filterComment(commentInput.value);
    if (!text) { commentInput.focus(); return; }
    stage.dropComment(text);
    commentInput.value = ""; clearInputBtn.hidden = true; commentInput.blur();
    commentStatus.textContent = "内容已落下";
  });

  hint.textContent = themeHints.pin;
  hint.hidden = false;
  sceneEl.addEventListener("pointerdown", () => { hint.hidden = true; }, { once: true });

  document.querySelectorAll("button:disabled, #comment-input:disabled").forEach(c => { c.disabled = false; });
  return {};
})();
})();
