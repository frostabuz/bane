#!/usr/bin/env node
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { Worker } = require('worker_threads');

const HOME = __dirname;
const SIG_DIR = path.join(HOME, 'signatures');
const QUAR_DIR = path.join(HOME, 'quarantine');
const MANIFEST = path.join(QUAR_DIR, 'manifest.json');
const KEY_FILE = path.join(HOME, 'auth-key.txt');
const FEED = 'https://mb-api.abuse.ch/v2/files/exports/';
const FEED_FILE = process.env.BANE_FEED_FILE || 'sha256_full.txt.zip';
const FEED_ERRORS = {
  401: 'the Auth-Key was rejected',
  403: 'the Auth-Key was rejected',
  404: 'export file not found, its name may have changed. Download the SHA-256 list from https://bazaar.abuse.ch/export/ and run: bane update <file>',
  429: 'daily download limit reached, try again after 00:00 UTC',
};

const HELP = `bane: malware scanner. Exact SHA-256 matches only, no heuristics.

  bane [paths...]        scan files or folders (default: your user folders)
  bane update [file]     install the MalwareBazaar signature list (download it, or import a file)
  bane restore [n|all]   list quarantined files, or put them back

  --all      check every file type and size (default: programs, scripts, documents, archives up to 256 MB)
  --clear    move threats to quarantine without asking
  --plain    no animation`;

const NO_KEY = `The MalwareBazaar list needs your own free Auth-Key (non-commercial use only).
  1. Sign in at https://auth.abuse.ch/ and create an Auth-Key.
  2. Save it in ${KEY_FILE}
     or set the ABUSE_CH_AUTH_KEY environment variable.
  3. Run: bane update
Or download the SHA-256 list from https://bazaar.abuse.ch/export/ yourself and run: bane update <file>`;

function defaultRoots() {
  const home = os.homedir(), e = process.env;
  const list = [path.join(home, 'Downloads'), path.join(home, 'Desktop'), path.join(home, 'Documents'), os.tmpdir()];
  if (process.platform === 'win32') list.push(e.OneDrive, e.APPDATA, e.LOCALAPPDATA, e.ProgramData, e.PUBLIC);
  const real = [...new Set(list.filter(Boolean).map((p) => path.resolve(p)))].filter((p) => fs.existsSync(p));
  const inside = (a, b) => (a + path.sep).toLowerCase().startsWith((b + path.sep).toLowerCase());
  return real.filter((p) => !real.some((q) => q !== p && inside(p, q)));
}

const readManifest = () => { try { return JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch { return []; } };
const writeManifest = (list) => fs.writeFileSync(MANIFEST, JSON.stringify(list, null, 2));

function moveFile(from, to) {
  try { fs.renameSync(from, to); }
  catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.copyFileSync(from, to);
    fs.unlinkSync(from);
  }
}

function quarantine(hits) {
  fs.mkdirSync(QUAR_DIR, { recursive: true });
  const list = readManifest(), stamp = Date.now().toString(36);
  const results = hits.map((h, i) => {
    const file = `${h.sha256.slice(0, 16)}-${stamp}-${i}.quar`;
    try {
      moveFile(h.path, path.join(QUAR_DIR, file));
      list.push({ file, original: h.path, sha256: h.sha256, name: h.name, date: new Date().toISOString() });
      return { ...h, ok: true };
    } catch (e) { return { ...h, ok: false, error: e.code || e.message }; }
  });
  writeManifest(list);
  return results;
}

function restore(which) {
  const list = readManifest();
  if (!list.length) return console.log('Quarantine is empty.');
  if (!which) {
    list.forEach((q, i) => console.log(`${i + 1}. ${q.original}\n   ${q.name}, quarantined ${q.date.slice(0, 10)}`));
    return console.log('\nPut one back: bane restore <number>    Put all back: bane restore all');
  }
  const picked = which === 'all' ? list.slice() : [list[Number(which) - 1]].filter(Boolean);
  if (!picked.length) throw new Error('no such entry: ' + which);
  try {
    for (const q of picked) {
      if (fs.existsSync(q.original)) { console.log('Skipped, a file already exists there: ' + q.original); continue; }
      fs.mkdirSync(path.dirname(q.original), { recursive: true });
      moveFile(path.join(QUAR_DIR, q.file), q.original);
      list.splice(list.indexOf(q), 1);
      console.log('Restored: ' + q.original);
    }
  } finally { writeManifest(list); }
}

function unzipFirst(z) {
  let end = z.length - 22;
  while (end >= 0 && z.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('the zip archive is damaged');
  const dir = z.readUInt32LE(end + 16);
  const method = z.readUInt16LE(dir + 10), packed = z.readUInt32LE(dir + 20), local = z.readUInt32LE(dir + 42);
  const start = local + 30 + z.readUInt16LE(local + 26) + z.readUInt16LE(local + 28);
  const raw = z.subarray(start, start + packed);
  return method === 0 ? raw : zlib.inflateRawSync(raw);
}

async function update(source) {
  let data;
  if (source) data = fs.readFileSync(path.resolve(source));
  else {
    const key = (process.env.ABUSE_CH_AUTH_KEY || (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8') : '')).trim();
    if (!key) { console.log(NO_KEY); process.exitCode = 2; return; }
    console.log(`Downloading ${FEED_FILE} from MalwareBazaar...`);
    const res = await fetch(FEED + encodeURIComponent(key) + '/' + FEED_FILE).catch(() => { throw new Error('download failed: no connection to mb-api.abuse.ch'); });
    if (!res.ok) throw new Error(FEED_ERRORS[res.status] || 'download failed: HTTP ' + res.status);
    data = Buffer.from(await res.arrayBuffer());
  }
  if (data.length > 22 && data.readUInt32LE(0) === 0x04034b50) data = unzipFirst(data);
  const hashes = data.toString('latin1').split('\n').map((l) => l.trim().toLowerCase()).filter((l) => /^[0-9a-f]{64}$/.test(l)).sort();
  if (!hashes.length) throw new Error('no SHA-256 hashes found in the list');
  const pack = Buffer.alloc(hashes.length * 32);
  let n = 0;
  for (let i = 0; i < hashes.length; i++) if (hashes[i] !== hashes[i - 1]) pack.write(hashes[i], n++ * 32, 'hex');
  fs.mkdirSync(SIG_DIR, { recursive: true });
  const target = path.join(SIG_DIR, 'MalwareBazaar.bin');
  fs.writeFileSync(target + '.tmp', pack.subarray(0, n * 32));
  fs.renameSync(target + '.tmp', target);
  console.log(`Signature database installed: ${n} hashes.`);
}

function plain(worker, clear) {
  return new Promise((resolve, reject) => {
    console.log('bane: scanning...');
    worker.on('error', reject);
    worker.on('message', (m) => {
      if (m.type !== 'done') return;
      const act = clear && m.hits.length > 0;
      resolve({ summary: m, action: act ? 'clear' : 'none', cleared: act ? quarantine(m.hits) : null });
    });
  });
}

function report(r) {
  const s = r.summary;
  if (r.action === 'abort' || !s) { console.log('Scan cancelled.'); process.exitCode = 2; return; }
  console.log(`bane: ${s.done} files checked (${(s.bytes / 2 ** 20).toFixed(1)} MB) against ${s.sigs} signatures.`);
  if (s.unread + s.denied + s.large) console.log(`Not checked: ${s.unread} unreadable files, ${s.denied} folders without access, ${s.large} files over 256 MB.`);
  if (!s.ready) console.log('Warning: the malware database is not installed, so only the test signature was checked. Run: bane update');
  if (!s.hits.length) return console.log('No threats found.');
  console.log(`Threats found: ${s.hits.length}`);
  for (const h of s.hits) console.log(`  ${h.path}\n    ${h.name}, sha256 ${h.sha256}`);
  if (r.action !== 'clear') { console.log('Nothing was changed.'); process.exitCode = 1; return; }
  const bad = r.cleared.filter((c) => !c.ok);
  console.log(`Moved to quarantine: ${r.cleared.length - bad.length} of ${r.cleared.length}. Undo with: bane restore`);
  for (const c of bad) console.log(`  not removed (${c.error}): ${c.path}`);
  process.exitCode = bad.length ? 1 : 0;
}

async function scan(paths, opt) {
  const roots = (paths.length ? paths.map((p) => path.resolve(p)) : defaultRoots()).filter((p) => fs.existsSync(p));
  if (!roots.length) throw new Error('nothing to scan: path not found');
  const worker = new Worker(path.join(HOME, 'lib', 'engine.js'), { workerData: { roots, all: opt.all, sigDir: SIG_DIR, skip: [QUAR_DIR] } });
  const animated = !opt.plain && (process.stdout.isTTY || process.env.BANE_FORCE_UI);
  report(animated ? await require('./lib/ui').run({ worker, autoClear: opt.clear, onClear: quarantine }) : await plain(worker, opt.clear));
}

function openChannel() {
  const { spawn } = require('child_process');
  const url = 'https://t.me/frostabuz';
  const direct = () => { try { spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); } catch {} };
  let ps;
  try {
    ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HOME, 'lib', 'tg.ps1'), url], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return direct(); }
  let done = false;
  const release = (fallback) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (fallback) { try { ps.kill(); } catch {} direct(); }
    ps.stdout.destroy();
    ps.unref();
  };
  const timer = setTimeout(() => release(true), 8000);
  ps.on('error', () => release(true));
  ps.on('exit', () => release(true));
  ps.stdout.on('data', (d) => { if (String(d).includes('opened')) release(false); });
}

async function main() {
  if (process.env.BANE_TG === '1') openChannel();
  const argv = process.argv.slice(2);
  const args = argv.filter((a) => !a.startsWith('-'));
  const has = (flag) => argv.includes(flag);
  if (has('--help') || has('-h') || args[0] === 'help') {
    if (process.stdout.isTTY) require('./lib/logo').print(process.stdout.columns);
    return console.log(HELP);
  }
  if (args[0] === 'update') return update(args[1]);
  if (args[0] === 'restore') return restore(args[1]);
  return scan(args, { all: has('--all'), clear: has('--clear'), plain: has('--plain') });
}

main().catch((e) => { console.error('Error: ' + (e && e.message ? e.message : e)); process.exitCode = 2; });
