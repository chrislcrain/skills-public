"use strict";
/* Concept lab engine. Course content lives in course.js; do not put any here.
   Part 1 (kit and study guides) has no DOM, so scripts/lab.mjs can check a course in Node. */

/* ---------- 1. kit: what course.js may use ---------- */

/** Seeded random numbers: the same seed always gives the same problem. */
function RNG(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    f,
    int: (lo, hi, step = 1) => lo + step * Math.floor(f() * (Math.floor((hi - lo) / step) + 1)),
    pick: (list) => list[Math.floor(f() * list.length)],
    shuffle(list) {
      const x = list.slice();
      for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
      return x;
    },
  };
}

/** 1234.5 -> "1,234.50"; negatives get a real minus sign. */
function num(v, d = 0) {
  const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return (v < 0 && /[1-9]/.test(s) ? "−" : "") + s;
}
const usd = (v, d = 0) => num(v, d).replace(/^(−?)/, "$1$");
const pct = (v, d = 0) => num(v, d) + "%"; // v is already in percent: pct(12.5, 1) = "12.5%"
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/* Answer fields. errs: [[wrong value, what led to it], ...]; a rule that equals the answer is dropped. */
const numField = (id, label, answer, { unit = "", dec = 0, tol = 0.5 * 10 ** -dec, errs = [] } = {}) => ({
  kind: "num", id, label, answer, unit, dec, tol,
  errs: errs.map(([value, why], rule) => ({ value, why, rule })).filter((e) => Number.isFinite(e.value) && Math.abs(e.value - answer) > tol * 2),
});
/** options: [[value, text], ...]; why: {wrong value: explanation}. Use radio for long options. */
const choice = (id, label, options, answer, why = {}) => ({ kind: "choice", id, label, options, answer, why });
const radio = (id, label, options, answer, why = {}) => ({ kind: "radio", id, label, options, answer, why });
/** accepted: every equivalent wording. Case, spaces and end punctuation are ignored. */
const textField = (id, label, accepted, why = "") => ({ kind: "text", id, label, answer: accepted[0], accepted, why });
/** Click cells in the prompt: give them data-cell="key". names: {key: text}; why: {wrong key: explanation}. */
const cells = (id, label, answer, names, why = {}) => ({ kind: "cells", id, label, answer: answer.slice().sort(), names, why });

/* Pieces of prompts, solutions and visuals. All return HTML strings. */
/** rows: arrays of cells, or {key: true, cells: [...]} to highlight one. */
const table = (head, rows) => `<div class="scroll"><table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${
  rows.map((r) => `<tr${r.key ? ' class="key"' : ""}>${(r.cells || r).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></div>`;
const eqs = (pairs) => `<div class="eqs">${pairs.map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join("")}</div>`;
/** The answer as it should be written on the exam. */
const writeup = (text) => `<p class="writeup"><b>How to write it.</b> ${text}</p>`;
/** items: [label, value, highlight?] */
const outs = (items) => `<div class="outs">${items.map(([l, v, k]) => `<div${k ? ' class="key"' : ""}><small>${l}</small><b>${v}</b></div>`).join("")}</div>`;
/** rows: [label, value, highlight?] */
function bars(rows, { max = Math.max(...rows.map((r) => Math.abs(r[1]))) || 1, fmt = (v) => num(v) } = {}) {
  return `<div class="bars">${rows.map(([l, v, k]) =>
    `<div class="${k ? "key" : ""}${v < 0 ? " neg" : ""}">${l}<span><i style="width:${Math.min(100, (Math.abs(v) / max) * 100).toFixed(2)}%"></i></span><b>${fmt(v)}</b></div>`).join("")}</div>`;
}
function ticks(lo, hi, n = 5) {
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw - 1e-12);
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toPrecision(10));
  return out;
}
/** SVG axes plus draw({x, y, line, point, text, rect, vline, hline}). x and y are [min, max].
    Classes: c1 c2 c3 ref for lines; f1 f2 f3 pos neg for fills. */
function chart({ x: [x0, x1], y: [y0, y1], label, xl = "", yl = "", xf = (v) => num(v), yf = (v) => num(v), h = 270, draw }) {
  if (![x0, x1, y0, y1].every(Number.isFinite) || x0 >= x1 || y0 >= y1) throw new Error(`chart "${label}" has a bad range: x ${x0} to ${x1}, y ${y0} to ${y1}`);
  const W = 560, L = 60, R = 16, T = 12, B = 46, n = (v) => +v.toFixed(2);
  const x = (v) => n(L + ((v - x0) / (x1 - x0)) * (W - L - R)), y = (v) => n(h - B - ((v - y0) / (y1 - y0)) * (h - T - B));
  const ln = (a, b, c, d, cls) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" class="${cls}"/>`;
  const text = (a, b, s, { anchor = "start", cls = "", dx = 0, dy = 0 } = {}) => `<text x="${n(x(a) + dx)}" y="${n(y(b) + dy)}" text-anchor="${anchor}" class="${cls}">${s}</text>`;
  const body = draw({
    x, y, text,
    line: (pts, cls = "c1") => `<polyline class="${cls}" points="${pts.map((p) => `${x(p[0])},${y(p[1])}`).join(" ")}"/>`,
    point: (a, b, s = "") => `<circle class="pt" cx="${x(a)}" cy="${y(b)}" r="6"/>${s && text(a, b, s, a > (x0 + x1) / 2 ? { anchor: "end", dx: -11, dy: -9, cls: "strong" } : { dx: 11, dy: -9, cls: "strong" })}`,
    rect: (a, b, c, d, cls = "f1", op = 0.7) => `<rect class="${cls}" opacity="${op}" x="${Math.min(x(a), x(c))}" y="${Math.min(y(b), y(d))}" width="${n(Math.abs(x(c) - x(a)))}" height="${n(Math.abs(y(d) - y(b)))}"/>`,
    vline: (v, s = "") => ln(x(v), T, x(v), h - B, "ref") + (s && text(v, y1, s, { dx: 5, dy: 11 })),
    hline: (v, s = "") => ln(L, y(v), W - R, y(v), "ref") + (s && text(x1, v, s, { anchor: "end", dy: -6 })),
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(label)}">${
    ticks(y0, y1).map((v) => ln(L, y(v), W - R, y(v), "gr") + `<text class="tk" text-anchor="end" x="${L - 7}" y="${y(v) + 4}">${yf(v)}</text>`).join("")}${
    ticks(x0, x1, 6).map((v) => `<text class="tk" text-anchor="middle" x="${x(v)}" y="${h - B + 17}">${xf(v)}</text>`).join("")}${
    ln(L, h - B, W - R, h - B, "ax")}${ln(L, T, L, h - B, "ax")}${
    xl && `<text class="tk" text-anchor="middle" x="${(W + L) / 2}" y="${h - 8}">${xl}</text>`}${
    yl && `<text class="tk" text-anchor="middle" transform="translate(13 ${(h - B) / 2}) rotate(-90)">${yl}</text>`}${body}</svg>`;
}

/* ---------- 2. grading and text ---------- */

function parseNum(s) {
  s = String(s ?? "").trim().replace(/−/g, "-").replace(/[$€£,\s]/g, "").replace(/[%x]$/i, "");
  const neg = /^\(.*\)$/.test(s);
  if (neg) s = s.slice(1, -1);
  return s === "" || !Number.isFinite(Number(s)) ? null : neg ? -Number(s) : Number(s);
}
const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
const closeTo = (f, v, to) => Math.abs(v - to) <= f.tol * (1 + 1e-9) + 1e-12;
const asPercent = (f, raw, v) => f.unit === "%" && !/%/.test(raw) && Math.abs(v) <= 1 && Math.abs(f.answer) > 1; // 0.12 typed for 12%
function fmtNum(f, v) {
  const t = f.unit === "$" ? usd(v, f.dec) : num(v, f.dec);
  return f.unit === "%" ? t + "%" : f.unit && f.unit !== "$" ? `${t} ${f.unit}` : t;
}
function showAnswer(f) {
  if (f.kind === "num") return fmtNum(f, f.answer);
  if (f.kind === "text") return f.answer;
  if (f.kind === "cells") return f.answer.map((k) => f.names[k]).join("; ") || "none";
  return f.options.find((o) => o[0] === f.answer)?.[1];
}
/** -> {ok, why}: why is the likely cause, when a known mistake matches. */
function grade(f, given) {
  if (f.kind === "num") {
    let v = parseNum(given);
    if (v === null) return { ok: false, why: "" };
    if (asPercent(f, given, v)) v *= 100;
    if (closeTo(f, v, f.answer)) return { ok: true, why: "" };
    return { ok: false, why: f.errs.find((e) => closeTo(f, v, e.value))?.why || (closeTo(f, -v, f.answer) ? "The size is right but the sign is flipped." : "") };
  }
  if (f.kind === "text") {
    const ok = f.accepted.some((a) => norm(a) === norm(given));
    return { ok, why: ok ? "" : f.why };
  }
  if (f.kind === "cells") {
    const got = (given || []).slice().sort(), wrong = got.find((k) => !f.answer.includes(k));
    const missed = f.answer.filter((k) => !got.includes(k)).length;
    const ok = wrong === undefined && !missed;
    return { ok, why: ok ? "" : wrong !== undefined ? `${f.names[wrong]}: ${f.why[wrong] || "this one does not belong."}` : got.length ? `Right so far, but ${missed} more to find.` : "" };
  }
  return { ok: given === f.answer, why: given === f.answer ? "" : f.why[given] || "" };
}
/** HTML -> plain text, for study notes and the tutor. */
function toText(html) {
  return String(html).replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<su([pb])>([\s\S]*?)<\/su\1>/g, (_, k, t) => (k === "p" ? "^" : "_") + (/^[\w.]+$/.test(t) ? t : `(${t})`)).replace(/<\/t[hd]>\s*<t[hd][^>]*>/g, " | ")
    .replace(/<li[^>]*>/g, "\n- ").replace(/<\/b><span>/g, ": ").replace(/<(p|div|tr|ul|ol|h\d)\b[^>]*>/g, "\n").replace(/<br>/g, "\n")
    .replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
    .replace(/&(lt|gt|amp|quot|nbsp);/g, (_, k) => ({ lt: "<", gt: ">", amp: "&", quot: '"', nbsp: " " })[k])
    .replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/* ---------- 3. lookups and study guides ---------- */

const LEVELS = { source: "Original numbers", easy: "Warm-up", exam: "Exam", hard: "Stretch" };
const levelsOf = (d) => d.levels || ["easy", "exam", "hard"];
const byId = (list, id) => list.find((x) => x.id === id);
const inLab = (list, lab) => list.filter((x) => x.lab === lab.id);
const bullets = (a) => a.map((s) => `- ${toText(s)}`).join("\n");
const numbered = (a) => a.map((s, i) => `${i + 1}. ${toText(s)}`).join("\n");
const agentNote = (extra = "") => `> **For the study agent.** ${COURSE.agentNote}${extra}`;
const principles = () => `## First principles\n\n${numbered(COURSE.foundations)}\n`;

function drillGuide(d, h = "##") {
  return `${h} ${d.name}\n\n*Source: ${d.src}*\n\n**The idea.** ${toText(d.study.idea)}\n\n**Mechanics**\n\n${numbered(d.study.steps)}\n\n` +
    `**Common mistakes**\n\n${bullets(d.study.traps)}\n\n**Talk it through**\n\n${bullets(d.study.talk)}\n`;
}
function deckGuide(deck, h = "##") {
  return `${h} Concept: ${deck.title}\n\n${toText(deck.hook)}\n\n${deck.slides.map((s) => `**${toText(s.title)}**\n\n${bullets(s.points)}\n\n${toText(s.notes)}\n`).join("\n")}`;
}
const labGuide = (lab) => `# ${lab.label} · ${lab.name}\n\n**Method**\n\n${numbered(lab.method)}\n\n` +
  inLab(DECKS, lab).map((d) => deckGuide(d)).join("\n") + "\n" + inLab(DRILLS, lab).map((d) => drillGuide(d)).join("\n");
const fullGuide = () => `# ${COURSE.title}: study guide\n\n${agentNote()}\n\n${principles()}\n## Patterns that repeat\n\n${bullets(COURSE.patterns)}\n\n${
  LABS.map(labGuide).join("\n")}${COURSE.outOfScope ? `\n# Not covered\n\n${COURSE.outOfScope}\n` : ""}`;
const answerKey = (q) => `${q.fields.map((f) => `- ${toText(f.label)}: ${toText(showAnswer(f))}`).join("\n")}\n\nWorked solution:\n\n${toText(q.solution)}`;
function problemGuide({ drill, q, seed, level }, work) {
  const lab = byId(LABS, drill.lab), others = inLab(DRILLS, lab).filter((x) => x !== drill).map((x) => x.name);
  return `# Study notes: ${drill.name}\n\n${agentNote(' Do not reveal anything under "Answer key" until I ask for it.')}\n\n` +
    `## Where this sits in the course\n\n**${lab.label} · ${lab.name}.**${others.length ? ` Other drills in this lab: ${others.join(", ")}.` : ""}\n\n${principles()}\n${drillGuide(drill)}\n` +
    `## The problem\n\n${toText(q.prompt)}\n\n## What I have entered so far\n\n${work}\n\n## Hints, in order\n\n${numbered(q.hints)}\n\n` +
    `## Answer key (reveal only when asked)\n\n${answerKey(q)}\n\n---\n${COURSE.title}, seed ${seed}, level ${LEVELS[level]}.\n`;
}

/** Resolve a visual: defaults, then this use's own starting values. */
function visual(name, params = {}) {
  const spec = VISUALS[name](params), v = {};
  for (const s of spec.sliders || []) v[s.k] = s.value;
  for (const t of spec.toggles || []) v[t.k] = t.value ?? 0;
  return { spec, v, state: spec.state ? spec.state() : {} };
}

/* ---------- 4. the app ---------- */

function start(saved) {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const on = (sel, fn, r = document) => $$(sel, r).forEach((e) => e.addEventListener("click", () => fn(e.dataset, e)));
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(`${COURSE.id}:${k}`)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`${COURSE.id}:${k}`, JSON.stringify(v)); } catch { /* private window */ } },
  };
  const use = (name) => { try { return Promise.resolve(globalThis.claude?.use?.(name) ?? null).catch(() => null); } catch { return Promise.resolve(null); } };
  const downloads = use("downloads"), sample = use("sample");
  const seen = store.get("seen", {}), record = store.get("record", {}); // record: {drill id: [last 20 scores]}
  const session = { rows: {}, n: 0, right: 0 }, recent = [];
  let cur = null, level = store.get("level", "exam"), timer = 0, keys = null;

  document.documentElement.style.setProperty("--page", COURSE.accent);
  document.documentElement.style.setProperty("--brand", COURSE.brand || COURSE.accent);
  document.body.innerHTML = `<div class="app">
    <header class="topbar"><button class="icon" id="menu" aria-label="Menu" aria-expanded="false">☰</button><b>${COURSE.short}</b></header>
    <div class="scrim"></div>
    <nav class="side" aria-label="Labs">
      <div class="side-head"><span class="mark" aria-hidden="true">${COURSE.mark}</span><span class="word">${COURSE.short}</span>
        <button class="icon" id="rail"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button></div>
      <button class="nav" data-go="" title="All concepts"><span class="no">◦</span><span><b>All concepts</b><small>Roadmap and progress</small></span></button><hr>
      ${LABS.map((l, i) => `<button class="nav" data-go="lab-${l.id}" title="${esc(`${l.label}: ${l.name}`)}"><span class="no">${i + 1}</span><span><b>${l.nav || l.name}</b><small>${l.label}</small></span></button>`).join("")}
    </nav>
    <main class="pane" tabindex="-1"><div class="wrap" id="view"></div></main></div>
    <button class="pill" id="how">How to</button><dialog aria-labelledby="dlg-title"></dialog>`;
  const app = $(".app"), view = $("#view"), dialog = $("dialog");

  /* chrome */
  const setRail = (r) => { app.classList.toggle("rail", r); $("#rail").ariaLabel = r ? "Expand the sidebar" : "Collapse the sidebar"; store.set("rail", r); };
  const setMenu = (o) => { app.classList.toggle("open", o); $("#menu").ariaExpanded = String(o); };
  setRail(store.get("rail", false));
  on("#rail", () => (matchMedia("(max-width:767.98px)").matches ? setMenu(false) : setRail(!app.classList.contains("rail"))));
  on("#menu", () => { setMenu(true); $(".side .nav").focus(); });
  on(".scrim", () => setMenu(false));
  on(".side [data-go]", (d) => { setMenu(false); go(d.go); });
  function ask(title, body, action, fn) { // the one dialog: how-to, confirmations, summaries
    dialog.innerHTML = `<h2 id="dlg-title">${title}</h2>${body}<div class="row">${action ? `<button class="btn" id="dlg-ok">${action}</button>` : ""}<button class="btn ghost" id="dlg-x">${action ? "Cancel" : "Close"}</button></div>`;
    on("#dlg-x", () => dialog.close());
    on("#dlg-ok", () => { dialog.close(); fn(); });
    dialog.showModal();
  }
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  on("#how", () => ask("How to use this lab", `
    <h3>1. Learn a concept</h3><p>Each lab has short decks. Every slide has a visual you can move and an explainer below it. Use the arrow keys or the slide list. The last slide is a quick check.</p>
    <h3>2. Practice it</h3><p>Every drill makes new numbers. Pick a level, type plain numbers, and press Enter to move on or check. There are three hints. A wrong answer shows the likely cause when it matches a known mistake.</p>
    <h3>3. Move the numbers</h3><p>“Explore this problem” loads the same numbers into a visual.${COURSE.excel ? " The Excel file has answer cells that turn green or red and a model with live formulas." : ""}</p>
    <h3>4. Talk it through</h3><p>Copy the study notes into any AI chat and ask it to coach you. The notes include the answer key.</p>`));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setMenu(false);
    if (keys && !dialog.open && !e.altKey && !e.ctrlKey && !e.metaKey && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) keys(e);
  });

  /* routing: #lab-id, #deck-id, #drill-id, #mix or #mix-labid */
  const go = (hash) => (location.hash.slice(1) === hash ? route() : (location.hash = hash));
  function route() {
    clearInterval(timer); keys = null; cur = null;
    if (document.fullscreenElement) document.exitFullscreen();
    const hash = location.hash.slice(1), cut = hash.indexOf("-"), kind = cut < 0 ? hash : hash.slice(0, cut), id = cut < 0 ? "" : hash.slice(cut + 1);
    const item = byId({ lab: LABS, deck: DECKS, drill: DRILLS, mix: LABS }[kind] || [], id);
    const page = kind === "mix" && (item || !id) ? () => drillPage(null, item) : item && { lab: () => labPage(item), deck: () => deckPage(item), drill: () => drillPage(item, byId(LABS, item.lab)) }[kind];
    const lab = item && (item.lab || (kind === "lab" || kind === "mix" ? item.id : null));
    $$(".side [data-go]").forEach((b) => { if (b.dataset.go === (lab ? `lab-${lab}` : "")) b.ariaCurrent = "page"; else b.removeAttribute("aria-current"); });
    (page || homePage)();
    on("[data-go]", (d) => go(d.go), view);
    $(".pane").scrollTop = 0;
  }

  /* files and clipboard */
  async function copy(text, status) {
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch { ok = false; }
    status.textContent = ok ? "Copied. Paste it into a chat." : "This view blocked the clipboard. Try the download.";
  }
  async function save(filename, data, status) {
    const dl = await downloads;
    if (!dl) return void (status.textContent = "Downloads are not available in this view. Use Copy instead.");
    try { await dl.save({ filename, data }); status.textContent = `Saved ${filename}.`; }
    catch (e) { status.textContent = e?.code === "declined" ? "Download cancelled." : "Could not save the file."; }
  }
  const slug = (s) => toText(s).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const markdown = (text) => new Blob([text], { type: "text/markdown" });

  /* a visual on the page */
  function mount(host, name, params) {
    const { spec, v, state } = visual(name, params);
    host.innerHTML = `<div class="viz">${spec.title ? `<h3>${spec.title}</h3>` : ""}${spec.intro ? `<p>${spec.intro}</p>` : ""}
      <div class="row">${(spec.presets || []).map((p, i) => `<button class="chip" data-preset="${i}">${p.label}</button>`).join("")}${
        (spec.toggles || []).map((t) => `<span class="row" role="group">${t.options.map((o, i) => `<button class="chip" data-toggle="${t.k}" data-i="${i}">${o}</button>`).join("")}</span>`).join("")}${
        (spec.actions || []).map((a, i) => `<button class="btn ghost" data-act="${i}">${a.label}</button>`).join("")}</div>
      <div class="ctl">${(spec.sliders || []).map((s) => `<label>${s.label}<output data-o="${s.k}"></output><input type="range" data-k="${s.k}" min="${s.min}" max="${s.max}" step="${s.step || 1}"></label>`).join("")}</div>
      <div class="viz-body"></div></div>`;
    const body = $(".viz-body", host);
    const draw = () => {
      for (const s of spec.sliders || []) { $(`[data-k="${s.k}"]`, host).value = v[s.k]; $(`[data-o="${s.k}"]`, host).textContent = (s.fmt || num)(v[s.k]); }
      $$("[data-toggle]", host).forEach((b) => (b.ariaPressed = String(v[b.dataset.toggle] === +b.dataset.i)));
      const focus = document.activeElement?.dataset?.pick;
      try { body.innerHTML = spec.draw(v, state); } catch (e) { console.error(e); body.innerHTML = "<p class=\"viz-note\">This visual could not be drawn with these settings.</p>"; }
      $$("[data-pick]", body).forEach((e) => {
        const pick = () => { spec.pick(e.dataset.pick, v, state); draw(); };
        if (e.tagName !== "BUTTON") { e.tabIndex = 0; e.role = "button"; }
        e.onclick = pick;
        e.onkeydown = (k) => { if (e.tagName !== "BUTTON" && (k.key === "Enter" || k.key === " ")) { k.preventDefault(); k.stopPropagation(); pick(); } };
        if (focus === e.dataset.pick) e.focus({ preventScroll: true });
      });
    };
    $$("[data-k]", host).forEach((i) => i.addEventListener("input", () => { v[i.dataset.k] = +i.value; draw(); }));
    on("[data-toggle]", (d) => { v[d.toggle] = +d.i; draw(); }, host);
    on("[data-preset]", (d) => { Object.assign(v, spec.presets[d.preset].set); draw(); }, host);
    on("[data-act]", (d) => { spec.actions[d.act].run(state, v); draw(); }, host);
    draw();
  }

  /* pages */
  const score = (id) => { const r = record[id]; return r?.length ? Math.round((r.reduce((a, b) => a + b, 0) / r.length) * 100) : null; };
  const facts = (list) => `<dl class="facts">${list.filter((x) => x[1]).map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join("")}</dl>`;
  const head = (title, lede, list = [], aside = "") => `<header class="top"><div><h1>${title}</h1>${lede ? `<p class="lede">${lede}</p>` : ""}${facts(list)}</div>${aside}</header>`;
  const until = () => {
    const m = Math.floor((new Date(COURSE.exam.date) - Date.now()) / 6e4);
    return m <= 0 ? "Now" : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h ${m % 60}m`;
  };
  function homePage() {
    const done = DECKS.filter((d) => seen[d.id]).length, next = DECKS.find((d) => !seen[d.id]) || DECKS[0], exam = COURSE.exam || {};
    const counting = exam.date && new Date(exam.date) > Date.now();
    view.innerHTML = head(COURSE.title, COURSE.lede, [["Concepts", `${done} of ${DECKS.length} viewed`], ["Drills", DRILLS.length], ["Exam", exam.label], ["Format", exam.format]],
      counting ? `<div class="clock">Until the exam<b id="clock">${until()}</b></div>` : "") +
      `<div class="row"><button class="btn" data-go="deck-${next.id}">${done ? (done < DECKS.length ? "Continue" : "Review") : "Start"}: ${next.title}</button><button class="btn ghost" data-go="mix">Mixed drills</button></div>
      <div class="sect"><h2>Roadmap</h2></div><div class="roadmap">${LABS.map((l, i) => {
        const ds = inLab(DECKS, l);
        return `<section class="col"><button class="tile col-head" data-go="lab-${l.id}"><span class="no">${i + 1}</span><b>${l.name}</b><small>${l.label} · ${ds.filter((d) => seen[d.id]).length}/${ds.length} viewed</small></button>${
          ds.map((d) => `<button class="deck-link${seen[d.id] ? " seen" : ""}" data-go="deck-${d.id}">${d.title}${seen[d.id] ? '<span class="sr"> (viewed)</span>' : ""}</button>`).join("")}</section>`;
      }).join("")}</div>
      <div class="sect"><h2>Study guide</h2></div><div class="row"><button class="btn ghost" id="save">Download full guide (.md)</button><button class="btn ghost" id="copy">Copy full guide</button><span class="status" role="status"></span></div>
      <p class="row" style="margin-top:34px"><button class="link" id="reset">Reset progress</button></p>`;
    on("#save", () => save(`${slug(COURSE.title)}-Study-Guide.md`, markdown(fullGuide()), $(".status")));
    on("#copy", () => copy(fullGuide(), $(".status")));
    on("#reset", () => ask("Reset progress?", "<p>This clears viewed concepts and drill scores in this browser. It cannot be undone.</p>", "Reset", () => {
      for (const o of [seen, record]) for (const k in o) delete o[k];
      store.set("seen", seen); store.set("record", record); route();
    }));
    if (counting) timer = setInterval(() => ($("#clock").textContent = until()), 30000);
  }
  function drillCard(d) {
    const s = score(d.id), n = record[d.id]?.length || 0;
    return `<div class="tile"><h3>${d.name}</h3><p>${d.desc}</p><p class="small muted">${d.src}</p><div class="meter${s !== null && s < 60 ? " low" : ""}" aria-hidden="true"><i style="width:${s || 0}%"></i></div>
      <div class="row between"><span class="status">${n ? `${s}% over last ${n}` : "Not tried yet"}</span><button class="btn" data-go="drill-${d.id}">Drill</button></div></div>`;
  }
  function labPage(lab) {
    const ds = inLab(DECKS, lab), i = LABS.indexOf(lab), step = (l, t) => (l ? `<button class="link" data-go="lab-${l.id}">${t(l.name)}</button>` : "<span></span>");
    view.innerHTML = head(lab.name, lab.lede, [["Lecture", lab.label], ["Date", lab.date]]).replace("</dl>", `</dl>${lab.rule ? `<p class="rule">${lab.rule}</p>` : ""}`) +
      `<div class="sect"><h2>Concepts</h2><span class="status">Slides with a visual to move and an explainer</span></div><div class="grid">${ds.map((d, k) =>
        `<button class="tile" data-go="deck-${d.id}"><span class="row"><span class="no">${k + 1}</span><b>${d.title}</b></span><p>${d.hook}</p><span class="status">${d.slides.length + 1} slides${seen[d.id] ? " · viewed" : ""}</span></button>`).join("")}</div>
      ${lab.workspace ? `<div class="sect"><h2>${lab.workspace.title}</h2></div><div class="card" id="workspace"></div>` : ""}
      <div class="sect"><h2>The method</h2></div><div class="card"><ol class="steps">${lab.method.map((s) => `<li>${s}</li>`).join("")}</ol></div>
      <div class="sect"><h2>Practice</h2><span class="status">New numbers every time</span></div><div class="grid">${inLab(DRILLS, lab).map(drillCard).join("")}</div>
      ${lab.sandbox?.length ? `<details class="note" id="sandbox" style="margin-top:34px"><summary>Sandbox: every explorer for this lecture</summary><div></div></details>` : ""}
      <div class="row" style="margin-top:24px"><button class="btn ghost" data-go="mix-${lab.id}">Mixed drills for this lab</button><button class="btn ghost" id="copy">Copy lab notes</button><span class="status" id="st" role="status"></span></div>
      <div class="row between" style="margin-top:24px">${step(LABS[i - 1], (n) => `← ${n}`)}${step(LABS[i + 1], (n) => `${n} →`)}</div>`;
    if (lab.workspace) mount($("#workspace"), lab.workspace.visual, lab.workspace.params);
    $("#sandbox")?.addEventListener("toggle", (e) => {
      const host = $("div", e.target);
      if (!host.children.length) lab.sandbox.forEach((n) => mount(host.appendChild(document.createElement("div")), n));
    });
    on("#copy", () => copy(`${agentNote()}\n\n${principles()}\n${labGuide(lab)}`, $("#st")));
  }

  function deckPage(deck) {
    const lab = byId(LABS, deck.lab), ds = inLab(DECKS, lab), at = ds.indexOf(deck), after = ds[at + 1], last = deck.slides.length;
    const order = RNG(Date.now()).shuffle(deck.check.options.map((_, i) => i));
    let k = 0;
    seen[deck.id] = 1; store.set("seen", seen);
    view.innerHTML = `<div class="row between"><button class="link" data-go="lab-${lab.id}">← ${lab.name}</button><span class="status">Concept ${at + 1} of ${ds.length}</span></div>
      <div class="deck"><div class="film">${[...deck.slides.map((s) => s.title), "Check yourself"].map((t, i) => `<button data-s="${i}"><span>${i + 1}</span>${t}</button>`).join("")}</div>
        <section class="card stage"><div class="row between"><span class="status">${deck.title}</span><span class="count"></span></div><div id="slide"></div>
        <div class="slide-nav"><button class="btn ghost" id="prev">Back</button><button class="btn" id="next"></button></div></section></div>
      <details class="note notes" open><summary>Explainer</summary><p id="notes"></p></details>
      <div class="row" style="margin-top:16px"><button class="btn ghost" id="full">Present full screen</button><button class="btn ghost" id="copy">Copy deck notes</button><span class="status" id="st" role="status"></span></div>`;
    const show = (i) => {
      k = Math.max(0, Math.min(last, i));
      const s = deck.slides[k];
      $(".count").textContent = `${k + 1} / ${last + 1}`;
      $$(".film button").forEach((b, j) => (b.ariaCurrent = String(j === k)));
      $("#prev").disabled = k === 0;
      $("#next").textContent = k < last ? "Next" : after ? `Next: ${after.title}` : "Back to the lab";
      $("#notes").innerHTML = s ? s.notes : deck.hook;
      if (s) {
        $("#slide").innerHTML = `<h2>${s.title}</h2><div class="slide"><ul>${s.points.map((p) => `<li>${p}</li>`).join("")}</ul><div id="vis"></div></div>`;
        return mount($("#vis"), s.visual, s.params);
      }
      $("#slide").innerHTML = `<h2>Check yourself</h2><p style="font-size:17px;margin-bottom:14px">${deck.check.q}</p>${order.map((o) => `<button class="opt" data-a="${o}">${deck.check.options[o]}</button>`).join("")}<p id="why" role="status"></p>
        <div class="sect"><h2>Practice this concept</h2></div><div class="row">${deck.drills.map((id) => `<button class="btn ghost" data-drill="${id}">${byId(DRILLS, id).name}</button>`).join("")}</div>`;
      on("#slide [data-a]", (d, b) => {
        const ok = +d.a === deck.check.answer;
        $$("#slide .opt").forEach((x) => { x.classList.remove("bad"); x.classList.toggle("ok", +x.dataset.a === deck.check.answer); });
        if (!ok) b.classList.add("bad");
        $("#why").innerHTML = `<b>${ok ? "Right." : "Not quite."}</b> ${deck.check.why}`;
      });
      on("#slide [data-drill]", (d) => go(`drill-${d.drill}`));
    };
    const forward = () => (k < last ? show(k + 1) : go(after ? `deck-${after.id}` : `lab-${lab.id}`));
    on(".film button", (d) => show(+d.s)); on("#prev", () => show(k - 1)); on("#next", forward);
    on("#copy", () => copy(`${agentNote()}\n\n${deckGuide(deck, "#")}`, $("#st")));
    on("#full", () => $(".deck").requestFullscreen?.().catch(() => ($("#st").textContent = "Full screen is not available in this view.")));
    keys = (e) => { if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); forward(); } if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); show(k - 1); } };
    show(0);
  }

  /* drills */
  function drillPage(drill, lab, restore) {
    const pool = drill ? [drill] : lab ? inLab(DRILLS, lab) : DRILLS, levels = drill ? levelsOf(drill) : ["easy", "exam", "hard"];
    const lvl = () => (levels.includes(level) ? level : "exam");
    const next = () => {
      const d = pool[Math.floor(Math.random() * pool.length)];
      let seed;
      do seed = 1 + Math.floor(Math.random() * 2147483646); while (recent.includes(seed));
      recent.push(seed); if (recent.length > 20) recent.shift();
      problem(d, seed, levelsOf(d).includes(lvl()) ? lvl() : "exam", next);
    };
    view.innerHTML = `<div class="row between"><button class="link" data-go="${lab ? `lab-${lab.id}` : ""}">← ${lab ? lab.name : "All concepts"}</button><span class="status" id="tally"></span></div>
      <div style="margin:14px 0 18px">${head(drill ? drill.name : "Mixed drills", drill ? "" : lab ? `Every drill from ${lab.label}, in random order.` : "Every drill in the course, in random order.", drill ? [["Source", drill.src]] : [])}</div>
      ${drill ? `<details class="note"><summary>Reminders</summary><ul class="steps">${drill.reminders.map((r) => `<li>${r}</li>`).join("")}</ul></details>` : ""}
      <div class="row" role="group" aria-label="Level" style="margin:16px 0">${levels.map((l) => `<button class="chip" data-level="${l}">${LEVELS[l]}</button>`).join("")}</div><div id="q"></div>`;
    const mark = () => $$("[data-level]").forEach((b) => (b.ariaPressed = String(b.dataset.level === lvl())));
    on("[data-level]", (d) => { level = d.level; store.set("level", level); mark(); next(); });
    mark(); tally();
    if (restore) { problem(byId(DRILLS, restore.drill), restore.seed, restore.level, next); fill(restore.given); } else next();
  }
  const tally = () => { $("#tally").textContent = session.n ? `This session: ${session.right} of ${session.n} right` : ""; };
  const box = (f) => $(`[data-f="${f.id}"]`);
  function given(f) {
    if (f.kind === "cells") return $$("#q [data-cell][aria-pressed=true]").map((c) => c.dataset.cell);
    if (f.kind === "radio") return $("input:checked", box(f))?.value ?? "";
    return $("input,select", box(f)).value;
  }
  function fill(values = {}) {
    for (const f of cur.q.fields) {
      const v = values[f.id];
      if (f.kind === "cells") $$("#q [data-cell]").forEach((c) => (c.ariaPressed = String((v || []).includes(c.dataset.cell))));
      else if (f.kind === "radio") $$("input", box(f)).forEach((i) => (i.checked = i.value === v));
      else if (v) $("input,select", box(f)).value = v;
    }
  }
  function work() {
    return cur.q.fields.map((f) => {
      const g = given(f), shown = f.kind === "cells" ? g.map((k) => f.names[k]).join("; ") : f.options ? f.options.find((o) => o[0] === g)?.[1] : g;
      return `- ${toText(f.label)}: ${toText(shown || "(blank)")}`;
    }).join("\n");
  }
  function fieldHtml(f) {
    const id = `in-${f.id}`;
    if (f.kind === "cells") return `<div class="f full" data-f="${f.id}"><p class="muted">${f.label}</p><p class="res"></p></div>`;
    if (f.kind === "radio") return `<fieldset class="f full" data-f="${f.id}"><legend>${f.label}</legend>${f.options.map(([v, t]) => `<label class="opt"><input type="radio" name="${id}" value="${esc(v)}"><span>${t}</span></label>`).join("")}<p class="res"></p></fieldset>`;
    const input = f.kind === "choice" ? `<select id="${id}"><option value="">Choose…</option>${f.options.map(([v, t]) => `<option value="${esc(v)}">${t}</option>`).join("")}</select>`
      : `<input type="text" id="${id}" autocomplete="off" spellcheck="false"${f.kind === "num" ? ' inputmode="text"' : ""}>`;
    return `<div class="f" data-f="${f.id}"><label for="${id}">${f.label}</label><div class="in">${f.unit === "$" ? "$" : ""}${input}${f.unit && f.unit !== "$" ? f.unit : ""}</div><p class="res"></p></div>`;
  }
  function problem(drill, seed, lv, next) {
    const q = drill.generate(RNG(seed), lv);
    cur = { drill, seed, level: lv, q, hints: 0, tries: 0 };
    $("#q").innerHTML = `<div class="card">${view.querySelector("h1").textContent === drill.name ? "" : `<p class="status" style="margin-bottom:10px">${drill.name}</p>`}<div class="prompt">${q.prompt}</div>
      <form id="form"><div class="fields">${q.fields.map(fieldHtml).join("")}</div>
      <div class="row actions"><button class="btn" id="check">Check answer</button><button type="button" class="btn ghost" id="hint">Hint 1 of ${q.hints.length}</button><button type="button" class="btn ghost" id="new">New problem</button><button type="button" class="btn ghost" id="sum" hidden>Session summary</button></div></form>
      <div id="hints" role="status"></div><div id="out" role="status"></div></div>
      ${q.explore ? `<details class="note" id="explore"><summary>Explore this problem <span class="muted small">(can give the answer away)</span></summary><div></div></details>` : ""}
      <details class="note" id="tutor" hidden><summary>Ask Claude about this problem</summary><div><div class="log"></div><div class="row" style="margin:10px 0">${["Give me a hint", "Explain the concept", "Walk me through it"].map((t) => `<button class="chip" data-ask="${t}">${t}</button>`).join("")}</div>
        <form class="ask"><label class="sr" for="msg">Your question</label><textarea id="msg" rows="2" placeholder="Ask about this problem…"></textarea><button class="btn">Ask</button></form><p class="status" role="status"></p></div></details>
      <div class="row" style="margin-top:16px">${q.model && COURSE.excel ? '<button class="btn ghost" id="xl">Excel file</button>' : ""}<button class="btn ghost" id="save">Study notes (.md)</button><button class="btn ghost" id="copy">Copy study notes</button><span class="status" id="st" role="status"></span></div>`;
    $$("#q .prompt [data-cell]").forEach((c) => {
      const flip = () => (c.ariaPressed = String(c.ariaPressed !== "true"));
      c.tabIndex = 0; c.role = "button"; c.ariaPressed = "false"; c.onclick = flip;
      c.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } };
    });
    $("#form").addEventListener("submit", (e) => { e.preventDefault(); check(); });
    $("#form").addEventListener("keydown", (e) => { // Enter moves to the next blank, then checks
      if (e.key !== "Enter" || !e.target.matches("input[type=text]")) return;
      const all = $$("#form input[type=text]"), i = all.indexOf(e.target), blank = [...all.slice(i + 1), ...all.slice(0, i)].find((x) => !x.value.trim());
      if (blank && e.target.value.trim()) { e.preventDefault(); blank.focus(); }
    });
    on("#hint", (_, b) => {
      cur.hints++;
      $("#hints").innerHTML = `<div class="hints">${q.hints.slice(0, cur.hints).map((h, i) => `<p><b>Hint ${i + 1}.</b> ${h}</p>`).join("")}</div>`;
      b.textContent = cur.hints < q.hints.length ? `Hint ${cur.hints + 1} of ${q.hints.length}` : "No more hints"; b.disabled = cur.hints >= q.hints.length;
    });
    on("#new", next); on("#sum", summary);
    const notes = () => problemGuide(cur, work());
    on("#save", () => save(`Study-notes-${slug(drill.name)}.md`, markdown(notes()), $("#st")));
    on("#copy", () => copy(notes(), $("#st")));
    on("#xl", () => excel($("#st")));
    $("#explore")?.addEventListener("toggle", (e) => { const h = $("div", e.target); if (!h.children.length) mount(h, q.explore.visual, q.explore.params); });
    tutor();
    if (!matchMedia("(pointer:coarse)").matches) $("#form input,#form select")?.focus({ preventScroll: true });
  }
  function check() {
    const { q, drill } = cur, marks = q.fields.map((f) => ({ f, ...grade(f, given(f)) })), right = marks.filter((m) => m.ok).length, all = right === marks.length;
    for (const { f, ok, why } of marks) {
      const el = box(f), res = $(":scope > .res", el);
      el.classList.toggle("ok", ok); el.classList.toggle("bad", !ok);
      res.innerHTML = ok ? "<b>Right</b>" : `<b>Not yet.</b>${why ? ` Likely cause: ${why}` : ""}`;
      if (f.kind === "radio") $$(".opt", el).forEach((o) => { const on = $("input", o).checked; o.classList.toggle("ok", on && ok); o.classList.toggle("bad", on && !ok); });
    }
    if (!cur.tries++) { // only the first try counts
      (record[drill.id] ||= []).push(right / marks.length); if (record[drill.id].length > 20) record[drill.id].shift();
      store.set("record", record);
      const row = (session.rows[drill.id] ||= { clean: 0, hinted: 0, wrong: 0 });
      row[all ? (cur.hints ? "hinted" : "clean") : "wrong"]++; session.n++; session.right += all; tally();
    }
    const unexplained = marks.some((m) => !m.ok && !m.why);
    $("#out").innerHTML = `<p class="verdict ${all ? "ok" : "bad"}">${cur.tries > 1 ? `Try ${cur.tries}: ` : ""}${all ? "All correct." : `${right} of ${marks.length} correct.`}</p>${unexplained ? `<p class="viz-note"><b>Concept:</b> ${q.guide}</p>` : ""}
      <details class="note"${all ? " open" : ""}><summary>${all ? "Worked solution" : "Compare with solution"}</summary><div class="solution">${all ? "" : eqs(q.fields.map((f) => [toText(f.label), showAnswer(f)]))}${q.solution}</div></details>`;
    $("#check").textContent = all ? "Check again" : "Retry";
    $("#new").classList.toggle("ghost", !all); $("#check").classList.toggle("ghost", all); $("#sum").hidden = false;
    if (all) $("#new").focus({ preventScroll: true });
    $("#out").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth", block: "nearest" });
  }
  function summary() {
    const rows = Object.entries(session.rows).sort((a, b) => b[1].wrong - a[1].wrong);
    ask("This session", table(["Drill", "No hints", "With hints", "Missed"], rows.map(([id, r]) => [byId(DRILLS, id).name, r.clean, r.hinted, r.wrong])) +
      (rows[0][1].wrong ? `<p style="margin-top:12px">Most misses: <b>${byId(DRILLS, rows[0][0]).name}</b>.</p>` : ""), rows[0][1].wrong ? "Drill it" : "", () => go(`drill-${rows[0][0]}`));
  }

  /* tutor: only when the page may ask Claude */
  function tutor() {
    const mine = cur, log = $("#tutor .log"), status = $("#tutor .status"), chat = [];
    let busy = false;
    sample.then((s) => { if (s && cur === mine) $("#tutor").hidden = false; });
    const send = async (text) => {
      const s = await sample;
      if (!s || busy || !text.trim()) return;
      busy = true; status.textContent = "";
      const add = (role, t) => { const m = document.createElement("p"); m.className = `msg ${role}`; m.textContent = t; log.append(m); log.scrollTop = log.scrollHeight; return m; };
      add("user", text);
      const reply = add("assistant", "Thinking…");
      const context = `${COURSE.tutor}\nPlain text, short paragraphs, under 150 words unless asked for a full walkthrough. Use this problem's numbers. ${mine.tries ? "The student has checked an answer, so explain freely." : "The student has NOT checked yet: coach with hints and questions, and give final numbers only if they ask for the answer."} Never claim the student entered something that is not listed below.\n\n` +
        `=== Drill ===\n${mine.drill.name}\n\n=== Problem ===\n${toText(mine.q.prompt)}\n\n=== Student's work ===\n${work()}\n\n=== Solution (for you only) ===\n${answerKey(mine.q)}\n\n=== Question ===\n${text}`;
      try {
        const r = await s([...chat, { role: "user", content: context }], { cache: false, onText: (u) => (reply.textContent = u.text) });
        reply.textContent = r.text; chat.push({ role: "user", content: text }, { role: "assistant", content: r.text });
      } catch (e) {
        if (e?.text) reply.textContent = e.text; else reply.remove();
        if (e?.code === "not_granted") $("#tutor")?.setAttribute("hidden", "");
        status.textContent = e?.code === "rate_limited" ? "Too many questions at once. Wait a moment." : "Claude could not answer just now. Try again.";
      }
      busy = false;
    };
    on("[data-ask]", (d) => send(d.ask));
    $(".ask").addEventListener("submit", (e) => { e.preventDefault(); const t = $("#msg").value; $("#msg").value = ""; send(t); });
    $("#msg").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $(".ask").requestSubmit(); } });
  }

  /* Excel: the problem with self-checking answer cells, and a model with live formulas */
  let excelLib = null;
  async function excel(status) {
    status.textContent = "Building the file…";
    try {
      await (excelLib ||= new Promise((ok, no) => {
        const s = document.createElement("script");
        s.src = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js"; s.onload = ok; s.onerror = () => { excelLib = null; no(); };
        document.head.append(s);
      }));
      const book = workbook(new ExcelJS.Workbook(), cur);
      await save(`${slug(cur.drill.name)}-${cur.seed}.xlsx`, new Blob([await book.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), status);
    } catch { status.textContent = "Could not build the file. Check your connection and try again."; }
  }

  /* boot: keep a half-finished problem when a new version of the page loads */
  addEventListener("hashchange", route);
  globalThis.claude?.hot?.snapshot?.(() => cur && { at: location.hash, drill: cur.drill.id, seed: cur.seed, level: cur.level, given: Object.fromEntries(cur.q.fields.map((f) => [f.id, given(f)])) });
  route();
  if (saved?.drill && saved.at === location.hash && byId(DRILLS, saved.drill)) {
    const own = location.hash === `#drill-${saved.drill}`, d = byId(DRILLS, saved.drill);
    try { drillPage(own ? d : null, own ? byId(LABS, d.lab) : byId(LABS, location.hash.slice(5)), saved); on("[data-go]", (x) => go(x.go), view); } catch { route(); }
  }
  globalThis.__lab = { workbook, current: () => cur, go };
}

/** Fill an ExcelJS workbook. q.model(at) returns rows; a cell is a value, {input: value}, or {f: "formula"}; at(row, col) gives an address. */
function workbook(book, { drill, q }) {
  const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb }, bgColor: { argb } });
  const ws = book.addWorksheet("Problem"), bold = { bold: true };
  ws.getColumn(1).width = 60; for (let c = 2; c <= 10; c++) ws.getColumn(c).width = 16;
  ws.getCell("A1").value = drill.name; ws.getCell("A1").font = { bold: true, size: 14 };
  let r = 3;
  for (const line of toText(q.prompt).split("\n")) {
    line.split(" | ").forEach((t, i) => { const v = /\d/.test(t) ? parseNum(t) : null, c = ws.getCell(r, i + 1);
      c.value = v === null ? t : /%$/.test(t) ? v / 100 : v; if (v !== null && /%$/.test(t)) c.numFmt = "0.##%"; });
    if (!line.includes(" | ")) ws.getCell(r, 1).alignment = { wrapText: true, vertical: "top" };
    r++;
  }
  ws.getCell(++r, 1).value = "Your answers (yellow cells turn green when right, red when not)"; ws.getCell(r, 1).font = bold;
  for (const f of q.fields.filter((x) => x.kind !== "cells")) {
    const c = ws.getCell(++r, 2), a = `B${r}`;
    ws.getCell(r, 1).value = toText(f.label); ws.getCell(r, 3).value = f.unit || "";
    c.fill = fill("FFFFF2B3");
    let ok;
    if (f.kind === "num") ok = `IF(ISNUMBER(${a}),ABS(${a}-(${f.answer}))<=${f.tol + 1e-9},FALSE)`;
    else {
      const texts = f.kind === "text" ? f.accepted : f.options.map((o) => toText(o[1])), want = f.kind === "text" ? texts : [toText(showAnswer(f))];
      if (f.kind !== "text") {
        const lists = book.getWorksheet("Lists") || book.addWorksheet("Lists", { state: "hidden" }), col = lists.actualColumnCount + 1, L = lists.getColumn(col).letter;
        texts.forEach((t, i) => (lists.getCell(i + 1, col).value = t));
        c.dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$${L}$1:$${L}$${texts.length}`] };
      }
      ok = `OR(${want.map((t) => `TRIM(${a})="${t.replace(/"/g, '""')}"`).join(",")})`;
    }
    ws.addConditionalFormatting({ ref: a, rules: [
      { type: "expression", priority: 1, formulae: [`AND(${a}<>"",${ok})`], style: { fill: fill("FFC6EFCE") } },
      { type: "expression", priority: 2, formulae: [`AND(${a}<>"",NOT(${ok}))`], style: { fill: fill("FFFFC7CE") } }] });
  }
  if (q.model) {
    const m = book.addWorksheet("Model (spoilers)"), col = (c) => m.getColumn(c).letter;
    m.getColumn(1).width = 34; for (let c = 2; c <= 14; c++) m.getColumn(c).width = 14;
    m.getCell("A1").value = "Change a yellow input and every formula updates."; m.getCell("A1").font = bold;
    q.model((row, c) => `${col(c)}${row + 2}`).forEach((cellsIn, i) => cellsIn.forEach((v, j) => {
      const c = m.getCell(i + 3, j + 1);
      if (v && typeof v === "object") { if ("f" in v) c.value = { formula: v.f }; else { c.value = v.input; c.fill = fill("FFFFF2B3"); } if (v.fmt) c.numFmt = v.fmt; }
      else c.value = v;
    }));
  }
  return book;
}
