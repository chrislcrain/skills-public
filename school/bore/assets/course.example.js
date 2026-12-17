"use strict";
/* Example course: copy this file, keep the shapes, replace everything in it.
   Content strings are HTML, so write &lt; and &amp; for < and &. */

const COURSE = {
  id: "sample-lab", // names the saved progress; never change it after publishing
  title: "Money and Chance Concept Lab",
  short: "Money and Chance",
  mark: "MC", // one to three characters for the sidebar badge
  accent: "#ffa24c", brand: "#ff7a1a", // this course's color, and a stronger shade of it
  lede: "Two lectures as short slide decks with visuals you can move, then drills that make new numbers every time.",
  exam: { date: "", label: "", format: "" }, // date with time zone, or empty for no countdown
  excel: true, // only when the exam or the homework uses a spreadsheet
  agentNote: "I am a student preparing for an exam in this sample course. Coach me Socratically: ask what I would do next, check my reasoning, and give hints before answers. Conventions: rates are per year, and interest compounds once a year.",
  tutor: "You are a patient, precise tutor for a sample course on compound growth and expected value. Rates are per year and interest compounds once a year.",
  foundations: [
    "Growth multiplies. Each year applies to last year's total, not to the starting amount.",
    "An average over chances weighs each outcome by how likely it is.",
    "Compare choices in the same units before choosing.",
  ],
  patterns: [
    "Both lectures turn many numbers into one comparable number: a future value, or an expected value.",
    "The common mistake in both is adding where you should weigh or multiply.",
  ],
  outOfScope: "",
};

/* One lab per lecture, in syllabus order. */
const LABS = [
  {
    id: "L1", label: "Lecture 1", name: "Compound growth", date: "", lede: "Why a steady rate makes a curve and not a line.",
    rule: "Future value = P × (1 + r)<sup>n</sup>",
    method: ["Write the growth factor, 1 + r.", "Raise it to the number of years.", "Multiply by the starting amount."],
    sandbox: ["growth"],
  },
  {
    id: "L2", label: "Lecture 2", name: "Expected value", date: "", lede: "Putting one number on an uncertain outcome.",
    rule: "Expected value = sum of chance × payoff",
    method: ["List every outcome and its chance.", "Check that the chances add to 100%.", "Multiply each payoff by its chance and add."],
    workspace: { title: "Pick the better bet", visual: "bets" }, // optional: a hands-on tool on the lab page
  },
];

const future = (p, r, n) => p * (1 + r / 100) ** n;

/* Visuals return HTML from draw(v, state), so the checker can run them.
   The same visual can serve a slide, a lab sandbox and a drill's "Explore this problem". */
const VISUALS = {
  growth: ({ p = 1000, r = 6, n = 20 } = {}) => ({
    sliders: [
      { k: "r", label: "Rate per year", min: 0, max: 15, value: r, fmt: (v) => pct(v) },
      { k: "n", label: "Years", min: 1, max: 40, value: n },
    ],
    presets: [{ label: "6% for 20 years", set: { r: 6, n: 20 } }, { label: "12% for 20 years", set: { r: 12, n: 20 } }],
    draw(v) {
      const years = [...Array(v.n + 1).keys()], end = future(p, v.r, v.n), simple = p * (1 + (v.r / 100) * v.n);
      return chart({
        label: `Growth of ${usd(p)} at ${pct(v.r)} for ${v.n} years`, x: [0, v.n], y: [0, Math.max(end, p) * 1.1], xl: "years", yf: (x) => usd(x),
        draw: (c) => c.line(years.map((t) => [t, p * (1 + (v.r / 100) * t)]), "c2") + c.line(years.map((t) => [t, future(p, v.r, t)])) + c.point(v.n, end, usd(end)),
      }) + outs([["Compounded", usd(end), true], ["Without interest on interest", usd(simple)], ["Difference", usd(end - simple)]]);
    },
  }),
  yearByYear: () => ({ // a step-through: state plus action buttons
    state: () => ({ shown: 1 }),
    actions: [{ label: "Next year", run: (s) => { s.shown = Math.min(5, s.shown + 1); } }, { label: "Start over", run: (s) => { s.shown = 1; } }],
    draw: (v, s) => table(["Year", "Start", "Interest at 10%", "End"], [...Array(s.shown).keys()].map((t) => {
      const a = future(1000, 10, t), row = [t + 1, usd(a, 2), usd(a * 0.1, 2), usd(a * 1.1, 2)];
      return t === s.shown - 1 ? { key: true, cells: row } : row;
    })),
  }),
  weigh: ({ win = 100, lose = -20 } = {}) => ({
    sliders: [{ k: "q", label: "Chance of winning", min: 0, max: 100, step: 5, value: 30, fmt: (v) => pct(v) }],
    draw(v) {
      const a = (v.q / 100) * win, b = (1 - v.q / 100) * lose;
      return bars([[`Win ${usd(win)}, weighted`, a], [`Lose ${usd(-lose)}, weighted`, b], ["Expected value", a + b, true]], { max: win, fmt: (x) => usd(x, 2) }) +
        `<p class="viz-note">${a + b >= 0 ? "Worth taking on average." : "Loses on average."} It breaks even at ${pct((-lose / (win - lose)) * 100, 1)}.</p>`;
    },
  }),
  bets: () => ({ // clickable: elements with data-pick call pick(key)
    state: () => ({ round: 0, msg: "Click the bet with the higher expected value." }),
    actions: [{ label: "New pair", run: (s) => { s.round++; s.msg = "Click the bet with the higher expected value."; } }],
    pick(key, v, s) {
      const [a, b] = betPair(s.round), good = a.ev > b.ev ? "a" : "b", t = { a, b };
      s.msg = `<b>${key === good ? "Right." : "Not that one."}</b> ${t[good].name} is worth ${usd(t[good].ev, 2)} on average, against ${usd(t[good === "a" ? "b" : "a"].ev, 2)}.`;
    },
    draw: (v, s) => `<div class="outs">${betPair(s.round).map((b) => `<div data-pick="${b.id}"><small>${b.name}</small><b>${pct(b.q)} chance of ${usd(b.win)}</b></div>`).join("")}</div><p class="viz-note" role="status">${s.msg}</p>`,
  }),
};
function betPair(round) {
  const r = RNG(round + 1);
  for (;;) {
    const [a, b] = ["a", "b"].map((id) => { const q = r.int(10, 90, 10), win = r.int(20, 200, 10); return { id, name: `Bet ${id.toUpperCase()}`, q, win, ev: (q * win) / 100 }; });
    if (Math.abs(a.ev - b.ev) >= 5) return [a, b];
  }
}

/* One concept per deck: one idea per slide, up to 4 points, a visual to move, spoken-style notes. */
const DECKS = [
  {
    id: "compounding", lab: "L1", title: "Interest on interest", hook: "Each year's growth applies to everything earned so far.", drills: ["future-value"],
    slides: [
      { title: "Watch one year at a time", points: ["Interest is 10% of the current total.", "The total grows, so the interest does too."], visual: "yearByYear",
        notes: "The first year earns $100. The second earns $110, because the first year's $100 is now earning as well. Press Next year and watch the interest column." },
      { title: "The gap widens", points: ["Blue: interest on the starting amount only.", "Orange: interest on interest.", "Time matters more than it looks."], visual: "growth",
        notes: "Over a few years the two lines are close. Drag Years to 40 and they are not. The rate sits inside an exponent, so doubling the rate more than doubles the gain." },
    ],
    check: { q: "$1,000 grows 10% a year. How much interest does year 2 earn?", options: ["$100", "$110", "$200", "$121"], answer: 1, why: "Year 2 starts at $1,100, and 10% of that is $110." },
  },
  {
    id: "weighing", lab: "L2", title: "Weigh, then add", hook: "A payoff counts only as much as it is likely.", drills: ["expected-value", "which-bet"],
    slides: [
      { title: "Chance times payoff", points: ["Multiply each payoff by its chance.", "Add the results, losses included.", "Positive means worth it on average."], visual: "weigh",
        notes: "The win is five times the loss, so you can lose most of the time and still come out ahead. Find the chance where the orange bar crosses zero." },
    ],
    check: { q: "A 20% chance of $50, otherwise nothing. Its expected value is…", options: ["$50", "$10", "$25", "$20"], answer: 1, why: "0.20 × $50 = $10." },
  },
];

/* Drills. generate(r, level) builds everything from r, so a seed always gives the same problem. */
const DRILLS = [
  {
    id: "future-value", lab: "L1", name: "Future value", src: "Modeled on Homework 1, question 2", desc: "Grow an amount at a steady rate and split out the interest.",
    levels: ["source", "easy", "exam", "hard"], // "source" is the original question with its own numbers
    reminders: ["Growth multiplies; it does not add.", "Interest earned is the final value minus the starting amount."],
    generate(r, level) {
      const source = level === "source", p = source ? 1000 : r.int(5, 80) * 100, rate = source ? 5 : level === "hard" ? r.int(7, 23) / 2 : r.int(3, 12), n = source ? 10 : level === "easy" ? r.int(2, 3) : r.int(5, 30);
      const fv = future(p, rate, n), g = 1 + rate / 100;
      return {
        prompt: `<p>You deposit <b>${usd(p)}</b> in an account that pays <b>${pct(rate, rate % 1 ? 1 : 0)}</b> a year, compounded once a year. You leave it for <b>${n} years</b>.</p>`,
        fields: [
          numField("fv", "Value at the end", fv, { unit: "$", dec: 2, tol: 0.5, errs: [
            [p * (1 + (rate / 100) * n), "that is simple interest. Each year's interest also earns interest."],
            [future(p, rate, n - 1), `that is one year short. There are ${n} years of growth.`]] }),
          numField("i", "Interest earned", fv - p, { unit: "$", dec: 2, tol: 0.5, errs: [[fv, `that is the whole balance. Take away the ${usd(p)} you put in.`]] }),
        ],
        hints: ["What do you multiply by each year?", "Future value = P × (1 + r)<sup>n</sup>.", `The yearly factor is 1 + ${num(rate / 100, 3)} = ${num(g, 3)}. Raise it to the power ${n}.`],
        guide: "Growth compounds: multiply by (1 + r) once for every year.",
        solution: eqs([["Value", `${usd(p)} × ${num(g, 3)}<sup>${n}</sup> = ${usd(fv, 2)}`], ["Interest", `${usd(fv, 2)} − ${usd(p)} = ${usd(fv - p, 2)}`]]) +
          writeup(`“Interest compounds, so the balance multiplies by ${num(g, 3)} each year. After ${n} years it is ${usd(fv, 2)}, of which ${usd(fv - p, 2)} is interest.”`),
        explore: { visual: "growth", params: { p, r: Math.round(rate), n } },
        model: (at) => [["Deposit", { input: p }], ["Rate", { input: rate / 100, fmt: "0.0%" }], ["Years", { input: n }], ["Value", { f: `${at(1, 2)}*(1+${at(2, 2)})^${at(3, 2)}`, fmt: "#,##0.00" }], ["Interest", { f: `${at(4, 2)}-${at(1, 2)}`, fmt: "#,##0.00" }]],
      };
    },
    study: {
      idea: "Find what a deposit becomes, and how much of that is interest.",
      steps: ["Write the yearly factor, 1 + r.", "Raise it to the number of years.", "Multiply by the deposit.", "Subtract the deposit to get the interest."],
      traps: ["Multiplying the rate by the years, which leaves out interest on interest.", "Reporting the balance when the question asks for the interest."],
      talk: ["Why does doubling the years more than double the interest?", "What would change if interest compounded monthly?"],
    },
  },
  {
    id: "expected-value", lab: "L2", name: "Expected value", src: "Modeled on Homework 2, question 1", desc: "Weigh three outcomes and decide whether to play.",
    reminders: ["The chances must add to 100%.", "A loss counts as a negative payoff."],
    generate(r, level) {
      let q1, q2, win, small, cost, ev;
      do { // draw again when the decision would be too close to call
        q1 = r.int(5, 35, 5); q2 = r.int(10, 50, 5); win = r.int(5, 30) * 10; small = r.int(1, 5) * 10; cost = level === "easy" ? 0 : r.int(5, 60);
        ev = (q1 * win + q2 * small) / 100 - cost;
      } while (Math.abs(ev) < 2);
      const gross = ev + cost;
      return {
        prompt: `<p>A game ${cost ? `costs <b>${usd(cost)}</b> to play` : "is free to play"} and pays:</p>${table(["Outcome", "Chance", "Payoff"], [["Big win", pct(q1), usd(win)], ["Small win", pct(q2), usd(small)], ["Nothing", pct(100 - q1 - q2), usd(0)]])}`,
        fields: [
          numField("ev", "Expected profit from one game", ev, { unit: "$", dec: 2, tol: 0.05, errs: [[gross, "that leaves out the cost of playing."], [(win + small) / 3 - cost, "that is a plain average. Weigh each payoff by its chance."]] }),
          choice("play", "Play, if you only care about the average?", [["yes", "Yes"], ["no", "No"]], ev > 0 ? "yes" : "no", { yes: "the expected profit is negative.", no: "the expected profit is positive." }),
        ],
        hints: ["What is each payoff worth once you allow for its chance?", "Expected profit = sum of chance × payoff, minus the cost.", `Start with the big win: ${num(q1 / 100, 2)} × ${usd(win)} = ${usd((q1 * win) / 100, 2)}.`],
        guide: "Weigh each payoff by its chance, add them, then subtract what it costs to play.",
        solution: eqs([["Weighted payoffs", `${num(q1 / 100, 2)} × ${usd(win)} + ${num(q2 / 100, 2)} × ${usd(small)} = ${usd(gross, 2)}`], ["Minus cost", `${usd(gross, 2)} − ${usd(cost)} = ${usd(ev, 2)}`]]) +
          writeup(`“Each game pays ${usd(gross, 2)} on average and costs ${usd(cost)}, so the expected profit is ${usd(ev, 2)} and I would ${ev > 0 ? "play" : "not play"}.”`),
      };
    },
    study: {
      idea: "Turn a list of chances and payoffs into one average, then decide.",
      steps: ["List every outcome, including nothing.", "Multiply each payoff by its chance.", "Add them and subtract the cost."],
      traps: ["Averaging the payoffs as if they were equally likely.", "Forgetting the cost of playing."],
      talk: ["When would you turn down a bet with a positive expected value?", "What cost makes this game exactly fair?"],
    },
  },
  {
    id: "which-bet", lab: "L2", name: "Find the good bets", src: "Modeled on the Lecture 2 in-class exercise", desc: "Click every bet worth its price.", levels: ["easy", "exam"],
    reminders: ["Compare the expected payoff with the price.", "There may be more than one."],
    generate(r, level) {
      const n = level === "easy" ? 3 : 5;
      let bets;
      do bets = [...Array(n)].map((_, i) => { const q = r.int(1, 9) * 10, win = r.int(2, 20) * 10, price = r.int(1, 12) * 10; return { k: `b${i}`, name: `Bet ${i + 1}`, q, win, price, ev: (q * win) / 100 }; });
      while (bets.some((b) => Math.abs(b.ev - b.price) < 3) || !bets.some((b) => b.ev > b.price) || bets.every((b) => b.ev > b.price));
      const good = bets.filter((b) => b.ev > b.price);
      return {
        prompt: `<p>Click every bet with a positive expected profit.</p><div class="scroll"><table><tr><th>Chance</th><th>Payoff</th><th>Price</th><th>Bet</th></tr>${bets.map((b) => `<tr><td>${pct(b.q)}</td><td>${usd(b.win)}</td><td>${usd(b.price)}</td><td data-cell="${b.k}">${b.name}</td></tr>`).join("")}</table></div>`,
        fields: [cells("good", "Click the bets in the table.", good.map((b) => b.k), Object.fromEntries(bets.map((b) => [b.k, b.name])),
          Object.fromEntries(bets.filter((b) => b.ev < b.price).map((b) => [b.k, `it pays ${usd(b.ev, 2)} on average but costs ${usd(b.price)}.`])))],
        hints: ["What does each bet pay on average?", "A bet is good when chance × payoff is more than the price.", `${bets[0].name}: ${num(bets[0].q / 100, 1)} × ${usd(bets[0].win)} = ${usd(bets[0].ev, 2)}. Compare it with ${usd(bets[0].price)}.`],
        guide: "Compare each bet's expected payoff with its own price.",
        solution: table(["Bet", "Expected payoff", "Price", "Profit"], bets.map((b) => ({ key: b.ev > b.price, cells: [b.name, usd(b.ev, 2), usd(b.price), usd(b.ev - b.price, 2)] }))),
      };
    },
    study: {
      idea: "Judge several bets by the same test.",
      steps: ["Find each bet's expected payoff.", "Subtract its price.", "Keep the ones above zero."],
      traps: ["Choosing the highest payoff and ignoring its chance.", "Stopping after the first good one."],
      talk: ["If you could play only one, which and why?"],
    },
  },
];
