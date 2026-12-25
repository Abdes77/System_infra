# TLFKS14a · Measures and acceptance

## Outcome

The package is whole, measured and described: 100,000 histories of money without a broken invariant, 100,000 guard cases without a wrong yes, the same answers in node and happy-dom, and a green full verify.

## Read

- autobuild/SPEC.md ("KPIs of this track", "What changes for people"); autobuild/steps/money-rules.md; the reports autobuild/reports/TLFKS*.md (only "Deviations", "Differs from the design", "Skipped")
- packages/finder/src/index.ts, src/money.ts, test/surface.test.ts, test/guard-run.ts, test/money-properties-run.ts, test/random.ts
- tools/kpi/lib.mjs, tools/kpi/logs.mjs with tools/kpi/test/logs.test.ts (shape of a KPI tool and its test); docs/ARCHITECTURE.md, the section of `packages/ads-signals` (length and tone); the last lines of docs/KPI_LOG.md

## Owns

- packages/finder/test/histories.ts, test/complete.test.ts, test/same-answer-run.ts, test/same-answer.test.ts, test/same-answer.node.test.ts, test/same-answer.jsonl; tools/kpi/finder-money.mjs, tools/kpi/test/finder-money.test.ts
- docs/ARCHITECTURE.md (one section "Lead finding: the kernel (`@erp/finder`)"), docs/BUILD_REPORT.md (one short section), docs/KPI_LOG.md, autobuild/kpi.json, docs/DECISIONS.md; repairs in packages/finder/src where parts do not fit together, each with a test

## Do not change

- packages/finder/test/gate.mjs, test/law.cases.ts, test/law.reference.ts, test/law-cases.test.ts, test/money.cases.ts, test/money-cases.test.ts, test/key-vectors-1.json
- packages/finder/src/money.ts was reviewed on Fable. A repair there gets a line of its own in the report, `Money code changed:`, and the calling session has that diff reviewed on Fable before the merge

## Interfaces

- `test/histories.ts`: `runHistories(seed, count, step = shareStep): { histories, events, refused, broken: { name, seed, events, why }[] }`. One history: one tenant, three months, up to 40 events in a likely order with unlikely ones between (a crash as a repeated event, a dispute, a turn with an open hold, a stop and a new start), with a ledger and an advertising spend of its own from which it makes the `GrantFacts`. After each event: the invariants of money-rules.md, computed here and not through `money.ts`; and that what lead finding holds, charged or booked, together with what advertising has spent and can still spend, is never above the money received, except by what a dispute took away afterwards.
- `node tools/kpi/finder-money.mjs --only model [--gate]`: imports `histories.ts` (Node 22 strips the types), 100,000 histories with seed 39109, prints seed, counts and the first broken history whole, writes KLF1 (`detail` says "model half") into autobuild/kpi.json with `record` of tools/kpi/lib.mjs and a row into docs/KPI_LOG.md. About a minute or less. Without `--only model`: exit 2 with "the database half comes with TLFM". No check demands a KPI tool to be registered; no line in package.json.
- KLF2: the counts that `guard.test.ts` prints, as a row in docs/KPI_LOG.md and an entry in autobuild/kpi.json ("pure half"); KLF-same likewise.
- `test/complete.test.ts`: every name of the list in surface.test.ts is exported and works once through `@erp/finder`'s index: a plan is checked, a business gets keys, form, address kind, score and a yes of the guard with `CASES_LAW`, a letter is checked and finished, a share is decided, granted, held, charged and booked.
- `test/same-answer.jsonl`: about 300 calls over all functions with their stored answers, one JSON value per line, read with `node:fs` from `import.meta.dirname` (`new URL` fails in happy-dom) (biome leaves `.jsonl` alone); both environments compare with the file.
- ARCHITECTURE: what the package is, its rule of two packages, the modules one line each, how a rule of keys, a law row or a fixed text is changed and what follows, the table of phases of the money model. At most about 70 lines.

## Rules of this track

- This step alone runs the full `pnpm verify` and `pnpm test:e2e`. Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md. Put the same lines into the report under `Decisions:`, since the calling session copies them from there.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- `src/types.ts` and `src/index.ts` change only to repair a fault, which the report then names.

## Done when

- `node packages/finder/test/gate.mjs purity surface complete same-answer same-answer.node guard` exits 0
- `node tools/kpi/finder-money.mjs --only model --gate` exits 0; the test passes a faulty `step` (a grant as an addition) to `runHistories` and finds it named
- `node tools/checks/kpi-log.mjs KLF1` and `… KLF2` exit 0
- `pnpm test:e2e` exits 0 (over ten minutes: in the background), then `pnpm verify` exits 0 with nothing else running, written to `.tmp/tlfk/verify.log` with a last line `VERIFY-END exit <code>`; `.tmp/verify/vitest.json` of that run is copied to `.tmp/tlfk/verify.json`, and the report has the line `Verify: exit 0 in <n> s`. The gate reads these: a full run takes about 3,200 s here and does not fit its own limit of 1,000 s, which is not raised. No file of the package changes after the run started. The calling session has merged the present `main` before this step; a test outside the track that fails now and then is written to autobuild/FINDINGS.md with an id that carries TLFK, and the run is made again
- docs/HUMAN_TODO.md still holds 39-1; the combined diff of the track was read once for names, words and doubled helpers

## Out of scope

The database half of KLF1 (TLFM) and KLF2 (TLFG). Closing the track, the merge.
