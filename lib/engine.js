'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parentPort, workerData } = require('worker_threads');

const WIN = process.platform === 'win32';
const MAX_SIZE = 256 * 1024 * 1024;
const RISKY = new Set(('exe dll sys scr com cpl ocx drv msi msp bat cmd ps1 psm1 vbs vbe js jse wsf wsh hta lnk jar pif ' +
  'doc docm docx dot dotm xls xlsm xlsb xlsx ppt pptm pptx rtf pdf chm one zip rar 7z iso img cab gz apk elf bin').split(' '));

const post = (m) => parentPort.postMessage(m);
const norm = (p) => (WIN ? p.toLowerCase() : p);

function loadSignatures(dir) {
  const exact = new Map();
  const packs = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { }
  for (const f of names) {
    const file = path.join(dir, f);
    if (f.endsWith('.bin')) {
      const buf = fs.readFileSync(file);
      packs.push({ buf, n: Math.floor(buf.length / 32), label: f.slice(0, -4) });
    } else if (f.endsWith('.txt')) {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        const m = /^([0-9a-f]{64})(?:\s+(.*))?$/i.exec(line.trim());
        if (m) exact.set(m[1].toLowerCase(), m[2] || f.slice(0, -4));
      }
    }
  }
  const lookup = (digest) => {
    const sha256 = digest.toString('hex');
    if (exact.has(sha256)) return { sha256, name: exact.get(sha256) };
    for (const p of packs) {
      let lo = 0, hi = p.n - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const c = p.buf.compare(digest, 0, 32, mid * 32, mid * 32 + 32);
        if (c === 0) return { sha256, name: 'known malware, ' + p.label + ' list' };
        if (c < 0) lo = mid + 1; else hi = mid - 1;
      }
    }
    return null;
  };
  return {
    count: exact.size + packs.reduce((sum, p) => sum + p.n, 0),
    ready: packs.length > 0 || exact.size > 1,
    lookup,
  };
}

function walk(roots, all, skip) {
  const files = [];
  const stack = roots.slice().reverse();
  let denied = 0, last = 0;
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (e) { if (e.code === 'ENOTDIR') files.push(dir); else denied++; continue; }
    for (const d of entries) {
      const p = path.join(dir, d.name);
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) { if (!skip.has(norm(p))) stack.push(p); }
      else if (d.isFile() && (all || RISKY.has(path.extname(d.name).slice(1).toLowerCase()))) files.push(p);
    }
    const now = Date.now();
    if (now - last > 80) { last = now; post({ type: 'index', found: files.length }); }
  }
  return { files, denied };
}

const { roots, all, sigDir, skip } = workerData;
const sigs = loadSignatures(sigDir);
post({ type: 'sigs', count: sigs.count, ready: sigs.ready });
const { files, denied } = walk(roots, all, new Set(skip.map(norm)));
post({ type: 'total', total: files.length });

const chunk = Buffer.allocUnsafe(1 << 20);
const hits = [];
let done = 0, bytes = 0, unread = 0, large = 0, last = 0;
for (const file of files) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    if (!all && size > MAX_SIZE) large++;
    else if (size > 0) {
      const hash = crypto.createHash('sha256');
      let n;
      while ((n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) hash.update(n === chunk.length ? chunk : chunk.subarray(0, n));
      bytes += size;
      const hit = sigs.lookup(hash.digest());
      if (hit) hits.push({ path: file, size, ...hit });
    }
  } catch { unread++; }
  if (fd !== undefined) try { fs.closeSync(fd); } catch { }
  done++;
  const now = Date.now();
  if (now - last > 50) { last = now; post({ type: 'progress', done, bytes, file, hits: hits.length }); }
}
post({ type: 'done', total: files.length, done, bytes, unread, denied, large, hits, sigs: sigs.count, ready: sigs.ready });
