'use strict';
const logo = require('./logo');

const E = '\x1b[';
const RESET = logo.END;
const BOLD = E + '1m';
const BASE = logo.BG;
const fg = (c) => `${E}38;2;${c[0] | 0};${c[1] | 0};${c[2] | 0}m`;
const bg = (c) => `${E}48;2;${c[0] | 0};${c[1] | 0};${c[2] | 0}m`;
const width = (s) => s.replace(/\x1b\[[0-9;]*m/g, '').length;
const mix = (a, b, t) => [(a[0] + (b[0] - a[0]) * t) | 0, (a[1] + (b[1] - a[1]) * t) | 0, (a[2] + (b[2] - a[2]) * t) | 0];
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

const GREY = [124, 128, 146], DARK = [44, 45, 60], WHITE = [238, 240, 248], INK = [12, 12, 18];
const PALETTES = {
  scan: [[150, 128, 255], [92, 112, 255], [196, 120, 255], [255, 112, 196]],
  clean: [[0, 230, 118], [29, 233, 182], [178, 255, 89], [0, 191, 165]],
  alert: [[255, 23, 68], [255, 109, 0], [255, 196, 0], [245, 0, 87]],
};
const GREEN = PALETTES.clean[0], RED = PALETTES.alert[0], AMBER = PALETTES.alert[2], VIOLET = PALETTES.scan[0];

const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');
const two = (n) => String(n).padStart(2, '0');
const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return two(Math.floor(s / 60)) + ':' + two(s % 60); };
const bytes = (b) => (b >= 2 ** 30 ? (b / 2 ** 30).toFixed(1) + ' GB' : (b / 2 ** 20).toFixed(b >= 10 * 2 ** 20 ? 0 : 1) + ' MB');
const fit = (s, w) => (s.length <= w ? s : s.slice(0, Math.max(1, (w >> 1) - 1)) + '…' + s.slice(s.length - (w - (w >> 1))));
const wrap = (text, w) => text.split(' ').reduce((rows, word) => {
  const joined = (rows[rows.length - 1] + ' ' + word).trim();
  if (joined.length > w) rows.push(word); else rows[rows.length - 1] = joined;
  return rows;
}, ['']);

function gradient(a, b, blend, shift) {
  const lut = new Array(256);
  for (let i = 0; i < 256; i++) {
    const t = ((((i / 256 + shift) % 1) + 1) % 1) * a.length;
    const k = Math.floor(t) % a.length, k2 = (k + 1) % a.length, f = t - Math.floor(t);
    lut[i] = mix(mix(a[k], a[k2], f), mix(b[k], b[k2], f), blend);
  }
  return lut;
}

function paint(text, lut, shift) {
  let s = BOLD;
  for (let i = 0; i < text.length; i++) s += text[i] === ' ' ? ' ' : fg(lut[(i * 9 + (shift | 0)) & 255]) + text[i];
  return s + RESET;
}

function bar(w, ratio, lut, t) {
  const idle = ratio < 0, fill = Math.round(w * Math.min(1, Math.max(0, ratio)));
  const head = idle ? (Math.sin(t * 2.4) * 0.5 + 0.5) * (w - 1) : ((t * 0.8) % 1.4) * w;
  let s = '';
  for (let i = 0; i < w; i++) {
    const near = Math.abs(i - head), on = idle ? near < w * 0.12 : i < fill;
    s += fg(on ? mix(lut[((i * 255) / w) | 0], WHITE, idle ? 0 : Math.max(0, 1 - near / 4) * 0.75) : DARK) + '▄';
  }
  return s + RESET;
}

function button(label, colour, focused) {
  const w = label.length + 6;
  if (focused) return [fg(colour) + '▄'.repeat(w) + RESET, bg(colour) + fg(INK) + BOLD + '   ' + label + '   ' + RESET, fg(colour) + '▀'.repeat(w) + RESET];
  const c = fg(mix(colour, DARK, 0.5));
  return [c + '┌' + '─'.repeat(w - 2) + '┐' + RESET, c + '│  ' + label + '  │' + RESET, c + '└' + '─'.repeat(w - 2) + '┘' + RESET];
}

function bodyLines(s, cols, rows, lut, t) {
  const dim = fg(GREY), now = Date.now();
  if (s.phase === 'scan') {
    const indexing = s.total < 0, ratio = indexing ? -1 : s.total ? s.done / s.total : 1;
    const spent = Math.max(1, now - s.scanAt);
    const parts = indexing ? [clock(now - s.t0)] : [num(s.done) + ' / ' + num(s.total) + ' files', bytes(s.bytes),
      (s.bytes / 2 ** 20 / (spent / 1000)).toFixed(0) + ' MB/s', clock(now - s.t0), 'ETA ' + clock(s.done ? (spent / s.done) * (s.total - s.done) : 0)];
    while (parts.length > 1 && parts.join('   ').length + 14 > cols - 2) parts.pop();
    return [
      dim + (indexing ? 'Indexing files  ' + fg(WHITE) + num(s.found) : 'Scanning  ' + fg(WHITE) + BOLD + Math.floor(ratio * 100) + '%') + RESET,
      bar(Math.max(20, Math.min(64, cols - 12)), ratio, lut, t),
      dim + parts.join('   ') + '   ' + (s.hitCount ? fg(RED) + BOLD + 'threats ' + s.hitCount : fg(GREEN) + 'threats 0') + RESET,
      dim + fit(s.file, Math.min(cols - 6, 96)) + RESET,
    ];
  }
  const m = s.summary, hits = m.hits, lines = [];
  if (s.phase === 'clean') {
    lines.push(fg(GREEN) + BOLD + 'No threats found' + RESET, dim + num(m.done) + ' files checked in ' + clock(s.elapsed) + '  ·  ' + bytes(m.bytes) + RESET);
    if (!m.ready) for (const row of wrap('The malware database is not installed, so only the test signature was checked. Run: bane update', cols - 8)) lines.push(fg(AMBER) + row + RESET);
  } else if (s.phase === 'found') {
    const shown = hits.slice(0, Math.max(1, Math.floor((rows - 26) / 2)));
    lines.push(fg(RED) + BOLD + (hits.length === 1 ? '1 threat found' : hits.length + ' threats found') + RESET);
    for (const h of shown) lines.push(fg(WHITE) + fit(h.path, cols - 8) + RESET, dim + fit(h.name + '  ·  sha256 ' + h.sha256.slice(0, 16) + '…', cols - 8) + RESET);
    if (hits.length > shown.length) lines.push(dim + 'and ' + (hits.length - shown.length) + ' more' + RESET);
    const a = button('Clear', RED, s.focus === 0), b = button("Don't", VIOLET, s.focus === 1);
    lines.push('', a[0] + '    ' + b[0], a[1] + '    ' + b[1], a[2] + '    ' + b[2]);
    lines.push(dim + 'Clear moves the files to quarantine  ·  ←/→ choose  ·  Enter confirm' + RESET);
    return lines;
  } else if (s.action === 'clear') {
    const bad = s.cleared.filter((r) => !r.ok);
    lines.push(fg(bad.length ? RED : GREEN) + BOLD + 'Moved to quarantine: ' + (hits.length - bad.length) + ' of ' + hits.length + RESET);
    for (const r of bad.slice(0, 3)) lines.push(fg(RED) + fit('not removed (' + r.error + '): ' + r.path, cols - 8) + RESET);
    if (bad.length < hits.length) lines.push(dim + 'Undo with: bane restore' + RESET);
  } else {
    lines.push(fg(WHITE) + BOLD + 'Nothing was changed' + RESET, dim + (hits.length === 1 ? '1 threat' : hits.length + ' threats') + ' left in place' + RESET);
  }
  lines.push('', dim + 'Press any key to exit' + RESET);
  return lines;
}

function run({ worker, autoClear, onClear }) {
  const out = process.stdout, input = process.stdin, keys = Boolean(input.isTTY);
  const t0 = Date.now();
  const s = {
    phase: 'scan', t0, scanAt: t0, sceneAt: t0, from: 'scan', mood: 'scan', moodAt: 0,
    intro: !process.env.BANE_NO_INTRO && (out.columns || 100) >= 34 && (out.rows || 30) >= 16,
    sigs: -1, ready: false, found: 0, total: -1, done: 0, bytes: 0, file: '', hitCount: 0,
    summary: null, elapsed: 0, focus: 1, action: 'none', cleared: null,
  };

  const splash = (cols, rows, t) => {
    const W = Math.max(24, Math.floor(Math.min(cols - 6, (rows - 5) / 0.28, 76)));
    const st = logo.intro(t), k = clamp((t - 1.5) / 0.5) * st.fade;
    return logo.draw(W, st).concat('', fg(mix(BASE, GREY, k)) + 'm a l w a r e   s c a n n e r' + RESET);
  };

  const scene = (cols, rows, t, now) => {
    const lut = gradient(PALETTES[s.from], PALETTES[s.mood], Math.min(1, (now - s.moodAt) / 700), t * 0.1);
    const sub = s.sigs < 0 ? 'loading signatures' : s.ready ? 'exact-match malware scanner  ·  ' + num(s.sigs) + ' signatures' : 'no malware database yet  ·  run: bane update';
    const body = bodyLines(s, cols, rows, lut, t);
    const W = Math.floor(Math.min(cols - 6, 66, (rows - Math.max(8, body.length) - 6) / 0.3));
    let brand = [paint('b a n e', lut, t * 60)];
    if (W >= 28) {
      const st = logo.mascot(t, s.mood, (s.moodAt - s.t0) / 1000);
      st.fade = clamp((now - s.sceneAt) / 450);
      brand = logo.draw(W, st);
    }
    return [''].concat(brand, '', fg(GREY) + sub + RESET, '', body);
  };

  return new Promise((resolve, reject) => {
    let timer = null, closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      if (keys) { input.setRawMode(false); input.off('data', onKey); input.pause(); }
      out.write(E + '0m' + E + '?25h' + E + '?1049l');
    };
    const finish = (action) => { close(); resolve({ summary: s.summary, action, cleared: s.cleared }); };
    const wait = () => (s.intro ? Math.max(0, logo.INTRO * 1000 - (Date.now() - s.t0)) : 0);
    const later = (fn) => { if (!keys) setTimeout(fn, 1500 + wait()); };
    const setMood = (mood) => { s.from = s.mood; s.mood = mood; s.moodAt = Date.now(); };
    const act = (clear) => {
      if (clear) {
        s.cleared = onClear(s.summary.hits);
        s.action = 'clear';
        if (s.cleared.every((r) => r.ok)) setMood('clean');
      }
      s.phase = 'acted';
      later(() => finish(s.action));
    };

    function onKey(buf) {
      const k = buf.toString();
      const quit = k === '\x03' || k === '\x1b' || k === 'q' || k === 'й';
      if (s.intro && !quit) { s.intro = false; s.sceneAt = Date.now(); return; }
      if (quit) {
        if (s.phase === 'scan') { worker.terminate(); return finish('abort'); }
        return finish(s.action);
      }
      if (s.phase === 'found') {
        if (k === '\x1b[D' || 'cCсС'.includes(k)) s.focus = 0;
        else if (k === '\x1b[C' || 'dDвВ'.includes(k)) s.focus = 1;
        else if (k === '\t') s.focus ^= 1;
        else if (k === '\r' || k === '\n') act(s.focus === 0);
      } else if (s.phase !== 'scan') finish(s.action);
    }

    const frame = () => {
      const cols = out.columns || 100, rows = out.rows || 30, now = Date.now();
      const t = (now - s.t0) / 1000;
      if (s.intro && t >= logo.INTRO) { s.intro = false; s.sceneAt = now; }
      const lines = (s.intro ? splash(cols, rows, t) : scene(cols, rows, t, now))
        .slice(0, rows).map((l) => ' '.repeat(Math.max(0, (cols - width(l)) >> 1)) + l);
      const top = Math.max(0, (rows - lines.length) >> 1);
      out.write(E + '?2026h' + RESET + E + 'H' + (E + 'K\n').repeat(top) + lines.join(E + 'K\n') + E + 'K' + E + 'J' + E + '?2026l');
    };

    worker.on('message', (m) => {
      if (m.type === 'sigs') { s.sigs = m.count; s.ready = m.ready; }
      else if (m.type === 'index') s.found = m.found;
      else if (m.type === 'total') { s.total = m.total; s.scanAt = Date.now(); }
      else if (m.type === 'progress') { s.done = m.done; s.bytes = m.bytes; s.file = m.file; s.hitCount = m.hits; }
      else if (m.type === 'done') {
        s.summary = m;
        s.elapsed = Date.now() - s.t0;
        if (!m.hits.length) { s.phase = 'clean'; setMood('clean'); later(() => finish('none')); }
        else {
          setMood('alert');
          if (autoClear) act(true);
          else { s.phase = 'found'; later(() => act(false)); }
        }
      }
    });
    worker.on('error', (e) => { close(); reject(e); });
    process.once('SIGINT', () => { worker.terminate(); finish('abort'); });
    process.once('exit', close);

    out.write(E + '?1049h' + E + '?25l');
    if (keys) { input.setRawMode(true); input.resume(); input.on('data', onKey); }
    timer = setInterval(() => { try { frame(); } catch (e) { close(); reject(e); } }, 33);
  });
}

module.exports = { run };
