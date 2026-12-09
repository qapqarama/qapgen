"use strict";
/* ===================== утилиты ===================== */
const $ = (s, el = document) => el.querySelector(s);
const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const ARROW = { left: "←", right: "→", up: "↑", down: "↓" };
const SRC_NAME = { subject: "объект", light: "свет", both: "объект и свет", lum: "яркое" };
const MODE_NAME = { ghost: "чёткий", smear: "размазан" };
const THUMB = 640;

const smooth = t => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
function rngFrom(seed) { let s = seed | 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296); }; }
const tick = () => new Promise(r => setTimeout(r, 0));

function boxBlur(data, w, h, ch, r, passes) {
  r = Math.round(r); if (r < 1) return data;
  const tmp = new Float32Array(data.length), inv = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) for (let c = 0; c < ch; c++) {
      const row = y * w * ch + c; let sum = 0;
      for (let k = -r; k <= r; k++) sum += data[row + Math.min(w - 1, Math.max(0, k)) * ch];
      for (let x = 0; x < w; x++) {
        tmp[row + x * ch] = sum * inv;
        sum += data[row + Math.min(w - 1, x + r + 1) * ch] - data[row + Math.max(0, x - r) * ch];
      }
    }
    const st = w * ch;
    for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) {
      const col = x * ch + c; let sum = 0;
      for (let k = -r; k <= r; k++) sum += tmp[col + Math.min(h - 1, Math.max(0, k)) * st];
      for (let y = 0; y < h; y++) {
        data[col + y * st] = sum * inv;
        sum += tmp[col + Math.min(h - 1, y + r + 1) * st] - tmp[col + Math.max(0, y - r) * st];
      }
    }
  }
  return data;
}

function resizeMask(m, mw, mh, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(mh - 1, Math.max(0, (y + .5) * mh / h - .5)), y0 = fy | 0, y1 = Math.min(mh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(mw - 1, Math.max(0, (x + .5) * mw / w - .5)), x0 = fx | 0, x1 = Math.min(mw - 1, x0 + 1), tx = fx - x0;
      const a = m[y0 * mw + x0] * (1 - tx) + m[y0 * mw + x1] * tx, b = m[y1 * mw + x0] * (1 - tx) + m[y1 * mw + x1] * tx;
      out[y * w + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

function percentile(d, q) {
  const bins = 2048, hist = new Uint32Array(bins);
  for (let i = 0; i < d.length; i++) { let b = (d[i] * bins) | 0; if (b < 0) b = 0; if (b >= bins) b = bins - 1; hist[b]++; }
  const target = d.length * q; let acc = 0;
  for (let b = 0; b < bins; b++) { acc += hist[b]; if (acc >= target) return (b + 1) / bins; }
  return 1;
}

/* ===================== загрузка кадра ===================== */
const isHeic = f => /image\/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name || "");
let heifLib = null;
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("не загрузился " + src)); document.head.append(s); }); }
function loadHeif() {
  if (!heifLib) heifLib = loadScript("libheif-bundle.js").then(async () => { let m = window.libheif; if (typeof m === "function") m = await m(); return m; }).catch(e => { heifLib = null; throw e; });
  return heifLib;
}
// основной декодер: libheif без воркера, работает и в установленном приложении
async function heifToBlob(file) {
  const lib = await loadHeif(), buf = new Uint8Array(await file.arrayBuffer());
  const img = new lib.HeifDecoder().decode(buf)[0];
  if (!img) throw new Error("в HEIC нет кадра");
  const w = img.get_width(), h = img.get_height(), cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d"), id = ctx.createImageData(w, h);
  await new Promise((res, rej) => img.display(id, d => d ? res(d) : rej(new Error("HEIC не декодировался"))));
  ctx.putImageData(id, 0, 0); if (img.free) img.free();
  return await new Promise(r => cv.toBlob(r, "image/jpeg", .95));
}
let heicLib = null;
function loadHeic() {
  if (!heicLib) heicLib = new Promise((res, rej) => { const s = document.createElement("script"); s.src = "heic2any.min.js"; s.onload = () => res(window.heic2any); s.onerror = () => { heicLib = null; rej(new Error("декодер HEIC не загрузился")); }; document.head.append(s); });
  return heicLib;
}
async function canDecode(file) {
  try { const b = await createImageBitmap(file); if (b.close) b.close(); return true; } catch (_) { return false; }
}
// браузеры без HEIC (Chrome, приложение Claude на Маке) получают JPEG; Safari открывает HEIC сам
async function normalize(file) {
  if (!isHeic(file) || await canDecode(file)) return file;
  let err1;
  try { return await heifToBlob(file); } catch (e) { err1 = e; console.warn("libheif", e); }
  try {
    const h = await loadHeic();
    let out = await h({ blob: file, toType: "image/jpeg", quality: 0.95 });
    if (Array.isArray(out)) out = out[0];
    return out;
  } catch (e2) { throw new Error("HEIC не открылся (" + (err1 && err1.message || err1) + " / " + (e2 && e2.message || e2) + ")"); }
}
async function decode(file, side) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (e) {
    bmp = await new Promise((res, rej) => { const im = new Image(), u = URL.createObjectURL(file); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("браузер не смог открыть этот формат")); }; im.src = u; });
  }
  const bw = bmp.width, bh = bmp.height, sc = Math.min(1, side / Math.max(bw, bh));
  const w = Math.max(1, Math.round(bw * sc)), h = Math.max(1, Math.round(bh * sc));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h); if (bmp.close) bmp.close();
  const px = ctx.getImageData(0, 0, w, h).data, f = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { f[j] = px[i] / 255; f[j + 1] = px[i + 1] / 255; f[j + 2] = px[i + 2] / 255; }
  return { w, h, f, cv };
}

/* ===================== вырез объекта (u2netp, onnxruntime-web) ===================== */
let ortSession = null, ortState = "loading";
const BASE = new URL("./", location.href).href;
// модель грузится с прогрессом: onState(состояние, доля)
async function initOrt(onState) {
  try {
    onState("loading", 0);
    await loadScript("ort.min.js");
    if (!window.ort) throw new Error("runtime");
    const r = await fetch("u2netp.b64.js"); if (!r.ok) throw new Error("модель " + r.status);
    const total = +r.headers.get("content-length") || 6099838, rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onState("loading", Math.min(.95, got / total)); }
    const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    let s = new TextDecoder().decode(all); s = s.slice(s.indexOf('"') + 1, s.lastIndexOf('"'));
    const bin = atob(s), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    onState("starting", .97);
    ort.env.wasm.wasmPaths = BASE; ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;
    ortSession = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] });
    ortState = "ok"; onState("ok", 1);
  } catch (e) { console.warn("ort", e); ortState = "fail"; onState("fail", 0); }
}

async function segment(cv) {
  const S = 320, c = document.createElement("canvas"); c.width = S; c.height = S;
  const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(cv, 0, 0, S, S);
  const px = ctx.getImageData(0, 0, S, S).data;
  let mx = 1; for (let i = 0; i < px.length; i += 4) { mx = Math.max(mx, px[i], px[i + 1], px[i + 2]); }
  const mean = [.485, .456, .406], std = [.229, .224, .225], arr = new Float32Array(3 * S * S);
  for (let i = 0, p = 0; i < px.length; i += 4, p++) for (let k = 0; k < 3; k++) arr[k * S * S + p] = (px[i + k] / mx - mean[k]) / std[k];
  const out = await ortSession.run({ [ortSession.inputNames[0]]: new ort.Tensor("float32", arr, [1, 3, S, S]) });
  const d = out[ortSession.outputNames[0]].data, m = new Float32Array(S * S);
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < m.length; i++) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
  for (let i = 0; i < m.length; i++) m[i] = (d[i] - lo) / (hi - lo + 1e-9);
  return m;
}

function maskStats(m, w, h) {
  const S = 320; let cov = 0, dec = 0, x0 = S, y0 = S, x1 = 0, y1 = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = m[y * S + x];
    if (v > .5) { cov++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (v < .1 || v > .9) dec++;
  }
  const n = S * S;
  return { cov: cov / n, dec: dec / n, bw: cov ? (x1 - x0 + 1) / S * w : 0, bh: cov ? (y1 - y0 + 1) / S * h : 0 };
}

/* ===================== подготовка данных кадра ===================== */
function prep(data, m320) {
  const { w, h, f } = data, S = Math.max(w, h), n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 3) lum[i] = .2126 * f[j] + .7152 * f[j + 1] + .0722 * f[j + 2];
  const small = boxBlur(new Float32Array(lum), w, h, 1, 1, 2);
  const local = boxBlur(new Float32Array(lum), w, h, 1, S * 0.03, 3);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = small[i] - local[i]; d[i] = v > 0 ? v : 0; }
  data.lum = lum; data.small = small; data.d = d; data.p = Math.max(0.12, percentile(d, 0.995));
  data.maskRaw = m320 ? boxBlur(resizeMask(m320, 320, 320, w, h), w, h, 1, Math.max(1, S / 700), 2) : null;
  data.mask = null; data.maskKey = null;
  data.hlCache = new Map();
  return data;
}
function hlOf(data, sens) {
  const key = sens.toFixed(2); if (data.hlCache.has(key)) return data.hlCache.get(key);
  const lo = data.p * (0.65 - 0.4 * sens), hi = data.p * (1.05 - 0.4 * sens), n = data.d.length, out = new Float32Array(n), d = data.d;
  for (let i = 0; i < n; i++) out[i] = smooth((d[i] - lo) / (hi - lo));
  data.hlCache.set(key, out); return out;
}
// слабые значения маски дают серую пелену по фону: режем их порогом
function maskOf(data, edge) {
  if (!data.maskRaw) return null;
  const key = edge.toFixed(2); if (data.maskKey === key) return data.mask;
  const lo = 0.05 + 0.5 * edge, hi = lo + 0.25, r = data.maskRaw, o = new Float32Array(r.length);
  for (let i = 0; i < r.length; i++) o[i] = smooth((r[i] - lo) / (hi - lo));
  data.mask = o; data.maskKey = key; return o;
}
function sourceMask(data, P) {
  const n = data.w * data.h;
  maskOf(data, P.edge == null ? .45 : P.edge);
  if (P.src === "subject" && data.mask) return data.mask;
  if (P.src === "lum") { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = smooth((data.small[i] - .35) / .55); return o; }
  const hl = hlOf(data, P.src === "both" ? Math.min(P.sens, .25) : P.sens);
  if (P.src === "both" && data.mask) { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = Math.max(data.mask[i], hl[i] * .9); return o; }
  return hl;
}

/* ===================== смаз ===================== */
function propagate(out, w, h, dx, dy, d) {
  const ys0 = dy > 0 ? 1 : dy < 0 ? h - 2 : 0, ys1 = dy > 0 ? h : dy < 0 ? -1 : h, yst = dy < 0 ? -1 : 1;
  const xs0 = dx > 0 ? 1 : dx < 0 ? w - 2 : 0, xs1 = dx > 0 ? w : dx < 0 ? -1 : w, xst = dx < 0 ? -1 : 1;
  for (let y = ys0; y !== ys1; y += yst) for (let x = xs0; x !== xs1; x += xst) {
    const i = (y * w + x) * 3, j = ((y - dy) * w + (x - dx)) * 3;
    const r = out[j] * d, g = out[j + 1] * d, b = out[j + 2] * d;
    if (.2126 * r + .7152 * g + .0722 * b > .2126 * out[i] + .7152 * out[i + 1] + .0722 * out[i + 2]) { out[i] = r; out[i + 1] = g; out[i + 2] = b; }
  }
}
function stepEcho(base, w, h, dx, dy, step, n, decay) {
  const out = new Float32Array(base);
  for (let k = 1; k <= n; k++) {
    const s = Math.round(step * k), wt = Math.pow(decay, k);
    for (let y = 0; y < h; y++) { const qy = y - s * dy; if (qy < 0 || qy >= h) continue;
      for (let x = 0; x < w; x++) { const qx = x - s * dx; if (qx < 0 || qx >= w) continue;
        const i = (y * w + x) * 3, j = (qy * w + qx) * 3, r = base[j] * wt, g = base[j + 1] * wt, b = base[j + 2] * wt;
        if (.2126 * r + .7152 * g + .0722 * b > .2126 * out[i] + .7152 * out[i + 1] + .0722 * out[i + 2]) { out[i] = r; out[i + 1] = g; out[i + 2] = b; }
      } }
  }
  return out;
}
function addBloom(out, w, h, amount, S) {
  if (amount <= 0) return;
  const f = 4, sw = Math.ceil(w / f), sh = Math.ceil(h / f), sm = new Float32Array(sw * sh * 3), k = 1 / (f * f);
  for (let y = 0; y < h; y++) { const sy = (y / f) | 0; for (let x = 0; x < w; x++) { const si = (sy * sw + ((x / f) | 0)) * 3, i = (y * w + x) * 3; sm[si] += out[i] * k; sm[si + 1] += out[i + 1] * k; sm[si + 2] += out[i + 2] * k; } }
  boxBlur(sm, sw, sh, 3, Math.max(1, S * 0.012 / f * 1.5), 3);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + .5) / f - .5)), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + .5) / f - .5)), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0, i = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) {
        const a = sm[(y0 * sw + x0) * 3 + c] * (1 - tx) + sm[(y0 * sw + x1) * 3 + c] * tx, b = sm[(y1 * sw + x0) * 3 + c] * (1 - tx) + sm[(y1 * sw + x1) * 3 + c] * tx;
        out[i + c] += (a * (1 - ty) + b * ty) * .22 * amount;
      }
    }
  }
}

/* ---------- линии вдоль направления: l поперёк, p по шлейфу ---------- */
function lines(w, h, dir) {
  if (dir === "down") return { L: w, N: h, at: (l, p) => p * w + l };
  if (dir === "up") return { L: w, N: h, at: (l, p) => (h - 1 - p) * w + l };
  if (dir === "right") return { L: h, N: w, at: (l, p) => l * w + p };
  return { L: h, N: w, at: (l, p) => l * w + (w - 1 - p) };
}
const lumAt = (a, j) => .2126 * a[j] + .7152 * a[j + 1] + .0722 * a[j + 2];

// пиксель-сортинг: в каждой яркой полосе пиксели выстраиваются по яркости, яркие в голове, тёмные к хвосту
function pixelSort(layer, w, h, dir, thr) {
  const out = new Float32Array(layer), { L, N, at } = lines(w, h, dir);
  for (let l = 0; l < L; l++) {
    let p = 0;
    while (p < N) {
      while (p < N && lumAt(layer, at(l, p) * 3) <= thr) p++;
      const a = p; while (p < N && lumAt(layer, at(l, p) * 3) > thr) p++;
      const len = p - a; if (len < 3) continue;
      const keys = new Uint32Array(len);
      for (let k = 0; k < len; k++) keys[k] = (Math.min(1023, Math.max(0, lumAt(layer, at(l, a + k) * 3) * 1023 | 0)) << 12) | k;
      keys.sort();
      for (let k = 0; k < len; k++) {
        const src = at(l, a + (keys[len - 1 - k] & 4095)) * 3, dst = at(l, a + k) * 3;
        out[dst] = layer[src]; out[dst + 1] = layer[src + 1]; out[dst + 2] = layer[src + 2];
      }
    }
  }
  return out;
}
// щель: кадр режется на узкие полосы поперёк шлейфа, каждая сдвинута на свою ступень
function slitShift(layer, w, h, dir, slitW, maxOff, levels, seed) {
  const out = new Float32Array(layer.length), { L, N, at } = lines(w, h, dir), rnd = rngFrom(seed * 31 + 5);
  let off = 0;
  for (let l = 0; l < L; l++) {
    if (l % slitW === 0) off = Math.round(Math.round(Math.pow(rnd(), 1.3) * levels) / levels * maxOff);
    for (let p = off; p < N; p++) { const d = at(l, p) * 3, s0 = at(l, p - off) * 3; out[d] = layer[s0]; out[d + 1] = layer[s0 + 1]; out[d + 2] = layer[s0 + 2]; }
  }
  return out;
}
// удержание полос: у каждой полосы своё число ступеней, будто плёнка рвётся кусками
function bandEcho(base, w, h, dir, step, n, decay, seed) {
  const out = new Float32Array(base), { L, N, at } = lines(w, h, dir), rnd = rngFrom(seed * 17 + 3), kb = new Uint8Array(L);
  const S = Math.max(w, h), minW = Math.max(3, S * .01 | 0);
  for (let l = 0; l < L;) { const bw = minW + (rnd() * minW * 5 | 0), k = Math.round(Math.pow(rnd(), .8) * n); for (let e = l; e < Math.min(L, l + bw); e++) kb[e] = k; l += bw; }
  for (let k = 1; k <= n; k++) {
    const o = Math.round(step * k), wt = Math.pow(decay, k);
    for (let l = 0; l < L; l++) { if (kb[l] < k) continue;
      for (let p = o; p < N; p++) { const d = at(l, p) * 3, s0 = at(l, p - o) * 3, r = base[s0] * wt, g = base[s0 + 1] * wt, b = base[s0 + 2] * wt;
        if (.2126 * r + .7152 * g + .0722 * b > lumAt(out, d)) { out[d] = r; out[d + 1] = g; out[d + 2] = b; } } }
  }
  return out;
}

/* ---------- линии: пучки нитей из ярких мест по полю направлений ---------- */
function noise2(seed) {
  const R = rngFrom(seed * 101 + 9), G = 64, g = new Float32Array(G * G); for (let i = 0; i < g.length; i++) g[i] = R();
  const v = (x, y) => g[((y % G + G) % G) * G + ((x % G + G) % G)];
  return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), tx = x - xi, ty = y - yi, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = v(xi, yi) + (v(xi + 1, yi) - v(xi, yi)) * sx, b = v(xi, yi + 1) + (v(xi + 1, yi + 1) - v(xi, yi + 1)) * sx; return a + (b - a) * sy; };
}
function renderLines(data, P) {
  const { w, h, f } = data, n = w * h, S = Math.max(w, h), seed = P.seed || 7, R = rngFrom(seed * 7 + 1), amt = P.amt == null ? 1 : P.amt;
  const srcm = sourceMask(data, P), lum = data.small, thr = .55 * (1 - P.sens);
  // сетка весов для выбора источников: яркое внутри маски
  const gs = 4, gw = Math.ceil(w / gs), gh = Math.ceil(h / gs), wt = new Float32Array(gw * gh); let tot = 0;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = Math.min(h - 1, y * gs) * w + Math.min(w - 1, x * gs), l = lum[i];
    const v = srcm[i] * smooth((l - thr) / .3) * (l * l + .02); wt[y * gw + x] = v; tot += v; }
  if (tot <= 0) { for (let i = 0; i < wt.length; i++) { wt[i] = lum[Math.min(h - 1, (i / gw | 0) * gs) * w + Math.min(w - 1, (i % gw) * gs)] + .01; tot += wt[i]; } }
  let cov = 0; for (let i = 0; i < wt.length; i++) if (wt[i] > 1e-4) cov++; cov /= wt.length;
  const crowd = Math.min(1, Math.max(.3, Math.sqrt(cov / .12)));
  const cdf = new Float32Array(wt.length); let acc = 0; for (let i = 0; i < wt.length; i++) { acc += wt[i] / tot; cdf[i] = acc; }
  const pick = () => { const r = R(); let lo = 0, hi = cdf.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; } return [((lo % gw) + R()) * gs, ((lo / gw | 0) + R()) * gs]; };
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const ctx = cv.getContext("2d");
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
  const flow = P.flow || "wave", [bdx, bdy] = DIRS[P.dir], base = Math.atan2(bdy, bdx), nz = noise2(seed);
  const freq = flow === "chaos" ? 2.6 : 1.5, bend = (P.bend == null ? .5 : P.bend) * (flow === "columns" ? 0 : flow === "chaos" ? 1.6 : 1.1);
  const B = Math.round(14 + 220 * (P.density == null ? .5 : P.density)), Lpx = S * P.length * (flow === "columns" ? 3.2 : 4.5) * amt, stepLen = Math.max(1.5, S / 400);
  const hairs = 6 + Math.round(26 * P.fine), gap = S * .0009 * (.6 + P.fine), lw = Math.max(.5, S / 2200), aK = Math.min(1.6, 15 / Math.sqrt(hairs * B / 20)) * crowd;
  for (let b = 0; b < B; b++) {
    const [sx, sy] = pick(), si = (Math.min(h - 1, sy | 0) * w + Math.min(w - 1, sx | 0)) * 3;
    let r = f[si], g = f[si + 1], bl = f[si + 2]; const mx = Math.max(r, g, bl, .05), k = (.55 + .45 * R()) / mx; r *= k; g *= k; bl *= k;
    const own = flow === "chaos" ? (R() - .5) * 2.2 : (R() - .5) * .25, len = Lpx * (.35 + .65 * R()), steps = Math.max(2, len / stepLen | 0);
    // путь центра пучка
    const cx = new Float32Array(steps + 1), cy = new Float32Array(steps + 1), ang = new Float32Array(steps + 1); cx[0] = sx; cy[0] = sy;
    for (let t = 0; t < steps; t++) { const a = base + own + bend * Math.PI * (nz(cx[t] / S * freq, cy[t] / S * freq + 7.3) - .5) * 2; ang[t] = a; cx[t + 1] = cx[t] + Math.cos(a) * stepLen; cy[t + 1] = cy[t] + Math.sin(a) * stepLen; }
    ang[steps] = ang[steps - 1];
    for (let hI = 0; hI < hairs; hI++) {
      const off = (hI - (hairs - 1) / 2) * gap * (.7 + .6 * R()), hl = Math.max(2, steps * (.5 + .5 * R()) | 0), al = (.08 + .2 * R()) * aK * .4, chunks = 5;
      for (let c = 0; c < chunks; c++) {
        const t0 = (hl * c / chunks) | 0, t1 = (hl * (c + 1) / chunks) | 0; if (t1 <= t0) continue;
        ctx.strokeStyle = `rgba(${r * 255 | 0},${g * 255 | 0},${bl * 255 | 0},${(al * (1 - c / chunks)).toFixed(3)})`; ctx.lineWidth = lw * (.6 + .8 * R());
        ctx.beginPath();
        for (let t = t0; t <= t1; t++) { const nx = -Math.sin(ang[t]) * off, ny = Math.cos(ang[t]) * off; t === t0 ? ctx.moveTo(cx[t] + nx, cy[t] + ny) : ctx.lineTo(cx[t] + nx, cy[t] + ny); }
        ctx.stroke();
      }
    }
  }
  // ступени: весь рисунок повторяется со сдвигом и затуханием
  if (P.n > 0) {
    const once = document.createElement("canvas"); once.width = w; once.height = h; once.getContext("2d").drawImage(cv, 0, 0);
    for (let k = 1; k <= P.n; k++) { ctx.globalAlpha = Math.pow(.62, k); const o = S * P.step * k * amt; ctx.drawImage(once, -bdx * o, -bdy * o); }
    ctx.globalAlpha = 1;
  }
  const px = ctx.getImageData(0, 0, w, h).data, tr = new Float32Array(n * 3);
  for (let i = 0, j = 0; j < n * 3; i += 4, j += 3) { tr[j] = px[i] / 255; tr[j + 1] = px[i + 1] / 255; tr[j + 2] = px[i + 2] / 255; }
  // автоэкспозиция: рисуем тихо, потом поднимаем так, чтобы самые плотные места не выбивало в белое
  const lv = new Float32Array(n); for (let i = 0, j = 0; i < n; i++, j += 3) lv[i] = lumAt(tr, j);
  const top = Math.max(.02, percentile(lv, .997)), gain = Math.min(3.2, .92 / top);
  for (let j = 0; j < n * 3; j++) { const v = tr[j] * gain; tr[j] = v > .85 ? .85 + (1 - Math.exp(-(v - .85) * 4)) * .15 : v; }
  if (P.mode === "ghost") for (let i = 0, j = 0; i < n; i++, j += 3) { const m = srcm[i] * .9; if (m > .02) { tr[j] = Math.max(tr[j], f[j] * m); tr[j + 1] = Math.max(tr[j + 1], f[j + 1] * m); tr[j + 2] = Math.max(tr[j + 2], f[j + 2] * m); } }
  return post(tr, w, h, P);
}

function renderFloat(data, P) {
  if (P.effect === "lines") return renderLines(data, P);
  const { w, h, f } = data, n = w * h, S = Math.max(w, h), [dx, dy] = DIRS[P.dir], fx = P.effect || "smear", amt = P.amt == null ? 1 : P.amt, seed = P.seed || 7;
  const srcm = sourceMask(data, P), layer = new Float32Array(n * 3);
  for (let i = 0, j = 0; i < n; i++, j += 3) { const m = srcm[i]; layer[j] = f[j] * m; layer[j + 1] = f[j + 1] * m; layer[j + 2] = f[j + 2] * m; }
  let base = layer;
  if (fx === "sort") {
    const sorted = pixelSort(layer, w, h, P.dir, .03 + .35 * (1 - P.sens));
    base = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) base[i] = layer[i] + (sorted[i] - layer[i]) * amt;
  } else if (fx === "slit") {
    base = slitShift(layer, w, h, P.dir, Math.max(2, Math.round(S * P.step * .3)), S * P.length * 1.2 * amt, Math.max(1, P.n), seed);
  }
  const Lf = fx === "slit" ? .3 : fx === "sort" ? .6 : 1, L = Math.max(2, S * P.length * .8 * Lf * amt), sm = new Float32Array(base);
  propagate(sm, w, h, dx, dy, Math.pow(0.04, 1 / L));
  let tr = sm;
  if (fx === "hold") tr = P.n > 0 ? bandEcho(sm, w, h, P.dir, S * P.step * amt, P.n, .75, seed) : sm;
  else if (fx !== "slit" && P.n > 0) tr = stepEcho(sm, w, h, dx, dy, S * P.step * amt, P.n, .72);
  // тонкие параллельные полосы
  const rnd = rngFrom(seed), len = dx === 0 ? w : h, v = new Float32Array(len);
  for (let i = 0; i < len; i++) v[i] = rnd() * 2 - 1;
  boxBlur(v, len, 1, 1, 1, 2); let mx = 1e-6; for (let i = 0; i < len; i++) mx = Math.max(mx, Math.abs(v[i]));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const m = 1 + P.fine * Math.max(-1, Math.min(1, v[dx === 0 ? x : y] / mx * 2)), i = (y * w + x) * 3;
    tr[i] *= m; tr[i + 1] *= m; tr[i + 2] *= m;
  }
  if (P.mode === "ghost" && fx !== "slit") {
    for (let i = 0; i < n * 3; i += 3) if (lumAt(layer, i) > lumAt(tr, i)) { tr[i] = layer[i]; tr[i + 1] = layer[i + 1]; tr[i + 2] = layer[i + 2]; }
  }
  return post(tr, w, h, P);
}
function post(tr, w, h, P) {
  const n = w * h, S = Math.max(w, h), seed = P.seed || 7;
  addBloom(tr, w, h, P.glow, S);
  for (let i = 0; i < n * 3; i += 3) {
    let r = tr[i], g = tr[i + 1], b = tr[i + 2];
    if (P.tone === "cool") { const l = .2126 * r + .7152 * g + .0722 * b, k = 1 - smooth(l / .35); r *= 1 - .10 * k; b *= 1 + .14 * k; }
    else if (P.tone === "warm") { r *= 1.06; b *= .84; }
    tr[i] = r; tr[i + 1] = g; tr[i + 2] = b;
  }
  if (P.grain > 0) {
    const gr = rngFrom((P.grainSeed || seed) * 7919 + 13), a = .07 * P.grain;
    for (let i = 0; i < n * 3; i += 3) { const gg = (gr() + gr() + gr() - 1.5) * a * (.2 + lumAt(tr, i)); tr[i] += gg; tr[i + 1] += gg; tr[i + 2] += gg; }
  }
  return tr;
}

function paint(canvas, data, P) {
  const { w, h } = data, tr = renderFloat(data, P);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d"), img = ctx.createImageData(w, h), o = img.data;
  for (let i = 0, j = 0; j < w * h * 3; i += 4, j += 3) {
    o[i] = tr[j] * 255 + .5; o[i + 1] = tr[j + 1] * 255 + .5; o[i + 2] = tr[j + 2] * 255 + .5; o[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  if (canvas.id === "big") { canvas._base = img; }
  drawSign(ctx, w, h, P);
}
function drawSign(ctx, w, h, P) {
  if (P.sign && P.sign.on) {
    const S = Math.max(w, h), r = P.sign.r * S, cx = P.sign.x * w, cy = P.sign.y * h, lw = Math.max(1.5, S * .003);
    ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = lw; ctx.strokeStyle = "#fffefa"; ctx.beginPath(); ctx.arc(cx, cy, r * 1.14, 0, Math.PI * 2); ctx.stroke();
    if (P.sign.bead !== false) { const a = -50 * Math.PI / 180; ctx.fillStyle = "#ffa757"; ctx.beginPath(); ctx.arc(cx + r * 1.14 * Math.cos(a), cy + r * 1.14 * Math.sin(a), Math.max(lw * 1.4, r * .065), 0, Math.PI * 2); ctx.fill(); }
  }
}

/* ===================== план: три варианта и оценка ===================== */
const DEF = { effect: "smear", length: .07, step: .05, n: 5, fine: .45, grain: .6, glow: 1, tone: "frame", sens: .5, edge: .45 };
function plan(ms, data, w, h, hasMask) {
  const hl = hlOf(data, .5); let cnt = 0; for (let i = 0; i < hl.length; i++) if (hl[i] > .5) cnt++;
  const lightFrac = cnt / hl.length;
  const subjectOK = !!(hasMask && ms && ms.cov >= .06 && ms.cov <= .8 && ms.dec >= .85);
  const lightOK = lightFrac >= .0008 && lightFrac <= .15 && data.p >= .2;
  const tall = subjectOK ? ms.bh > ms.bw * 1.1 : h > w;
  const a1 = tall ? "down" : "left", a2 = tall ? "left" : "down";
  const mk = o => Object.assign({}, DEF, o, { seed: 7, sign: { on: false, x: .5, y: .35, r: .07 } });
  let vs, score, reason;
  if (subjectOK) {
    vs = [mk({ src: "subject", dir: a1, mode: "ghost" }),
          mk({ src: "subject", dir: a2 === "left" ? "left" : "right", mode: "smear", effect: "lines", flow: "wave", length: .15, step: .035, n: 4, fine: .55, sens: .55, bend: .45, density: .45, _linesInit: true }),
          mk({ src: "subject", dir: a1, mode: "ghost", effect: "sort", length: .08, n: 3, sens: .55 })];
    score = ms.dec >= .92 ? "strong" : "mid"; reason = score === "strong" ? "Объект отделился чисто." : "Объект найден, края могут быть неровными.";
  } else if (lightOK) {
    vs = [mk({ src: "light", dir: "down", mode: "smear", length: .10, step: .06 }),
          mk({ src: "light", dir: "up", mode: "smear", effect: "lines", flow: "columns", length: .18, step: .05, n: 4, fine: .45, sens: .5, bend: 0, density: .5, _linesInit: true }),
          mk({ src: "light", dir: "down", mode: "smear", effect: "hold", length: .10, step: .05, n: 6 })];
    score = lightFrac >= .002 && lightFrac <= .08 ? "strong" : "mid"; reason = "Объекта нет, источниками света стали яркие места.";
  } else {
    vs = [mk({ src: "lum", dir: "right", mode: "smear", effect: "lines", flow: "wave", length: .16, step: .035, n: 4, fine: .55, sens: .6, bend: .5, density: .5, _linesInit: true }), mk({ src: "lum", dir: a2, mode: "smear", length: .10, step: .06 }), mk({ src: "lum", dir: a1, mode: "smear", length: .14, step: .08, n: 4 })];
    score = "mid"; reason = "Нет явного объекта и света. Первый вариант строит линии из самых светлых мест.";
  }
  return { vs, score, reason };
}
const SCORE_NAME = { strong: "сильный кадр", mid: "средний кадр", weak: "слабый кадр" };
