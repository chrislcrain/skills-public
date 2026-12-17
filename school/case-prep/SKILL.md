---
name: case-prep
description: Prepare a business case for a discussion-based class. Analyzes the case with the value stick (willingness to pay, price, cost, willingness to sell), competitive dynamics and corporate scope, shows the arithmetic, then turns it into short comments you can say when called on. Use for a business school case, strategy class prep, a cold call, or a question like "what sets this company apart?"
---

# Case prep

Produce two things, in this order:

1. **The analysis:** a read of the case built on computed numbers, a named cause, and a position you can defend.
2. **The comments:** the analysis cut down to things a student can say out loud in a discussion.

Never write a comment the analysis does not support.

Work from the case the user provides. If they have not provided it, ask; do not reconstruct a published case or its exhibits from memory. Follow any class rules on AI use that the user mentions. Cases are usually copyrighted, so quote briefly and do not publish their text or exhibits.

For a short finished example, read `references/example.md` first.

## The main idea

Strategy is about **differences, per unit, against a named rival**. Most weak comments miss one of the three.

- **Differences.** "They have great logistics" is not analysis if the rival does too. What can this firm do that the rival cannot, and how big is the gap?
- **Per unit.** Profit is margin times quantity, and quantity hides a lot. Compare one unit both firms sell: a bag, a seat, a dollar of sales.
- **Against a named rival.** A firm's added value is what would disappear if it did not exist. That depends on who would serve its customers instead, so name them.

Keep value **created** (willingness to pay minus willingness to sell) apart from value **captured** (price minus cost). A firm can create a lot and keep none of it.

## 1. Set up

Read the discussion questions, skim the case, then settle:

- **The type.** *Competitive advantage* (why does this firm do better?), *competitive dynamics* (what will the rival do?) or *corporate scope* (should we own this business or enter this market?). Load only the matching file in step 4.
- **The rival.** One, with data in the exhibits. If there are several candidates, say how the answer changes with the choice; that is often a good comment by itself.
- **The unit.** One thing both sell. If nothing matches, use a dollar of revenue.
- **The decision.** What does the case ask someone to do?

Use only facts from the case for the analysis. Anything that happened later, or that you know from elsewhere, goes in a separate "since the case" line, labeled as outside information.

## 2. Build the value stick with arithmetic

Four levels, for both firms side by side: **willingness to pay (WTP) ≥ price ≥ cost ≥ willingness to sell (WTS)**. WTS is the least that suppliers and employees would accept.

Price and cost can usually be computed. WTP and WTS almost never can: argue where they sit, with evidence, and do not invent a number.

```
Realized price  = list price × (1 − share of units discounted × average discount)
Unit cost       = (COGS + SG&A) ÷ revenue × realized price
Margin          = realized price − unit cost
Value created   = WTP − WTS          Value captured   = price − cost
Customer's gain = WTP − price        Supplier's gain  = cost − WTS
```

Multiply cost ratios by the *realized* price, because revenue is already net of discounts.

- **Split the cost.** The gap matters less than where it comes from. An advantage in overhead and one in purchasing have different causes and last for different lengths of time.
- **State each assumption on its own line**, with its page or exhibit: "company figures used for the brand", "midpoint of the range given".
- **Mark every headline number** as from the case, with its source, or as your own calculation.
- **Say what the numbers did to your first guess:** confirmed, changed or overturned it. A number that overturns it is often the best point you have.

Evidence of high WTP: a premium that lasts under competition, few discounts, repeat purchases, share gained without price cuts. Evidence of low WTS: lower pay with low turnover, supplier concessions, people who want to work there.

## 3. Find the cause and test it

Which activities produce the gap, and **why can't the rival copy them?** Good answers are few:

- **A trade-off:** copying would force the rival to give up something it depends on. Usually the strongest.
- **A system:** the activities reinforce each other, so copying one gains little.
- **A barrier:** scale, local density, switching costs, patents, regulation.
- **A resource** that lasts, that the firm controls, and that is hard to copy.

Then look at the other side: what makes a position hard to copy often makes it hard to move. Where does that limit the firm?

Last, what wears the advantage down, and how fast? Consider entry, substitutes, buyers, suppliers, rivalry, complements and government, but report only the two or three that matter here. Ask whether the advantage belongs to the firm or to market conditions that are about to change.

## 4. Use the tools for this type of case

Read one, or two if the case clearly needs both:

- Competitive advantage: `references/advantage.md`
- Competitive dynamics: `references/dynamics.md`
- Corporate scope: `references/scope.md`

## 5. Test the decision

> Does it raise WTP and price by more than it raises cost and WTS?

1. What does the firm offer customers afterward, in one sentence?
2. Who does it compete with afterward? This often changes, and can be the whole argument.
3. Is it better placed than those rivals, and can they copy it?

Take a position. Recompute the stick with the decision's numbers where the case allows.

## 6. Write the comments

A good comment moves the discussion: it gives a number that settles a dispute, names an assumption nobody stated, changes the comparison, or takes what the room agrees on and asks what follows.

Write five to seven, covering these types. Most should respond to something a classmate might say, not to a question from the professor.

| Type | Use when | Shape |
| --- | --- | --- |
| **Open** | You are called on first | Conclusion, number, cause |
| **Build** | Someone is half right | What is right, in a clause, then what is missing |
| **Challenge** | The room is settling on something wrong | Grant the plausible part, then the fact that breaks it |
| **Reframe** | The unit, rival or time frame is wrong | Change it and show the conclusion change |
| **Advance** | The point is settled | Accept it and ask what it forces next |

- **At most 70 words each. Count them.** If one needs four numbers, it is two comments.
- Write how people talk: contractions, round numbers, short clauses.
- Start each with its cue in brackets: `[If someone credits scale]`.
- Choose **one number to remember** for the whole case and put it at the top.
- Suggest a personal example only if you know the user's background and the *cause* is the same, not only the industry. Mark it optional.

## 7. Check it

- Recalculate every number. Is each from the case or marked as computed?
- Is there one ranked cause, not a list of five?
- Are value created and captured kept apart? Low price and low cost? A better product and a lasting advantage?
- Is there a position? "It depends" and "a balanced approach" are not positions. Grant the best counterargument in a clause and hold yours.
- Any jargon, such as "leverage synergies"? Say what actually happens instead.

## Output

```markdown
# [Company]: [topic]

**The number to remember:** [figure, and what it settles]
**Position:** [two or three sentences]

## Analysis
**Setup:** rival [and why] · unit · decision
**Value stick:** [table for both firms, numbers where computable]
**Assumptions:** [one per line, with source]
**What the numbers changed:** [confirmed, changed or overturned, and how]
**Cause:** [the activities, and why the rival can't copy them]
**What could wear it down:** [two or three, and how fast]
**The decision:** [recommendation, the offer and the competitors afterward]
**[Dynamics or scope]:** [only if the case needs it]

## Comments
[Grouped by type, each with its cue]

## If pushed
| They ask | You say |
| --- | --- |
| [hardest follow-up] | [one line] |
```

If the case came with questions, add a line for each saying which section answers it.
