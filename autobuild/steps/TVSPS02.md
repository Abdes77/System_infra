# TVSPS02 · The two tests that time out at 5 s under load, repaired by cause, and the under-load harness

## Outcome

Under the load of a full `pnpm verify`, two of main's tests go over vitest's default 5 s limit
(T07D, 14 December 2026): `packages/server/test/custom-domains-safety.test.ts` "email the admins
of the tenant, and nobody else, once per event" and `packages/permissions/test/service.test.ts`
"nor through the union of several roles, for a user the union is not refused (property)". After
this step each passes within 5 s in 20 of 20 runs while the real verify phases run beside it,
because the cause of its cost is gone (QVSP.3 of `autobuild/SPEC.md`, KPI KVSP3). The timeout
stays 5 s; the property test keeps its 150 rounds (the sibling its 300), 4 users per round,
every row it checks and every assertion. This step comes first so that the later structural
steps are measured against tests that no longer time out; each of them runs the harness again.

**1. The harness `tools/test/under-load.mjs`** (plain Node; builder rule 14 of
`autobuild/RULES.md`: look for an installed package first, none is expected to fit):
`node tools/test/under-load.mjs --runs <n> --file <test file> --name <test name>`

- starts the load: the phases of `pnpm verify` side by side, as TVSPS03 will run them:
  `pnpm typecheck --force`, `pnpm lint`, `pnpm check` and `pnpm exec vitest run --reporter=dot`,
  each in its own process group, each started again when it ends, output to
  `.tmp/tvsp/load-<phase>.log`; no report goes to `.tmp/verify/`. It waits until vitest's
  first test results appear before the first target run;
- runs the target `n` times, one after another, each in a fresh
  `pnpm exec vitest run <file> -t <name, regex-escaped> --reporter=json --outputFile.json=<tmp>`
  (never a timeout option). A run counts only when it exits 0 and its report has exactly one test
  whose full name contains `<name>`, `passed`, `duration` below 5,000 ms, and no other test ran;
- prints per run its wall time, its setup time (process start to the test's start) and the test's
  duration, then `under-load: <file> "<name>": <passed>/<n> passed, max <ms> ms, median <ms> ms`;
  exit 1 unless every run counted;
- always stops every load process with its whole tree, at the end, on failure, on SIGINT/SIGTERM.

`tools/test/under-load.test.ts` proves the verdict part with small fake reports (test missing,
two matches, another test ran, skipped, failed, 5,000 ms or more each fail; one passed match
below 5,000 ms counts) and the regex escaping; it never starts the real suite.

**2. Find each cause, then repair it.** Measure first and write the findings in the report
(`Cause custom-domains:`, `Cause permissions:`, seconds before and after, alone and under load).
Leads to confirm, not to assume:

- custom-domains: `readFakeInbox(to)` (`packages/server/src/adapters/email.ts`) lists and opens
  **every** file of the shared inbox (`.tmp/inbox`, kept 5 minutes by `pruneFakeInbox` in
  `tools/db/global-setup.mjs`) to find one address's mail, and the test calls it a dozen times
  while the inbox holds every other test's mail. `readFakeInboxSince(to, since)` exists for this
  (`docs/HOWTO.md`, "Write a test that runs beside the whole suite"). Check also `crmWorkspace`,
  `processOutbox` and `rules()` under load.
- permissions: pure CPU (about 2 s alone at planning; the 300-round sibling 1.3 s). Profile it
  (`performance.now()` around its parts, temporarily, or `node --cpu-prof`) before changing
  anything. Candidates: the failure message `JSON.stringify(roles)…` is built for every checked
  row although only a failure needs it (build it only then; the assertion stays the same); the
  `while (!accepted(root))` loop parses and throws; `buildAccessPolicy` per user.

Rules: the tests assert everything they asserted, about the same data (rounds, users, rows,
thresholds `allowedByService > 500` and `refusedUnions < 100`, failure messages, the addresses of
"nobody else"); no timeout argument, `vi.setConfig`, retry, skip or `*.slow.test.ts` (the gate's
`autobuild/checks/loosening.mjs` and the count compare check this). Repair in the tests or their
helpers. `packages/permissions/src` is protected in this step: if the cost is there, show it in
the report and repair what the test itself spends. The report has `Changed sensitive files:`
naming any product file you changed that touches tenant data or permissions, else `none`.

## Read

- `autobuild/reports/TVSPS01.md` (`Named tests:`, `Causes:`)
- `packages/server/test/custom-domains-safety.test.ts` (the test and the helpers at the top),
  `packages/server/src/adapters/email.ts` (`readFakeInbox`, `readFakeInboxSince`),
  `packages/server/test/procedures/support.ts` (`crmWorkspace`)
- `packages/permissions/test/service.test.ts` (the `describe` "rewrites a role variable like
  user.id", from its generators to "the guarantee ends where…")
- `docs/HOWTO.md`, section "Write a test that runs beside the whole suite"

## Owns

- `tools/test/under-load.mjs`, `tools/test/under-load.test.ts`
- the two test files and their test helpers; `packages/server/src/adapters/email.ts` (its
  test-only readers)
- `docs/DECISIONS.md`: lines `- TVSPS02: …` at the end (each cause and its repair)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: `packages/permissions/src`,
`tools/checks/`, `tools/db/`, `tools/verify.mjs`, `vitest.*`, `package.json`, `turbo.json`,
`.env.test*`, the count tool and its baseline, `tools/accept/suites.json`, frozen contract files,
`.github/`, `autobuild/checks/`.

## Interfaces

- Consumes: `tools/test/count.mjs` and its baseline (TVSPS01).
- Provides: `tools/test/under-load.mjs` with the arguments above; TVSPS03, TVSPS04 and TVSPS06
  run it as their last checks.

## Done when

- Verify is not this step's gate (the whole command still exceeds 1,000 s): the gate runs the
  planner's guard and loosening checks, typecheck, lint, check, the two files, the three vitest
  shards and the count compare, then the two harness runs.
- `pnpm exec vitest run packages/permissions/test/service.test.ts packages/server/test/custom-domains-safety.test.ts tools/test/under-load.test.ts` passes.
- `node tools/test/under-load.mjs --runs 20 --file packages/permissions/test/service.test.ts --name 'nor through the union of several roles'` and
  `node tools/test/under-load.mjs --runs 20 --file packages/server/test/custom-domains-safety.test.ts --name 'email the admins of the tenant, and nobody else, once per event'`
  each exit 0 (20/20). Run them in the background (`> .tmp/tvsp/s02-load-<n>.log 2>&1`) with
  blocking waits of at most 4.5 minutes, or read the log once at the end.
- `packages/permissions/test/service.test.ts` still has `round < 150;` and `round < 300;`.
- The report has `Cause custom-domains:`, `Cause permissions:`, `Changed sensitive files:` and the
  two `under-load:` summaries; `docs/DECISIONS.md` ends with your `- TVSPS02:` lines.

Review focus (for the reviewer): compare both test files with their version at the plan commit
(`node autobuild/checks/base.mjs`): every assertion, round, user, row set, threshold and message
is still there; the harness never passes a timeout and fails a run of 5,000 ms or more. Rerun the
harness only if you changed it or one of the two test files.

## Out of scope

- Any other slow test (TVSPS05); verify's phases (TVSPS03); the vitest configuration and the
  global setup (TVSPS04); documents (TVSPS06).
