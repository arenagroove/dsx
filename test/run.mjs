#!/usr/bin/env node
// Runs dsx on small test pages whose values are known, and checks its output against them.
// Usage: node test/run.mjs [page name ...]    (no names: every page in test/pages)
// Each test/pages/<name>.html has a <name>.mjs beside it that lists what dsx must report for it.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pages = join(here, 'pages');
const dsx = join(here, '..', 'dsx.mjs');
const wanted = process.argv.slice(2);
const names = readdirSync(pages).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).filter((n) => !wanted.length || wanted.includes(n));
if (!names.length) { console.error(`no test page named ${wanted.join(', ')}`); process.exit(1); }

// The pages are served over HTTP, as a site would be. A path that names no file answers 404, which one test needs.
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const file = join(pages, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(pages) || !existsSync(file) || !extname(file)) { res.writeHead(404, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Not found</title><h1>Not found</h1>'); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const run = (url) => new Promise((resolve) => {
  const out = mkdtempSync(join(tmpdir(), 'dsx-test-'));
  const p = spawn(process.execPath, [dsx, url, out]);
  let stderr = ''; p.stderr.on('data', (d) => (stderr += d));
  p.on('exit', (code) => {
    const read = (f) => (existsSync(join(out, f)) ? readFileSync(join(out, f), 'utf8') : null);
    const json = (f) => { const t = read(f); return t && JSON.parse(t); };
    resolve({ code, stderr, summary: json('summary.json'), evidence: json('evidence.json'), tokens: read('tokens.css'), components: read('components.css') });
    rmSync(out, { recursive: true, force: true });
  });
});

// The checks a page's .mjs can make. Each records one line of the report.
const checker = (lines) => ({
  ok: (label, cond, got) => lines.push({ pass: !!cond, label, got }),
  eq: (label, got, want) => lines.push({ pass: JSON.stringify(got) === JSON.stringify(want), label, got: JSON.stringify(got), want: JSON.stringify(want) }),
});

let failed = 0;
const started = Date.now();
// three pages at a time: each run starts its own Chrome
const queue = [...names];
const results = new Map();
await Promise.all([0, 1, 2].map(async () => {
  for (let n; (n = queue.shift()); ) {
    const t0 = Date.now();
    const spec = await import(pathToFileURL(join(pages, `${n}.mjs`)));
    const r = await run(new URL(spec.path ?? `${n}.html`, base).href);
    const lines = [];
    try { spec.default(r, checker(lines)); } catch (e) { lines.push({ pass: false, label: 'the checks themselves', got: e.stack.split('\n').slice(0, 2).join(' ') }); }
    results.set(n, { lines, s: Math.round((Date.now() - t0) / 1000) });
  }
}));
server.close();

for (const n of names) {
  const { lines, s } = results.get(n);
  const bad = lines.filter((l) => !l.pass);
  failed += bad.length;
  console.log(`\n${bad.length ? 'FAIL' : 'pass'}  ${n}  (${lines.length - bad.length} of ${lines.length} checks, ${s} s)`);
  for (const l of lines) console.log(`  ${l.pass ? 'ok  ' : 'NO  '} ${l.label}${l.pass ? '' : `\n         got  ${l.got}${l.want !== undefined ? `\n         want ${l.want}` : ''}`}`);
}
console.log(`\n${failed ? `${failed} checks failed` : 'all checks passed'} · ${names.length} pages · ${Math.round((Date.now() - started) / 1000)} s`);
process.exitCode = failed ? 1 : 0;
