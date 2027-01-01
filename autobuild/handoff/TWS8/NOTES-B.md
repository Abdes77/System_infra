# TWS8, second machine (S01b, S02): notes

- Branch `claude/final-build-tws8-f-b`, own `plan.json` and `state.json`; at the meeting the main session keeps its own.
- S01b is built in two halves. The half in packages/site is pushed as unfinished work; the step is issued (`ab.mjs next`) only after S01a's commit is merged here, so that the guard and the gate see one clean step. S01a is expected at about 01:45 UTC on 1 January 2027; ask the main session at 02:30.
- While a step is open nothing under autobuild/steps and no plan.json is edited (the gate calls it tampering).
- The report needs lines that begin with `Refused:` and `For the chain session:` (no headings). Run the step's first check before the gate and keep a copy of the report: a new attempt deletes it.
- `storeEntry` makes the person's keys itself; the route hands over no secret.

## Ruling of the chain session, 1 January 2027, 01:20 UTC: two tests of TWS7
- packages/site/test/attack.test.ts ("7. a false page") and packages/site/test/check/examples.test.ts said that no part has a form. Both may change: the part `form` gets a case of its own, as strict, and only an example with a form gets `sites.forms`.
- Not by the form's builder: a fresh agent writes them from the design and the brief before it sees the form's code, in a commit of its own.
- Recorded in docs/DECISIONS.md. The reviewer of S01b reads exactly these two changes against the old versions and may refuse them. The Fable review at the end is told of them.
- S02 owes the test for a question that asks for a password or a card number.

## Agreed with the main session, 01:20 UTC
- `sites.forms` comes with S01a. `PartSite.privacy` (optional) is a seam of TWS7 and is named in the report. The content member `questions` comes with S02.
- Done at 01:30 UTC: both tests are written. S02 must add `q1` to `q8` and their kinds of field to the lists of the group `form` in attack.test.ts, and the case of a forbidden question; the same rule holds there: an agent who did not build the questions writes it.

## Third ruling, 1 January 2027, 01:33 UTC
- packages/site/test/parts/conformance.test.ts: for the part `form` and its text `thanks` alone the words are looked for on the page after the sending, and must not be seen before. Same conditions as the first two.
- Should more tests of TWS7 meet the form, they are collected and the chain session is asked once.

## S01b closed, 1 January 2027, 06:29 UTC
- 4de466cc8a, reviewed, both gates green. S01a's cc18ecabdb is merged after it. Migration 4510 changed: every local database that had the old one was rebuilt (erp_test, erp_dev, erp_multi_*, erp_moved_*), not only the first two.
- Fourth ruling, 03:42 UTC: `docOf` leaves the form out (8813b5c3e8). The reviewer accepted all four changed tests.
- Agreed with the main session, 05:23 UTC: no folding of the same words sent twice; the page that asks once more gets a sentence that is true in both cases (S02); the thanks of the first form on a page with two are known behaviour.

## Hand-over of the second machine, 1 January 2027 (order 1420: chain E takes TWS8 over)

**State.** S01b and S02 are closed: built, each with an independent Opus review, all four gates green (order 1263, no whole verify). The run is paused; no agent and no server runs. Nothing is unpushed. S03 and later are not here.

| Step | Commits | Reports |
|---|---|---|
| S01b | ff98cff0bc (the half in packages/site), 9bbdc49722, 1f80234c1b, 8813b5c3e8 (tests by ruling), 872e667d04, 4de466cc8a (review) | autobuild/reports/TWS8S01b.md, .review.md |
| S02 | b60417bd35 (tests by ruling), 7b19b82ef1, 83d3ae6db2 (the code `form_question_forbidden`), 785eb61f8c (review) | autobuild/reports/TWS8S02.md, .review.md |

S01a's reviewed commit cc18ecabdb is merged here (2b5e361a4c); S03 is not.

**Next step.** The first machine's plan joins both branches in S02m, before S04: merge 785eb61f8c into claude/final-build-tws8-f. Keep the plan.json and state.json of that branch and both sides of docs/DECISIONS.md; docs/KPI_LOG.md and autobuild/kpi.json have rows of both. Then the whole verify, which this branch never ran on its final head (one ran in the middle of S01b: only the five files of `docOf` were red, since repaired).

**For whoever merges.**
- S03 writes the job's event inside `storeEntry`; its signature stays. entries/form.ts calls it in one place.
- A database that had the first 4510 stops at its checksum: rebuild erp_test, erp_dev, erp_multi_* and erp_moved_*.
- `SANDBOX_NODE_STARTUP` must be empty for mutations with vitest in these containers.
- TWS1's second machine knows that store-support.ts changed.

**Tests of TWS7 and TWS1 changed by ruling of the chain session** (each by an agent that had not seen the code, accepted by the step's reviewer; the Fable review of the public door should be told): packages/site/test/attack.test.ts, test/check/examples.test.ts, test/parts/conformance.test.ts, test/support/test-parts.tsx, test/parts/legal.test.tsx, packages/server/test/sites/store-support.ts. test/check/codes.test.ts got the case of the new code.

**Small seams in files of TWS7:** `PartSite.privacy` and `PartSite.forms` (part.ts, render/clean.ts), exports in src/index.ts, `form_question_forbidden` in check/problems.ts and check/shape.ts.

**Owed or to be decided.**
- S05 has to delete entries without a lead after 12 months before `sites.forms` goes on for anybody: the privacy text says so. If S05 deletes otherwise, `legal.form.keep` follows.
- When TWS3's consent comes, read `legal.form.stored` against its words.
- The codes of `checkSite` have no texts for people: the screen that shows them needs one for every code.
- Arabic and Swedish words were read by a second agent, not by a native speaker.
- Firefox and Safari were not tried; Chromium was, with and without script.
- Known and accepted: two forms on one page share the thanks of the first without script; the same words sent again on purpose are a second entry.
- Points that do not belong in a public file went to the chain session and the first machine by message.
