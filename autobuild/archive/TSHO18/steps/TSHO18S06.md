# TSHO18S06 · Independent review of the package

## Outcome

This is also the review of S05, which had none: read its diff as a reviewer does.

Somebody who saw none of the work has tried to break the package where a mistake would let something out of a business or change who wins. Every fault found is repaired and has a case that failed before.

## How this step is checked

- `pg_ctlcluster 16 main start` once, then the commands under "Done when" (test files by path, no vitest project
  named), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another.
- **Nobody runs a whole `pnpm verify` here, neither builder nor reviewer.** These commands replace every line of the rules or the prompt that asks for it; the track session runs it
  once, at closing. The report has a line that begins `Verify: exit 0`, which means the step's own tests and the three `--only` runs.
- Neutral words, invented names and numbers. No account name, key, private detail or name of an AI model in code, findings or report.

## Read

- `packages/market/src/**` and `packages/market/test/**`; the reports of earlier steps only after your own list of attacks is written
- `autobuild/SPEC.md`, "Requirements" Q56.1801 to Q56.1818 (step numbers there are the outline's; the plan merged some)
- `autobuild/steps/TSHO18S01.md` (from "Q56.1801" to "Interfaces"), `TSHO18S02.md` ("The rules"), `TSHO18S03.md` and `TSHO18S04.md` (the sections named by a requirement, "The rules of an auction", "The states"): **their settled points bind.** One you
  think wrong is questioned in your report and changed only when it breaks the spec or lets private data out
- `tools/checks/findings.mjs` lines 1 to 40, and the last two entries of `docs/security/findings.json` and `docs/security/findings.lock.json` (their form)

## Owns

`packages/market/**`. Only when there is a finding: `docs/security/findings.json`, `docs/security/findings.lock.json` (entries added at the end) and the lines of `docs/BUILD_REPORT.md` that the tool writes.

## Do not change

Other packages, `tools/`, `.dependency-cruiser.cjs`, any limit or count of a test. No expectation is loosened.

## What to look at, in this order

1. **The member names (Q56.1807).** Is there a member, or a free text with a name that invites it, for an identifier, cost, margin, purchase, customer, record id, file id or note? Can an unknown member, `__proto__`, a symbol, an inherited or a hidden
   member pass a parser, or vanish without an issue? Can an issue carry a value? Can two different documents have the same bytes, or one document two?
2. **What `textIssues` lets through (Q56.1808).** Write at least 40 texts of your own that carry a promised thing in a way the tests do not have: mixed scripts of digits, composed letters, several spaces, brackets, line feeds, two hits
   in one, a hit at the very start and end, positions after characters outside the basic plane, a number after a word for calling, an identifier cut by an equipment entry. Tell apart what the rule promises (a fault) and what it
   does not (a number in words, a postal address, any other name, lookalike letters; an identifier spread over two members). Is any string of a listing never looked at? Write 40 honest texts too: at most one may hit.
3. **Times at the edge of an auction (Q56.1811 to Q56.1813).** The very moment of start and end, 120,000 ms before the end, the 60th extension, a stop during the last two minutes, a step table at a row's `from`, an amount at the largest. Compare
   `auction-model.ts` with the rules of the spec yourself: do model and code share a mistake?
4. **`shownState` and `shownProfile`.** Can the reserve be worked out from any answer, also from a refusal, `reached`, or an odd input? Does either function hand on a member that it was given and should not?
5. **`dealState`.** Can one side alone end an agreement when it may not, or keep it open for ever? Times at 14 and 30 days, a word taken back, a quiet workspace, a deleted side.
6. The terms (Q56.1817): does the text promise what the rules do not do, or leave out one of the points? A change of the text changes its frozen hash; say so in the report.
7. Whether each KPI test measures what it says: plant one fault per file and see it red, then take it out.

## How a fault is closed

- Repair it in `src`, with a case in the matching test file that was red before.
- A fault that could let a secret out, change a winner or tell the reserve is also a security finding: an entry at the end of `docs/security/findings.json` with `id` `F-TSHO18-1` and on, `title`, `severity`, `boundary` ("The market's documents and rules (track TSHO18)"),
  `where`, `fix`, `test` (path, and the case's title in brackets), `step` `TSHO18S06`, `closedBy` (the test file); the case's title contains the id. The same `id`, `step`, `severity`, `fix` go to the end of `docs/security/findings.lock.json`. Then
  `node tools/checks/findings.mjs --report --write`.
- What is no fault but worth knowing for the tracks that build on this (TSHO7, TSHO14, TSHO15) goes into the report under `For later tracks`.

## Done when

- The report lists, per point 1 to 7, what was tried and what came of it; "nothing found" only with the attempts named.
- `node tools/checks/findings.mjs --closed TSHO18S06` and `node tools/checks/findings.mjs --schema` exit 0.
- `pnpm test packages/market` passes, with the five KPI files unchanged or stricter.
- The three `--only` runs exit 0; the report has `Verify: exit 0`.

## Out of scope

New features, refactoring for taste, the server, SQL. Who wins and what leaves a business is looked at again where the database does it (TSHO14, TSHO7).
