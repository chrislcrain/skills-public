#!/usr/bin/env node
/* node lab.mjs check course.js              test every generator, visual, reference and guide
   node lab.mjs build course.js -o lab.html  check, then write one self-contained page
   Node 18+, no dependencies. */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const assets = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");
const [cmd, file, flag, out] = process.argv.slice(2);
if (!["check", "build"].includes(cmd) || !file || (cmd === "build" && (flag !== "-o" || !out))) {
  console.error("usage: lab.mjs check course.js | lab.mjs build course.js -o lab.html");
  process.exit(2);
}
const engine = readFileSync(join(assets, "engine.js"), "utf8"), course = readFileSync(file, "utf8");
const SEEDS = 200, errors = new Map(), warnings = new Map();
const note = (map) => (where, what) => map.set(`${where}: ${what}`, (map.get(`${where}: ${what}`) || 0) + 1);
const fail = note(errors), warn = note(warnings);
const attempt = (where, fn) => { try { return fn(); } catch (e) { fail(where, `threw ${e.message}`); } };

const ctx = vm.createContext({ console });
vm.runInContext(engine, ctx, { filename: "engine.js" });
vm.runInContext(course, ctx, { filename: file });
const L = vm.runInContext(`({COURSE, LABS, DECKS, DRILLS, VISUALS, RNG, LEVELS, grade, showAnswer, toText, visual, levelsOf, fullGuide, problemGuide, table})`, ctx);
const { COURSE, LABS, DECKS, DRILLS, VISUALS } = L;

const BROKEN = /\b(undefined|NaN|Infinity|null|\[object Object\])\b/;
const clean = (where, html) => {
  if (typeof html !== "string" || !html.trim()) return fail(where, "is empty");
  const m = html.match(BROKEN); // attributes too: a NaN coordinate draws nothing
  if (m) fail(where, `contains "${m[0]}"`);
};
const need = (where, o, keys) => keys.forEach((k) => { if (o[k] === undefined || o[k] === "" || o[k]?.length === 0) fail(where, `needs ${k}`); });
const used = new Set();
const useVisual = (where, name) => { if (VISUALS[name]) used.add(name); else fail(where, `visual "${name}" does not exist`); };

/* structure */
need("COURSE", COURSE, ["id", "title", "short", "mark", "lede", "accent", "agentNote", "tutor", "foundations", "patterns"]);
if (COURSE.exam?.date && !/[+-]\d\d:\d\d$|Z$/.test(COURSE.exam.date)) fail("COURSE", "exam.date needs a time zone, like 2027-05-10T09:00:00-04:00");
for (const [name, list] of Object.entries({ LABS, DECKS, DRILLS })) {
  if (new Set(list.map((x) => x.id)).size !== list.length) fail(name, "has a repeated id");
  for (const x of list) if (!/^[A-Za-z0-9-]+$/.test(x.id || "")) fail(name, `id "${x.id}" must be letters, digits and hyphens`);
}
for (const lab of LABS) {
  const w = `lab ${lab.id}`;
  need(w, lab, ["label", "name", "method"]);
  if (!DECKS.some((d) => d.lab === lab.id)) fail(w, "has no concept deck");
  if (!DRILLS.some((d) => d.lab === lab.id)) fail(w, "has no drill");
  (lab.sandbox || []).forEach((v) => useVisual(w, v));
  if (lab.workspace) useVisual(w, lab.workspace.visual);
}
const taught = new Set();
for (const d of DECKS) {
  const w = `deck ${d.id}`;
  need(w, d, ["title", "hook", "slides", "check", "drills"]);
  if (!LABS.some((l) => l.id === d.lab)) fail(w, `lab "${d.lab}" does not exist`);
  for (const id of d.drills || []) { taught.add(id); if (!DRILLS.some((x) => x.id === id)) fail(w, `drill "${id}" does not exist`); }
  (d.slides || []).forEach((s, i) => {
    const at = `${w} slide ${i + 1}`;
    need(at, s, ["title", "points", "notes", "visual"]);
    if (s.points?.length > 4) warn(at, "has more than 4 points");
    if (s.visual) { useVisual(at, s.visual); if (VISUALS[s.visual]) exercise(at, s.visual, s.params); }
  });
  if (d.check) {
    need(`${w} check`, d.check, ["q", "options", "why"]);
    if (!d.check.options?.[d.check.answer]) fail(`${w} check`, "answer must be the index of an option");
  }
}

/* visuals: every slider at both ends and middle, every toggle, preset and action */
function exercise(where, name, params) {
  attempt(`${where} (${name})`, () => {
    const at = `${where} (${name})`, fresh = () => L.visual(name, params);
    const draw = ({ spec, v, state }, what) => attempt(at, () => clean(`${at} ${what}`, spec.draw(v, state)));
    const first = fresh();
    draw(first, "at its start");
    const { spec } = first;
    for (const s of spec.sliders || []) {
      if (!(s.min < s.max) || s.value < s.min || s.value > s.max) fail(at, `slider ${s.k} starts outside its range`);
      const mid = s.min + Math.round((s.max - s.min) / 2 / (s.step || 1)) * (s.step || 1);
      for (const x of [s.min, mid, s.max]) { const u = fresh(); u.v[s.k] = x; draw(u, `with ${s.k} = ${x}`); }
    }
    for (const pick of ["min", "max"]) { const u = fresh(); (spec.sliders || []).forEach((s) => (u.v[s.k] = s[pick])); draw(u, `with every slider at ${pick}`); }
    for (const t of spec.toggles || []) t.options.forEach((o, i) => { const u = fresh(); u.v[t.k] = i; draw(u, `on "${o}"`); });
    for (const p of spec.presets || []) {
      for (const k in p.set) if (!(k in first.v)) fail(at, `preset "${p.label}" sets unknown ${k}`);
      const u = fresh(); Object.assign(u.v, p.set); draw(u, `preset "${p.label}"`);
    }
    for (const a of spec.actions || []) { const u = fresh(); for (let i = 0; i < 12; i++) { a.run(u.state, u.v); draw(u, `after "${a.label}"`); } }
    const picks = spec.draw(first.v, first.state).match(/data-pick="[^"]*"/g) || [];
    if (picks.length && !spec.pick) fail(at, "has data-pick elements but no pick()");
    for (const p of spec.pick ? picks : []) { const u = fresh(); u.spec.pick(p.slice(11, -1), u.v, u.state); draw(u, `after picking ${p}`); }
    if (!(spec.sliders || spec.toggles || spec.actions || spec.pick)) warn(at, "has nothing to move");
  });
}

/* drills */
for (const d of DRILLS) {
  const w = `drill ${d.id}`;
  need(w, d, ["name", "src", "desc", "reminders", "generate", "study"]);
  for (const k of ["idea", "steps", "traps", "talk"]) if (!d.study?.[k]?.length) fail(w, `study needs ${k}`);
  if (!LABS.some((l) => l.id === d.lab)) fail(w, `lab "${d.lab}" does not exist`);
  if (!taught.has(d.id)) warn(w, "is not linked from any concept deck");
  const rules = new Map(), prompts = new Map();
  for (const level of L.levelsOf(d)) {
    if (!L.LEVELS[level]) { fail(w, `unknown level "${level}"`); continue; }
    const at = `${w} [${level}]`, seen = new Set();
    for (let seed = 1; seed <= SEEDS; seed++) attempt(at, () => {
      const q = d.generate(L.RNG(seed), level);
      if (!q) return fail(at, `returned nothing (seed ${seed})`);
      const strip = (x) => JSON.stringify(x, (k, v) => (typeof v === "function" ? String(v) : v));
      if (strip(q) !== strip(d.generate(L.RNG(seed), level))) fail(at, "is not reproducible from its seed (Math.random or shared state?)");
      seen.add(q.prompt);
      clean(`${at} prompt`, q.prompt); clean(`${at} solution`, q.solution); clean(`${at} guide`, q.guide);
      if (q.hints?.length !== 3) fail(at, "needs exactly 3 hints");
      (q.hints || []).forEach((h) => clean(`${at} hint`, h));
      if (!q.fields?.length) fail(at, "has no answer fields");
      if (new Set(q.fields.map((f) => f.id)).size !== q.fields.length) fail(at, "repeats a field id");
      const solution = L.toText(q.solution);
      for (const f of q.fields) {
        const fw = `${at} field ${f.id}`, given = f.kind === "num" ? String(f.answer) : f.answer;
        if (f.kind === "num" && !Number.isFinite(f.answer)) { fail(fw, "answer is not a finite number"); continue; }
        clean(`${fw} answer`, L.showAnswer(f) ?? "");
        if (!L.grade(f, given).ok) fail(fw, "does not accept its own answer");
        if (f.kind === "num") {
          if (!L.grade(f, L.showAnswer(f).replace(/[^\d.,%$−-]+$/, "")).ok) fail(fw, "does not accept its answer as displayed; raise dec or tol");
          if (!solution.includes(L.showAnswer(f).replace(/ .*$/, ""))) warn(fw, `the solution does not show the answer in the form students see`);
          f.errs.forEach((e) => {
            clean(`${fw} error rule`, e.why);
            rules.set(`${f.id}#${e.rule + 1}`, true);
            if (!L.grade(f, String(e.value)).why) fail(fw, `error rule ${e.rule + 1} never shows its explanation`);
          });
        }
        if (f.options) for (const [v] of f.options) if (v !== f.answer && !f.why[v]) warn(fw, `option "${v}" has no explanation when wrong`);
        if (f.kind === "cells") for (const k of Object.keys(f.names)) if (!q.prompt.includes(`data-cell="${k}"`)) fail(fw, `cell "${k}" is not in the prompt`);
      }
      if (!q.fields.some((f) => f.kind === "num" ? f.errs.length : true)) prompts.set(level, (prompts.get(level) || 0) + 1);
      if (q.explore) { useVisual(at, q.explore.visual); if (seed <= 25 && VISUALS[q.explore.visual]) exercise(`${at} explore`, q.explore.visual, q.explore.params); }
      if (q.model) clean(`${at} model`, JSON.stringify(q.model((r, c) => `${String.fromCharCode(64 + c)}${r}`)));
      if (seed === 1) clean(`${at} study notes`, L.problemGuide({ drill: d, q, seed, level }, "- (blank)"));
    });
    if (level !== "source" && seen.size < SEEDS / 4) warn(at, `only ${seen.size} different problems in ${SEEDS} seeds`);
    if (prompts.get(level) === SEEDS) warn(at, "no number field has an error rule");
  }
}
attempt("full guide", () => clean("full guide", L.fullGuide()));
for (const name of Object.keys(VISUALS)) if (!used.has(name)) warn(`visual ${name}`, "is never used");

const list = (title, map) => { if (map.size) console.log(`\n${title}`); for (const [m, n] of map) console.log(`  ${m}${n > 1 ? `  (x${n})` : ""}`); };
console.log(`${LABS.length} labs, ${DECKS.length} decks, ${DECKS.reduce((n, d) => n + d.slides.length, 0)} slides, ${DRILLS.length} drills, ${Object.keys(VISUALS).length} visuals`);
list("ERRORS", errors); list("Warnings", warnings);
if (errors.size) process.exit(1);
console.log("\nOK");

if (cmd === "build") {
  const css = readFileSync(join(assets, "lab.css"), "utf8"), safe = (s) => s.replace(/<\/(script)/gi, "<\\/$1");
  const text = (s) => L.toText(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const about = `An interactive concept lab for ${COURSE.title}: short slide decks with movable visuals and explainers, one lab per lecture, and practice drills that make new problems with hints and likely-cause feedback. Dark study page with a sidebar, like a problem-set trainer.`;
  writeFileSync(out, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${text(COURSE.title)}</title><meta name="claude:search" content="${text(about)}">
<style>
${css}</style></head><body>
<script>
${safe(engine)}</script>
<script>
${safe(course)}</script>
<script>
{ const hot = window.claude?.hot; hot?.ready ? hot.ready(start) : start(hot?.data); }
</script></body></html>
`);
  console.log(`wrote ${out}`);
}
