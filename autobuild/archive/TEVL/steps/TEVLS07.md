# TEVLS07 · Documents: architecture, how-to, build report, THIRD_PARTY complete

## Outcome

The track's documents tell a reader what `@erp/ai-evals` is, how to use it, and what the build
measured. Each document gets **its own new section only** (`autobuild/CHAIN.md` rule 4): nothing
other tracks wrote is changed or removed (the gate fails on any removed line in
`docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`). Write from
the code as it is (read the exports), not from the briefs.

- `docs/ARCHITECTURE.md`, new section `## AI evaluation toolkit (track TEVL)` at the end: the
  package and why it is pure (design part 37 M1, M4, M5); the ports (`ModelPort`, `BotPort`,
  `Clock`) with their signatures as exported; the live port is the platform adapter `askModel`
  bound as `{ label: 'askModel', turn: askModel }`, with the optional structured output TEVLS01b
  added (AI SDK `Output.object`, `maxRetries`), and the package has no model adapter of its own; the data flow scenario matrix → conversation → checks → judge → grade →
  summary → verdict → files and reports; the result file shape (`<date>-<task>.json`, the fields
  shared with T13C) and the baseline rules (live and complete runs only; tolerances; exit codes 0,
  1, 3, and 2 for the CLI); the boundary (allowed imports, `serverOnly` in
  `.dependency-cruiser.cjs`); test strategy (stand-ins only, `pnpm test packages/ai-evals`, KE1, KE2);
  what TEVL2 adds (inbox fixtures, checks, rubric, `--live`). In section 2 (layout and import
  rules) insert, without changing other lines, a line for the package naming what it may import
  (`ai-evals -> print (/html only)`, server-only like `egress`) and one bullet saying what it is;
  insertions only.
- `docs/HOWTO.md`, new section `## Evaluate an AI feature with @erp/ai-evals`: a short recipe a
  builder can follow — write a `BotPort` for the feature (where it may live: a server test folder,
  since the package cannot import the server), describe suites, personas and profiles, build the
  matrix with the feature's own `decide` rule, choose checks and a rubric (or the generic ones),
  run `runSuite` with stand-ins in a test, then live with `{ label: 'askModel', turn: askModel }`
  (with `ANTHROPIC_API_KEY` and `AI_MODEL` set, outside CI), write files and reports, save a
  baseline from a passing live run, and compare with `pnpm ai-evals compare <run.json>
  <baseline.json>`. The code example is quoted verbatim from the lines between `// howto:start` and
  `// howto:end` of `packages/ai-evals/test/howto-example.test.ts` (TEVLS04c), and the section names
  that file, so the example is proven by a test.
- `docs/BUILD_REPORT.md`, new section `## Final build, track TEVL`: one paragraph on what was
  built; the readings of TEVLS06 (`autobuild/reports/TEVLS06.md`, `docs/KPI_LOG.md`) in a table
  `| Measure | Reading | Target | Verdict |` for verify, test:e2e, check:selftest, KE1, KE2, KEB; the
  rule-14 decision in two sentences; "Not verified: a live run against a real model (no key; TEVL2
  adds `--live`)"; the reviews (every review on Opus, none on Fable, nothing owed).
- `THIRD_PARTY.md`: every file ported from the owner's repository has its row (source URL and
  branch, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", changes);
  add any row that is missing — compare `packages/ai-evals/src/**` and `test/**` with the rows.
- `docs/DECISIONS.md`: only if a "reuse existing … instead of port" line for a dropped piece is
  missing (compare with the TEVLS01 lines), add it at the end.

## Read

- `packages/ai-evals/src/index.ts` and `src/testing/index.ts` (the exports), `package.json` of the
  package, root `package.json` script `ai-evals`
- `docs/DECISIONS.md` lines starting `- TEVLS0`; `packages/ai-evals/test/howto-example.test.ts`; `autobuild/reports/TEVLS06.md`; the `KE` rows of `docs/KPI_LOG.md`
- `docs/ARCHITECTURE.md` section 2 (layout) and the last section; `docs/HOWTO.md` "Add an inbox
  channel" (tone and length); `docs/BUILD_REPORT.md` "Final build, track TINB" (shape)

## Owns

- The new sections of `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`; rows of
  `THIRD_PARTY.md`; missing lines at the end of `docs/DECISIONS.md`

## Do not change

- `packages/**`, `apps/**`, `tools/**`, `templates/**` (the code is final), what other tracks wrote
  in any document, `docs/HUMAN_TODO.md` (no line is needed: there is no live check in this track),
  frozen files, `CLAUDE.md`, `docs/README.md`.

## Done when

- `pnpm verify` exits 0
- the three headings exist exactly as named above (`grep -q '^## …'` for each); `docs/HOWTO.md`
  names `howto-example.test.ts`; the added lines of `docs/ARCHITECTURE.md` name `ai-evals`
- `THIRD_PARTY.md` names `packages/ai-evals/src/scenarios/matrix.ts`, `src/grade/judge.ts`,
  `src/run/baseline.ts`, `src/calibration/calibrate.ts`, `src/report/html.ts` and every other
  ported file (`pnpm check:licences`, run by verify, passes)
- `node tools/checks/owner-docs.mjs` exits 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/BUILD_REPORT.md docs/DECISIONS.md`
  shows 0 removed lines for each file

## Out of scope

- Code changes of any kind; `autobuild/UI_DEFERRED.md` (no screen in this track). This step does
  not touch tenant isolation, sign-in or permissions.
