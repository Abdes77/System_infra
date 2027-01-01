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
