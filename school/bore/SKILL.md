---
name: bore
description: Build an interactive concept lab from course materials, with one lab per lecture. Each lab has short concept slide decks with visuals the student can move and an explainer for each slide, plus practice drills that generate new problems, check answers, name the likely mistake and give hints. Use for exam prep, practice problems, drills, quizzes, problem sets, or turning lectures into something to study from.
---

# Bore

Turns a course into one self-contained web page: a lab per lecture, where the student first sees each concept and then drills it. The design, navigation, grading, study guides, Excel export and tutor are already built. **You write one file, the course content.**

| File | Purpose |
| --- | --- |
| `assets/course.example.js` | A small working course. Read it first; it shows every shape and field. |
| `assets/engine.js` | The app. Part 1 lists the helpers a course may use. |
| `assets/lab.css` | The design. |
| `scripts/lab.mjs` | `check` tests a course; `build` checks it and writes the page. Node 18+, no dependencies. |

Do not edit the engine or the styles for one course, and do not rewrite them by hand. If the student asks for something they cannot do, copy `assets/` and `scripts/` together into the working folder, change the copy, and say so.

## 1. Read the materials

- Get every lecture's slides, the homework with solutions, past exams, the syllabus, and any list of what is or is not covered. Read them all before designing. If a lecture has no materials, say so; do not fill it in from general knowledge.
- Build the lecture list from the syllabus: number, date, topic. Leave out what the instructor says is not covered.
- Note the exam's date, time zone, format and allowed tools, and the course's own vocabulary, notation and conventions. Use those, even where another textbook differs.
- Ask only when the materials leave a real choice, such as which of two exams this is for. Otherwise decide and mention it.

## 2. Plan the labs

**One lab per lecture**, in syllabus order. Give a lecture two labs only if it taught two unrelated topics, and join two lectures only if they taught one topic together; then label it with both ("Lectures 4–5"). For each lab, list:

- **Concepts**, usually 2 to 5: the ideas a student must be able to explain. Each becomes one deck.
- **Drills**, usually 2 to 5: the kinds of problem solved with one method. Take them from the homework, past exams and worked examples, and record the source of each. Do not invent formats the course never uses.
- **Links**: every concept points to the drills that practice it, and every drill is reached from at least one concept.
- **Mistakes**: from solution keys and instructor notes where possible. Tell the user which ones you inferred.

For a course of more than about four lectures, show the user this plan in a short table before writing, unless they told you to go ahead.

## 3. Write the course file

Copy `course.example.js`, keep its shapes, and replace everything in it: `COURSE`, `LABS`, `VISUALS`, `DECKS`, `DRILLS`. Write one lab at a time and run `check` after each.

### Concept decks

A deck teaches one concept in 1 to 4 slides and ends with a quick check.

- One idea per slide. The title states the idea ("Marginal revenue is below price"), not the topic ("Marginal revenue").
- 2 to 4 short points. Details belong in the notes.
- **Every slide has a visual the student can move**, and moving it shows the slide's point. Prefer the lecture's own example and numbers. Good forms: a slider that moves a curve and its best point, a toggle between two cases, a step-through, a table that fills in row by row, something to click and get told why. A chart that only decorates is not enough.
- The notes are what the instructor would say aloud: walk through the numbers on screen, say what to try, and name the trap.
- The check asks for the idea, not a definition, and its wrong options are real misconceptions.

### Visuals

A visual returns `{sliders, toggles, presets, state, actions, pick, draw}`; all but `draw` are optional. `draw(v, state)` returns HTML, so `check` can run it at every extreme. Build it from the kit: `chart`, `bars`, `outs`, `table`. Write each one once with parameters: the same visual can serve a slide, the lab's `sandbox`, and a drill's "Explore this problem" loaded with that problem's numbers. Use `workspace` on a lab for one larger hands-on tool when a skill needs repeated practice with instant feedback.

Write chart labels and slide text so color is never the only clue to which line is which.

### Drills

`generate(r, level)` returns `{prompt, fields, hints, guide, solution}`, plus optional `explore` and `model`.

- Draw every number from `r`, never `Math.random()`. Compute every answer in code; never type one in.
- Draw again when a problem is ambiguous: ties, a decision too close to call, an unrealistic or ugly value. Use realistic sizes.
- Levels: `easy` has fewer steps, `exam` matches the real exam, `hard` adds a twist. Add `source` when there is an original question, with its exact numbers.
- Ask for intermediate values when the route matters, so the checker can find the first wrong step.
- `errs` pairs a wrong value with what led to it. Compute that value the way the student would get it: the skipped step, the swapped sign, the wrong formula. Explain the cause and the fix in a sentence. For `choice`, `radio` and `cells`, explain each wrong option.
- Three hints: what to look for, then the method, then the first step with this problem's numbers. Never the final answer.
- The solution shows each step with numbers, then `writeup(...)`: the answer as it should be written on the exam, with the reason.
- `study` holds the general version for the study guide: the idea, steps, traps, and open questions to talk through.
- Set `COURSE.excel` and return `model` only when the course or exam uses spreadsheets. `model` is the method laid out with live formulas.

### Course settings

- `accent` and `brand`: one color for the course, and a stronger shade of it. Pick one that suits the subject and reads clearly on a near-black background. Green, red and amber already mean right, wrong and hint, so avoid those.
- `agentNote` and `tutor`: what an AI coach needs to know, including the conventions, the exam format, and to coach with questions before answers. Include personal details such as a name only if the user asks; anyone who opens the page can read them.
- `foundations`: 3 to 10 first principles that everything else follows from. `patterns`: ideas that repeat across lectures.

## 4. Design rules

The styles already do this. Keep to it in anything you add:

- Dark only: translucent panes over a still aurora, rounded 22px, with no blur filters.
- A large title ending in a period in the course color, then a plain sentence and a few facts. No small capitals label above it.
- Course color for identity and highlights, blue for the main button, dashed outlines for other buttons.
- A sidebar that folds to a rail and is remembered; on phones, a menu. The page is exactly one screen tall and only the main pane scrolls.
- One centered dialog for anything that pops up. No side drawers and no browser pop-ups.
- Plain words, sentence case, numbers in aligned columns.

## 5. Check and build

```bash
node <skill>/scripts/lab.mjs check course.js
node <skill>/scripts/lab.mjs build course.js -o lab.html
```

`check` runs 200 seeds of every drill at every level and every visual at its extremes. Errors block the build. Read the warnings too: fix them or know why they are fine. It cannot tell whether the content is right, so also:

- Work each `source` problem against the official solution, and compare slide numbers with the lecture's. Where you and the solution key disagree, tell the user; do not quietly pick one.
- Read two generated problems per drill as a student would. Is anything missing, unclear or unrealistic?
- Open the page at desktop and phone widths. Go through every deck, move every visual, answer one problem wrong and one right, and check the console for errors.

If Node is not available, say that the generators were not tested.

## 6. Deliver

- Publish `lab.html` as an artifact titled with the course name. Publish from the file if you can, so nothing is retyped.
- Declare two capabilities for the page: `downloads` (study notes and Excel files) and `sample` (the tutor). Without them, downloads say they are unavailable and the tutor stays hidden; everything else works.
- When updating a published lab, keep `COURSE.id` and the ids of labs, decks and drills, or the student loses their progress.
- If the user asks for the `.html` file, give them that.

Reply with the labs and what is in each, where the drills came from, what you inferred or could not cover, and these limits:

- Feedback names a likely cause by matching the answer to known mistakes. It cannot see the student's work.
- Drills are templates, so practice varies the numbers more than the question.
- Progress is saved in one browser only.
- The study notes contain the answer key, with a request to the coach not to reveal it early.
- Keep course files private if the instructor's terms require it. The lab reuses their examples, so check before making it public.
