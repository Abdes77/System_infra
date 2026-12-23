# TLFKS07 · The approach guard

## Outcome

`mayApproach` answers whether a business may be approached, with the first reason against it, and with the duties the letter or call must fulfil.

## Read

- autobuild/steps/TLFKS02a.md, "The rule"; docs/design/part-39.md sections 5 and 9.4; autobuild/SPEC.md Q39.107
- packages/finder/src/law.ts, src/internal/dates.ts, test/law.cases.ts, test/law.reference.ts

## Owns

- packages/finder/src/guard.ts, test/guard-run.ts, test/guard.test.ts, test/guard.node.test.ts

## Do not change

- packages/finder/test/law.cases.ts, test/law.reference.ts, test/law-cases.test.ts: written by TLFKS02a, the specification of this step

## Interfaces

- `mayApproach(c: ApproachCase, law: LawTable = LAW): { ok: true; duties: Duty[] } | { ok: false; because: ApproachNo }`. Reads the table through `lawRowOf`; never throws; anything unexpected closes. Duties are the four that always hold together with those of every row, in the order of the type `Duty`, each once.
- TLFKS06 may have closed rows of `LAW`: nothing here counts on a certain row being open. Cases use `CASES_LAW`.

## Rules of this track

- The gate of this step is the list under "Done when", not the full `pnpm verify` (that is TLFKS14's). Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- Do not change `packages/finder/src/types.ts`, `src/index.ts`, `test/gate.mjs` (frozen), nor `src/internal/**` that TLFKS01 wrote, except to repair a fault, which the report then names.

## Done when

- `node packages/finder/test/gate.mjs guard guard.node law-cases` exits 0:
  - every case of `LAW_CASES` against `CASES_LAW`
  - KLF2, pure half: 100,000 cases of `generateApproachCases` (seed 39107, printed with the counts). Against `CASES_LAW` the whole answer equals `referenceAnswer`; against `LAW` nothing is allowed that `referenceAnswer` refuses. A failing case is printed whole. The test has a time limit of its own of 60 s
  - a table with two rows for one country and channel, one of them closed: closed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

Approval, switches, stops, known, recent: the database's (TLFG).
