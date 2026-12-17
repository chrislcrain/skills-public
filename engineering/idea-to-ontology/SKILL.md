---
name: idea-to-ontology
description: Turn a business or app idea described in plain language into an ontology and data model built as a typed knowledge graph - typed nodes with friendly names, dated and sourced facts stored inside each node, typed relations, small registries, role-based visibility and stored insights - with sample JSON and, on request, a ready-to-paste prompt for an AI app builder. Use this whenever the user describes an idea, a business, a workflow or an app and asks for an ontology, a data model, a schema, a knowledge graph, "node types and relations", a context layer, or wants an existing model adapted to a different business ("do the same for a bakery", "make this work for a law firm"), even if they never say the word ontology.
---

# Idea to ontology

Take an idea in natural language and produce an ontology and data model in one
consistent pattern: a small typed knowledge graph whose facts carry time, source
and visibility. The same engine fits a medical practice, a bike repair shop or a law firm;
only the vocabulary changes. Your job is to find the right vocabulary for this
idea and express it in the pattern.

The pattern exists because it makes three things cheap that are usually hard:
answering "what changed since last time", showing where any claim came from, and
giving different roles different views of the same record. Keep those three
benefits in mind when you make judgment calls; a model that loses them has
drifted from the pattern.

Read `references/pattern.md` before drafting. It holds the fixed parts (the fact
shape, the generic type kit, the rules) and a side-by-side of two domains. Read
`references/bike-shop-example.md` when you want to see a complete model written
up as a builder prompt.

## Workflow

### 1. Understand the idea

Pull these out of what the user wrote. Infer sensible answers where they are
silent and say what you assumed; ask a question only when the answer would change
the shape of the model and you cannot guess it.

- **The business and its users.** Who opens the app, and in what setting.
- **The anchor.** The thing whose history the app is really about. For a clinic
  it is the patient; for a repair shop it is the bike, not its owner; for a shop
  that collects no customer data it is the business and its items. Everything else hangs off the anchor's timeline.
- **What happens.** The recurring moments when information is recorded: a visit,
  a delivery, a count, a call. These become events.
- **What must not be collected.** Users often rule something out ("no customer
  data"). Treat that as a hard design constraint and let it shape the anchor.
- **Who should not see what.** Hints about roles and sensitive information.
- **What they want to learn.** The insights the app should surface.

### 2. Draft the ontology

Start from the generic type kit in `references/pattern.md` and give each generic
type the subtypes this domain needs, written `generic.subtype`. Rename a generic
type when the domain's own word is clearer (a clinic's `encounter` is a repair
shop's `event`), and drop generic types the idea does not need.

Use one rule to decide between a node and a fact: something is a node if other
things point to it or it has its own history; otherwise it is a fact on a node.
A blood pressure reading is a fact on a visit. A medication is a node, because
many patients link to it.

Every node gets a friendly `name`, because the model is browsed by people and
walked by agents, and both read names more easily than ids.

### 3. Make events the heart of it

List the event subtypes and, for each, what is expected to be recorded there.
Most numbers land on the event where they were observed, which keeps them dated
for free. Durable facts (a price, a par level, an allergy) live on the long-lived
node and are superseded when they change.

Prefer a status on one event over two node types for "planned" and "happened"
(an appointment and a visit are one node with a status). Treat how something
happened (in person, by phone) as an attribute, not a type.

### 4. Define facts, sensitivity and roles

Use the fact shape from `references/pattern.md` unchanged. Choose two to four
sensitivity classes that fit the domain (clinical / administrative / billing for
a practice; operational / financial / personnel for a shop). Then write the role
table: which role can read or write which class.

Sensitivity sits on each fact, never on the node, because one node routinely
holds both sensitive and harmless facts. Say this in the output; it is the part
people get wrong.

### 5. Define relations

List relation types as `from → to` with a note. Each type declares which node
types it may join. Relations that start and stop (takes, supplied_by) carry a
time range; a relation may carry a small `attributes` object when a quantity
belongs to the link itself (a recipe amount, a dose). Always include a
`derived_from` relation from insights to their evidence, and a way for events to
create tasks.

### 6. Define the registries

Three small lookup tables keep the model extensible, so that adding an event
type or a fact kind is a row, not new code:

- **Fact kinds:** value shape, unit, plausible range, default sensitivity, who
  usually records it.
- **Fact groups:** reusable bundles of fact kinds.
- **Event types:** the fact groups each one expects.

Expected does not mean required: a missing expected value raises a flag and never
blocks saving, and facts outside the expected set are always allowed.

### 7. Choose the insights

Name four to six insights the model can compute, each stored as a node with
`derived_from` relations. Make one of them the headline: an insight that only
exists because a fact was superseded and its history kept (blood pressure rising
across visits; a chain wearing out faster than it should). That one demonstrates
the temporal model better than any explanation.

### 8. Write sample data

Invent a small, coherent, clearly fictional sample and show it as JSON:

- one long-lived node with its fact table, including a superseded fact next to
  its current replacement;
- one event with facts entered different ways (form, device, imported,
  extracted);
- a list of six to ten relations that connect the sample;
- the headline insight, traceable to the facts above.

Keep ids, names and numbers consistent across all the samples, so a reader can
follow one story through them. Mark the data as invented.

### 9. Builder prompt, when asked

If the user wants to build the app, or asks for a prompt, write one for an AI app
builder. Follow the structure of `references/bike-shop-example.md`: what the app is
and who uses it, hard constraints, the full data model, roles, the screens to
build, the insights to compute, the sample data to seed, and a build order for
when time is short. Describe the situation and the reasons, not just rules, and
include the sample JSON so the builder seeds real-looking data.

Offer the prompt in one line if the user did not ask for it.

## Output format

Produce one Markdown document with these sections, in this order. Use tables for
type lists and role matrices, and fenced JSON for samples.

```
# <Name>: ontology and data model
## What this models          (2-4 sentences: the business, the anchor, what is excluded)
## Assumptions               (only if you inferred something that matters)
## Node types                (table: generic, subtypes, what it holds)
## Events                    (table: event type, what is expected there)
## The fact shape            (field table; note the sensitivity classes chosen)
## Relation types            (table: relation, from → to, notes)
## Registries                (fact kinds example, fact groups, event types)
## Roles and visibility      (matrix: role × sensitivity class)
## Insights                  (list; headline first)
## Sample data               (node with fact table, event, relations, insight)
## Open questions            (2-5 decisions the user should make)
```

Respond inline by default. Write the document to a file when the user is working
in a project, asks for a file, or asks for the builder prompt; put the builder
prompt in its own file so it can be pasted on its own.

## Adapting an existing model to a new business

When the user already has a model in this pattern and names a different business,
keep the engine and swap the vocabulary. Map old to new explicitly in a short
table (patient → bike, visit → repair, "BP rising" → "chain wearing fast") before
writing the new model, then produce the full output as above. Re-derive the
anchor and the sensitivity classes instead of copying them; they are the parts
most likely to differ.

## Before you finish, check

- Every type is `generic.subtype` and every node has a friendly name.
- No node type exists that nothing points to and that has no history of its own.
- At least one fact in the samples is superseded, with its replacement beside it.
- Sensitivity is on facts, and the role table uses the same class names.
- Every insight has `derived_from` evidence that exists in the samples.
- Anything the user ruled out is absent from types, facts and samples.
- The sample ids resolve: every `source`, `from` and `to` points at a node shown
  or plainly described.
