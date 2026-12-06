'use strict';
const zlib = require('zlib');
const MARK = require('./mark');

const E = '\x1b[';
const BG = [9, 9, 14];
const END = `${E}0m${E}48;2;${BG[0]};${BG[1]};${BG[2]}m`;
const FRAME = { x: 296, y: 428, w: 666, h: 376 };
const DOME = { x: 626.5, y: 554, rx: 137, ry: 115, bottom: 604 };
const PAW = { xs: [467, 785.5], y: 606, rx: 49, top: 39, bottom: 12, ring: 18 };
const EYE_X = [572, 681];
const EYE_Y = { happy: 548, open: 528, squint: 538 };
const LEDGE = 607;
const WHITE = [255, 255, 255], HIGH = [250, 249, 255], LOW = [100, 96, 142], INK = [20, 18, 32];
const TOP = [250, 248, 255], BOTTOM = [184, 180, 214], ALERT = [255, 150, 172];
const GLOW = { brand: [138, 118, 255], scan: [138, 118, 255], clean: [24, 226, 156], alert: [255, 46, 92] };
const INTRO = 2.65;

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const LIGHT = unit([-0.38, -0.72, 0.58]);
const HALF = unit([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);
const outBack = (p) => { const q = clamp(p) - 1; return 1 + 2.9 * q * q * q + 1.9 * q * q; };
const cov = (d) => clamp(0.5 - d);
const dome = (u, v) => unit([u, v, Math.sqrt(Math.max(0, 1 - u * u - v * v))]);

const glyphs = (() => {
  const raw = zlib.inflateSync(Buffer.from(MARK.data, 'base64'));
  const rb = Math.ceil(MARK.w / 8), bits = new Uint8Array(MARK.w * MARK.h), letter = new Int8Array(MARK.w).fill(-1);
  let n = -1, was = false;
  for (let x = 0; x < MARK.w; x++) {
    let any = false;
    for (let y = 0; y < MARK.h; y++) {
      const v = (raw[y * rb + (x >> 3)] >> (7 - (x & 7))) & 1;
      bits[y * MARK.w + x] = v;
      if (v) any = true;
    }
    if (any && !was) n++;
    if (any) letter[x] = n;
    was = any;
  }
  return { bits, letter, count: n + 1 };
})();

function ink(X, Y, dy) {
  const mx = Math.floor((X - MARK.x) / MARK.s);
  if (mx < 0 || mx >= MARK.w) return -1;
  const l = glyphs.letter[mx];
  if (l < 0) return -1;
  const my = Math.floor((Y - (dy[l] || 0) - MARK.y) / MARK.s);
  return my >= 0 && my < MARK.h && glyphs.bits[my * MARK.w + mx] ? l : -1;
}

function ellipse(x, y, rx, ry) {
  const k0 = Math.hypot(x / rx, y / ry), k1 = Math.hypot(x / (rx * rx), y / (ry * ry));
  return k1 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry);
}

function segment(x, y, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, h = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(x - ax - dx * h, y - ay - dy * h);
}

function shade(n, glow, rim) {
  let c = mix(LOW, HIGH, clamp(0.28 + 0.8 * Math.max(0, dot(n, LIGHT))));
  c = mix(c, WHITE, Math.pow(Math.max(0, dot(n, HALF)), 26) * 0.6);
  const r = Math.pow(1 - clamp(n[2]), 2.5) * rim;
  return [c[0] + glow[0] * r, c[1] + glow[1] * r, c[2] + glow[2] * r];
}

function blur(src, W, H, R) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H), n = 2 * R + 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let k = Math.max(0, x - R); k <= Math.min(W - 1, x + R); k++) sum += src[y * W + k];
    tmp[y * W + x] = sum / n;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let k = Math.max(0, y - R); k <= Math.min(H - 1, y + R); k++) sum += tmp[k * W + x];
    out[y * W + x] = sum / n;
  }
  return out;
}

function pack(pix, W, PH) {
  const out = [];
  for (let r = 0; r < PH; r += 2) {
    let s = '', lf = -1, lb = -1;
    for (let x = 0; x < W; x++) {
      const i = (r * W + x) * 3, j = i + W * 3;
      const t = (pix[i] << 16) | (pix[i + 1] << 8) | pix[i + 2];
      const b = (pix[j] << 16) | (pix[j + 1] << 8) | pix[j + 2];
      if (b !== lb) { s += `${E}48;2;${pix[j]};${pix[j + 1]};${pix[j + 2]}m`; lb = b; }
      if (t === b) { s += ' '; continue; }
      if (t !== lf) { s += `${E}38;2;${pix[i]};${pix[i + 1]};${pix[i + 2]}m`; lf = t; }
      s += '▀';
    }
    out.push(s + END);
  }
  return out;
}

function draw(width, st) {
  const W = Math.max(8, Math.round(width)), s = W / FRAME.w;
  const PH = Math.max(2, Math.ceil((FRAME.h * s) / 2) * 2), N = W * PH;
  const C = new Float32Array(N * 3), A = new Float32Array(N);
  const glow = GLOW[st.mood] || GLOW.brand, tint = st.tint || 0;
  const px = (X) => (X - FRAME.x) * s, py = (Y) => (Y - FRAME.y) * s;
  const over = (i, c, a) => {
    const k = 1 - a;
    C[i * 3] = c[0] * a + C[i * 3] * k;
    C[i * 3 + 1] = c[1] * a + C[i * 3 + 1] * k;
    C[i * 3 + 2] = c[2] * a + C[i * 3 + 2] * k;
    A[i] = a + A[i] * k;
  };

  const SS = 3, depth = s > 0.07 ? 2 : 1, shadow = mix(BG, glow, 0.42), la = st.letterAlpha || [], ldy = st.letterDy || [];
  const ys = Math.max(0, Math.floor(py(MARK.y - 90))), ye = Math.min(PH, Math.ceil(py(MARK.y + MARK.h * MARK.s + 4)) + depth);
  for (let y = ys; y < ye; y++) for (let x = 0; x < W; x++) {
    for (let k = depth; k >= 0; k--) {
      const off = k / s;
      let a = 0;
      for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) {
        const l = ink(FRAME.x + (x + (i + 0.5) / SS) / s - off, FRAME.y + (y + (j + 0.5) / SS) / s - off, ldy);
        if (l >= 0) a += la[l] ?? 1;
      }
      if (!a) continue;
      a /= SS * SS;
      if (k) { over(y * W + x, mix(shadow, BG, (k - 1) * 0.4), a); continue; }
      const X = FRAME.x + (x + 0.5) / s, Y = FRAME.y + (y + 0.5) / s;
      const band = Math.exp(-(((X + 0.55 * (Y - 632) - (st.shine ?? -1e4)) / 42) ** 2));
      let c = mix(mix(TOP, BOTTOM, clamp((Y - 632) / 162)), WHITE, band * 0.9);
      if (tint) c = mix(c, ALERT, tint * 0.18);
      over(y * W + x, c, a);
    }
  }

  const sq = st.squash || 1, oy = st.rise || 0, sh = st.shake || 0, ps = Math.max(0, st.paws ?? 1);
  const bot = py(DOME.bottom + oy), dcx = px(DOME.x + sh), ledge = py(LEDGE);
  const rx = DOME.rx * s * (1 + (1 - sq) * 0.6), ry = DOME.ry * s * sq, dcy = bot - (DOME.bottom - DOME.y) * s * sq;
  const paws = ps < 0.02 ? [] : PAW.xs.map((X) => {
    const base = py(PAW.y + PAW.bottom);
    return { x: px(X + sh * 0.4), base, cy: base - PAW.bottom * s * ps, rx: PAW.rx * s * ps, top: PAW.top * s * ps, bot: PAW.bottom * s * ps, ring: PAW.ring * s * ps };
  });
  const paw = (p, X, Y) => ellipse(X - p.x, Y - p.cy, p.rx, Y <= p.cy ? p.top : p.bot);
  const tiny = s < 0.07, snap = (v) => (tiny ? Math.floor(v) + 0.5 : v);
  const mode = st.eyes || 'happy', ey = snap(bot - (DOME.bottom - (EYE_Y[mode] || 548)) * s * sq);
  const exs = EYE_X.map((X) => snap(px(X + sh + (mode === 'open' ? st.look || 0 : 0))));
  const er = Math.max(24 * s, 1), et = Math.max(7 * s, 0.5);
  const ox = Math.max(11 * s, 0.75), oh = Math.max(Math.max(17 * s, 1.25) * (st.blink ?? 1), 0.35);
  const sr = Math.max(20 * s, 1.4), sk = Math.max(6 * s, 0.6);
  const eye = (X, Y) => {
    let d = 1e9;
    for (let k = 0; k < exs.length; k++) {
      const ex = exs[k], qx = X - ex, qy = Y - ey;
      let e;
      if (mode === 'open') e = ellipse(qx, qy, ox, oh);
      else if (mode === 'squint') {
        const w = (k ? -0.6 : 0.6) * sr;
        e = Math.min(segment(X, Y, ex - w, ey - 0.75 * sr, ex + w, ey), segment(X, Y, ex + w, ey, ex - w, ey + 0.75 * sr)) - sk;
      } else e = (qy <= 0 ? Math.abs(Math.hypot(qx, qy) - er) : Math.min(Math.hypot(qx - er, qy), Math.hypot(qx + er, qy))) - et;
      if (e < d) d = e;
    }
    return d;
  };

  const x0 = Math.max(0, Math.floor(dcx - rx - 1)), x1 = Math.min(W, Math.ceil(dcx + rx + 1));
  const y0 = Math.max(0, Math.floor(dcy - ry - 1)), y1 = Math.min(PH, Math.ceil(Math.min(bot, ledge) + 1));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const X = x + 0.5, Y = y + 0.5, dx = X - dcx, up = Y <= dcy;
    let a = cov(up ? ellipse(dx, Y - dcy, rx, ry) : Math.max(Math.abs(dx) - rx, Y - bot)) * clamp(ledge - Y + 0.5);
    for (const p of paws) a *= 1 - cov(paw(p, X, Y) - p.ring);
    if (a <= 0.004) continue;
    const u = clamp(dx / rx, -1, 1);
    const n = up ? dome(u, clamp((Y - dcy) / ry, -1, 1)) : unit([u, 0.45 * clamp((Y - dcy) / Math.max(1, bot - dcy)), Math.sqrt(Math.max(0, 1 - u * u))]);
    let c = shade(n, glow, 0.55);
    if (tint) c = mix(c, ALERT, tint * 0.28);
    const e = cov(eye(X, Y));
    if (e > 0) c = mix(c, INK, e);
    over(y * W + x, c, a);
  }

  for (const p of paws) {
    const xa = Math.max(0, Math.floor(p.x - p.rx - 1)), xb = Math.min(W, Math.ceil(p.x + p.rx + 1));
    for (let y = Math.max(0, Math.floor(p.cy - p.top - 1)); y < Math.min(PH, Math.ceil(p.base + 1)); y++) for (let x = xa; x < xb; x++) {
      const X = x + 0.5, Y = y + 0.5, a = cov(paw(p, X, Y));
      if (a <= 0.004) continue;
      const u = clamp((X - p.x) / p.rx, -1, 1), v = clamp((Y - p.cy) / (Y <= p.cy ? p.top : p.bot * 3), -1, 1);
      let c = shade(dome(u, v), glow, 0.5);
      if (tint) c = mix(c, ALERT, tint * 0.28);
      over(y * W + x, c, a);
    }
  }

  const R = Math.max(1, Math.round(W / 26)), G = blur(blur(A, W, PH, R), W, PH, R);
  const gk = (st.glow ?? 1) * 0.55, fade = st.fade ?? 1, pix = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) {
    const g = Math.min(1, G[i] * 1.7) * gk, k = 1 - A[i];
    for (let c = 0; c < 3; c++) {
      const v = C[i * 3 + c] + (BG[c] + glow[c] * g * 0.55) * k;
      pix[i * 3 + c] = clamp(BG[c] + (v - BG[c]) * fade, 0, 255) | 0;
    }
  }
  return pack(pix, W, PH);
}

function intro(t) {
  const letters = [0, 1, 2, 3].map((i) => clamp((t - 0.1 - i * 0.11) / 0.45));
  const settle = t - 1.5, bounce = settle > 0 ? Math.sin(settle * 15) * Math.exp(-settle * 5) : 0;
  return {
    mood: 'brand',
    letterDy: letters.map((p) => -(1 - outBack(p)) * 60),
    letterAlpha: letters.map((p) => clamp(p * 2.2)),
    paws: outBack(clamp((t - 0.55) / 0.35)),
    rise: (1 - outBack(clamp((t - 0.75) / 0.6))) * 180,
    squash: 1 - bounce * 0.09,
    eyes: t < 1.45 ? 'open' : 'happy',
    blink: t > 1.36 && t < 1.45 ? 0.25 : 1,
    shine: 200 + (t - 1.3) * 950,
    glow: clamp((t - 0.3) / 1.1),
    fade: clamp(1 - (t - (INTRO - 0.35)) / 0.35),
  };
}

function mascot(t, mood, since) {
  const a = Math.max(0, t - since);
  return {
    mood,
    paws: 1,
    rise: mood === 'clean' ? -Math.abs(Math.sin(a * 7)) * 26 * Math.exp(-a * 2.2) : 0,
    squash: 1 + Math.sin(t * 2.4) * 0.025,
    eyes: mood === 'alert' ? 'squint' : mood === 'clean' ? 'happy' : 'open',
    blink: t % 3.4 < 0.14 ? 0.15 : 1,
    look: mood === 'scan' ? Math.sin(t * 1.8) * 14 : 0,
    shine: 200 + ((t % 4.5) / 1.1) * 950,
    glow: 0.75 + 0.25 * Math.sin(t * 2.2),
    shake: mood === 'alert' ? Math.sin(a * 46) * 10 * Math.exp(-a * 3.5) : 0,
    tint: mood === 'alert' ? clamp(a / 0.5) : 0,
  };
}

function print(cols) {
  const lines = draw(Math.max(24, Math.min(56, (cols || 80) - 4)), { ...intro(INTRO - 0.5), shine: -1e4 });
  process.stdout.write(lines.map((l) => '  ' + l + E + '0m').join('\n') + '\n\n');
}

module.exports = { BG, END, INTRO, draw, pack, intro, mascot, print };
