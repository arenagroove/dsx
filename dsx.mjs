#!/usr/bin/env node
// dsx: read a live page's design system from its own CSS.
// Usage: node dsx.mjs <url> [outdir]
// Needs Node 22+ (global WebSocket) and Chrome. No npm packages.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

const [url, outDir = 'dsx-out'] = process.argv.slice(2);
if (!url) { console.error('usage: node dsx.mjs <url> [outdir]'); process.exit(1); }
if (typeof WebSocket === 'undefined') { console.error(`dsx needs Node 22 or later (this is ${process.version})`); process.exit(1); }
// where Chrome or Chromium is usually installed, per system; the first that exists is used
const CHROME = process.env.CHROME_PATH || {
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
}[process.platform]?.find((p) => p && existsSync(p));
if (!CHROME) { console.error('Chrome not found: set CHROME_PATH to the Chrome or Chromium executable'); process.exit(1); }
const WIDTHS = [1280, 768, 390];
const CROP_TEXT = 60; // text styles cropped for summary.html, most used first
const PORT = 9300 + Math.floor(Math.random() * 600);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Chrome over the DevTools protocol ----------
const profile = mkdtempSync(join(tmpdir(), 'dsx-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--hide-scrollbars', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank']);
let closing = false;
chrome.on('error', (e) => { console.error(`could not start Chrome at ${CHROME}: ${e.message}`); try { rmSync(profile, { recursive: true, force: true }); } catch {} process.exit(1); });
// Chrome gone mid-run (crash, killed): stop instead of waiting forever for its answers
chrome.on('exit', () => { if (closing) return; console.error('Chrome closed unexpectedly'); try { rmSync(profile, { recursive: true, force: true }); } catch {} process.exit(1); });
let ws;
for (let i = 0; i < 60 && !ws; i++) {
  try { const t = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); const p = t.find((x) => x.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch {}
  if (!ws) await sleep(250);
}
if (!ws) { console.error(`could not connect to Chrome at ${CHROME}`); closing = true; chrome.kill(); process.exit(1); }
await new Promise((r) => (ws.onopen = r));
let seq = 0; const pending = new Map(); const sheets = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'CSS.styleSheetAdded') { const h = m.params.header; sheets.set(h.styleSheetId, h.isConstructed ? '(constructed stylesheet)' : h.isInline || !h.sourceURL ? '(inline <style>)' : h.sourceURL); }
};
// every command gets an answer within 3 minutes, or the run stops with a message instead of waiting forever
const TIMEOUT = 180000;
class Stop extends Error {}
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++seq, t = setTimeout(() => { pending.delete(i); reject(new Stop(`Chrome did not answer ${method} within ${TIMEOUT / 60000} minutes; the page may be too heavy, or Chrome stopped responding`)); }, TIMEOUT);
  pending.set(i, (m) => { clearTimeout(t); resolve(m); }); ws.send(JSON.stringify({ id: i, method, params }));
});
const evaluate = async (fn, arg) => {
  const r = await send('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg ?? null)})`, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
  return r.result.result.value;
};
// Close Chrome, wait until it has exited, then delete the profile (about 3,500 files). On Windows Chrome's helper
// processes can hold files a moment longer, so the delete is retried for up to 10 s.
const exited = new Promise((r) => chrome.once('exit', r));
const cleanup = async () => {
  closing = true; try { ws.close(); } catch {} chrome.kill();
  await Promise.race([exited, sleep(5000)]);
  for (let i = 0; i < 40; i++) { try { rmSync(profile, { recursive: true, force: true }); return; } catch { await sleep(250); } }
};

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup().finally(() => process.exit(130)); });
const T0 = Date.now(); const lap = (l) => process.env.DSX_DEBUG && console.error(l, ((Date.now() - T0) / 1000).toFixed(1));
try {
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTHS[0], height: 900, deviceScaleFactor: 1, mobile: false });
  // a page that did not load is not read: Chrome's own error page, or the server's answer to a missing or refused page
  const nav = await send('Page.navigate', { url });
  if (nav.error || nav.result?.errorText) throw new Stop(`could not load ${url}: ${nav.result?.errorText || nav.error.message}`);
  await sleep(6000);
  const loaded = await evaluate(() => ({ href: location.href, status: performance.getEntriesByType('navigation')[0]?.responseStatus || 0 }));
  if (loaded.href.startsWith('chrome-error:')) throw new Stop(`could not load ${url}: Chrome shows an error page instead`);
  if (loaded.status >= 400) throw new Stop(`could not read ${url}: the server answered HTTP ${loaded.status}${loaded.href !== url ? ` at ${loaded.href}` : ''}, so the page is an error page`);

  // Scroll every scroller once so lazy content and reveal animations settle.
  await evaluate(async () => {
    const big = [...document.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 50 && e.clientHeight > innerHeight * 0.5).sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    const sc = [...new Set([document.scrollingElement, ...(big ? [big] : [])])];
    for (const s of sc) { for (let y = 0; y < s.scrollHeight; y += 500) { s.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } s.scrollTo(0, 0); }
    await new Promise((r) => setTimeout(r, 1200));
  });

  lap('loaded+scrolled');
  // Stylesheets the page may not read (other domains): get their text through DevTools instead.
  await send('DOM.enable'); await send('CSS.enable'); await sleep(800);
  const unreadable = await evaluate(() => [...document.styleSheets].filter((s) => { try { s.cssRules; return false; } catch { return true; } }).map((s) => s.href));
  const sheetText = {};
  for (const [id, href] of sheets) if (unreadable.includes(href) && !sheetText[href]) { const r = await send('CSS.getStyleSheetText', { styleSheetId: id }); if (r.result?.text) sheetText[href] = r.result.text; }

  lap('sheets read');
  // ---------- 1. Inventory of the page at the first width ----------
  const inv = await evaluate(async (sheetText) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
    const rgba = (c) => {
      if (!c || c === 'transparent' || !CSS.supports('color', c)) return null;
      let r, g, b, a = 1; const m = c.match(/^rgba?\(([^)]+)\)$/);
      if (m) [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      else { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; [r, g, b] = d; a = d[3] / 255; }
      return a === 0 ? null : [r, g, b, a];
    };
    const hexOf = (v) => '#' + v.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
    const hex = (c) => { const v = rgba(c); return !v ? null : v[3] < 1 ? `${hexOf(v)} @${+v[3].toFixed(2)}` : hexOf(v); };
    // Contrast: the colour under a point, from an element up through its parents: each parent's background where its
    // box is under the point, and a ::before or ::after that covers it (an overlay), until one is opaque (white at the
    // root). colour is null when a picture or gradient is part of it, or when see-through layers end in a fixed bar
    // smaller than the screen, over content that scrolls. base is the parent whose opaque background ended the walk.
    const blend = (top, under) => top.slice(0, 3).map((x, i) => x * top[3] + under[i] * (1 - top[3]));
    // an overlay counts only when it is drawn now (a hover layer often waits at opacity 0)
    const pseudoCover = (e, box, which) => { const p = getComputedStyle(e, which); if (p.content === 'none' || p.content === 'normal' || p.display === 'none' || p.visibility === 'hidden' || +p.opacity < 0.05 || /^matrix\(0,|^matrix\([^,]+, [^,]+, [^,]+, 0,/.test(p.transform)) return null; const w = parseFloat(p.width), h = parseFloat(p.height); return w >= box.width * 0.9 && h >= box.height * 0.9 ? p : null; };
    const under = (el, x, y) => {
      const stack = [];
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e), box = e.getBoundingClientRect(), root = e === document.body || e === document.documentElement;
        if (root || (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)) {
          for (const which of ['::after', '::before']) { const p = pseudoCover(e, box, which); if (!p) continue; if (p.backgroundImage !== 'none') return { colour: null, base: e }; const c = rgba(p.backgroundColor); if (c) c[3] *= +p.opacity; if (c) { stack.push(c); if (c[3] >= 1) return { colour: stack.reduceRight((u, t) => blend(t, u), c.slice(0, 3)), base: e }; } }
          if (cs.backgroundImage !== 'none') return { colour: null, base: e };
          const c = rgba(cs.backgroundColor); if (c) { stack.push(c); if (c[3] >= 1) return { colour: stack.slice(0, -1).reduceRight((u, t) => blend(t, u), c.slice(0, 3)), base: e }; }
        }
        if (cs.position === 'fixed' && box.height < innerHeight * 0.9) return { colour: null, base: e };
      }
      return { colour: stack.reduceRight((u, t) => blend(t, u), [255, 255, 255]), base: null };
    };
    const lum = (v) => { const [r, g, b] = v.map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const textItems = [], layers = [];
    // where the element's own text is drawn (an element's box can be far wider than its text)
    const ownBox = (el) => { const t = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()); const rg = document.createRange(); rg.setStartBefore(t[0]); rg.setEndAfter(t[t.length - 1]); return rg.getBoundingClientRect(); };
    // the part of a picture its parents that hide overflow leave showing, or null
    const clipped = (el, r, self = false) => {
      let [l, t, rt, b] = [r.left, r.top, r.right, r.bottom];
      for (let e = self ? el : el.parentElement; e && e !== document.body; e = e.parentElement) {
        const s = getComputedStyle(e); if (s.overflow === 'visible') continue;
        const q = e.getBoundingClientRect(); l = Math.max(l, q.left); t = Math.max(t, q.top); rt = Math.min(rt, q.right); b = Math.min(b, q.bottom);
        if (rt - l < 1 || b - t < 1) return null;
      }
      return { left: l, top: t, right: rt, bottom: b };
    };
    const visible = (el, r) => r.width > 0 && r.height > 0 && el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) && +getComputedStyle(el).opacity > 0.05;
    const isHash = (c) => /^(css|sc|jsx|emotion|svelte)-[\w]{4,}$/i.test(c) || /__[\w-]{5,}$/.test(c) || (/\d/.test(c) && /^[a-z0-9_]{5,10}$/i.test(c));
    const label = (el) => { const k = [...el.classList].filter((c) => !isHash(c) && !/[:\[\]\/]/.test(c)); return el.tagName.toLowerCase() + (k.length ? '.' + k.slice(0, 3).join('.') : ''); };
    let n = 0; const mark = (el) => { if (!el.dataset.dsx) el.dataset.dsx = String(++n); return el.dataset.dsx; };
    const text = new Map(), color = new Map(), bg = new Map(), border = new Map(), radius = new Map(), shadow = new Map(), space = new Map();
    const add = (map, key, w, el, extra) => { if (!map.has(key)) map.set(key, { key, weight: 0, count: 0, top: -1 }); const v = map.get(key); v.weight += w; v.count++; if (w > v.top) Object.assign(v, { top: w, node: mark(el), example: label(el), ...extra }); };
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('script,style,noscript,svg,iframe,template')) continue;
      const r = el.getBoundingClientRect(); if (!visible(el, r)) continue;
      const cs = getComputedStyle(el);
      const own = [...el.childNodes].filter((t) => t.nodeType === 3).map((t) => t.textContent.trim()).join(' ').trim();
      const offside = r.right <= 0 || r.left >= innerWidth;
      if (own.length > 1 && !offside) {
        const key = [cs.fontFamily.split(',')[0].replace(/["']/g, ''), cs.fontSize, cs.fontWeight, cs.lineHeight, cs.letterSpacing, cs.textTransform, cs.fontStyle].join(' | ');
        add(text, key, own.length, el, { sample: own.slice(0, 40), cls: [...el.classList] });
        // every element of a text style is tagged, so a visible one can be pictured when the example is hidden
        const tv = text.get(key); tv.k ??= String(text.size); el.dataset.dsxk = tv.k;
        const c = hex(cs.color); if (c) { add(color, c, own.length, el); if (el.style.color) color.get(c).inline = (color.get(c).inline || 0) + own.length; }
        const fill = rgba(cs.webkitTextFillColor || cs.color);
        // contrast counts only text a visitor sees: not inside a parent at opacity 0 (a reveal not yet played)
        if (fill && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) textItems.push({ el, r: ownBox(el), fill, chars: own.length, sample: own.slice(0, 40), large: parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700) });
      }
      // pictures and coloured boxes, which may be laid under text that is not inside them (a header's background layer)
      const picture = /^(img|video|canvas)$/i.test(el.tagName) || cs.backgroundImage !== 'none';
      if ((picture || rgba(cs.backgroundColor)) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) { const v = clipped(el, r); if (v) layers.push({ el, r: v, picture }); }
      const b = hex(cs.backgroundColor); if (b) { add(bg, b, r.width * r.height, el); if (el.style.backgroundColor) bg.get(b).inline = (bg.get(b).inline || 0) + r.width * r.height; }
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none') { const c = hex(cs[`border${side}Color`]); if (c) add(border, `${cs[`border${side}Width`]} ${c}`, 1, el); }
      }
      for (const [kind, props] of [['padding', ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']], ['margin', ['marginTop', 'marginRight', 'marginBottom', 'marginLeft']], ['gap', ['rowGap', 'columnGap']]]) {
        for (const p of props) { const v = parseFloat(cs[p]); if (v > 0 && cs[p].endsWith('px')) add(space, `${kind} ${+v.toFixed(2)}`, 1, el); }
      }
      if (cs.borderRadius !== '0px') add(radius, cs.borderRadius, 1, el);
      if (cs.boxShadow !== 'none') add(shadow, cs.boxShadow, 1, el);
    }
    // Each text colour on the colour behind it. Text over a picture or gradient (its own background, an ancestor's,
    // or an image laid under it), or on a see-through fixed bar, is counted apart: the colour behind it is not one colour.
    const pairs = new Map(); let onPicture = 0, measured = 0;
    for (const t of textItems) {
      // text mostly cut away by a parent that hides overflow is not seen (the hidden rows of a slot-machine effect)
      const seen = clipped(t.el, t.r, true); if (!seen || (seen.right - seen.left) * (seen.bottom - seen.top) < 0.5 * t.r.width * t.r.height) continue;
      if (t.r.bottom + scrollY <= 0) continue; // above the top of the page (a menu slid out of view)
      const cx2 = (seen.left + seen.right) / 2, cy = (seen.top + seen.bottom) / 2;
      // the nearest parent that paints over everything under it; a box laid under the text after it (in the
      // document) paints over that parent's background, so the last such box is what the text sits on
      const own = under(t.el, cx2, cy), base = own.base;
      let layer = null;
      for (const L of layers) {
        if (L.el === t.el || L.el.contains(t.el) || t.el.contains(L.el) || cx2 < L.r.left || cx2 > L.r.right || cy < L.r.top || cy > L.r.bottom) continue;
        if (!(L.el.compareDocumentPosition(t.el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
        if (base && !base.contains(L.el) && !(base.compareDocumentPosition(L.el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
        if (!layer || layer.el.compareDocumentPosition(L.el) & Node.DOCUMENT_POSITION_FOLLOWING) layer = L;
      }
      const bgc = layer ? (layer.picture ? null : under(layer.el, cx2, cy).colour) : own.colour;
      if (!bgc) { onPicture += t.chars; continue; }
      measured += t.chars;
      const fg = t.fill[3] < 1 ? blend(t.fill, bgc) : t.fill.slice(0, 3);
      const key = `${hex(`rgba(${t.fill.join(',')})`)} on ${hexOf(bgc)}`;
      const v = pairs.get(key) || { text: hex(`rgba(${t.fill.join(',')})`), background: hexOf(bgc), ratio: ratio(fg, bgc), chars: 0, normalChars: 0, top: 0 };
      v.chars += t.chars; if (!t.large) v.normalChars += t.chars;
      if (t.chars > v.top) Object.assign(v, { top: t.chars, sample: t.sample, node: mark(t.el) });
      pairs.set(key, v);
    }
    const contrast = { pairs: [...pairs.values()].sort((a, b) => b.chars - a.chars), measured, onPicture };
    // Custom properties as declared in the stylesheets, and how often each is used.
    const vars = new Map(); const uses = new Map(); const media = new Map(); const blocked = [], declaredFaces = [];
    const fontWeight = (w) => ({ normal: '400', bold: '700' })[w] || w || '400';
    const walk = (rules, href, cond) => {
      for (const rule of rules) {
        if (rule instanceof CSSFontFaceRule) {
          const st = rule.style, u = (st.getPropertyValue('src').match(/url\(\s*["']?([^"')]+)/) || [])[1];
          let file = u || null; try { if (u) file = new URL(u, /^https?:/.test(href) ? href : location.href).href; } catch {}
          declaredFaces.push({ family: st.getPropertyValue('font-family').replace(/["']/g, '').trim(), weight: fontWeight(st.getPropertyValue('font-weight').trim()), style: st.getPropertyValue('font-style').trim() || 'normal', file });
          continue;
        }
        if (rule.cssRules && rule.media) { const c = rule.media.mediaText; media.set(c, (media.get(c) || 0) + 1); walk(rule.cssRules, href, c); continue; }
        if (rule.cssRules && !rule.style) { walk(rule.cssRules, href, cond); continue; }
        if (!rule.style) continue;
        for (const m of rule.cssText.matchAll(/var\((--[\w-]+)/g)) uses.set(m[1], (uses.get(m[1]) || 0) + 1);
        for (const prop of rule.style) {
          if (!prop.startsWith('--')) continue;
          const list = vars.get(prop) || []; list.push({ selector: rule.selectorText, value: rule.style.getPropertyValue(prop).trim(), href, media: cond || null }); vars.set(prop, list);
        }
      }
    };
    // stylesheets a script attached to the document (adoptedStyleSheets) are read too
    for (const s of document.adoptedStyleSheets || []) { try { walk(s.cssRules, '(constructed stylesheet)', null); } catch {} }
    for (const s of document.styleSheets) { try { walk(s.cssRules, s.href || '(inline <style>)', null); } catch { if (sheetText[s.href]) { try { const c = new CSSStyleSheet(); c.replaceSync(sheetText[s.href].replace(/@import[^;]+;/g, '')); walk(c.cssRules, s.href, null); continue; } catch {} } blocked.push(s.href); } }
    // Font faces: every face the page knows (document.fonts, also those added by script or @import), with its
    // file from the @font-face rule; "loaded" is the browser's own status, after the fonts in use have loaded. A loaded face
    // can also come from a local() source on the visitor's computer, so it is not proof that its file was loaded.
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 5000))]);
    const fetched = new Set(performance.getEntriesByType('resource').map((e) => e.name));
    const faces = new Map();
    for (const f of document.fonts) {
      const family = f.family.replace(/["']/g, ''), weight = fontWeight(f.weight), style = f.style, key = `${family}|${weight}|${style}`;
      const files = declaredFaces.filter((d) => d.family === family && d.weight === weight && d.style === style && d.file).map((d) => d.file);
      const v = faces.get(key) || { family, weight, style, loaded: false, file: null };
      v.loaded ||= f.status === 'loaded';
      v.file = files.find((u) => fetched.has(u)) || v.file || files[0] || null;
      faces.set(key, v);
    }
    const rootCS = getComputedStyle(document.documentElement);
    const varList = [...vars].map(([name, decl]) => ({ name, decl, computed: rootCS.getPropertyValue(name).trim(), hex: (() => { const v = rootCS.getPropertyValue(name).trim(); return v && !/^-?[\d.]+$/.test(v) ? hex(v) : null; })(), uses: uses.get(name) || 0 }));
    const sort = (m, max = 1e9) => [...m.values()].sort((a, b) => b.weight - a.weight).slice(0, max);
    const total = (m) => [...m.values()].reduce((a, v) => a + v.weight, 0);
    return { readViaDevTools: Object.keys(sheetText).length, title: document.title, text: sort(text), color: sort(color, 40), bg: sort(bg, 40), colorTotal: total(color), bgTotal: total(bg), border: sort(border), radius: sort(radius), shadow: sort(shadow), space: sort(space), vars: varList, fonts: [...faces.values()], contrast, media: [...media].map(([q, n]) => ({ q, n })), blocked };
  }, sheetText);

  lap('inventory');
  // ---------- 2. Which rule set each value (the browser's own cascade) ----------
  await send('DOM.enable'); await send('CSS.enable'); await sleep(500);
  const doc = await send('DOM.getDocument', { depth: -1 });
  const nodeOf = new Map();
  const ids = (await send('DOM.querySelectorAll', { nodeId: doc.result.root.nodeId, selector: '[data-dsx]' })).result.nodeIds;
  for (const id of ids) { const a = (await send('DOM.getAttributes', { nodeId: id })).result.attributes; nodeOf.set(a[a.indexOf('data-dsx') + 1], id); }
  const INHERITED = /^(color|font-|line-height|letter-spacing|text-transform)/;
  const SHORTHAND = { 'font-size': ['font'], 'font-family': ['font'], 'font-weight': ['font'], 'line-height': ['font'], 'background-color': ['background'], 'border-radius': [], 'box-shadow': [] };
  const matched = new Map();
  // a nested rule's selector is written relative to its parents (`& .child` inside `.nest`): name it in full
  const fullSelector = (r) => {
    let sel = r.selectorList.text;
    for (const parent of r.nestingSelectors || []) {
      const p = parent.includes(',') ? `:is(${parent})` : parent;
      sel = sel.split(/,(?![^(]*\))/).map((x) => (x.includes('&') ? x.replace(/&/g, p) : `${p} ${x.trim()}`).trim()).join(', ');
    }
    return sel;
  };
  const origin = async (dsx, prop, noInline = false, pseudo = null) => {
    const nodeId = nodeOf.get(dsx); if (!nodeId) return null;
    if (!matched.has(nodeId)) matched.set(nodeId, (await send('CSS.getMatchedStylesForNode', { nodeId })).result);
    const ms = matched.get(nodeId); if (!ms) return null;
    const pick = (rules, inline, ua = false) => {
      const list = [...(rules || []).map((m) => m.rule).filter((r) => (r.origin === 'user-agent') === ua), ...(inline ? [{ inline: true, style: inline }] : [])];
      // Chrome lists the rules in cascade order, layer by layer (rules outside any layer after the layers, then the
      // style attribute): each rule's layer is numbered in the order it first appears
      const cands = [], groupOf = new Map();
      for (const r of list) {
        const layer = r.inline ? '(style attribute)' : (r.layers || []).map((l) => l.text).reverse().join('.');
        if (!groupOf.has(layer)) groupOf.set(layer, groupOf.size);
        for (const p of r.style.cssProperties || []) {
        if (p.disabled || p.parsedOk === false || !p.value) continue;
        let hit = p.name === prop || ((SHORTHAND[prop] || []).includes(p.name)), value = p.value, via = p.name === prop ? null : p.name;
        // rules added by script (CSS-in-JS) list only the four corners, not border-radius itself
        if (!hit && prop === 'border-radius' && p.name === 'border-top-left-radius') {
          const c = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((k) => r.style.cssProperties.find((q) => q.name === `border-${k}-radius` && !q.disabled)?.value);
          if (c.every(Boolean)) { hit = true; value = new Set(c).size === 1 ? c[0] : c.join(' '); via = 'the four border-*-radius corners'; }
        }
        if (!hit) continue;
        const cand = { selector: r.inline ? '(style attribute)' : fullSelector(r), sheet: r.inline ? 'inline' : ua ? 'browser default' : sheets.get(r.styleSheetId) || '?', value: value.replace(/\s*!\s*important\s*$/i, ''), via, media: r.media?.map((m) => m.text).join(' and ') || null, important: !!p.important || /!\s*important\s*$/i.test(p.value) };
        cands.push({ cand, group: groupOf.get(layer), inline: !!r.inline });
      } }
      // the last declaration wins, unless one is !important: then a style attribute wins, then the earliest layer
      // (for !important the layer order is reversed, and rules outside any layer come last)
      const win = (cs) => {
        const imp = cs.filter((c) => c.cand.important); if (!imp.length) return cs.at(-1);
        const inl = imp.filter((c) => c.inline); if (inl.length) return inl.at(-1);
        const g = Math.min(...imp.map((c) => c.group)); return imp.filter((c) => c.group === g).at(-1);
      };
      let rest = cands, best = win(rest);
      // revert-layer hands the value back to the layers before this one
      while (best && /^revert-layer$/i.test(best.cand.value.trim())) { const b = best; rest = rest.filter((c) => c.group !== b.group || c.cand.important !== b.cand.important); best = win(rest); }
      // revert hands it back to the browser's own stylesheet
      if (best && !ua && /^revert$/i.test(best.cand.value.trim())) return null;
      return best?.cand || null;
    };
    if (pseudo) return pick((ms.pseudoElements || []).find((x) => x.pseudoType === pseudo)?.matches, null);
    let hit = pick(ms.matchedCSSRules, noInline ? null : ms.inlineStyle);
    // no rule of the site's sets it on the element, but the browser's own stylesheet does (h2 is 1.5em, a link is blue)
    if (!hit) hit = pick(ms.matchedCSSRules, null, true);
    // a winning `inherit` (often from a reset rule) takes the parent's value: follow it up to the rule that sets one
    const passes = (h) => h && /^(inherit|unset)$/i.test(h.value.trim());
    if ((!hit || passes(hit)) && INHERITED.test(prop)) for (const inh of ms.inherited || []) { const h = pick(inh.matchedCSSRules, noInline ? null : inh.inlineStyle); if (h && !passes(h)) { hit = { ...h, inherited: true }; break; } }
    return hit;
  };
  const TEXT_PROPS = ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform'];
  for (const t of inv.text) { t.src = {}; for (const p of TEXT_PROPS) t.src[p] = await origin(t.node, p); t.src.color = await origin(t.node, 'color'); if (t.src['font-weight']?.sheet === 'inline') t.src['font-weight-css'] = await origin(t.node, 'font-weight', true); }
  for (const c of inv.color) c.src = await origin(c.node, 'color');
  for (const c of inv.bg) c.src = await origin(c.node, 'background-color');
  for (const c of inv.radius) c.src = await origin(c.node, 'border-radius');
  for (const c of inv.shadow) c.src = await origin(c.node, 'box-shadow');

  lap('rules');
  // ---------- 3. The same elements at the other widths ----------
  for (const t of inv.text) t.at = {};
  // Global length variables, resolved to px at each width with a probe element (em relative to body).
  const GLOBAL = /(^|,)\s*(:root|html|body)\s*($|,)/;
  const lengthVars = inv.vars.filter((v) => v.decl.some((d) => GLOBAL.test(d.selector) && !d.media) && /\d(rem|px|em|vw|vh|ch)|clamp|min\(|max\(/.test(v.computed)).map((v) => v.name);
  inv.varPx = {};
  for (const w of WIDTHS) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 768 });
    await sleep(1200);
    inv.varPx[w] = await evaluate((names) => {
      const p = document.createElement('div'); p.style.cssText = 'position:absolute;visibility:hidden'; document.body.appendChild(p);
      const out = {}; for (const n of names) { p.style.fontSize = `var(${n})`; out[n] = parseFloat(getComputedStyle(p).fontSize); }
      p.remove(); return out;
    }, lengthVars);
    const sizes = await evaluate((nodes) => Object.fromEntries(nodes.map((n) => { const el = document.querySelector(`[data-dsx="${n}"]`); if (!el) return [n, null]; const cs = getComputedStyle(el); return [n, { size: cs.fontSize, lh: cs.lineHeight, fw: cs.fontWeight, ls: cs.letterSpacing, shown: el.getBoundingClientRect().width > 0 }]; })), inv.text.map((t) => t.node));
    for (const t of inv.text) t.at[w] = sizes[t.node];
    matched.clear();
    for (const t of inv.text) {
      t.declAt ??= {};
      const first = { 'font-size': t.src['font-size'], 'line-height': t.src['line-height'], 'letter-spacing': t.src['letter-spacing'], 'font-weight': t.src['font-weight']?.sheet === 'inline' ? t.src['font-weight-css'] : t.src['font-weight'] };
      const a = t.at[w], b = t.at[WIDTHS[0]];
      // look the rules up again only where the rendered text changes; otherwise the first width's rules still apply
      if (w === WIDTHS[0] || !a || !b || (a.size === b.size && a.lh === b.lh && a.fw === b.fw && a.ls === b.ls)) { t.declAt[w] = first; continue; }
      const d = {}; for (const p of ['font-size', 'line-height', 'letter-spacing']) d[p] = await origin(t.node, p); d['font-weight'] = await origin(t.node, 'font-weight', true); t.declAt[w] = d;
    }
  }

  lap('widths');
  // ---------- 5. Components and their states ----------
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTHS[0], height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(1200);
  const marked = await evaluate(() => {
    document.head.insertAdjacentHTML('beforeend', '<style id="dsx-still">*,*::before,*::after{transition:none!important;animation-play-state:paused!important}</style>');
    let n = 0;
    const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab]';
    const groups = new Map();
    for (const el of document.querySelectorAll(SEL)) {
      if (el.closest('svg,template') || el.disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.right <= 0 || r.left >= innerWidth || !el.checkVisibility({ visibilityProperty: true })) continue;
      const cs = getComputedStyle(el);
      const key = [el.tagName, cs.backgroundColor, cs.backgroundImage.slice(0, 40), cs.color, cs.borderTopWidth, cs.borderTopColor, cs.borderRadius, cs.paddingTop, cs.paddingLeft, cs.fontSize, cs.fontWeight, cs.textDecorationLine, cs.boxShadow].join('|');
      if (!groups.has(key)) { el.dataset.dsxc = String(++n); groups.set(key, { node: 'c' + n, count: 0, example: (() => { const k = [...el.classList].filter((c) => !(/^(css|sc|jsx|emotion|svelte)-[\w]{4,}$/i.test(c) || /__[\w-]{5,}$/.test(c) || (/\d/.test(c) && /^[a-z0-9_]{5,10}$/i.test(c))) && !/[:\[\]\/]/.test(c)); return el.tagName.toLowerCase() + (k.length ? '.' + k.slice(0, 3).join('.') : ''); })(), sample: (el.innerText || el.getAttribute('aria-label') || el.value || el.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 30), size: `${Math.round(r.width)}×${Math.round(r.height)}` }); }
      const g = groups.get(key); g.count++;
      // up to four other elements of the same look, to picture when the example is covered or cut off
      if (el.dataset.dsxc !== g.node.slice(1) && (g.alts ??= 0) < 4) el.dataset.dsxa = `${g.node.slice(1)}-${g.alts++}`;
    }
    // fixed or sticky bars and what is inside them, for the scrolled state
    const bars = [...document.querySelectorAll('body *')].filter((e) => /fixed|sticky/.test(getComputedStyle(e).position) && e.getBoundingClientRect().width > innerWidth * 0.5 && e.getBoundingClientRect().height > 20 && e.checkVisibility());
    const bar = [];
    for (const b of bars.slice(0, 3)) for (const e of [b, ...b.querySelectorAll('*')].slice(0, 60)) { if (e.dataset.dsxs) continue; e.dataset.dsxs = String(++n); bar.push({ node: 's' + n, example: e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].slice(0, 3).join('.') : ''), cls: e.className?.baseVal ?? e.className }); }
    return { comps: [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 14), bar };
  });
  const doc2 = await send('DOM.getDocument', { depth: -1 });
  const parentOf = new Map();
  const walkTree = (nd) => { for (const c of nd.children || []) { parentOf.set(c.nodeId, nd.nodeId); walkTree(c); } if (nd.contentDocument) walkTree(nd.contentDocument); };
  walkTree(doc2.result.root);
  nodeOf.clear(); matched.clear();
  for (const [attr, prefix] of [['data-dsxc', 'c'], ['data-dsxs', 's']]) {
    const found = (await send('DOM.querySelectorAll', { nodeId: doc2.result.root.nodeId, selector: `[${attr}]` })).result.nodeIds;
    for (const id of found) { const a = (await send('DOM.getAttributes', { nodeId: id })).result.attributes; nodeOf.set(prefix + a[a.indexOf(attr) + 1], id); }
  }
  const CPROPS = ['color', 'background-color', 'background-image', 'border-top-width', 'border-top-style', 'border-top-color', 'border-radius', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform', 'text-decoration-line', 'box-shadow', 'outline-style', 'outline-width', 'outline-color', 'outline-offset', 'opacity', 'transform', 'height'];
  Object.assign(SHORTHAND, { 'background-image': ['background'], 'border-top-width': ['border', 'border-top', 'border-width'], 'border-top-style': ['border', 'border-top', 'border-style'], 'border-top-color': ['border', 'border-top', 'border-color'], 'padding-top': ['padding'], 'padding-right': ['padding'], 'padding-bottom': ['padding'], 'padding-left': ['padding'], 'outline-style': ['outline'], 'outline-width': ['outline'], 'outline-color': ['outline'], 'text-decoration-line': ['text-decoration'] });
  const computedOf = (attr, keys) => evaluate(({ attr, keys, props }) => Object.fromEntries(keys.map((k) => { const el = document.querySelector(`[${attr}="${k}"]`); if (!el) return [k, null]; const cs = getComputedStyle(el); const ps = {}; for (const w of ['before', 'after']) { const q = getComputedStyle(el, '::' + w); if (q.content !== 'none' && q.content !== 'normal') ps[w] = Object.fromEntries(['opacity', 'background-color', 'transform', 'box-shadow', 'outline-style', 'outline-width', 'outline-color', 'outline-offset'].map((p) => [p, q.getPropertyValue(p)])); } return [k, { ...Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)])), cls: el.className?.baseVal ?? el.className, ps }]; })), { attr, keys, props: CPROPS });
  const UNSET = /^(none|normal|auto|0px|0|1|rgba\(0, 0, 0, 0\)|medium|currentcolor)$/;
  const cKeys = marked.comps.map((c) => c.node.slice(1));
  const base = await computedOf('data-dsxc', cKeys);
  for (const c of marked.comps) {
    c.base = {}; c.states = {};
    const b = base[c.node.slice(1)]; if (!b) continue;
    for (const p of CPROPS) if (p !== 'height' && !UNSET.test(b[p])) c.base[p] = { computed: b[p], src: await origin(c.node, p) };
    c.height = b.height;
    c.pbase = {};
    for (const [w, vals] of Object.entries(b.ps || {})) { c.pbase[w] = {}; for (const [p, v] of Object.entries(vals)) { const src = await origin(c.node, p, false, w); if (src) c.pbase[w][p] = { computed: v, src }; } }
  }
  const ringOf = (key) => evaluate((key) => {
    const el = document.querySelector(`[data-dsxc="${key}"]`); const out = [];
    for (let a = el?.parentElement, i = 0; a && i < 2; a = a.parentElement, i++) for (const w of ['', '::before', '::after']) {
      const q = getComputedStyle(a, w || null); if (w && (q.content === 'none' || q.content === 'normal')) { out.push(null); continue; }
      out.push({ level: i, pseudo: w, label: a.tagName.toLowerCase() + (a.classList.length ? '.' + [...a.classList].slice(0, 2).join('.') : ''), v: ['outline-style', 'outline-width', 'box-shadow', 'background-color'].map((p) => q.getPropertyValue(p)).join('|') });
    }
    return out;
  }, key);
  const force = async (id, classes) => send('CSS.forcePseudoState', { nodeId: id, forcedPseudoClasses: classes });
  const ancestors = (id) => { const out = []; for (let p = parentOf.get(id); p; p = parentOf.get(p)) out.push(p); return out; };
  for (const [state, own, up] of [['hover', ['hover'], ['hover']], ['focus-visible', ['focus', 'focus-visible'], ['focus-within']], ['active', ['active', 'hover'], ['hover']]]) {
    for (const c of marked.comps) {
      const id = nodeOf.get(c.node); if (!id) continue;
      const ups = ancestors(id);
      const ringBefore = state === 'focus-visible' ? await ringOf(c.node.slice(1)) : null;
      await force(id, own); for (const a of ups) await force(a, up);
      await sleep(30);
      const now = (await computedOf('data-dsxc', [c.node.slice(1)]))[c.node.slice(1)];
      matched.delete(id);
      const diff = {};
      for (const p of CPROPS) if (p !== 'height' && now && now[p] !== base[c.node.slice(1)][p]) diff[p] = { computed: now[p], was: base[c.node.slice(1)][p], src: await origin(c.node, p) };
      if (ringBefore) {
        const ringAfter = await ringOf(c.node.slice(1));
        ringAfter.forEach((r, i) => {
          if (!r || r.v === ringBefore[i]?.v) return;
          const [os, ow, bs, bg] = r.v.split('|');
          if ((os !== 'none' && ow !== '0px') || bs !== 'none' || bg !== ringBefore[i]?.v.split('|')[3]) (c.ancestorFocus ??= []).push({ on: `${r.level ? 'grandparent' : 'parent'} ${r.label}${r.pseudo}`, outline: os !== 'none' ? `${ow} ${os}` : null, boxShadow: bs !== 'none' ? bs : null });
        });
      }
      const pdiff = {};
      for (const [w, vals] of Object.entries(now?.ps || {})) for (const [p, v] of Object.entries(vals)) { const was = base[c.node.slice(1)].ps?.[w]?.[p]; if (v !== was) { const src = await origin(c.node, p, false, w); if (src) (pdiff[w] ??= {})[p] = { computed: v, was, src }; } }
      if (Object.keys(pdiff).length) (c.pstates ??= {})[state] = pdiff;
      matched.delete(id);
      await force(id, []); for (const a of ups) await force(a, []);
      if (Object.keys(diff).length) c.states[state] = diff;
    }
  }

  lap('states');
  // ---------- 6. Fixed bars before and after scrolling ----------
  const sKeys = marked.bar.map((b) => b.node.slice(1));
  const top = await computedOf('data-dsxs', sKeys);
  const scrolled = await evaluate(async () => {
    const sc = [document.scrollingElement, ...[...document.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 50)].sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    for (let y = 0; y <= 900; y += 150) { sc.scrollTo(0, y); await new Promise((r) => setTimeout(r, 100)); }
    await new Promise((r) => setTimeout(r, 1500));
    return sc === document.scrollingElement ? 'page' : sc.tagName.toLowerCase() + (sc.id ? '#' + sc.id : '');
  });
  const after = await computedOf('data-dsxs', sKeys);
  for (const b of marked.bar) { matched.delete(nodeOf.get(b.node)); }
  const scrollChanges = [];
  for (const b of marked.bar) {
    const k = b.node.slice(1), was = top[k], now = after[k]; if (!was || !now) continue;
    const diff = {};
    for (const p of CPROPS) if (now[p] !== was[p]) diff[p] = { computed: now[p], was: was[p], src: await origin(b.node, p) };
    const added = String(now.cls).split(/\s+/).filter((x) => x && !String(was.cls).split(/\s+/).includes(x));
    const removed = String(was.cls).split(/\s+/).filter((x) => x && !String(now.cls).split(/\s+/).includes(x));
    if (Object.keys(diff).length || added.length || removed.length) scrollChanges.push({ example: b.example, added, removed, diff });
  }
  inv.components = marked.comps; inv.scroll = { scroller: scrolled, changes: scrollChanges };

  lap('scroll');

  // ---------- 8. Crops of the page itself for summary.html ----------
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTHS[0], height: 900, deviceScaleFactor: 2, mobile: false });
  // let entrance animations finish so nothing is caught at opacity 0; transitions stay off for steady state crops
  await evaluate(() => { const st = document.getElementById('dsx-still'); if (st) st.textContent = '*,*::before,*::after{transition:none!important}'; });
  await sleep(1500);
  const place = (attr, key, nth = 0) => evaluate(async ({ attr, key, nth }) => {
    const el = document.querySelectorAll(`[${attr}="${key}"]`)[nth]; if (!el) return null;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // smooth-scroll scripts keep gliding after a scroll: wait until the element stops moving
    // some start gliding a moment after the scroll, so one still reading is not enough: wait for three in a row
    const settle = async () => { let b = el.getBoundingClientRect(), still = 0; for (let i = 0; i < 48 && still < 3; i++) { await wait(100); const n = el.getBoundingClientRect(); still = Math.abs(n.top - b.top) < 0.5 && Math.abs(n.left - b.left) < 0.5 ? still + 1 : 0; b = n; } return b; };
    // a Set: when <html> itself scrolls it is both the scrolling element and a scroller, and scrolling it twice overshoots
    const scrollers = [...new Set([document.scrollingElement, ...[...document.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 50 && e.clientHeight > innerHeight * 0.5)])];
    // does the crop really show the element? Not when a parent with overflow cuts most of it away,
    // or when something else is painted on top of it (a header, an image, a panel)
    const shown = (el, b) => {
      let v = { l: b.left, t: b.top, r: b.right, b: b.bottom }, mode = getComputedStyle(el).position;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a);
        // an absolute element escapes overflow up to its positioned parent, a fixed one up to a transformed one
        const holds = mode === 'fixed' ? s.transform !== 'none' || s.filter !== 'none' || s.perspective !== 'none' || /paint|layout|strict|content/.test(s.contain)
          : mode === 'absolute' ? s.position !== 'static' || s.transform !== 'none' || s.filter !== 'none' : true;
        if (holds && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) { const c = a.getBoundingClientRect(); v = { l: Math.max(v.l, c.left), t: Math.max(v.t, c.top), r: Math.min(v.r, c.right), b: Math.min(v.b, c.bottom) }; }
        if (holds) mode = s.position === 'absolute' || s.position === 'fixed' ? s.position : 'static';
      }
      v = { l: Math.max(v.l, 0), t: Math.max(v.t, 0), r: Math.min(v.r, innerWidth), b: Math.min(v.b, innerHeight) };
      if ((v.r - v.l) * (v.b - v.t) < b.width * b.height * 0.5 || v.r <= v.l || v.b <= v.t) return 'cut off';
      // elementFromPoint skips pointer-events: none, which text often has: switch it on for the test
      const pe = [...[el, ...el.querySelectorAll('*')]].map((e) => { const o = [e, e.style.getPropertyValue('pointer-events'), e.style.getPropertyPriority('pointer-events')]; e.style.setProperty('pointer-events', 'auto', 'important'); return o; });
      const paints = (t) => { if (t instanceof SVGElement || /^(IMG|VIDEO|CANVAS|PICTURE|IFRAME)$/.test(t.tagName)) return true; const s = getComputedStyle(t), bg = s.backgroundColor; return s.backgroundImage !== 'none' || !(bg === 'transparent' || /,\s*0(\.0+)?\)$|\/\s*0(\.0+)?\)$/.test(bg)); };
      let covered = 0; const by = [];
      for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.7], [0.75, 0.7]]) {
        const t = document.elementFromPoint(v.l + (v.r - v.l) * fx, v.t + (v.b - v.t) * fy);
        if (t && !el.contains(t) && !t.contains(el) && paints(t)) { covered++; by.push(t.tagName.toLowerCase() + (t.classList[0] ? '.' + t.classList[0] : '') + ` "${(t.getAttribute('aria-label') || t.textContent).trim().slice(0, 24)}" at ${Math.round(t.getBoundingClientRect().left)},${Math.round(t.getBoundingClientRect().top)}`); }
      }
      for (const [e, val, pr] of pe) { if (val) e.style.setProperty('pointer-events', val, pr); else e.style.removeProperty('pointer-events'); }
      return covered < 3 ? '' : `covered by ${[...new Set(by)].join(', ')}`;
    };
    // inside a fixed or sticky bar (a header): go to the top, where such bars are shown
    let bar = null; for (let a = el; a && a !== document.body; a = a.parentElement) { const p = getComputedStyle(a).position; if ((p === 'fixed' || p === 'sticky') && a.getBoundingClientRect().height < innerHeight * 0.6) { bar = a; break; } }
    let b;
    if (bar) { for (const s of scrollers) s.scrollTo(0, 0); b = await settle(); }
    // a sticky bar further down the page (a tab bar inside a section) is not on screen at the top: scroll to it instead
    if (bar && (b.bottom <= 0 || b.top >= innerHeight)) bar = null;
    if (!bar) {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      for (let k = 0; k < 5; k++) {
        b = await settle();
        if (b.top >= 0 && (b.bottom <= innerHeight || b.top <= 16)) break;
        const d = b.top - Math.max(16, innerHeight / 2 - b.height / 2);
        for (const s of scrollers) s.scrollBy(0, d);
      }
    }
    // scroll-reveal scripts may not fire on a jump: show the element in its revealed state (opacity only), undone after the crop
    window.__dsxForced = [];
    for (const e of [el, ...el.querySelectorAll('*'), ...(function* () { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) yield a; })()]) {
      if (+getComputedStyle(e).opacity < 1) { window.__dsxForced.push([e, e.style.getPropertyValue('opacity'), e.style.getPropertyPriority('opacity')]); e.style.setProperty('opacity', '1', 'important'); }
    }
    await wait(80); b = el.getBoundingClientRect();
    const why = shown(el, b); if (why) return { rejected: `${why}; element "${(el.getAttribute('aria-label') || el.textContent).trim().slice(0, 24)}" at ${Math.round(b.left)},${Math.round(b.top)}, scrolled ${Math.round(scrollY)}` };
    return b.width > 0 && b.height > 0 && b.bottom > 0 && b.top < innerHeight ? { x: b.left, y: b.top, w: b.width, h: b.height, sx: visualViewport.pageLeft, sy: visualViewport.pageTop } : { rejected: `not on screen after scrolling; element at ${Math.round(b.left)},${Math.round(b.top)}, ${Math.round(b.width)}×${Math.round(b.height)}, scrolled ${Math.round(scrollY)}` };
  }, { attr, key, nth });
  const shoot = async (r, pad, maxW, maxH) => {
    // under 4 px: visually hidden text (screen-reader only), nothing to see
    if (r?.rejected) { lap(`no crop (${r.rejected})`); return null; }
    if (!r) return null;
    if (r.w < 4 || r.h < 4 || r.x < -1 || r.x + r.w > WIDTHS[0] + 1) { lap(`no crop (under 4 px or past the side of the screen: ${Math.round(r.x)},${Math.round(r.y)}, ${Math.round(r.w)}×${Math.round(r.h)})`); return null; }
    const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad);
    // the clip is measured on screen but Chrome reads it in page coordinates, so add the scroll offset
    const clip = { x: x + r.sx, y: y + r.sy, width: Math.min(r.w + pad * 2, maxW, WIDTHS[0] - x), height: Math.min(r.h + pad * 2, maxH, 900 - y), scale: 1 };
    // a crop cut by the edge of the screen shows only a sliver: leave it out
    if (clip.width < 4 || clip.height < 4 || clip.width < Math.min(r.w, maxW) * 0.9 || clip.height < Math.min(r.h, maxH) * 0.9) { lap(`no crop (cut by the edge of the screen: ${Math.round(r.x)},${Math.round(r.y)}, ${Math.round(r.w)}×${Math.round(r.h)})`); return null; }
    const s = await send('Page.captureScreenshot', { format: 'webp', quality: 88, clip, captureBeyondViewport: false });
    return s.result?.data ? { src: 'data:image/webp;base64,' + s.result.data, w: Math.round(clip.width), h: Math.round(clip.height) } : null;
  };
  inv.shots = {};
  const unplace = () => evaluate(() => { for (const [e, v, p] of window.__dsxForced || []) { if (v) e.style.setProperty('opacity', v, p); else e.style.removeProperty('opacity'); } window.__dsxForced = []; });
  for (const t of inv.text.slice(0, CROP_TEXT)) {
    let shot = await shoot(await place('data-dsx', t.node), 6, 1000, 240); await unplace();
    // the example is hidden, covered or cut off: try up to three other elements with the same text style
    for (let i = 0; !shot && i < 4; i++) {
      const other = await evaluate(({ k, node, i }) => { const e = document.querySelectorAll(`[data-dsxk="${k}"]`)[i]; return e && e.dataset.dsx !== node ? [...e.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent.trim()).join(' ').trim().slice(0, 40) : null; }, { k: t.k, node: t.node, i });
      if (other === null) continue;
      shot = await shoot(await place('data-dsxk', t.k, i), 6, 1000, 240); await unplace();
      if (shot) shot.sample = other;
    }
    inv.shots[t.node] = shot;
  }
  for (const c of marked.comps) {
    const k = c.node.slice(1); let id = nodeOf.get(c.node), r = await place('data-dsxc', k), other = null;
    if (r?.rejected) lap(`no crop for ${c.example} (${r.rejected})`);
    // the example is covered or cut off: try other elements of the same look
    for (let i = 0; (!r || r.rejected) && i < 4; i++) {
      await unplace();
      const q = (await send('DOM.querySelector', { nodeId: doc2.result.root.nodeId, selector: `[data-dsxa="${k}-${i}"]` })).result?.nodeId;
      if (!q) break;
      r = await place('data-dsxa', `${k}-${i}`);
      if (r?.rejected) lap(`no crop for ${c.example}, other element ${i + 1} (${r.rejected})`);
      if (r && !r.rejected) { id = q; other = await evaluate((key) => { const e = document.querySelector(`[data-dsxa="${key}"]`); return (e.getAttribute('aria-label') || e.textContent).trim().replace(/\s+/g, ' ').slice(0, 40); }, `${k}-${i}`); }
    }
    if (!id || !r || r.rejected) { inv.shots[c.node] = { default: null, hover: null, 'focus-visible': null, active: null }; await unplace(); continue; }
    const shots = { default: await shoot(r, 12, 1000, 200) };
    for (const [state, own, up] of [['hover', ['hover'], ['hover']], ['focus-visible', ['focus', 'focus-visible'], ['focus-within']], ['active', ['active', 'hover'], ['hover']]]) {
      const ups = ancestors(id); await force(id, own); for (const a of ups) await force(a, up); await sleep(80);
      shots[state] = await shoot(r, 12, 1000, 200);
      await force(id, []); for (const a of ups) await force(a, []);
    }
    if (other !== null) shots.sample = other;
    inv.shots[c.node] = shots; await unplace();
  }
  lap('crops');
  mkdirSync(outDir, { recursive: true });
  const evidence = { url, date: new Date().toISOString(), widths: WIDTHS, ...inv };
  writeFileSync(join(outDir, 'tokens.css'), format(evidence));
  writeFileSync(join(outDir, 'components.css'), formatComponents(evidence));
  const { shots, sum, ...rest } = evidence; writeFileSync(join(outDir, 'evidence.json'), JSON.stringify({ ...rest, sum }, null, 1));
  writeFileSync(join(outDir, 'summary.html'), formatSummary(evidence));
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(digest(evidence), null, 1));
  console.log(`read through DevTools ${inv.readViaDevTools}, text styles ${inv.text.length}, text colours ${inv.color.length}, backgrounds ${inv.bg.length}, custom properties ${inv.vars.length}, blocked sheets ${inv.blocked.length}`);
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  console.error(e.message); process.exitCode = 1;
} finally { await cleanup(); }


// ---------- 4. tokens.css: every value with where it came from ----------
function format(ev) {
  const W = ev.widths;
  const file = (u) => (u || '?').split('/').pop().split('?')[0];
  const short = (sel) => (sel.length > 70 ? sel.slice(0, 67) + '…' : sel);
  const rootVal = new Map(ev.vars.map((v) => [v.name, v.computed]));
  const resolved = (v) => { const m = (v || '').match(/^var\((--[\w-]+)[^)]*\)$/); return m && rootVal.get(m[1]) ? ` = ${rootVal.get(m[1])}` : ''; };
  const src = (s) => !s ? 'source not found' : (s.value && resolved(s.value) ? `${resolved(s.value).slice(3)} · ` : '') + (s.sheet === 'inline' ? `style attribute in the HTML${s.inherited ? ' (inherited)' : ''}` : s.sheet === 'browser default' ? `browser default for \`${short(s.selector)}\`${s.inherited ? ' (inherited)' : ''}` : `${s.inherited ? 'inherited from ' : ''}\`${short(s.selector)}\` in ${file(s.sheet)}${s.media ? ` @media ${s.media}` : ''}${s.via ? ` (via ${s.via})` : ''}`) + (s.important ? ', marked !important' : '');
  const norm = (v) => { v = (v || '').toLowerCase().trim(); const m = v.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/); return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : v; };
  const pct = (w, total) => `${((100 * w) / total).toFixed(w / total < 0.01 ? 1 : 0)}%`;
  const px = (v) => (isNaN(parseFloat(v)) ? `${v}` : `${+parseFloat(v).toFixed(1)}`); // `normal` line height stays a word
  const GLOBAL = /(^|,)\s*(:root|html|body)\s*($|,)/;
  const isGlobal = (v) => v.decl.some((d) => GLOBAL.test(d.selector) && !d.media);
  // variables whose px value equals the given px at every width
  const sameAs = (pxAt) => Object.keys(ev.varPx[W[0]] || {}).filter((n) => W.every((w) => pxAt[w] != null && Math.abs(ev.varPx[w][n] - pxAt[w]) < 0.06));
  const L = [];
  L.push(`/* Design tokens read from ${ev.url} (${ev.title})`);
  L.push(` * ${ev.date.slice(0, 10)} · measured at ${W.join(', ')} px wide · colours, text styles, corners and shadows cite the CSS rule that sets them; spacing is measured.`);
  L.push(` * The site's own variable names are kept. Names given by dsx: --text-* (after the selector that sets the size), --font-family*, --radius*, --shadow*, and --color-<hex> for colours no variable holds. */`);
  L.push(':root {');

  // ---- Colours
  const colourVars = new Map();
  for (const v of ev.vars) { const c = v.hex || norm(v.computed); if (/^#[0-9a-f]{6}$/.test(c)) { if (!colourVars.has(c)) colourVars.set(c, []); colourVars.get(c).push(v); } }
  const used = new Map();
  const role = (hex, r) => { if (!used.has(hex)) used.set(hex, []); used.get(hex).push(r); };
  const tTotal = ev.colorTotal, bTotal = ev.bgTotal;
  const share = new Map(); const sum = (list, total, label) => { const m = new Map(); for (const c of list) { const h = c.key.split(' ')[0]; const e = m.get(h) || { w: 0, alpha: new Set(), inline: 0 }; e.w += c.weight; if (c.key.includes('@')) e.alpha.add(c.key.split('@')[1]); e.inline += c.inline || 0; m.set(h, e); } for (const [h, e] of m) { const sh = share.get(h) || { text: 0, background: 0 }; sh[label] = e.w / total; share.set(h, sh); } for (const [h, e] of m) role(h, `${label} ${pct(e.w, total)}${e.alpha.size ? ` (also at opacity ${[...e.alpha].join(', ')})` : ''}${e.inline >= e.w * 0.999 ? ' (all of it set by style attributes in the HTML)' : e.inline > e.w * 0.05 ? ` (${pct(e.inline, e.w)} of it set by style attributes in the HTML)` : ''}`); };
  sum(ev.color, tTotal, 'text'); sum(ev.bg, bTotal, 'background');
  L.push('  /* ---- Colours on the page (share of text characters / of painted background area) */');
  const loose = [], scopedOut = []; ev.sum = { colours: [], type: [], spacing: [], components: [] };
  const scopedVar = (hex) => {
    for (const c of [...ev.color, ...ev.bg]) {
      if (c.key.split(' ')[0] !== hex) continue;
      for (const m of (c.src?.value || '').matchAll(/var\((--[\w-]+)/g)) {
        const v = ev.vars.find((x) => x.name === m[1]); const d = v?.decl.find((x) => norm(x.value) === hex);
        if (d) return { v, d };
      }
    }
    return null;
  };
  for (const [hex, roles] of used) {
    const sh = share.get(hex) || { text: 0, background: 0 };
    const fits = (n) => sh.text >= sh.background ? /text|fg|foreground|ink|body|copy|font|label|heading/i.test(n) && !/bg|background|focus|border/i.test(n) : /background|bg|surface|fill|canvas|page/i.test(n) && !/text|focus|border/i.test(n);
    const vs = (colourVars.get(hex) || []).sort((a, b) => fits(b.name) - fits(a.name) || b.uses - a.uses);
    if (!vs.length) {
      // no variable holds it at :root, but the rule that paints it reads one (var(--x)) that a section sets to this colour
      const sc = scopedVar(hex);
      if (sc) {
        ev.sum.colours.push({ hex, name: sc.v.name, declared: sc.d.value, scope: sc.d.selector, aliases: [], use: roles.join('; '), share: Math.max(sh.text, sh.background) });
        scopedOut.push([sc.d, `    ${sc.v.name}: ${sc.d.value}; /* ${roles.join('; ')} · \`${short(sc.d.selector || '?')}\` in ${file(sc.d.href)} */`]);
        continue;
      }
      loose.push([hex, roles]); continue;
    }
    const [main, ...aliases] = vs;
    ev.sum.colours.push({ hex, name: main.name, declared: main.decl[0].value, aliases: aliases.map((a) => a.name), use: roles.join('; '), share: Math.max(sh.text, sh.background) });
    L.push(`  ${main.name}: ${main.decl[0].value}; /* ${norm(main.decl[0].value) === hex ? '' : hex + ' · '}${roles.join('; ')} · \`${short(main.decl[0].selector || '?')}\` in ${file(main.decl[0].href)}${aliases.length ? ` · same value: ${aliases.map((a) => a.name).join(', ')}` : ''} */`);
  }
  for (const [hex, roles] of loose) {
    const ex = [...ev.color, ...ev.bg].find((c) => c.key.split(' ')[0] === hex);
    ev.sum.colours.push({ hex, name: null, declared: hex, aliases: [], use: roles.join('; '), share: Math.max((share.get(hex) || {}).text || 0, (share.get(hex) || {}).background || 0) });
    L.push(`  --color-${hex.slice(1).replace(/ @/, '-a')}: ${hex.replace(/ @.*/, '')}; /* no variable holds it · ${roles.join('; ')} · ${src(ex?.src)} */`);
  }
  const unseen = [...colourVars].filter(([hex]) => !used.has(hex)).map(([, vs]) => vs[0].name);
  if (unseen.length) L.push(`  /* Defined but not on this page: ${unseen.join(', ')} */`);

  // ---- Typography, grouped by the rule that sets the size
  const chars = ev.text.reduce((a, t) => a + t.weight, 0);
  const groups = new Map();
  for (const t of ev.text) {
    const s = t.src['font-size'];
    const k = `${s?.selector || t.example}|${t.at[W[0]]?.size}|${t.src['line-height']?.value}`;
    if (!groups.has(k)) groups.set(k, { items: [], chars: 0, count: 0 });
    const g = groups.get(k); g.items.push(t); g.chars += t.weight; g.count += t.count;
  }
  const roles = [...groups.values()].filter((g) => g.chars / chars >= 0.003 || g.count >= 3)
    .sort((a, b) => parseFloat(b.items[0].at[W[0]]?.size) - parseFloat(a.items[0].at[W[0]]?.size) || b.chars - a.chars);
  const pChars = (g) => g.items.filter((t) => /^p[.\s]|^p$/.test(t.example)).reduce((a, t) => a + t.weight, 0);
  const small = roles.filter((g) => parseFloat(g.items[0].at[W[0]]?.size) <= 20);
  const bodyGroup = small.sort((a, b) => pChars(b) - pChars(a) || b.chars - a.chars)[0];
  const names = new Map();
  const isHash = (c) => /^(css|sc|jsx|emotion|svelte)-[\w]{4,}$/i.test(c) || /__[\w-]{5,}$/.test(c) || (/\d/.test(c) && /^[a-z0-9_]{5,10}$/i.test(c));
  const slug = (x) => x.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/-{3,}/g, '--').replace(/^-+|-+$/g, '').toLowerCase();
  const nameOf = (g) => {
    const sel = g.items[0].src['font-size']?.selector || '';
    if (/^\s*(html|body|:root)\s*$/.test(sel)) return 'body';
    const h = sel.match(/(?:^|[\s,.])(h[1-6](?:-big)?)(?=$|[\s,.:])/i);
    if (h) return h[1].toLowerCase();
    const first = sel.split(',')[0];
    const id = first.match(/#([\w-]+)/); if (id && !isHash(id[1])) return slug(id[1].replace(/_/g, '-'));
    const cls = [...first.matchAll(/\.((?:[\w-]|\\.)+)/g)].map((m) => m[1].replace(/\\(.)/g, '$1')).filter((c) => !isHash(c)).pop();
    if (cls) return slug(cls.replace(/^js-/, ''));
    const own = (g.items[0].cls || []).filter((c) => !isHash(c));
    const pick = own.find((c) => !/-root$/.test(c)) || own[0];
    if (pick) return slug(pick.replace(/^Mui/, ''));
    return g.items[0].example.split('.')[0];
  };
  L.push('');
  L.push('  /* ---- Type */');
  const fams = new Map(); for (const t of ev.text) { const f = t.src['font-family']; if (f) fams.set(f.value, f); }
  const famNames = new Map();
  for (const [v, s] of fams) { const f0 = v.split(',')[0].trim(); const vn = v.match(/var\(--([\w-]+)/); let n = fams.size > 1 ? '-' + slug((vn ? (vn[1].replace(/^default-|-?font-family$/g, '') || vn[1]) : f0).replace(/["']/g, '')) : ''; const k = famNames.get(n) || 0; famNames.set(n, k + 1); if (k) n += `-${k + 1}`; L.push(`  --font-family${n}: ${v}; /* ${src(s)} */`); }
  const mediaOut = new Map(); const noMedia = [];
  // One property of one text style across the widths: the default for :root, the rest per media query.
  const varsByName = new Map(ev.vars.map((v) => [v.name, v]));
  const seenVarMedia = new Set();
  // a value that is var(--x), where --x itself is redefined inside media queries: list those definitions too
  const varMedia = (value, name) => {
    const m = (value || '').match(/^var\((--[\w-]+)/); const v = m && varsByName.get(m[1]); if (!v) return;
    for (const d of v.decl) {
      if (!d.media || seenVarMedia.has(`${d.media}|${v.name}|${d.value}`)) continue;
      seenVarMedia.add(`${d.media}|${v.name}|${d.value}`);
      if (!mediaOut.has(d.media)) mediaOut.set(d.media, []);
      mediaOut.get(d.media).push(`    ${v.name}: ${d.value}; /* the site redefines this variable here (\`${short(d.selector)}\` in ${file(d.href)}); ${name} uses it */`);
    }
  };
  const across = (t, p, name, fallback) => {
    const seen = new Map();
    for (const w of W) { if (!t.at[w]?.shown) continue; const s = t.declAt?.[w]?.[p]; if (!s) continue; const k = `${s.value}|${s.media || ''}|${s.selector}`; if (!seen.has(k)) seen.set(k, { s, widths: [] }); seen.get(k).widths.push(w); }
    const list = [...seen.values()];
    if (list.length < 2) { varMedia(fallback?.value, name); return fallback; }
    const def = list.find((e) => !e.s.media) || list[0];
    varMedia(def.s.value, name);
    for (const e of list) {
      if (e === def || e.s.value === def.s.value) continue;
      const line = `    ${name}: ${e.s.value}; /* ${src(e.s)} · in effect at ${e.widths.join(', ')} px */`;
      if (e.s.media) { if (!mediaOut.has(e.s.media)) mediaOut.set(e.s.media, []); mediaOut.get(e.s.media).push(line); }
      else noMedia.push(`/* ${name}: ${e.s.value} at ${e.widths.join(', ')} px, from ${src(e.s)}: no media query sets it (a class or script changes it) */`);
    }
    return def.s;
  };
  for (const g of roles) {
    let n = nameOf(g); const k = names.get(n) || 0; names.set(n, k + 1); if (k) n += `-${k + 1}`;
    const t = g.items.sort((a, b) => b.weight - a.weight)[0];
    const sizeAt = Object.fromEntries(W.map((w) => [w, t.at[w]?.shown ? parseFloat(t.at[w].size) : null]));
    const sizes = W.map((w) => (t.at[w]?.shown ? `${w}: ${px(t.at[w].size)}/${px(t.at[w].lh)}` : `${w}: not shown`)).join(' · ');
    const eq = sameAs(sizeAt).filter((v) => /font|text|type|size|fluid|h[1-6]|head|title|body/i.test(v) && v !== (t.src['font-size']?.value.match(/var\((--[\w-]+)/) || [])[1]);
    L.push(`  /* ${n} · "${t.sample}" · ${pct(g.chars, chars)} of text · size/line-height px at ${sizes} */`);
    const fs = across(t, 'font-size', `--text-${n}-size`, t.src['font-size']); const lh = across(t, 'line-height', `--text-${n}-line-height`, t.src['line-height']);
    // no rule found: write what the page measures, and say so (never `undefined`)
    const measured = (v) => (v && !isNaN(parseFloat(v)) ? `${px(v)}px` : v);
    L.push(fs ? `  --text-${n}-size: ${fs.value}; /* ${src(fs)}${eq.length ? ` · equals ${eq.join(', ')}` : ''} */` : `  --text-${n}-size: ${measured(t.at[W[0]]?.size)}; /* the size measured on the page: no rule for it was found${eq.length ? ` · equals ${eq.join(', ')}` : ''} */`);
    const lhNow = t.at[W[0]]?.lh;
    L.push(lh ? `  --text-${n}-line-height: ${lh.value}; /* ${src(lh)} */` : lhNow === 'normal' || !lhNow ? `  --text-${n}-line-height: normal; /* no rule sets it: the browser's default, about 1.2 times the size depending on the font */` : `  --text-${n}-line-height: ${measured(lhNow)}; /* the line height measured on the page: no rule for it was found */`);
    // weights: the theme's own, then what editors set inline
    const css = new Map(), inline = new Map();
    for (const it of g.items) {
      const w = it.src['font-weight'];
      if (w?.sheet === 'inline') { inline.set(w.value, (inline.get(w.value) || 0) + it.count); const c = it.src['font-weight-css']; if (c) css.set(c.value, c); }
      else if (w) css.set(w.value, w);
    }
    // the weight of the group's main text (its computed value when no rule sets it), not of another member of the group
    // (a style attribute sets it: the stylesheet's weight, with the attributes listed after)
    let cs = t.src['font-weight']?.sheet === 'inline' ? t.src['font-weight-css'] : t.src['font-weight'], cw = cs?.value ?? t.key.split(' | ')[2];
    const wd = across(t, 'font-weight', `--text-${n}-weight`, null); if (wd) [cw, cs] = [wd.value, wd];
    L.push(`  --text-${n}-weight: ${cw ?? 'normal'}; /* ${cs ? src(cs) : 'browser default'}${inline.size ? ` · in the HTML, style attributes set ${[...inline].map(([v, c]) => `${v} (${c}×)`).join(', ')}` : ''} */`);
    const ls = across(t, 'letter-spacing', `--text-${n}-letter-spacing`, t.src['letter-spacing']); if (ls && !/^(normal|0(px)?)$/.test(ls.value)) L.push(`  --text-${n}-letter-spacing: ${ls.value}; /* ${src(ls)} */`);
    const tt = t.src['text-transform']; if (tt && tt.value !== 'none') L.push(`  --text-${n}-transform: ${tt.value}; /* ${src(tt)} */`);
    ev.sum.type.push({ name: n, node: t.node, sample: t.sample, share: pct(g.chars, chars), at: W.map((w) => [w, t.at[w]?.shown ? `${px(t.at[w].size)}/${px(t.at[w].lh)}` : null]), size: fs ? fs.value : t.at[W[0]]?.size ?? null, lh: lh ? lh.value : !lhNow || lhNow === 'normal' ? 'normal' : lhNow, weight: cw ?? 'normal', family: (t.src['font-family']?.value || '').split(',')[0].replace(/["']/g, ''), ls: ls && !/^(normal|0(px)?)$/.test(ls.value) ? ls.value : null, transform: tt && tt.value !== 'none' ? tt.value : null, ...(() => { const k = t.key.split(' | '), w = cw ?? 'normal', l = ls && !/^(normal|0(px)?)$/.test(ls.value) ? ls.value : null; const open = (v, c) => v && c && v !== c && /var\(|inherit|calc\(|env\(|initial|unset/.test(v); return { ...(open(String(w), k[2]) ? { weightComputed: k[2] } : {}), ...(open(l, k[4]) ? { lsComputed: k[4] } : {}) }; })() });
  }

  // ---- Global variables (spacing, type scale and others), with px at each width
  L.push('');
  L.push(`  /* ---- Other variables set on :root, html or body · px at ${W.join(' / ')} wide · uses = times the CSS references it */`);
  const globals = ev.vars.filter((v) => isGlobal(v) && !v.hex && !colourVars.has(norm(v.computed)));
  for (const v of globals) {
    const d = v.decl.find((x) => GLOBAL.test(x.selector) && !x.media);
    const at = ev.varPx[W[0]]?.[v.name] != null ? ` · ${W.map((w) => px(ev.varPx[w][v.name])).join(' / ')} px` : '';
    L.push(`  ${v.name}: ${d.value}; /* ${v.uses ? `uses ${v.uses}` : 'not referenced'}${at} · \`${d.selector}\` in ${file(d.href)} */`);
  }
  const local = ev.vars.filter((v) => !isGlobal(v));
  if (local.length) L.push(`  /* ${local.length} more variables are set inside components (for example ${local.slice(0, 3).map((v) => `${v.name} on \`${short(v.decl[0].selector)}\``).join(', ')}); see evidence.json */`);

  // ---- Spacing in use at the first width, matched to the variables
  L.push('');
  L.push(`  /* ---- Spacing in use at ${W[0]} px (value: elements), = a variable with the same px value at every width where one exists */`);
  const byKind = new Map();
  for (const s of ev.space) { const [kind, v] = s.key.split(' '); if (!byKind.has(kind)) byKind.set(kind, []); byKind.get(kind).push([+v, s.count]); }
  for (const [kind, list] of byKind) {
    const top = list.filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 12).sort((a, b) => a[0] - b[0]);
    ev.sum.spacing.push({ kind, values: top });
    const lab = top.map(([v, c]) => { const m = Object.keys(ev.varPx[W[0]] || {}).filter((n) => Math.abs(ev.varPx[W[0]][n] - v) < 0.06); return `${v}px ×${c}${m.length ? ` (= ${m.slice(0, 2).join(', ')}?)` : ''}`; });
    L.push(`  /* ${kind}: ${lab.join(' · ')} */`);
  }

  // ---- Radius and shadow
  L.push('');
  L.push('  /* ---- Corners and shadows on visible elements */');
  if (!ev.radius.length) L.push('  /* no border-radius */');
  ev.radius.forEach((r, i) => L.push(`  --radius${ev.radius.length > 1 ? '-' + (i + 1) : ''}: ${r.src?.value || r.key}; /* ${r.count}× · e.g. ${r.example} · ${src(r.src)} */`));
  if (!ev.shadow.length) L.push('  /* no box-shadow */');
  ev.shadow.forEach((r, i) => L.push(`  --shadow${ev.shadow.length > 1 ? '-' + (i + 1) : ''}: ${r.src?.value || r.key}; /* ${r.count}× · e.g. ${r.example} · ${src(r.src)} */`));
  L.push('}');
  // colours a variable takes only inside a section of the page: the site's own rule, with its selector
  if (scopedOut.length) L.push('', '/* Colours that a variable takes only inside part of the page: the rule that sets it there */');
  for (const [d, line] of scopedOut) L.push(...(d.media ? [`@media ${d.media} {`, `  ${d.selector} {`, '  ' + line, '  }', '}'] : [`${d.selector} {`, line.slice(2), '}']));
  const firstPx = (q) => { const m = q.match(/([\d.]+)(px|em|rem)/); return m ? parseFloat(m[1]) * (m[2] === 'px' ? 1 : 16) : 0; };
  const order = [...mediaOut.keys()].sort((a, b) => (/min-width/.test(a) - /min-width/.test(b)) || (/min-width/.test(a) ? firstPx(a) - firstPx(b) : firstPx(b) - firstPx(a)));
  if (order.length) L.push('', '/* Text sizes that change at a breakpoint: each block is the media query of the rule that sets the value */');
  for (const q of order) L.push(`@media ${q} {`, '  :root {', ...mediaOut.get(q), '  }', '}');
  if (noMedia.length) L.push('', ...noMedia);

  L.push('');
  L.push('/* Breakpoints in the CSS: media query (px at 16px root) — blocks */');
  const toPx = (q) => q.replace(/([\d.]+)em/g, (_, n) => `${_} = ${Math.round(n * 16)}px`);
  for (const m of ev.media.sort((a, b) => b.n - a.n)) L.push(`/*   ${toPx(m.q)} — ${m.n} */`);
  if (ev.blocked.length) L.push(`/* Not readable (cross-origin stylesheets): ${ev.blocked.join(', ')} */`);
  return L.join('\n') + '\n';
}

// ---------- 7. components.css: each component, its states and the scrolled header ----------
function formatComponents(ev) {
  const file = (u) => (u || '?').split('/').pop().split('?')[0];
  const short = (sel) => (sel.length > 60 ? sel.slice(0, 57) + '…' : sel);
  const where = (s) => (s.sheet === 'inline' ? 'style attribute' : s.sheet === 'browser default' ? `browser default for \`${short(s.selector)}\`` : `${s.inherited ? 'inherited from ' : ''}\`${short(s.selector)}\` in ${file(s.sheet)}${s.media ? ` @media ${s.media}` : ''}`) + (s.important ? ', marked !important' : '');
  const OUTLINE = /^outline-(width|color|offset)$/, BORDER = /^border-top-(style|color)$/;
  // keep declarations an author wrote; drop border and outline parts that draw nothing
  const clean = (props, ctx) => Object.fromEntries(Object.entries(props).filter(([p, v]) => {
    if (!v.src) return false;
    if (p === 'transform' && v.src.sheet === 'inline') return false;
    if (OUTLINE.test(p) && (ctx['outline-style'] || 'none') === 'none') return false;
    if (BORDER.test(p) && (ctx['border-top-width'] || '0px') === '0px') return false;
    return true;
  }));
  const lines = (props, indent) => {
    const out = new Map();
    for (const [p, v] of Object.entries(props)) {
      const s = v.src, own = !s.inherited;
      const name = own ? (s.via || p) : p, value = own ? s.value : v.computed;
      const k = `${name}:${value}`; if (out.has(k)) continue;
      out.set(k, `${indent}${name}: ${value}; /* ${where(s)}${own && s.value !== v.computed ? ` · ${v.computed}` : ''}${v.was !== undefined ? ` · was ${v.was}` : ''} */`);
    }
    return [...out.values()];
  };
  const ctxOf = (c, diff = {}) => { const x = {}; for (const p of ['outline-style', 'border-top-width']) x[p] = diff[p]?.computed ?? c.base[p]?.computed; return x; };
  // a state change that only follows another (currentcolor) or repeats the base rule is not a separate declaration
  const stateOf = (c, diff) => clean(Object.fromEntries(Object.entries(diff).filter(([p, v]) => !(c.base[p]?.src && v.src && c.base[p].src.selector === v.src.selector && c.base[p].src.value === v.src.value))), ctxOf(c, diff));
  // merge components whose declarations are the same and differ only in resolved colours: variants
  const groups = new Map();
  for (const c of ev.components) {
    const b = clean(c.base, ctxOf(c));
    const decl = JSON.stringify(Object.entries(b).map(([p, v]) => [p, v.src.inherited ? v.computed : v.src.value, v.src.selector]));
    const states = JSON.stringify(c.pstates || {}, (k, v) => (k === 'computed' || k === 'was' ? undefined : v)) + JSON.stringify(Object.fromEntries(Object.entries(c.states).map(([st, d]) => [st, Object.entries(stateOf(c, d)).map(([p, v]) => [p, v.src.value, v.src.selector])])));
    const k = `${c.example}|${decl}|${states}`;
    if (!groups.has(k)) groups.set(k, { c, b, variants: [] });
    groups.get(k).variants.push(c);
  }
  const L = [`/* Components and their states, read from ${ev.url}`, ` * ${ev.date.slice(0, 10)} · ${ev.widths[0]} px wide · hover, focus-visible and active forced in Chrome · values as the CSS declares them, resolved value after it.`, ` * Selectors are the example element's tag and classes; each comment names the rule that sets the value. */`];
  for (const { c, b, variants } of groups.values()) {
    const n = variants.reduce((a, v) => a + v.count, 0);
    const sumC = { example: c.example, count: n, samples: variants.map((v) => v.sample).filter(Boolean).slice(0, 3), node: c.node, variants: variants.map((v) => v.node), states: [], focus: null }; ev.sum.components.push(sumC);
    L.push('', `/* ${c.example} · ${n}× on the page · e.g. ${variants.map((v) => `"${v.sample}"`).slice(0, 3).join(', ')} · ${c.size} px */`);
    if (variants.length > 1) L.push(`/* ${variants.length} colour variants (text / background): ${variants.map((v) => `${v.base.color?.computed || '?'} / ${v.base['background-color']?.computed || 'none'}`).join(' · ')} */`);
    L.push(`${c.example} {`, ...lines(b, '  '), '}');
    const pclean = (props) => clean(props, { 'outline-style': props['outline-style']?.computed, 'border-top-width': '0px' });
    for (const [w, props] of Object.entries(c.pbase || {})) { const x = pclean(props); if (Object.keys(x).length) L.push(`${c.example}::${w} {`, ...lines(x, '  '), '}'); }
    const shown = {};
    for (const state of ['hover', 'focus-visible', 'active']) if (c.states[state] || c.pstates?.[state]) shown[state] = stateOf(c, c.states[state] || {});
    for (const [state, d] of Object.entries(shown)) {
      const ps = (st) => JSON.stringify(Object.entries(c.pstates?.[st] || {}).map(([w, x]) => [w, lines(x, '')]));
      if (state === 'active' && JSON.stringify(lines(d, '')) === JSON.stringify(lines(shown.hover || {}, '')) && ps('active') === ps('hover')) { L.push(`/* :active looks the same as :hover */`); sumC.activeSameAsHover = true; continue; }
      sumC.states.push({ state, lines: [...lines(d, ''), ...Object.entries(c.pstates?.[state] || {}).flatMap(([w, x]) => lines(x, `::${w} `))] });
      if (Object.keys(d).length) L.push(`${c.example}:${state} {`, ...lines(d, '  '), '}');
      for (const [w, props] of Object.entries(c.pstates?.[state] || {})) { const x = pclean({ ...Object.fromEntries(Object.entries(c.pbase?.[w] || {})), ...props }); const only = Object.fromEntries(Object.entries(x).filter(([k]) => props[k])); if (Object.keys(only).length) L.push(`${c.example}:${state}::${w} {`, ...lines(only, '  '), '}'); }
    }
    // focus: is anything visible left?
    const f = c.states['focus-visible'] || {};
    const os = f['outline-style']?.computed ?? c.base['outline-style']?.computed ?? 'none', ow = f['outline-width']?.computed ?? c.base['outline-width']?.computed ?? '0px';
    const visibleFocus = (os !== 'none' && ow !== '0px') || ['color', 'background-color', 'box-shadow', 'text-decoration-line', 'border-top-color'].some((p) => f[p]) || Object.values(c.pstates?.['focus-visible'] || {}).some((x) => (x['outline-style']?.computed || 'none') !== 'none' || x['box-shadow'] || x['background-color'] || x.opacity);
    sumC.focus = visibleFocus ? 'shown' : c.ancestorFocus?.length ? `drawn on the ${c.ancestorFocus[0].on}` : 'none';
    if (!visibleFocus && c.ancestorFocus?.length) L.push(`/* keyboard focus is drawn on the ${c.ancestorFocus.map((a) => `${a.on} (${[a.outline && 'outline ' + a.outline, a.boxShadow && 'box-shadow ' + a.boxShadow].filter(Boolean).join(', ') || 'background change'})`).join(' and ')}, via :focus-within */`);
    else if (!visibleFocus) L.push(`/* keyboard focus shows nothing: no outline${f['outline-width']?.src || f['outline-style']?.src ? ` (removed by ${where((f['outline-width'] || f['outline-style']).src)})` : ''} and no other change on :focus-visible, on the element, its ::before/::after or its two nearest ancestors */`);
    if (!Object.keys(c.states).length && !Object.keys(c.pstates || {}).length) L.push(`/* no change on hover, focus or active */`);
  }
  L.push('', `/* ---- Fixed or sticky bars after scrolling 900 px (${ev.scroll.scroller} scrolls) */`);
  let js = 0; const out = [];
  for (const s of ev.scroll.changes) {
    const d = Object.fromEntries(Object.entries(s.diff).filter(([p, v]) => { if (p === 'transform' && v.src?.sheet === 'inline') { js++; return false; } return v.src; }));
    if (!Object.keys(d).length && !s.added.length && !s.removed.length) continue;
    const cls = [s.added.length ? `class added: ${s.added.join(' ')}` : '', s.removed.length ? `class removed: ${s.removed.join(' ')}` : ''].filter(Boolean).join(' · ');
    out.push(`/* ${s.example}${cls ? ' · ' + cls : ''} */`);
    if (Object.keys(d).length) out.push(`${s.example}${s.added.length ? '.' + s.added.join('.') : ''} {`, ...lines(d, '  '), '}');
  }
  L.push(...(out.length ? out : ['/* no style or class changes on scroll */']));
  if (js) L.push(`/* ${js} elements move by a script-set transform while scrolling (smooth or parallax scrolling); not listed */`);
  return L.join('\n') + '\n';
}

// font faces grouped by family: families the page loaded first, faces by weight
// contrast pairs worth showing: those above half a percent of text, and every one below the WCAG AA minimum
// (WCAG compares the ratio unrounded, 4.499:1 fails 4.5:1; it is shown rounded down to one decimal)
function contrastPairs(ev) {
  const c = ev.contrast || { pairs: [], measured: 0, onPicture: 0 }, all = c.measured + c.onPicture || 1;
  const pct = (n) => { const p = (100 * n) / all; return `${p >= 1 ? Math.round(p) : p.toFixed(1)}%`; };
  const pairs = c.pairs.map((p) => ({ ...p, largeTextOnly: !p.normalChars, aa: p.ratio >= (p.normalChars ? 4.5 : 3), share: pct(p.chars), part: p.chars / all }))
    .filter((p) => p.part >= 0.005 || !p.aa).slice(0, 30);
  return { pairs, onPicture: pct(c.onPicture), left: c.pairs.length - pairs.length };
}

function fontFamilies(ev) {
  const fam = new Map();
  for (const f of ev.fonts || []) { if (!fam.has(f.family)) fam.set(f.family, []); fam.get(f.family).push(f); }
  return [...fam].map(([family, faces]) => ({ family, faces: faces.sort((a, b) => parseFloat(a.weight) - parseFloat(b.weight) || (a.style !== 'normal') - (b.style !== 'normal') || a.style.localeCompare(b.style)) }))
    .sort((a, b) => b.faces.some((f) => f.loaded) - a.faces.some((f) => f.loaded) || a.family.localeCompare(b.family));
}

// ---------- summary.json: summary.html as data, small enough for an AI agent to read whole ----------
function digest(ev) {
  const S = ev.sum;
  return {
    url: ev.url, title: ev.title, date: ev.date.slice(0, 10), widths: ev.widths,
    colours: [...S.colours].sort((a, b) => b.share - a.share).map(({ hex, name, declared, scope, use }) => ({ hex, variable: name, declared: name ? declared : null, ...(scope ? { scope } : {}), use })),
    type: S.type.map(({ name, node, family, weight, weightComputed, size, lh, ls, lsComputed, transform, at, share, sample }) => ({ name: `--text-${name}`, picture: !!ev.shots[node], ...(ev.shots[node]?.sample ? { pictureShows: ev.shots[node].sample } : {}), family, weight, ...(weightComputed ? { weightComputed } : {}), size, lineHeight: lh, letterSpacing: ls, ...(lsComputed ? { letterSpacingComputed: lsComputed } : {}), transform, px: Object.fromEntries(at.map(([w, v]) => [w, v ? { size: +v.split('/')[0], lineHeight: isNaN(+v.split('/')[1]) ? null : +v.split('/')[1] } : null])), share, sample })),
    components: S.components.map(({ example, node, count, samples, focus, activeSameAsHover, states }) => ({ example, count, samples, picture: !!ev.shots[node]?.default, ...(ev.shots[node]?.sample !== undefined ? { pictureShows: ev.shots[node].sample } : {}), keyboardFocus: focus, activeSameAsHover: !!activeSameAsHover, states: Object.fromEntries(states.map((x) => [x.state, x.lines.map((l) => l.split(' /*')[0].trim())])) })),
    spacing: Object.fromEntries(S.spacing.map((k) => [k.kind, k.values.map(([px, elements]) => ({ px, elements }))])),
    radius: ev.radius.map((r) => ({ value: r.src?.value || r.key, count: r.count })),
    shadows: ev.shadow.map((r) => ({ value: r.src?.value || r.key, count: r.count })),
    contrast: (({ pairs, onPicture }) => ({ pairs: pairs.map(({ text, background, ratio, aa, largeTextOnly, share, sample }) => ({ text, background, ratio: Math.floor(ratio * 10) / 10, aa, ...(largeTextOnly ? { largeTextOnly } : {}), share, sample })), notMeasured: onPicture }))(contrastPairs(ev)),
    fonts: fontFamilies(ev).map(({ family, faces }) => ({ family, faces: faces.map(({ weight, style, loaded, file }) => ({ weight, style, loaded, file })) })),
    mediaQueries: ev.media.filter((m) => /width/.test(m.q)).sort((a, b) => b.n - a.n).map((m) => ({ query: m.q, blocks: m.n })),
  };
}

// ---------- 9. summary.html: the design system at a glance ----------
function formatSummary(ev) {
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const img = (s, alt) => s ? `<img src="${s.src}" width="${s.w}" height="${s.h}" alt="${esc(alt)}">` : s === undefined ? `<p class="muted">no image: only the ${CROP_TEXT} most used text styles are cropped</p>` : '<p class="muted">no image: the element is hidden, covered by another element, off screen or cut off (visually hidden text, a carousel or a closed menu)</p>';
  const decl = (line) => esc(line.split(' /*')[0]);
  const S = ev.sum, W = ev.widths;
  const sameColour = (d, hex) => { d = d.toLowerCase().trim(); const m = d.match(/^rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)\)$/); if (m) d = '#' + m.slice(1, 4).map((n) => (+n).toString(16).padStart(2, '0')).join(''); return d.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3') === hex; };
  const swatch = (c) => `
      <li>
        <span class="chip" style="background:${esc(c.hex.split(' ')[0])}"></span>
        <code>${esc(c.name || 'no variable')}</code>
        <span>${esc(c.hex)}${c.name && !sameColour(c.declared, c.hex) ? ` · ${esc(c.declared)}` : ''}${c.scope ? ` · inside <code>${esc(c.scope)}</code>` : ''}</span>
        <span class="muted">${esc(c.use)}</span>
      </li>`;
  const MAIN = 0.005;
  S.colours.sort((a, b) => b.share - a.share);
  const colours = S.colours.filter((c) => c.share >= MAIN).map(swatch).join('');
  const rare = S.colours.filter((c) => c.share < MAIN);
  const type = S.type.map((t) => `
      <li>
        <div class="spec">
          <h3><code>--text-${esc(t.name)}</code></h3>
          <p>${esc(t.family)} · weight ${esc(t.weight)}${t.weightComputed ? ` = ${esc(t.weightComputed)}` : ''}${t.ls ? ` · tracking ${esc(t.ls)}${t.lsComputed ? ` = ${esc(t.lsComputed)}` : ''}` : ''}${t.transform ? ` · ${esc(t.transform)}` : ''}</p>
          <p>size ${esc(t.size)} · line height ${esc(t.lh)}</p>
          <p class="muted">${t.at.map(([w, v]) => `${w}: ${v ?? 'not shown'}`).map(esc).join(' · ')} px · ${esc(t.share)} of text</p>
        </div>
        <figure>${img(ev.shots[t.node], ev.shots[t.node]?.sample ?? t.sample)}${ev.shots[t.node]?.sample ? `<figcaption class="muted">another element with this style, “${esc(ev.shots[t.node].sample)}”: the example is hidden or cut off</figcaption>` : ''}</figure>
      </li>`).join('');
  const components = S.components.map((c) => {
    const shots = ev.shots[c.node] || {};
    const states = ['default', 'hover', 'focus-visible', 'active'].filter((st) => !(st === 'active' && c.activeSameAsHover)).map((st) => {
      const changed = c.states.find((x) => x.state === st)?.lines || [];
      return `
          <figure>
            <figcaption>${st === 'default' ? 'default' : ':' + st}</figcaption>
            ${img(shots[st], `${c.example} ${st}`)}
            ${changed.length ? `<pre>${changed.map(decl).join('\n')}</pre>` : st === 'default' ? '' : '<p class="muted">no change</p>'}
          </figure>`;
    }).join('');
    return `
      <article>
        <h3><code>${esc(c.example)}</code></h3>
        <p class="muted">${c.count}× on the page${c.samples.length ? ` · ${c.samples.map((x) => `“${esc(x)}”`).join(', ')}` : ''}${c.variants.length > 1 ? ` · ${c.variants.length} colour variants` : ''}${c.activeSameAsHover ? ' · :active looks the same as :hover' : ''}${shots.sample !== undefined ? ` · pictured: another element with this look${shots.sample ? `, “${esc(shots.sample)}”` : ''}, as the example is covered or cut off` : ''}</p>
        ${c.focus === 'none' ? '<p class="flag">Keyboard focus shows nothing.</p>' : c.focus !== 'shown' ? `<p class="muted">Keyboard focus is ${esc(c.focus)}.</p>` : ''}
        <div class="states">${states}
        </div>
      </article>`;
  }).join('');
  const spacing = S.spacing.map((k) => `
      <h3>${esc(k.kind)}</h3>
      <ul class="bars">${k.values.map(([v, n]) => `<li><span class="bar" style="inline-size:${Math.min(v, 600)}px"></span><span>${v}px <span class="muted">×${n}</span></span></li>`).join('')}</ul>`).join('');
  const shapes = [...ev.radius.map((r) => `<li><span class="shape" style="border-radius:${esc(r.key)}"></span><code>${esc(r.src?.value || r.key)}</code><span class="muted">${r.count}× · ${esc(r.example)}</span></li>`),
    ...ev.shadow.map((r) => `<li><span class="shape" style="box-shadow:${esc(r.key)}"></span><code>${esc(r.src?.value || r.key)}</code><span class="muted">${r.count}× · ${esc(r.example)}</span></li>`)].join('');
  const fileName = (u) => { try { return decodeURIComponent(new URL(u).pathname.split('/').pop()); } catch { return u.startsWith('data:') ? 'embedded in the CSS' : u; } };
  const cp = contrastPairs(ev);
  const pairs = cp.pairs.map((p) => `
      <li>
        <span class="pair" style="background:${esc(p.background)};color:${esc(p.text.split(' ')[0])}${p.text.includes('@') ? `;opacity:1` : ''}">Aa</span>
        <span><code>${esc(p.text)}</code> on <code>${esc(p.background)}</code></span>
        <span class="${p.aa ? '' : 'flag'}">${(Math.floor(p.ratio * 10) / 10).toFixed(1)}:1 · ${p.aa ? 'passes' : 'below'} AA${p.largeTextOnly ? ' for large text' : ''}</span>
        <span class="muted">${esc(p.share)} of text${p.largeTextOnly ? ', all of it large' : ''} · “${esc(p.sample)}”</span>
      </li>`).join('');
  const face = (f) => `${esc(f.weight)}${f.style === 'normal' ? '' : ` ${esc(f.style)}`}`;
  const fonts = fontFamilies(ev).map(({ family, faces }) => `
      <li>
        <h3>${esc(family)}</h3>
        ${faces.some((f) => f.loaded) ? `<ul class="faces">${faces.filter((f) => f.loaded).map((f) => `<li><span>${face(f)}</span><span>${f.file ? esc(fileName(f.file)) : 'no file named in the CSS'}</span></li>`).join('')}</ul>` : ''}
        ${faces.some((f) => !f.loaded) ? `<p class="muted">${faces.some((f) => f.loaded) ? 'Also declared, not used on this page' : 'Declared, not used on this page'}: ${faces.filter((f) => !f.loaded).map(face).join(', ')}</p>` : ''}
      </li>`).join('');
  const toPx = (q) => q.replace(/([\d.]+)em/g, (m, n) => `${Math.round(n * 16)}px`);
  const media = ev.media.filter((m) => /width/.test(m.q)).sort((a, b) => b.n - a.n).slice(0, 15).map((m) => `<li><code>${esc(toPx(m.q))}</code> <span class="muted">${m.n} blocks</span></li>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Design system · ${esc(ev.title)}</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: light-dark(oklch(100% 0 0), oklch(15% 0 0));
    --fg: light-dark(oklch(15% 0 0), oklch(97% 0 0));
    --muted: light-dark(oklch(48% 0 0), oklch(66% 0 0));
    --surface: light-dark(oklch(97% 0 0), oklch(20% 0 0));
    --border: light-dark(oklch(58% 0 0), oklch(55% 0 0));
    --line: 0.5px solid var(--border);
    --gap: 1rem;
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; }
  body { background: var(--bg); color: var(--fg); font: 0.875rem/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  header, main { max-inline-size: 80rem; margin-inline: auto; padding: 2rem var(--gap); }
  header { border-block-end: var(--line); }
  h1 { font-size: 1.5rem; line-height: 1.2; margin: 0 0 0.5rem; }
  h2 { font-size: 1.125rem; margin: 0 0 1rem; padding-block-end: 0.5rem; border-block-end: var(--line); }
  h3 { font-size: 0.875rem; margin: 0; }
  p, ul, ol, figure, pre { margin: 0; }
  ul, ol { padding: 0; list-style: none; }
  code, pre { font-family: var(--mono); font-size: 0.8125rem; }
  pre { white-space: pre-wrap; word-break: break-word; color: var(--muted); }
  .muted { color: var(--muted); font-size: 0.8125rem; }
  .flag { font-size: 0.8125rem; font-weight: 600; }
  section { display: grid; gap: var(--gap); padding-block: 2rem; }
  img { display: block; max-inline-size: 100%; block-size: auto; border: var(--line); }
  .swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: var(--gap); }
  .swatches li { display: grid; gap: 0.25rem; align-content: start; }
  details { display: grid; gap: var(--gap); }
  summary { cursor: pointer; font-size: 0.875rem; margin-block-end: var(--gap); }
  .chip { display: block; block-size: 4.5rem; border: var(--line); }
  .type-list { display: grid; gap: 1.5rem; }
  .type-list li { display: grid; grid-template-columns: minmax(0, 18rem) minmax(0, 1fr); gap: var(--gap); padding-block-end: 1.5rem; border-block-end: var(--line); }
  .spec { display: grid; gap: 0.25rem; align-content: start; }
  .components { display: grid; gap: 2rem; }
  article { display: grid; gap: 0.5rem; padding-block-end: 2rem; border-block-end: var(--line); }
  .states { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--gap); align-items: start; }
  .states figure { display: grid; gap: 0.5rem; }
  figcaption { font-family: var(--mono); font-size: 0.8125rem; }
  .bars { display: grid; gap: 0.375rem; }
  .bars li { display: grid; grid-template-columns: auto 1fr; gap: 0.75rem; align-items: center; }
  .bar { display: block; block-size: 0.75rem; max-inline-size: 60vw; background: var(--fg); }
  .shapes { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: var(--gap); }
  .shapes li { display: grid; gap: 0.25rem; align-content: start; }
  .shape { display: block; inline-size: 6rem; block-size: 4rem; margin: 0.75rem; background: var(--surface); border: var(--line); }
  .media { display: grid; gap: 0.25rem; }
  .pairs { display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: var(--gap); }
  .pairs li { display: grid; gap: 0.25rem; align-content: start; }
  .pair { display: grid; place-items: center; block-size: 4.5rem; border: var(--line); font-size: 1.5rem; }
  section > h3 { margin-block-start: 1rem; }
  .font-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(20rem, 1fr)); gap: 1.5rem var(--gap); }
  .font-list > li { display: grid; gap: 0.5rem; align-content: start; }
  .faces { display: grid; gap: 0.25rem; }
  .faces li { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr); gap: 0.75rem; overflow-wrap: anywhere; }
  @media (max-width: 48em) {
    .type-list li { grid-template-columns: minmax(0, 1fr); }
    .states { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
</head>
<body>
<header>
  <h1>${esc(ev.title)}</h1>
  <p class="muted">${esc(ev.url)} · read ${esc(ev.date.slice(0, 10))} at ${W.join(', ')} px wide · values are read from the page in Chrome; tokens.css and components.css name the CSS rule behind each colour, text style and component state</p>
</header>
<main>
  <section>
    <h2>Colours</h2>
    <p class="muted">Most used first. Shares are of text characters and of painted background area; names are the site's own variables, where one holds the colour.</p>
    <ul class="swatches">${colours}
    </ul>${rare.length ? `
    <details>
      <summary>${rare.length} more colours, each under ${MAIN * 100}% of text and of background</summary>
      <ul class="swatches">${rare.map(swatch).join('')}
      </ul>
    </details>` : ''}
    <h3>Text on its background</h3>
    <p class="muted">Each text colour on the colour behind it at ${W[0]} px, with its contrast ratio. The WCAG AA minimum is 4.5:1 for text and 3:1 for large text (24 px, or 18.66 px bold). ${esc(cp.onPicture)} of the text is over a picture, a gradient or a see-through fixed bar, and is not measured${cp.left ? `; ${cp.left === 1 ? '1 more pair, under 0.5% of text and passing, is' : `${cp.left} more pairs, each under 0.5% of text and passing, are`} in evidence.json` : ''}.</p>
    <ul class="pairs">${pairs || '<li class="muted">no text measured</li>'}
    </ul>
  </section>
  <section>
    <h2>Type</h2>
    <p class="muted">Each style as it appears on the page at ${W[0]} px, largest first.</p>
    <ol class="type-list">${type}
    </ol>
  </section>
  <section>
    <h2>Font files</h2>
    <p class="muted">The font faces the page loaded at ${W[0]} px, by weight and style, with the file its CSS names, then the faces its CSS declares but this page does not use. A font's licence decides whether its files may be reused elsewhere.</p>
    <ul class="font-list">${fonts || '<li class="muted">none: the page uses fonts installed on the computer</li>'}</ul>
  </section>
  <section>
    <h2>Components</h2>
    <p class="muted">States forced in Chrome at ${W[0]} px. Under each state, the declarations that change.</p>
    <div class="components">${components}
    </div>
  </section>
  <section>
    <h2>Spacing</h2>
    <p class="muted">Measured at ${W[0]} px: the 12 values used most often, each on at least two elements, and how many elements use each.</p>
    ${spacing}
  </section>
  <section>
    <h2>Corners and shadows</h2>
    <ul class="shapes">${shapes || '<li class="muted">none on visible elements</li>'}</ul>
  </section>
  <section>
    <h2>Breakpoints</h2>
    <p class="muted">The 15 width media queries used most in the CSS, em converted at 16 px. All media queries are listed in tokens.css.</p>
    <ul class="media">${media}</ul>
  </section>
</main>
</body>
</html>
`;
}
