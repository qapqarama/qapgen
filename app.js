/* qapGen 2 — интерфейс. Движок эффектов в engine.js. */
{
"use strict";
const $$ = (s, e = document) => [...e.querySelectorAll(s)];
const ART_URL = "https://claude.ai/artifact/RX6gDRUfES6eZ7Xwsf3muz";
const isPhone = () => matchMedia("(max-width:719px)").matches;
const clone = o => JSON.parse(JSON.stringify(o));
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const FX_NAME = { smear: "смаз", sort: "сортинг", slit: "щель", hold: "полосы", lines: "линии" };
const TONE_NAME = { frame: "цвета кадра", cool: "холодные тени", warm: "2700K" };
const baseName = n => (n || "фото").replace(/\.[^.]+$/, "");
const safe = s => baseName(s).replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "photo";
const today = () => { const d = new Date(), z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const varLabel = P => `${FX_NAME[P.effect || "smear"]} · ${SRC_NAME[P.src]} ${ARROW[P.dir]}`;
const ls = { get(k, d) { try { const v = localStorage.getItem("qapgen." + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem("qapgen." + k, JSON.stringify(v)); } catch (_) {} } };

/* ---------- мелочи интерфейса ---------- */
let toastT = 0;
function toast(t, ms = 2800) { const e = $("#toast"); e.textContent = t; e.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove("show"), ms); }
function ask(title, text, yes = "Удалить") {
  return new Promise(res => {
    const m = $("#mAsk"); $("#mAskT").textContent = title; $("#mAskP").textContent = text; $("#mAskYes").textContent = yes; m.hidden = false; $("#mAskYes").focus();
    const done = v => { m.hidden = true; $("#mAskYes").onclick = $("#mAskNo").onclick = null; res(v); };
    $("#mAskYes").onclick = () => done(true); $("#mAskNo").onclick = () => done(false);
  });
}
function setPressed(box, v) { $$("button", box).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === String(v)))); }
function segVal(id) { const b = $(`#${id} [aria-pressed=true]`); return b ? b.dataset.v : null; }
function fill(inp) { const mn = +inp.min, mx = +inp.max; inp.style.setProperty("--p", ((+inp.value - mn) / (mx - mn) * 100).toFixed(1) + "%"); }

/* ---------- состояние ---------- */
const S = { photos: [], cur: null, vi: 0, busy: false };
const ed = { P: null, hist: [], fut: [], pending: false, raf: false, fast: true, cache: new Map(), lastSide: 0, recId: null };
const UI = Object.assign({ frame: "none", side: 1920, fmt: "png", dur: 3, curve: "ease", hold: 3, aside: 1080, rgb: true, autoIn: true }, ls.get("ui", {}));
const saveUI = () => ls.set("ui", UI);

/* ---------- модель выреза ---------- */
const MSTATE = { loading: "вырез: загрузка", starting: "вырез: запуск", ok: "вырез готов", fail: "без выреза" };
const ortReady = initOrt((st, f) => {
  $("#mstate").textContent = st === "loading" ? `вырез: ${Math.round(f * 100)}%` : MSTATE[st];
  $("#mdot").className = "dot " + (st === "ok" ? "ok" : st === "fail" ? "bad" : "on");
  if (st === "fail") toast("Вырез объекта не загрузился. Работают режимы со светом.", 4500);
});

/* ---------- библиотека: хранение между запусками ---------- */
let idb = null;
function idbOpen() { return new Promise(res => { try { const r = indexedDB.open("qapgen", 1); r.onupgradeneeded = () => r.result.createObjectStore("photos", { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => res(null); } catch (_) { res(null); } }); }
function idbDo(mode, fn) { return new Promise(res => { if (!idb) return res(null); try { const t = idb.transaction("photos", mode), q = fn(t.objectStore("photos")); t.oncomplete = () => res(q ? q.result : true); t.onerror = t.onabort = () => res(null); } catch (_) { res(null); } }); }
const q8 = m => { if (!m) return null; const o = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) o[i] = Math.round(m[i] * 255); return o; };
const f32 = m => { if (!m) return null; const o = new Float32Array(m.length); for (let i = 0; i < m.length; i++) o[i] = m[i] / 255; return o; };
function store(p, now) {
  if (!idb || p.status !== "done" || p.removed) return;
  clearTimeout(p._st);
  const go = () => idbDo("readwrite", s => s.put({ id: p.id, name: p.name, blob: p.file, vs: p.plan.vs, auto: p.auto, pick: p.pick, m: q8(p.m320), score: p.plan.score, reason: p.plan.reason, at: p.at }));
  if (now) go(); else p._st = setTimeout(go, 800);
}

/* ---------- очередь ---------- */
function addFiles(files, opt = {}) {
  let n = 0;
  for (const f of files) {
    if (!(/^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name || ""))) continue;
    const p = { id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), file: f, name: f.name || "фото", status: "queued", thumbs: [null, null, null], pick: 0, at: Date.now() + n, from: opt.from };
    S.photos.push(p); buildCard(p); n++;
  }
  if (n && opt.from !== "phone") toast(n === 1 ? "Фото в очереди" : `${n} фото в очереди`, 1800);
  updLib(); runQueue();
  if (n && isPhone() && !S.cur) setM("lib");
}
function buildCard(p) {
  const c = el("div", "pc"), th = el("div", "pt"), meta = el("div"), nm = el("div", "pn", baseName(p.name)), st = el("div", "ps"), bar = el("div", "pbar"), bi = el("i");
  bar.append(bi); meta.append(nm, st, bar);
  const open = el("button", "pm"); open.type = "button"; open.setAttribute("aria-label", "Открыть " + p.name); open.addEventListener("click", () => { if (p.status === "done") { select(p, p.pick); if (isPhone()) setM("edit"); } });
  const x = el("button", "px", "×"); x.type = "button"; x.setAttribute("aria-label", "Убрать " + p.name); x.addEventListener("click", e => { e.stopPropagation(); removePhoto(p); });
  c.append(th, meta, open, x); $("#plist").append(c);
  p.dom = { c, th, st, bar, bi }; setStatus(p, "в очереди", .02);
}
function setStatus(p, text, prog, score) {
  if (!p.dom) return; const d = p.dom; d.st.textContent = "";
  if (score) { const dot = el("i", "dot " + (score === "strong" ? "ok" : "")); d.st.append(dot); }
  d.st.append(document.createTextNode(text));
  d.bar.hidden = prog == null; if (prog != null) d.bi.style.width = Math.round(prog * 100) + "%";
}
function cardThumb(p) {
  const t = p.thumbs[p.pick] || p.thumbs.find(Boolean); if (!t || !p.dom) return;
  const c = document.createElement("canvas"), k = 128 / Math.max(t.width, t.height); c.width = Math.round(t.width * k); c.height = Math.round(t.height * k);
  c.getContext("2d").drawImage(t, 0, 0, c.width, c.height); p.dom.th.textContent = ""; p.dom.th.append(c);
}
function updLib() {
  const n = S.photos.length, done = S.photos.filter(p => p.status === "done").length;
  $("#lcount").textContent = n; $("#lempty").hidden = n > 0;
  $("#bZip").disabled = !done; $("#bClear").disabled = !n; $("#eZip").disabled = !done;
  for (const p of S.photos) if (p.dom) p.dom.c.classList.toggle("sel", p === S.cur);
}
async function removePhoto(p) {
  p.removed = true; S.photos = S.photos.filter(q => q !== p); if (p.dom) p.dom.c.remove();
  idbDo("readwrite", s => s.delete(p.id));
  if (S.cur === p) { const nx = S.photos.find(q => q.status === "done"); if (nx) select(nx, nx.pick); else clearSel(); }
  updLib();
}
async function runQueue() {
  if (S.busy) return; S.busy = true;
  for (const p of [...S.photos]) {
    if (p.status !== "queued" || p.removed) continue;
    try { await (p.restore ? restorePhoto(p) : processPhoto(p)); }
    catch (e) { console.warn(e); p.status = "error"; setStatus(p, "не открылся: " + (e.message || e), null); if (p.dom) p.dom.st.style.color = "var(--bad)"; }
  }
  S.busy = false; updLib();
  if (S.photos.some(p => p.status === "queued" && !p.removed)) runQueue();
}
async function thumbsFor(p, data) {
  for (let i = 0; i < 3; i++) { await tick(); if (p.removed) return; const c = document.createElement("canvas"); paint(c, data, p.plan.vs[i]); p.thumbs[i] = c; setStatus(p, "варианты", .55 + .15 * (i + 1)); }
}
async function processPhoto(p) {
  p.status = "working"; setStatus(p, isHeic(p.file) ? "перевожу HEIC" : "открываю", .1); await tick();
  p.file = await normalize(p.file); if (p.removed) return;
  const data = await decode(p.file, THUMB); setStatus(p, "жду вырез", .25); await ortReady;
  let ms = null, m320 = null;
  if (ortState === "ok") { setStatus(p, "вырезаю объект", .4); await tick(); m320 = await segment(data.cv); ms = maskStats(m320, data.w, data.h); }
  if (p.removed) return;
  prep(data, m320); p.m320 = m320;
  const pl = plan(ms, data, data.w, data.h, !!m320); p.plan = pl; p.auto = clone(pl.vs);
  await thumbsFor(p, data); if (p.removed) return;
  finishPhoto(p); store(p, true);
}
async function restorePhoto(p) {
  p.status = "working"; setStatus(p, "открываю", .3); await tick();
  const r = p.restore, data = await decode(p.file, THUMB); p.m320 = f32(r.m);
  prep(data, p.m320); p.plan = { vs: r.vs, score: r.score, reason: r.reason }; p.auto = r.auto || clone(r.vs); p.pick = r.pick || 0;
  await thumbsFor(p, data); if (p.removed) return; p.restore = null; finishPhoto(p);
}
function finishPhoto(p) {
  p.status = "done"; setStatus(p, `${SCORE_NAME[p.plan.score]} · ${varLabel(p.plan.vs[p.pick])}`, null, p.plan.score); cardThumb(p);
  if (!S.cur) select(p, p.pick);
  updLib();
}

/* ---------- выбор и отрисовка ---------- */
function clearSel() {
  S.cur = null; ed.P = null; ed.cache.clear();
  $("#big").hidden = true; $("#vempty").hidden = false; $("#vstrip").hidden = true; $("#vtools").hidden = true;
  $("#insp").classList.add("off"); $("#ioff").hidden = false; $("#bQuick").disabled = true;
  $("#crumb").innerHTML = "<span>свет на чёрном</span>";
}
function select(p, i) {
  if (!p || !p.plan) return;
  if (S.cur !== p) ed.cache.clear();
  S.cur = p; S.vi = i; p.pick = i; ed.P = clone(p.plan.vs[i]); if (ed.P.edge == null) ed.P.edge = .45;
  ed.hist = []; ed.fut = []; ed.pending = false; ed.recId = null; updUndo();
  $("#vempty").hidden = true; $("#big").hidden = false; $("#vstrip").hidden = false; $("#vtools").hidden = false;
  $("#insp").classList.remove("off"); $("#ioff").hidden = true; $("#bQuick").disabled = false;
  anim.blob = null; $("#aSave").hidden = true; $("#aMsg").textContent = "";
  buildStrip(); syncControls(); updCrumb(); updLib(); setStatus(p, `${SCORE_NAME[p.plan.score]} · ${varLabel(p.plan.vs[i])}`, null, p.plan.score); cardThumb(p);
  queueRender(false); store(p);
}
function updCrumb() {
  const p = S.cur, c = $("#crumb"); c.textContent = ""; if (!p) return;
  c.append(el("b", "", baseName(p.name)), el("span", "", `вариант ${S.vi + 1} из 3 · ${SCORE_NAME[p.plan.score]}`));
}
function buildStrip() {
  const box = $("#vstrip"), p = S.cur; box.textContent = "";
  p.thumbs.forEach((t, k) => {
    const b = el("button", "vb"); b.type = "button"; b.setAttribute("aria-pressed", String(k === S.vi)); b.title = "Клавиша " + (k + 1);
    const w = el("div", "vt"); if (t) { const c = document.createElement("canvas"), h = 148, kk = h / t.height; c.width = Math.round(t.width * kk); c.height = h; c.getContext("2d").drawImage(t, 0, 0, c.width, c.height); w.append(c); }
    const s = el("span"); s.append(el("b", "", String(k + 1)), document.createTextNode(varLabel(p.plan.vs[k])));
    b.append(w, s); b.addEventListener("click", () => { if (k !== S.vi) select(p, k); }); box.append(b);
  });
  box.append(el("div", "vsp"));
  const sc = el("div", "ps"); sc.style.cssText = "align-self:center;white-space:normal;max-width:300px;text-align:right";
  sc.append(el("i", "dot " + (p.plan.score === "strong" ? "ok" : "")), document.createTextNode(p.plan.reason)); box.append(sc);
}
function previewSide() { const r = $("#view").getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); return Math.max(900, Math.min(2200, Math.round(Math.max(r.width, r.height) * dpr))); }
async function dataFor(p, side) {
  const key = p.id + ":" + side;
  if (!ed.cache.has(key)) { const d = await decode(p.file, side); prep(d, p.m320); ed.cache.set(key, d); if (ed.cache.size > 3) ed.cache.delete(ed.cache.keys().next().value); }
  return ed.cache.get(key);
}
function queueRender(fast) {
  stopAnim(); ed.fast = fast; $("#tDraft").hidden = !fast;
  if (ed.raf) return; ed.raf = true;
  requestAnimationFrame(async () => {
    ed.raf = false; const p = S.cur, i = S.vi, P = ed.P; if (!p || !P) return;
    const fast = ed.fast, side = fast ? (isPhone() ? 700 : 900) : previewSide();
    const d = await dataFor(p, side); if (p !== S.cur || i !== S.vi) return;
    const big = $("#big"); paint(big, d, P); ed.lastSide = side;
    $("#tDraft").hidden = !fast;
    if (!fast) afterFinal(p, i, P);
  });
}
function afterFinal(p, i, P) {
  p.plan.vs[i] = clone(P);
  const big = $("#big"), t = p.thumbs[i] || document.createElement("canvas"), k = THUMB / Math.max(big.width, big.height);
  t.width = Math.round(big.width * k); t.height = Math.round(big.height * k); t.getContext("2d").drawImage(big, 0, 0, t.width, t.height); p.thumbs[i] = t;
  const vb = $$("#vstrip .vb")[i];
  if (vb) { const c = $("canvas", vb), s = $("span", vb); if (c) c.getContext("2d").drawImage(t, 0, 0, c.width, c.height); if (s) { s.textContent = ""; s.append(el("b", "", String(i + 1)), document.createTextNode(varLabel(P))); } }
  cardThumb(p); setStatus(p, `${SCORE_NAME[p.plan.score]} · ${varLabel(P)}`, null, p.plan.score);
  store(p); if (curTab === "exp") drawExpPrev();
}
function redrawSign() { const c = $("#big"); if (!c._base) return; const ctx = c.getContext("2d"); ctx.putImageData(c._base, 0, 0); drawSign(ctx, c.width, c.height, ed.P); }

/* ---------- отмена ---------- */
function begin() { if (!ed.P) return false; if (!ed.pending) { ed.hist.push(JSON.stringify(ed.P)); if (ed.hist.length > 100) ed.hist.shift(); ed.fut = []; ed.pending = true; } return true; }
function commit(keepRec) { ed.pending = false; if (!keepRec) ed.recId = null; syncControls(); queueRender(false); updUndo(); }
function edit(fn, keepRec) { if (!begin()) return; fn(ed.P); commit(keepRec); }
function updUndo() { $("#bUndo").disabled = !ed.hist.length; $("#bRedo").disabled = !ed.fut.length; }
function undo() { if (!ed.hist.length) return; ed.fut.push(JSON.stringify(ed.P)); ed.P = JSON.parse(ed.hist.pop()); ed.pending = false; syncControls(); queueRender(false); updUndo(); }
function redo() { if (!ed.fut.length) return; ed.hist.push(JSON.stringify(ed.P)); ed.P = JSON.parse(ed.fut.pop()); syncControls(); queueRender(false); updUndo(); }

/* ---------- панель правки ---------- */
const LBL = {
  length: { smear: "Длина шлейфа", sort: "Длина хвоста", slit: "Сдвиг щелей", hold: "Длина", lines: "Длина нитей" },
  step: { smear: "Шаг ступени", sort: "Шаг ступени", slit: "Ширина щели", hold: "Шаг ступени", lines: "Шаг ступени" },
  n: { smear: "Ступеней", sort: "Ступеней", slit: "Уровни сдвига", hold: "Макс. ступеней в полосе", lines: "Ступеней" },
  fine: { smear: "Тонкие полосы", sort: "Тонкие полосы", slit: "Тонкие полосы", hold: "Тонкие полосы", lines: "Ширина пучков" },
  bend: { lines: "Изгиб" }, density: { lines: "Плотность пучков" }
};
const FX_NOTE = {
  smear: "Цвет тянется шлейфом и ложится ступенями.",
  sort: "Пиксели в ярких полосах выстраиваются по яркости и стекают в сторону шлейфа.",
  slit: "Кадр режется на узкие щели, каждая сдвигается на свою ступень.",
  hold: "У каждой полосы своё число ступеней, будто плёнка рвётся кусками.",
  lines: "Из ярких мест вылетают пучки тонких нитей их цвета. Рисунок каждый раз новый."
};
const SHAPE = [["length", .02, .3, .005, 3], ["step", .02, .14, .005, 3], ["n", 0, 8, 1, 0], ["fine", 0, .9, .05, 2], ["bend", 0, 1, .05, 2], ["density", 0, 1, .05, 2]];
$("#shape").innerHTML = SHAPE.map(([k, mn, mx, st]) => `<div id="${k}Row"><div class="fl rst"><label for="${k}" title="Двойной клик — вернуть авто"></label><output id="o-${k}"></output></div><input id="${k}" type="range" min="${mn}" max="${mx}" step="${st}"></div>`).join("");
const DIG = { length: 3, step: 3, n: 0, fine: 2, bend: 2, density: 2, edge: 2, sens: 2, glow: 2, grain: 2 };
const fmtV = (k, v) => k === "n" ? String(Math.round(v)) : (+v).toFixed(DIG[k] === 3 ? 3 : 2);
for (const k of Object.keys(DIG)) {
  const inp = $("#" + k);
  inp.addEventListener("input", () => { if (!begin()) return; ed.P[k] = +inp.value; $("#o-" + k).textContent = fmtV(k, +inp.value); fill(inp); queueRender(true); });
  inp.addEventListener("change", () => commit());
  const lab = $(`label[for=${k}]`); if (lab) lab.addEventListener("dblclick", () => { const a = S.cur && S.cur.auto[S.vi]; if (a && a[k] != null) edit(P => { P[k] = a[k]; }); });
}
function syncControls() {
  const P = ed.P; if (!P) return; if (!P.effect) P.effect = "smear"; if (P.bend == null) P.bend = .5; if (P.density == null) P.density = .5; if (!P.flow) P.flow = "wave";
  setPressed($("#fx"), P.effect); $("#fxNote").textContent = FX_NOTE[P.effect];
  setPressed($("#flow"), P.flow); setPressed($("#src"), P.src); setPressed($("#mode"), P.mode); setPressed($("#dir"), P.dir); setPressed($("#tone"), P.tone);
  for (const k of Object.keys(DIG)) { const inp = $("#" + k); inp.value = P[k]; $("#o-" + k).textContent = fmtV(k, P[k]); fill(inp); }
  for (const [k] of SHAPE) { const l = $(`label[for=${k}]`); if (l) l.textContent = (LBL[k][P.effect] || LBL[k].lines); }
  const lines = P.effect === "lines", hasMask = !!(S.cur && S.cur.m320);
  $("#flowBox").hidden = !lines; $("#reseed").hidden = !(lines || P.effect === "slit" || P.effect === "hold"); $("#bendRow").hidden = !lines; $("#densityRow").hidden = !lines;
  $$("#src button").forEach(b => b.disabled = (b.dataset.v === "subject" || b.dataset.v === "both") && !hasMask);
  $("#edgeRow").classList.toggle("off", !(P.src === "subject" || P.src === "both"));
  $("#sensRow").classList.toggle("off", !(P.src === "light" || P.src === "both" || P.effect === "sort" || P.effect === "lines"));
  $("#modeRow").classList.toggle("off", P.src === "light" || P.src === "lum" || P.effect === "slit");
  $("#sign").checked = !!P.sign.on; $("#sr").value = P.sign.r; $("#o-sr").textContent = P.sign.r.toFixed(3); fill($("#sr"));
  $("#srRow").classList.toggle("off", !P.sign.on); $("#signHint").hidden = !P.sign.on; $("#view").classList.toggle("signing", !!P.sign.on);
  $("#sFx").textContent = FX_NAME[P.effect]; $("#sSrc").textContent = `${SRC_NAME[P.src]} ${ARROW[P.dir]}`; $("#sTone").textContent = TONE_NAME[P.tone] || ""; $("#sSign").textContent = P.sign.on ? "вкл" : "";
  const r = allRecipes().find(x => x.id === ed.recId); $("#sRec").textContent = r ? r.name : ""; drawRecipes();
}
function segBind(id, fn) { $("#" + id).addEventListener("click", e => { const b = e.target.closest("button"); if (!b || b.disabled) return; fn(b.dataset.v); }); }
segBind("fx", v => edit(P => { P.effect = v; if (v === "lines" && !P._linesInit) Object.assign(P, { length: .14, step: .03, n: 3, fine: .5, sens: .55, mode: "smear", _linesInit: true }); }));
segBind("flow", v => edit(P => { P.flow = v; }));
segBind("src", v => edit(P => { P.src = v; }));
segBind("mode", v => edit(P => { P.mode = v; }));
segBind("dir", v => edit(P => { P.dir = v; }));
segBind("tone", v => edit(P => { P.tone = v; }));
$("#reseed").addEventListener("click", () => edit(P => { P.seed = 1 + (Math.random() * 1e6 | 0); }));
function autoSign(p) {
  const m = p.m320; if (!m) return null; const N = 320; let top = -1, bot = -1;
  for (let y = 0; y < N && top < 0; y++) for (let x = 0; x < N; x++) if (m[y * N + x] > .5) { top = y; break; }
  for (let y = N - 1; y >= 0 && bot < 0; y--) for (let x = 0; x < N; x++) if (m[y * N + x] > .5) { bot = y; break; }
  if (top < 0) return null;
  const band = Math.max(4, Math.round((bot - top) * .14)); let sx = 0, cnt = 0, mn = N, mx = 0;
  for (let y = top; y < Math.min(N, top + band); y++) for (let x = 0; x < N; x++) if (m[y * N + x] > .5) { sx += x; cnt++; mn = Math.min(mn, x); mx = Math.max(mx, x); }
  const t = p.thumbs.find(Boolean), w = t ? t.width : 1, h = t ? t.height : 1, hw = (mx - mn + 1) / N * w;
  return { x: sx / cnt / N, y: (top + band * .55) / N, r: Math.min(.25, Math.max(.03, hw * .62 / Math.max(w, h))) };
}
$("#sign").addEventListener("change", e => edit(P => { P.sign.on = e.target.checked; if (P.sign.on && !P.sign.moved) { const a = autoSign(S.cur); if (a) Object.assign(P.sign, a); } }));
$("#sr").addEventListener("input", e => { if (!begin()) return; ed.P.sign.r = +e.target.value; $("#o-sr").textContent = ed.P.sign.r.toFixed(3); fill(e.target); redrawSign(); });
$("#sr").addEventListener("change", () => commit());
$("#bUndo").addEventListener("click", undo); $("#bRedo").addEventListener("click", redo);
$("#bReset").addEventListener("click", () => { if (S.cur) edit(P => Object.assign(P, clone(S.cur.auto[S.vi]))); });

/* знак тянется по кадру; эффект не пересчитывается, поверх рисуется только знак */
let dragging = false, dragOff = { x: 0, y: 0 };
const evPos = e => { const r = $("#big").getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
$("#big").addEventListener("pointerdown", e => {
  if (!ed.P || !ed.P.sign.on || anim.timer) return; e.preventDefault(); begin();
  const q = evPos(e), s = ed.P.sign, c = $("#big"), Sx = Math.max(c.width, c.height);
  const inside = Math.hypot((q.x - s.x) * c.width, (q.y - s.y) * c.height) <= s.r * Sx * 1.2;
  dragOff = inside ? { x: s.x - q.x, y: s.y - q.y } : { x: 0, y: 0 }; dragging = true; $("#view").classList.add("drag");
  try { c.setPointerCapture(e.pointerId); } catch (_) {} moveSign(q);
});
function moveSign(q) { const s = ed.P.sign; s.x = Math.min(1, Math.max(0, q.x + dragOff.x)); s.y = Math.min(1, Math.max(0, q.y + dragOff.y)); s.moved = true; redrawSign(); }
$("#big").addEventListener("pointermove", e => { if (dragging) moveSign(evPos(e)); });
const endDrag = () => { if (!dragging) return; dragging = false; $("#view").classList.remove("drag"); commit(); };
$("#big").addEventListener("pointerup", endDrag); $("#big").addEventListener("pointercancel", endDrag);

/* до / после */
let showingOrig = false;
async function showOrig(on) {
  if (!S.cur || on === showingOrig || anim.timer) return; showingOrig = on; $("#tOrig").hidden = !on;
  const big = $("#big"), ctx = big.getContext("2d");
  if (on) { const d = await dataFor(S.cur, ed.lastSide || previewSide()); if (!showingOrig) return; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, big.width, big.height); ctx.drawImage(d.cv, 0, 0, big.width, big.height); }
  else redrawSign();
}
const cmp = $("#bCmp");
cmp.addEventListener("pointerdown", e => { e.preventDefault(); showOrig(true); });
["pointerup", "pointerleave", "pointercancel"].forEach(t => cmp.addEventListener(t, () => showOrig(false)));

/* ---------- рецепты ---------- */
const LOOK = ["effect", "mode", "dir", "length", "step", "n", "fine", "sens", "glow", "grain", "tone", "edge", "flow", "bend", "density"];
const BUILTIN = [
  { id: "b-night", name: "Ночь", look: { effect: "smear", dir: "left", mode: "ghost", length: .09, step: .06, n: 5, fine: .45, glow: 1, grain: .6, tone: "cool" } },
  { id: "b-evening", name: "Вечер 2700K", look: { effect: "smear", dir: "down", mode: "smear", length: .12, step: .06, n: 5, fine: .5, glow: 1.1, grain: .6, tone: "warm" } },
  { id: "b-figure", name: "Фигура под знак", look: { effect: "smear", dir: "down", mode: "ghost", length: .10, step: .06, n: 4, fine: .45, glow: .9, grain: .6, tone: "frame" }, sign: true },
  { id: "b-sort", name: "Сортинг вниз", look: { effect: "sort", dir: "down", mode: "ghost", length: .06, step: .05, n: 3, fine: .35, sens: .55, glow: 1, grain: .6, tone: "frame" } },
  { id: "b-lwave", name: "Линии: поток", look: { effect: "lines", flow: "wave", dir: "right", mode: "smear", length: .16, step: .035, n: 4, fine: .55, sens: .55, bend: .45, density: .45, glow: 1.1, grain: .6, tone: "cool" } },
  { id: "b-lcol", name: "Линии: колонны", look: { effect: "lines", flow: "columns", dir: "up", mode: "smear", length: .2, step: .05, n: 4, fine: .45, sens: .5, bend: 0, density: .4, glow: 1.2, grain: .6, tone: "warm" } },
  { id: "b-lchaos", name: "Линии: хаос", look: { effect: "lines", flow: "chaos", dir: "right", mode: "smear", length: .18, step: .02, n: 1, fine: .5, sens: .6, bend: .7, density: .65, glow: 1, grain: .6, tone: "cool" } },
  { id: "b-slit", name: "Щель вбок", look: { effect: "slit", dir: "left", mode: "smear", length: .10, step: .05, n: 4, fine: .3, glow: 1, grain: .6, tone: "frame" } }
];
let userRec = ls.get("recipes", []);
const allRecipes = () => [...BUILTIN, ...userRec];
function saveRecipes() { ls.set("recipes", userRec); if (cloud.ok) cloud.col.doc("recipes").set({ kind: "recipes", list: userRec, at: Date.now() }).catch(e => console.warn(e)); }
function drawRecipes() {
  const box = $("#recs"); box.textContent = "";
  for (const r of allRecipes()) {
    const b = el("button", "rc" + (r.id === ed.recId ? " on" : ""), r.name); b.type = "button";
    b.addEventListener("click", e => { if (e.target.classList.contains("rx")) return; applyRecipe(r); });
    if (r.id.startsWith("u-")) { const x = el("span", "rx", "×"); x.setAttribute("role", "button"); x.setAttribute("aria-label", "Удалить рецепт " + r.name); x.addEventListener("click", ev => { ev.stopPropagation(); userRec = userRec.filter(q => q.id !== r.id); saveRecipes(); drawRecipes(); $("#rMsg").textContent = "Рецепт удалён."; }); b.append(x); }
    box.append(b);
  }
  $("#rAll").disabled = !ed.recId;
}
function applyLook(P, r, p) {
  for (const k of LOOK) if (r.look[k] != null) P[k] = r.look[k];
  if (r.sign) { P.sign.on = true; if (!P.sign.moved) { const a = autoSign(p); if (a) Object.assign(P.sign, a); } }
  return P;
}
function applyRecipe(r) { if (!ed.P) return; edit(P => applyLook(P, r, S.cur), true); ed.recId = r.id; syncControls(); $("#rMsg").textContent = ""; }
$("#rAll").addEventListener("click", async () => {
  const r = allRecipes().find(x => x.id === ed.recId); if (!r) return;
  const done = S.photos.filter(p => p.status === "done"); let k = 0; $("#rAll").disabled = true;
  for (const p of done) {
    $("#rMsg").textContent = `Применяю к ${++k} из ${done.length}`; await tick();
    const P = applyLook(clone(p.plan.vs[p.pick]), r, p); p.plan.vs[p.pick] = P;
    const d = prep(await decode(p.file, THUMB), p.m320), c = document.createElement("canvas"); paint(c, d, P); p.thumbs[p.pick] = c; cardThumb(p); store(p);
  }
  $("#rMsg").textContent = `«${r.name}» стоит у ${done.length} фото в выбранном варианте.`; $("#rAll").disabled = false;
  if (S.cur) select(S.cur, S.cur.pick);
});
$("#rSave").addEventListener("click", () => { const b = $("#rSaveBox"); b.hidden = !b.hidden; if (!b.hidden) $("#rName").focus(); });
$("#rSaveOk").addEventListener("click", () => {
  if (!ed.P) return; const name = $("#rName").value.trim() || `Мой ${userRec.length + 1}`, look = {};
  for (const k of LOOK) look[k] = ed.P[k];
  const r = { id: "u-" + Date.now().toString(36), name, look, sign: !!ed.P.sign.on }; userRec.push(r); saveRecipes();
  ed.recId = r.id; drawRecipes(); $("#rSaveBox").hidden = true; $("#rName").value = "";
  $("#rMsg").textContent = cloud.ok ? `«${name}» сохранён и виден на всех твоих устройствах.` : `«${name}» сохранён в этом браузере.`;
});
$("#rName").addEventListener("keydown", e => { if (e.key === "Enter") $("#rSaveOk").click(); });

/* ---------- вкладки ---------- */
let curTab = "edit";
function setTab(t) {
  curTab = t; $$(".itabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.t === t)));
  $$("[data-pane]").forEach(s => s.hidden = s.dataset.pane !== t);
  $("#bSave").hidden = false; if (t === "exp") drawExpPrev();
}
$$(".itabs button").forEach(b => b.addEventListener("click", () => setTab(b.dataset.t)));
function setM(m) {
  $("#app").dataset.m = m; $$("#mtabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.m === m)));
  if (m !== "lib") setTab(m);
  if (isPhone()) window.scrollTo(0, 0);
}
$$("#mtabs button").forEach(b => b.addEventListener("click", () => setM(b.dataset.m)));

/* ---------- анимация ---------- */
const anim = { timer: null, blob: null, ext: "webm", busy: false };
const CURVES = [["linear", "ровно"], ["sine", "плавно"], ["ease", "мягко"], ["burst", "рывок"], ["pause", "пауза"]];
const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
function curveAt(kind, p) {
  const tri = 1 - Math.abs(2 * p - 1);
  if (kind === "linear") return tri; if (kind === "sine") return .5 - .5 * Math.cos(2 * Math.PI * p);
  if (kind === "ease") return easeIO(tri); if (kind === "burst") return p < .25 ? 1 - Math.pow(1 - p / .25, 3) : 1 - easeIO((p - .25) / .75);
  if (kind === "pause") return easeIO(Math.min(1, tri * 1.6)); return tri;
}
$("#aCurve").innerHTML = CURVES.map(([k, n]) => { let d = ""; for (let i = 0; i <= 40; i++) { const x = 4 + i / 40 * 52, y = 25 - curveAt(k, i / 40) * 21; d += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1); } return `<button type="button" data-v="${k}"><svg viewBox="0 0 60 28" fill="none" stroke="currentColor" stroke-width="1.6"><path d="${d}"/></svg>${n}</button>`; }).join("");
function syncAnim() { setPressed($("#aDur"), UI.dur); setPressed($("#aCurve"), UI.curve); setPressed($("#aHold"), UI.hold); setPressed($("#aSide"), UI.aside); $("#aRgb").checked = UI.rgb; }
segBind("aDur", v => { UI.dur = +v; saveUI(); syncAnim(); }); segBind("aCurve", v => { UI.curve = v; saveUI(); syncAnim(); });
segBind("aHold", v => { UI.hold = +v; saveUI(); syncAnim(); }); segBind("aSide", v => { UI.aside = +v; saveUI(); syncAnim(); });
$("#aRgb").addEventListener("change", e => { UI.rgb = e.target.checked; saveUI(); });
function stopAnim() { if (anim.timer) { clearInterval(anim.timer); anim.timer = null; $("#tAnim").hidden = true; $("#aStop").hidden = true; } }
function drawRgbSign(ctx, w, h, P, lag) {
  const s = P.sign, Sx = Math.max(w, h), r = s.r * Sx, cx = s.x * w, cy = s.y * h, lw = Math.max(1.5, Sx * .003), [dx, dy] = DIRS[P.dir];
  ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = lw * 1.4;
  [["#ff0000", 1], ["#00ff00", .55], ["#0000ff", .2]].forEach(([col, k]) => { ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(cx + dx * lag * k, cy + dy * lag * k, r * 1.14, 0, Math.PI * 2); ctx.stroke(); });
  ctx.restore();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function pickMime() { if (!window.MediaRecorder) return null; for (const m of ["video/mp4;codecs=avc1.42E01F", "video/mp4", "video/webm;codecs=vp9", "video/webm"]) if (MediaRecorder.isTypeSupported(m)) return m; return null; }
$("#aMake").addEventListener("click", async () => {
  if (!ed.P || anim.busy) return; anim.busy = true; stopAnim();
  const btn = $("#aMake"), msg = $("#aMsg"), pr = $("#aProg"), bar = $("i", pr); btn.disabled = true; $("#aSave").hidden = true; pr.hidden = false;
  try {
    const dur = UI.dur, hold = UI.hold, fps = 24, U = Math.round(dur * fps / hold), p = S.cur, P0 = clone(ed.P);
    const d = prep(await decode(p.file, UI.aside), p.m320), W = d.w & ~1, H = d.h & ~1, frames = [];
    for (let u = 0; u < U; u++) {
      msg.textContent = `Кадр ${u + 1} из ${U}`; bar.style.width = (u / U * 80).toFixed(1) + "%"; await tick(); if (p !== S.cur) throw new Error("сменилось фото");
      const a = curveAt(UI.curve, u / U), P = clone(P0); P.amt = a; P.grainSeed = u + 1; const rgb = P.sign.on && UI.rgb; if (rgb) P.sign.on = false;
      const c = document.createElement("canvas"); paint(c, d, P);
      if (rgb) drawRgbSign(c.getContext("2d"), c.width, c.height, P0, a * P0.sign.r * Math.max(c.width, c.height) * 1.2);
      const fc = document.createElement("canvas"); fc.width = W; fc.height = H; fc.getContext("2d").drawImage(c, 0, 0); frames.push(fc);
    }
    const big = $("#big"); big.width = W; big.height = H; big._base = null; const bctx = big.getContext("2d");
    let fi = 0; const show = () => { bctx.drawImage(frames[Math.floor(fi / hold) % U], 0, 0); fi = (fi + 1) % (U * hold); };
    const mime = pickMime();
    if (mime) {
      msg.textContent = `Записываю видео, ${dur} с`;
      const rec = document.createElement("canvas"); rec.width = W; rec.height = H; const rctx = rec.getContext("2d");
      const stream = rec.captureStream(fps), mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 16e6 }), chunks = [];
      mr.ondataavailable = e => e.data.size && chunks.push(e.data); const stopped = new Promise(r => mr.onstop = r);
      rctx.drawImage(frames[0], 0, 0); mr.start(); const t0 = performance.now(), total = U * hold;
      for (let i = 0; i < total; i++) { const f = frames[Math.floor(i / hold)]; rctx.drawImage(f, 0, 0); bctx.drawImage(f, 0, 0); bar.style.width = (80 + i / total * 20).toFixed(1) + "%"; await sleep(Math.max(0, t0 + (i + 1) * 1000 / fps - performance.now())); }
      mr.stop(); await stopped;
      anim.blob = new Blob(chunks, { type: mime.split(";")[0] }); anim.ext = mime.includes("mp4") ? "mp4" : "webm"; $("#aSave").hidden = false;
      $("#aSave").textContent = `Скачать ${anim.ext.toUpperCase()}`;
      msg.textContent = anim.ext === "mp4" ? "Готово: MP4, петля. Превью крутится в кадре." : "Готово, но этот браузер пишет только WebM. Для Instagram открой qapGen в Safari или Chrome.";
    } else msg.textContent = "Этот браузер не записывает видео. Превью работает.";
    anim.timer = setInterval(show, 1000 / fps); $("#aStop").hidden = false; $("#tAnim").hidden = false;
  } catch (e) { msg.textContent = "Анимация не собралась: " + (e.message || e); }
  btn.disabled = false; anim.busy = false; pr.hidden = true;
});
$("#aStop").addEventListener("click", () => { stopAnim(); queueRender(false); });
$("#aSave").addEventListener("click", async () => { if (!anim.blob) return; try { await saveBlob(`${safe(S.cur.name)} qapgen loop.${anim.ext}`, anim.blob); toast("Видео отправлено на сохранение"); } catch (e) { $("#aMsg").textContent = "Не сохранилось: " + (e.message || e); } });

/* ---------- экспорт ---------- */
let downloads = null;
async function saveBlob(name, blob) {
  if (downloads) { await downloads.save({ filename: name, data: blob }); return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const RATIO = { 45: 4 / 5, 11: 1, 916: 9 / 16 };
const FRAME_NOTE = { none: "Кадр без полей, как посчитан.", 45: "Чёрные поля до 4:5 — пост в Instagram.", 11: "Чёрные поля до квадрата.", 916: "Чёрные поля до 9:16 — сторис и обложка reels.", post: "Пост 4:5 как в брендбуке: кадр на чёрном паспарту, этикетка и знак." };
function syncExp() {
  setPressed($("#eFrame"), UI.frame); setPressed($("#eSide"), UI.side); setPressed($("#eFmt"), UI.fmt);
  $("#eNote").textContent = FRAME_NOTE[UI.frame]; $("#postBox").hidden = UI.frame !== "post";
  if (!$("#eNum").value) $("#eNum").value = ls.get("num", 1);
  $("#eL2").placeholder = ed.P ? `${FX_NAME[ed.P.effect]} · ${SRC_NAME[ed.P.src]}` : "смаз · объект";
  $("#eTitle").placeholder = "без названия";
}
segBind("eFrame", v => { UI.frame = v; saveUI(); syncExp(); drawExpPrev(); });
segBind("eSide", v => { UI.side = +v; saveUI(); syncExp(); });
segBind("eFmt", v => { UI.fmt = v; saveUI(); syncExp(); });
["eTitle", "eL2", "eNum"].forEach(id => $("#" + id).addEventListener("input", () => drawExpPrev()));
function postLabel(p, P) {
  const num = Math.max(1, +$("#eNum").value || 1);
  return { t: $("#eTitle").value.trim() || "без названия", l2: $("#eL2").value.trim() || `${FX_NAME[P.effect]} · ${SRC_NAME[P.src]}`, l3: `№ ${String(num).padStart(3, "0")} · ${today()}` };
}
function drawBrandSign(ctx, x, y, s) {
  ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s * .31, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#fffefa"; ctx.lineWidth = s * .022; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s * .36, 0, Math.PI * 2); ctx.stroke();
  const a = -50 * Math.PI / 180; ctx.fillStyle = "#ffa757"; ctx.beginPath(); ctx.arc(x + s / 2 + s * .36 * Math.cos(a), y + s / 2 + s * .36 * Math.sin(a), s * .042, 0, Math.PI * 2); ctx.fill();
}
function compose(src, frame, side, lab) {
  if (frame === "none") return src;
  const out = document.createElement("canvas"), ctx = out.getContext("2d");
  if (frame === "post") {
    const k = side / 1350, W = Math.round(1080 * k), H = Math.round(1350 * k), m = 90 * k, bw = W - 2 * m, bh = H - m - 250 * k;
    out.width = W; out.height = H; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
    const sc = Math.min(bw / src.width, bh / src.height), dw = Math.round(src.width * sc), dh = Math.round(src.height * sc);
    // кадр растворяется в чёрном у краёв, как в брендбуке
    const t = document.createElement("canvas"); t.width = dw; t.height = dh; const tc = t.getContext("2d");
    tc.imageSmoothingQuality = "high"; tc.drawImage(src, 0, 0, dw, dh); tc.globalCompositeOperation = "destination-in";
    const gv = tc.createLinearGradient(0, 0, 0, dh); gv.addColorStop(0, "rgba(0,0,0,0)"); gv.addColorStop(.07, "#000"); gv.addColorStop(.88, "#000"); gv.addColorStop(1, "rgba(0,0,0,0)"); tc.fillStyle = gv; tc.fillRect(0, 0, dw, dh);
    const gh = tc.createLinearGradient(0, 0, dw, 0); gh.addColorStop(0, "rgba(0,0,0,0)"); gh.addColorStop(.06, "#000"); gh.addColorStop(.94, "#000"); gh.addColorStop(1, "rgba(0,0,0,0)"); tc.fillStyle = gh; tc.fillRect(0, 0, dw, dh);
    ctx.drawImage(t, m + (bw - dw) / 2, m + (bh - dh) / 2);
    const fs = 26 * k, lh = fs * 1.28, y3 = H - m - 2 * k, y2 = y3 - lh, y1 = y2 - lh;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffa757"; ctx.beginPath(); ctx.arc(m + fs * .19, y1 - fs * .34, fs * .19, 0, Math.PI * 2); ctx.fill();
    ctx.font = `500 ${fs}px "Inter Tight", sans-serif`; ctx.fillStyle = "#fffefa"; ctx.fillText(lab.t, m + fs * .62, y1);
    ctx.font = `400 ${fs}px "Inter Tight", sans-serif`; ctx.fillStyle = "#8f8f8f"; ctx.fillText(lab.l2, m, y2); ctx.fillText(lab.l3, m, y3);
    drawBrandSign(ctx, W - m - 56 * k, H - m - 60 * k, 56 * k);
    return out;
  }
  const r = RATIO[frame]; let W = src.width, H = src.height;
  if (W / H > r) H = Math.round(W / r); else W = Math.round(H * r);
  out.width = W; out.height = H; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); ctx.drawImage(src, (W - src.width) / 2 | 0, (H - src.height) / 2 | 0);
  return out;
}
function drawExpPrev() {
  syncExp(); const pv = $("#expPrev"), big = $("#big"); if (!S.cur || !ed.P || big.hidden) return;
  const src = document.createElement("canvas"), k = 700 / Math.max(big.width, big.height); src.width = Math.round(big.width * k); src.height = Math.round(big.height * k);
  src.getContext("2d").drawImage(big, 0, 0, src.width, src.height);
  const c = compose(src, UI.frame, 700, postLabel(S.cur, ed.P)); pv.width = c.width; pv.height = c.height; pv.getContext("2d").drawImage(c, 0, 0);
}
async function renderOut(p, P) {
  if (UI.frame === "post") await document.fonts.load(`500 40px "Inter Tight"`).catch(() => {});
  const side = UI.frame === "post" ? Math.round(UI.side * .76) : UI.side;
  const d = prep(await decode(p.file, side), p.m320), c = document.createElement("canvas"); paint(c, d, P);
  return compose(c, UI.frame, UI.side, postLabel(p, P));
}
const blobOf = c => new Promise(r => c.toBlob(r, UI.fmt === "jpg" ? "image/jpeg" : "image/png", .93));
const outName = (p, i) => `${safe(p.name)} qapgen ${i + 1}${UI.frame === "none" ? "" : " " + (UI.frame === "post" ? "post" : { 45: "4x5", 11: "1x1", 916: "9x16" }[UI.frame])}.${UI.fmt === "jpg" ? "jpg" : "png"}`;
async function saveCurrent() {
  if (!S.cur || !ed.P) return; const msg = $("#eMsg"); msg.textContent = "Готовлю файл"; toast("Готовлю файл", 1500);
  try {
    const c = await renderOut(S.cur, ed.P); await saveBlob(outName(S.cur, S.vi), await blobOf(c));
    if (UI.frame === "post") { const n = (+$("#eNum").value || 1) + 1; ls.set("num", n); $("#eNum").value = n; }
    msg.textContent = `Сохранено: ${c.width}×${c.height}`; toast("Файл отправлен на сохранение");
  } catch (e) { msg.textContent = "Не сохранилось: " + (e.message || e); toast("Не сохранилось", 3000); }
}
$("#eSave").addEventListener("click", saveCurrent); $("#bSave").addEventListener("click", saveCurrent); $("#bQuick").addEventListener("click", saveCurrent);
async function saveAll() {
  const done = S.photos.filter(p => p.status === "done"); if (!done.length) return;
  const msg = $("#eMsg"), b1 = $("#eZip"), b2 = $("#bZip"); b1.disabled = b2.disabled = true;
  try {
    if (!window.JSZip) await loadScript("jszip.min.js");
    const z = new JSZip(), used = new Set(); let k = 0;
    for (const p of done) {
      msg.textContent = `Считаю ${++k} из ${done.length}`; b2.textContent = `${k} из ${done.length}`; await tick();
      const c = await renderOut(p, p.plan.vs[p.pick]); let nm = outName(p, p.pick), j = 2; while (used.has(nm)) nm = nm.replace(/(\.\w+)$/, ` ${j++}$1`); used.add(nm);
      z.file(nm, await blobOf(c), { compression: "STORE" });
    }
    msg.textContent = "Упаковываю"; await saveBlob(`qapgen ${today()}.zip`, await z.generateAsync({ type: "blob" })); msg.textContent = `Архив: ${done.length} фото`; toast("Архив отправлен на сохранение");
  } catch (e) { msg.textContent = "Архив не собрался: " + (e.message || e); }
  b1.disabled = b2.disabled = false; b2.textContent = "Скачать все";
}
$("#eZip").addEventListener("click", saveAll); $("#bZip").addEventListener("click", saveAll);
$("#bClear").addEventListener("click", async () => {
  if (!S.photos.length || !await ask("Убрать все фото?", `Из библиотеки уйдут ${S.photos.length} фото и их правки. Оригиналы на диске и в телефоне останутся.`, "Убрать")) return;
  for (const p of [...S.photos]) removePhoto(p); clearSel(); toast("Библиотека пуста");
});

/* ---------- телефон: входящие ---------- */
const devId = (() => { let d = ls.get("dev", null); if (!d) { d = "d" + Math.random().toString(36).slice(2, 10); ls.set("dev", d); } return d; })();
const cloud = { ok: false, col: null, assets: null, items: [], seen: new Set(), first: true, pending: new Map() };
const blobUrl = it => typeof it.url === "string" && it.url.startsWith("/_blob/") ? it.url : "/_blob/" + encodeURIComponent(it.asset);
async function initCloud() {
  try {
    if (!window.claude || !window.claude.use) return;
    downloads = await window.claude.use("downloads").catch(() => null);
    const [db, assets, user] = await Promise.all(["db", "assets", "user"].map(n => window.claude.use(n).catch(() => null)));
    if (!db || !assets || !user) return;
    const uid = await user.id(); if (!uid) return;
    cloud.col = db.collection("data/users/" + uid); cloud.assets = assets; cloud.ok = true; updPhoneUI();
    const t = setTimeout(() => { if (!cloud.loaded) $("#iempty").textContent = "Входящие пока не отвечают. Проверь интернет."; }, 10000);
    cloud.unsub = cloud.col.where("kind", "==", "inbox").onSnapshot(s => { if (!s.metadata.fromCache) { cloud.loaded = true; clearTimeout(t); } onInbox(s); },
      e => { clearTimeout(t); console.warn(e); $("#iempty").textContent = "Входящие сейчас недоступны."; });
    const r = await cloud.col.doc("recipes").get().catch(() => null);
    if (r && r.exists) { const list = (r.data().list || []).filter(x => x && typeof x.id === "string" && x.look); const ids = new Set(list.map(x => x.id)); const merged = [...list, ...userRec.filter(x => !ids.has(x.id))]; const changed = merged.length !== list.length; userRec = merged; ls.set("recipes", userRec); if (changed) saveRecipes(); drawRecipes(); }
    else if (userRec.length) saveRecipes();
  } catch (e) { console.warn("cloud", e); }
  updPhoneUI();
}
function updPhoneUI() {
  const ph = isPhone();
  $("#inbox").hidden = !cloud.ok || (ph && !cloud.items.some(it => it.dev !== devId));
  $("#sendbox").hidden = !cloud.ok || !ph;
  $("#bPhone .hm").textContent = ph ? "На компьютер" : "С телефона";
}
function onInbox(snap) {
  const items = snap.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(it => typeof it.asset === "string" && it.asset).sort((a, b) => (b.at || 0) - (a.at || 0));
  const prevIds = new Set(cloud.items.map(i => i.id)); cloud.items = items;
  const others = items.filter(it => it.dev !== devId), mine = items.filter(it => it.dev === devId);
  const fresh = others.filter(it => !it.taken && !prevIds.has(it.id));
  // входящие на этом устройстве
  const g = $("#igrid"); g.textContent = "";
  for (const it of others.slice(0, 16)) {
    const b = el("button", "it" + (it.taken ? " taken" : "")); b.type = "button"; b.title = (it.name || "фото") + (it.taken ? " · уже в работе" : " · взять в работу");
    const im = el("img"); im.alt = it.name || "фото с телефона"; im.loading = "lazy"; im.src = blobUrl(it); b.append(im); if (it.taken) b.append(el("span", "ck", "✓"));
    b.addEventListener("click", () => importItem(it, true)); g.append(b);
  }
  const wait = others.filter(it => !it.taken).length;
  $("#icount").textContent = others.length ? (wait ? `ждут ${wait}` : `${others.length} фото`) : "";
  $("#iempty").hidden = others.length > 0; $("#iClear").hidden = !items.length;
  const badge = $("#inBadge"); badge.hidden = !wait; badge.textContent = wait;
  // отправленные с этого устройства
  const sent = $("#sent"); sent.textContent = "";
  for (const [, row] of cloud.pending) sent.append(row);
  for (const it of mine.slice(0, 20)) {
    const r = el("div", "srow"), im = el("img"); im.alt = ""; im.loading = "lazy"; im.src = blobUrl(it);
    const nm = el("b", "", baseName(it.name)), st = el("span", "", it.taken ? "в работе на компьютере" : "ждёт компьютер"); r.append(im, nm, st); sent.append(r);
  }
  updPhoneUI();
  if (!cloud.first && fresh.length) toast(fresh.length === 1 ? "С телефона пришло фото" : `С телефона пришло ${fresh.length} фото`);
  cloud.first = false;
  if (UI.autoIn) for (const it of others) if (!it.taken && !cloud.seen.has(it.id)) importItem(it, false);
}
async function importItem(it, manual) {
  if (cloud.seen.has(it.id) && !manual) return; cloud.seen.add(it.id);
  try {
    const r = await fetch(blobUrl(it)); if (!r.ok) throw new Error("файл не скачался (" + r.status + ")");
    const b = await r.blob(), f = new File([b], it.name || "phone.jpg", { type: b.type || "image/jpeg" });
    addFiles([f], { from: "phone" });
    if (!it.taken) await cloud.col.doc(it.id).update({ taken: Date.now(), takenBy: devId }).catch(e => console.warn(e));
    if (manual) toast("Фото взято в работу");
  } catch (e) { cloud.seen.delete(it.id); toast("Не забрал фото: " + (e.message || e), 4000); }
}
$("#autoIn").checked = UI.autoIn;
$("#autoIn").addEventListener("change", e => { UI.autoIn = e.target.checked; saveUI(); if (UI.autoIn) for (const it of cloud.items) if (it.dev !== devId && !it.taken) importItem(it, false); });
$("#iClear").addEventListener("click", async () => {
  const n = cloud.items.length; if (!n || !await ask("Очистить входящие?", `${n} фото удалятся из хранилища qapGen навсегда. В галерее телефона и в библиотеке qapGen они останутся.`)) return;
  let k = 0; for (const it of [...cloud.items]) { try { await cloud.assets.delete(it.asset).catch(() => {}); await cloud.col.doc(it.id).delete(); k++; } catch (e) { console.warn(e); } }
  toast(`Удалено из входящих: ${k}`);
});
async function prepUpload(f) {
  let file = f;
  try { if (isHeic(f) && !(await canDecode(f))) file = await normalize(f); } catch (_) {}
  const big = file.size > 15e6, odd = !/^image\/(jpeg|png|webp)$/.test(file.type);
  if (!big && !odd) return file;
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }), sc = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close();
  return await new Promise(r => c.toBlob(r, "image/jpeg", .92));
}
async function sendFiles(files) {
  if (!cloud.ok) { openPhone(); return; }
  const list = [...files].filter(f => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name || "")); if (!list.length) return;
  setM("lib"); let ok = 0;
  for (const f of list) {
    const key = Math.random().toString(36).slice(2), row = el("div", "srow"), im = el("img"); im.alt = "";
    try { im.src = URL.createObjectURL(f); } catch (_) {}
    const st = el("span", "", "готовлю"); row.append(im, el("b", "", baseName(f.name)), st); cloud.pending.set(key, row); $("#sent").prepend(row);
    try {
      const blob = await prepUpload(f); st.textContent = "отправляю";
      const res = await cloud.assets.upload(blob);
      const id = "in-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
      await cloud.col.doc(id).set({ kind: "inbox", asset: res.id, url: res.url, name: String(f.name || "фото.jpg").slice(0, 120), size: res.sizeBytes || blob.size, at: Date.now(), dev: devId });
      ok++; cloud.pending.delete(key); row.remove();
    } catch (e) {
      console.warn(e); st.textContent = e && e.code === "quota_exceeded" ? "место кончилось" : "не ушло"; st.style.color = "var(--bad)";
      setTimeout(() => { cloud.pending.delete(key); row.remove(); }, 8000);
    }
  }
  if (ok) toast(ok === 1 ? "Фото ушло на компьютер" : `На компьютер ушло ${ok} фото`);
}
let qrDone = false;
async function openPhone() {
  if (isPhone() && cloud.ok) { $("#fileSend").click(); return; }
  $("#mPhone").hidden = false; $("#artUrl").value = ART_URL; $("#mPhoneNo").hidden = cloud.ok; $("#mPhoneSteps").hidden = !cloud.ok; $("#mPhoneX").focus();
  if (cloud.ok && !qrDone) {
    try { if (!window.qrcode) await loadScript("qrcode.js"); const q = qrcode(0, "M"); q.addData(ART_URL); q.make(); $("#qr").innerHTML = q.createSvgTag(4, 0); qrDone = true; }
    catch (_) { $("#qr").hidden = true; }
  }
}
$("#bPhone").addEventListener("click", openPhone); $("#bPhone2").addEventListener("click", openPhone);
$("#mPhoneX").addEventListener("click", () => { $("#mPhone").hidden = true; });
$("#bCopy").addEventListener("click", async () => { try { await navigator.clipboard.writeText(ART_URL); toast("Ссылка скопирована"); } catch (_) { $("#artUrl").select(); toast("Выдели и скопируй ссылку"); } });
$("#bSend").addEventListener("click", () => $("#fileSend").click());
$("#fileSend").addEventListener("change", e => { sendFiles(e.target.files); e.target.value = ""; });

/* ---------- установка как приложение ---------- */
(async () => {
  try {
    if (!window.claude || !window.claude.use) return;
    const desktop = await window.claude.use("desktop"); if (!desktop || desktop.fs || !desktop.install) return;
    const b = $("#bInstall"), st = await desktop.install.state();
    if (st === "available") { b.hidden = false; b.addEventListener("click", async () => { try { await desktop.install.request(); b.textContent = "Установлено"; b.disabled = true; } catch (_) { toast("Не установилось, попробуй ещё раз"); } }); }
  } catch (_) {}
})();

/* ---------- ввод файлов ---------- */
const pick = () => $("#file").click();
$("#bAdd").addEventListener("click", pick); $("#bAdd2").addEventListener("click", pick);
$("#file").addEventListener("change", e => { addFiles([...e.target.files]); e.target.value = ""; });
let dragN = 0;
window.addEventListener("dragenter", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { dragN++; $("#dropOv").hidden = false; } });
window.addEventListener("dragleave", () => { dragN = Math.max(0, dragN - 1); if (!dragN) $("#dropOv").hidden = true; });
window.addEventListener("dragover", e => e.preventDefault());
window.addEventListener("drop", e => { e.preventDefault(); dragN = 0; $("#dropOv").hidden = true; if (e.dataTransfer && e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });

/* ---------- клавиши ---------- */
window.addEventListener("keydown", e => {
  const tag = (e.target.tagName || "").toLowerCase(); if (tag === "input" && e.target.type !== "range" || tag === "textarea") return;
  if (!$("#mAsk").hidden || !$("#mPhone").hidden || !$("#mKeys").hidden) { if (e.key === "Escape") { $("#mPhone").hidden = $("#mKeys").hidden = true; if (!$("#mAsk").hidden) $("#mAskNo").click(); } return; }
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); saveCurrent(); return; }
  if (mod) return;
  if (e.key === "?") { $("#mKeys").hidden = false; return; }
  if (!S.cur) return;
  if (tag === "input") return;
  if (["1", "2", "3"].includes(e.key)) { select(S.cur, +e.key - 1); return; }
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    const done = S.photos.filter(p => p.status === "done"), i = done.indexOf(S.cur), j = i + (e.key === "ArrowRight" ? 1 : -1);
    if (done[j]) { e.preventDefault(); select(done[j], done[j].pick); if (done[j].dom) done[j].dom.c.scrollIntoView({ block: "nearest" }); } return;
  }
  if (e.key === "\\") { e.preventDefault(); showOrig(true); return; }
  if (e.key.toLowerCase() === "r" || e.key.toLowerCase() === "к") $("#reseed").click();
});
window.addEventListener("keyup", e => { if (e.key === "\\") showOrig(false); });
$("#mKeysX").addEventListener("click", () => { $("#mKeys").hidden = true; });
$("#bKeys").addEventListener("click", () => { $("#mKeys").hidden = false; $("#mKeysX").focus(); });
let rsT = 0; window.addEventListener("resize", () => { clearTimeout(rsT); rsT = setTimeout(() => { updPhoneUI(); if (S.cur && !anim.timer && previewSide() > ed.lastSide * 1.25) queueRender(false); }, 300); });

/* ---------- старт ---------- */
syncAnim(); syncExp(); drawRecipes(); setTab("edit"); setM("lib");
(async () => {
  idb = await idbOpen();
  const recs = await idbDo("readonly", s => s.getAll());
  if (recs && recs.length) {
    recs.sort((a, b) => (a.at || 0) - (b.at || 0));
    for (const r of recs) { if (!r.blob || !r.vs) continue; const p = { id: r.id, file: r.blob, name: r.name, status: "queued", thumbs: [null, null, null], pick: r.pick || 0, at: r.at, restore: r }; S.photos.push(p); buildCard(p); }
    updLib(); runQueue(); toast(`Библиотека: ${recs.length} фото`, 2000);
  }
})();
initCloud();
}
