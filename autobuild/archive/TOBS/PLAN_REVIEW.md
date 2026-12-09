# Plan review of track TOBS

## Plan

- **The steps.**

  | Step | What it does | Builder | Review |
  | --- | --- | --- | --- |
  | TOBS01 | The envelope: frames, release, query stripping | sonnet medium | opus high |
  | TOBS02 | `@erp/jobs` reports | sonnet high | opus high, section 12 |
  | TOBS03 | Wiring and the T02A attack-5 cases | sonnet medium | opus high, section 12 |
  | TOBS04 | Admin API `onError` and oRPC, both cron routes, the test over every process | sonnet high | opus high, section 12 |
  | TOBS05 | Acceptance | sonnet medium | none |
  | TOBS06 | Documents | sonnet medium | opus medium |

- **Models.** `plan.models` is `["haiku", "sonnet", "opus"]`. No step and no retry lands on Fable
  (the owner's rule of 9 December 2026), and none runs at `max`.
- **Section 12 reviews.** The reviews of TOBS02, TOBS03 and TOBS04 are the independent reviews of
  `docs/REQUIREMENTS.md` section 12. Job messages are withheld for tenant isolation (T02AS17), and
  these steps touch that path: TOBS03 also changes the K1 cases of T02A attack 5. They run on Opus
  at `high` by an agent that did not see the work. Each brief has a "Review focus" paragraph, and
  `autobuild/FABLE_OWED.md` (the trunk list on this branch) gets a section "Track TOBS" with one line per review, its table rows left to closing.
- **Not touched.** Sign-in and permissions do not change. No frozen contract file changes, so no
  record line is due; the frozen paths are under `protect` in every step. There is no migration,
  no new UI and no new dependency.

## Round 1 findings and how each was applied

### Critic C: model, effort, cost

- **C1, section 12.** Applied. See "Plan" above. "Review focus" paragraphs are in TOBS02, TOBS03
  and TOBS04. `autobuild/FABLE_OWED.md` is written, with commits left "to fill at closing".
- **C2, models.** Applied: `["haiku", "sonnet", "opus"]`.
- **C3, the browser suite.** Applied. The TOBS05 builder does not run `pnpm test:e2e`; check 9 of
  the gate does, and so does closing.
- **C4, flaky tests.** Applied. TOBS05 runs a failing file once more. It reports BLOCKED only on a
  repeat failure, and records a flake under "Left to the chain session".
- **C5 / B12, the report check.** Applied. TOBS05's check 10 requires the line
  `Error paths that report through the one reporter: [0-6] of 6` and a row for each of TOBS01 to
  TOBS06.
- **C6 / B1, no dependency.** Applied. I did the rule-14 search during planning:
  - Nothing installed parses V8 stacks.
  - `stacktrace-parser` (MIT) would, but `pins.mjs` accepts only catalog dependencies, and
    `pnpm-workspace.yaml` and `tools` are not the track's.
  - The TOBS01 brief therefore says to write its own regular-expression parser, add no
    dependency and copy nothing.
  - `packages/server/package.json`, `pnpm-lock.yaml`, `THIRD_PARTY.md` and `pnpm-workspace.yaml`
    are protected. Check 7 confirms the lockfile and the package file are unchanged.
- **C7 / B6, splitting TOBS02.** Applied:
  - TOBS02 is `@erp/jobs` only, at sonnet high.
  - TOBS03 is the wiring: the registrations, the export, the two end-to-end tests and the
    isolation cases.
  - The old TOBS03 became TOBS04, and acceptance and documents became TOBS05 and TOBS06.
- **C8, what builders run.** Applied. Every brief tells its builder to run `pnpm verify` and its
  new test files only. The combined database suites are gate checks.

### Critic A: completeness and architecture

- **A1, the admin oRPC handler.** Applied. TOBS04 gives the admin `RPCHandler` the client's
  interceptor: it reports a non-`ORPCError` or a status of 500 and up, does not wait, and
  rethrows. `api-report.test.ts` covers a throwing staff procedure, and `one-reporter.test.ts`
  covers a client oRPC procedure.
- **A2, query values.** Applied. TOBS01's `stripQueries` lives in `report.ts`, not in `scrub.ts`.
  It covers `value`, frame names and paths, and has a unit test. The gate's envelope check plants
  `?token=…&q=Alice#Bob`.
- **A3, the RUNBOOK wording.** Applied with choice (b). API errors keep their message minus
  secrets, addresses and query values. TOBS01 writes the remaining risk as a `- TOBS01:` line in
  `docs/DECISIONS.md`. TOBS06 must say so, and its check requires the word `quote`, not a false
  "never".
- **A4, the Sentry quota.** Applied:
  - `throttledReport` (TOBS02) sends at most one report per key per 10 minutes per process. The
    key is per job, route or step, plus the code.
  - The client sweep groups its failures per `(job, code)` within a call and sends one report,
    "for <n> tenants".
  - Tested with three failing tenants giving one envelope. There are `DECISIONS` lines in TOBS02
    and TOBS04.
- **A5 / B10, finishing reports before answering.** Applied. `settleReports(maxMs ≤ 5000)` tracks
  the pending reports. Both cron routes await it before they answer. The runner does not wait.
- **A6, the message header.** Applied. The parser in TOBS01 and `reportableError` in TOBS02 remove
  the V8 header (the `name: message` prefix, or up to the message's last line) before they take
  frame lines. Both have tests, and both gate checks plant a message line `    at Alice (x.ts:1:2)`.
- **A7, the test environment.** Applied. TOBS01 adds `SENTRY_DSN=` to `.env.test` and
  `.env.test.split`, and owns both. Tests use `vi.stubEnv`. Check 7 confirms it.
- **A8 / B5, protecting unchanged tests.** Applied:
  - TOBS01 protects `errors.test.ts` and `leak.test.ts`.
  - TOBS02 protects every existing `packages/jobs/test/*.test.ts` by name and `fixtures`. Its
    check runs `worker.test.ts` and `queue.test.ts`.
  - TOBS04 protects the admin `gate`, `boundary`, `cron` and `security` tests, the four
    `cron*.test.ts` files, `packages/server/test/isolation` and TOBS03's wiring.
- **A9, uncaught exceptions.** Applied. On `uncaughtException`, `stopOnSignal` stops claiming
  (`worker.stop()`, not awaited) before it waits. The wait is at most 2 s. The test checks that
  `stop` is called before the report is awaited.
  - One consequence, not raised by the critics: the T02A isolation case in `queue.test.ts`
    expects the exit synchronously.
  - So TOBS02 keeps the immediate exit when no reporter is configured. TOBS03, which wires the
    reporter, turns that expectation into a `vi.waitFor`. It also strengthens both attack-5 cases
    with an assertion on the recorded Sentry bodies.
  - That is why TOBS03's review counts as section 12, and why TOBS05's gate runs
    `pnpm kpi:k1 --gate`. K1 is in `plan.kpis`.
- **A10, where the error is kept.** Applied. The TOBS02 brief puts `error?: unknown` on the
  `failed` variant of `Decision`. It is set only in `decide(...).catch` and is never passed to the
  queue or a log line. The read lists add `jobs.test.ts` lines 194 to 205 and 400 to 420, and
  `cron.test.ts` lines 80 to 90.
- **A11, the DSN guard.** Applied, as
  `! git grep --untracked -nE '[0-9a-f]{32}@…' -- . ':!autobuild/archive'`. It also covers new,
  untracked files.
- **A12, the TOBS06 row.** Applied. TOBS06 owns only its own row of the TOBS section of
  `docs/BUILD_REPORT.md`, sets it to `done`, and check 6 confirms that.
- **A13, the threat model.** Applied. TOBS06 extends the third cell of the row "Secrets in logs and
  error reports". Check 5 requires the old text, `reportableError` and `F-12, F-13`.
- **A14, the guard is per step.** Applied. The guard against an SDK dependency and a DSN runs only
  in this track's gates. TOBS05 writes the gap (a permanent check in `pnpm check`) under "Left to
  the chain session", and its check requires the words. No `tools/checks` file is added.

### Critic B: step design

- **B2, a check per new test file.** Applied. Each new test file has its own
  `pnpm test <file>` check, which fails while the file is missing. I confirmed that every one
  fails today.
- **B3, `no-eval`.** Applied. TOBS01 says to build the eval line by concatenation.
- **B4, the link to `reportStray`.** Applied:
  - TOBS02 case (g) tests `stopOnSignal` → `reportStray` through the added listeners, with
    `process.exit` stubbed.
  - TOBS04's entry test asserts `stopOnSignal(` in both worker entries.
- **B8, waiting for reports.** Applied. TOBS03 and TOBS04 poll with `vi.waitFor`, and the
  "absent" assertions come after that wait.
- **B9, the admin cron console line.** Applied. The admin cron catch keeps a console line with
  `scrubError(error)` and sends only `reportableError` to Sentry.
- **B11, `tr -s`.** Applied in TOBS06 check 4.
- **B13, dependencies.** Applied. TOBS06 depends on TOBS05.
- **B14, the comment in `.env.example`.** Applied, word for word, in TOBS01.

### Checks confirmed to fail before their step (run on 9 December 2026)

- TOBS01: checks 1 (new test file), 3 (envelope), 6 (live skip, no file yet) and 7 (env lines)
  fail.
- TOBS02: checks 1 and 3 (`reportableError`, throttle and settle) fail.
- TOBS03: checks 1, 2 and 4 fail.
- TOBS04: checks 1 and 2 fail.
- TOBS05: check 10 (report section) fails.
- TOBS06: checks 2 to 6 fail. Check 1 (the diff guard) and check 7 (`runbook.mjs`) pass, as
  guards should.
- The SDK and DSN guards pass today, as guards should.

## Earlier decisions (kept)

- **`extra.stack` is no longer sent.** The raw stack starts with the message, and QOBS.1 says an
  unparsable line is never sent raw. The last assertion of `F-12-scrub.test.ts` now checks the
  parsed frame instead.
- **`node:` frames are not `in_app`.**
- **Background reports.** They carry the name, the frames and a message the code writes, never the
  error's text or the tenant id. A job is reported on its last attempt only, without waiting.
- **Not reported.** The worker's own pass errors (they repeat every second during an outage; the
  heartbeat watches them) and expired jobs (they have no error object).
- **The spec's outline.** It had two steps. The code showed that QOBS.3 is real work, not a
  confirmation: the admin API, the cron routes, the jobs and the workers did not report. Hence
  four build steps, then acceptance, then documents, as the track's instructions order.

## Validator warnings, answered

- **TOBS04: brief over 140 lines.** It is one risk class, error paths of the two APIs, with one
  test file each. Its length is the case list the critics asked for (oRPC, grouping, settle,
  entries, waiting). Splitting it would duplicate the stand-in set-up.
- **TOBS05 (15) and TOBS06 (14): too many "Done when" items.** The count includes sub-bullets.
  Each has eight top-level items, and each is one command of its gate.
- **TOBS06: brief over 140 lines.** Five small additions to five documents, each specified
  closely so that sonnet writes what the code does.
- **No harden step.** The track's one security question is what leaves for Sentry. The planted-value
  tests, K1 and three section-12 reviews cover it.
- **The last step is not `accept`.** The track's instructions put the documents after the
  acceptance run. TOBS06 changes documents only, with the code protected.
