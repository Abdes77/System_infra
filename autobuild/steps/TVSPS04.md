# TVSPS04 · The two tests that time out at 5 s under load, repaired by cause, and the under-load harness

## Outcome

Under the load of a full `pnpm verify`, two of main's tests exceed vitest's default 5 s limit
(T07D, 14 December 2026): `packages/server/test/custom-domains-safety.test.ts` "email the admins
of the tenant, and nobody else, once per event" and `packages/permissions/test/service.test.ts`
"nor through the union of several roles, for a user the union is not refused (property)". After
this step each passes within 5 s in 20 of 20 runs with the whole vitest suite running beside it,
because the cause of its cost is gone (QVSP.3 of `autobuild/SPEC.md`). The timeout stays 5 s,
the property test keeps its 150 rounds, 4 users per round and every row it checks, and every
assertion stays (KPI KVSP3).

**1. The harness `tools/test/under-load.mjs`** (plain Node; builder rule 14 of
`autobuild/RULES.md`: look for an installed package first, none is expected to fit):
`node tools/test/under-load.mjs --runs <n> --file <test file> --name <test name>`

- starts the load: the whole suite, `pnpm exec vitest run --reporter=dot`, in its own process
  group with its output to `.tmp/tvsp/load.log`; waits until the load is past its global setup
  (its first test results appear) and starts it again if it ends before the runs are done;
- runs the target `n` times, one after another, each in a fresh
  `pnpm exec vitest run <file> -t <name, regex-escaped> --reporter=json --outputFile.json=<tmp>`,
  never passing a timeout option; a run counts only when it exits 0 and its report has exactly
  one test whose full name contains `<name>`, `passed`, with `duration` below 5,000 ms, and no
  other test of the file ran (they are filtered out);
- prints one line per run (seconds, load running yes/no) and a summary
  `under-load: <file> "<name>": <passed>/<n> passed, max <ms> ms, median <ms> ms`; exit 1 unless
  every run counted;
- always stops the load with its whole process tree at the end, on failure and on SIGINT/SIGTERM.

`tools/test/under-load.test.ts` proves the verdict part with small fake reports (the test
missing, two matches, skipped, failed, 5,000 ms or more each fail; one passed match below
5,000 ms counts) and the regex escaping; it does not start the real suite.

**2. Find each cause, then repair it.** Measure first and write what you found in the report
(`Cause custom-domains:` and `Cause permissions:` lines, with the seconds before and after,
alone and under load). Known leads, to be confirmed, not assumed:

- custom-domains "email the admins…": `readFakeInbox(to)` (`packages/server/src/adapters/email.ts`)
  lists and opens **every** message file of the shared inbox (`.tmp/inbox`, kept 5 minutes by
  `pruneFakeInbox` in `tools/db/global-setup.mjs`) to find one address's mail, and the test calls
  it a dozen times; during a full run that inbox holds the mail of every other test.
  `readFakeInboxSince(to, since)` exists for this (`docs/HOWTO.md`, "Write a test that runs beside
  the whole suite": "never the whole shared inbox"). Check also the cost of `crmWorkspace`,
  `processOutbox` and `rules()` under load; the `beforeAll` cost does not count against the
  test's 5 s but its slowness under load may.
- permissions "union of several roles": pure CPU (about 2 s alone, measured at planning; the
  300-round sibling about 1.3 s). Profile it (for example time its parts with `performance.now()`
  temporarily, or `node --cpu-prof`) before changing anything. Candidates: the failure message
  `JSON.stringify(roles)…` is built for every checked row although it is only needed on a
  failure (build it only when the check fails, the assertion stays the same); the
  `while (!accepted(root))` loop parses and throws; `buildAccessPolicy` per user.

Rules for the repair:
- The test still asserts everything it asserted, about the same data: the same rounds (150 and
  the sibling's 300), the same users per round, the same rows, the same thresholds
  (`allowedByService > 500`, `refusedUnions < 100`), the same messages on failure; a check that
  "nobody else" got mail still covers the same addresses.
- No timeout argument, no `vi.setConfig`, no retry, no skip, no `*.slow.test.ts` (the gate counts
  such markers and the tests of the baseline).
- Prefer a repair in the test or its helpers. A repair in product code only when the cost is
  there and the behaviour stays identical; in `packages/permissions/src` that is a change to
  permissions (`CLAUDE.md`): it then needs `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` to pass
  and the permission contract tests (`pnpm test:contract packages/permissions`), and the report
  has a line `Changed sensitive files:` naming each file (TVSPS06 records the owed review), else
  `Changed sensitive files: none`.

## Read

- `autobuild/reports/TVSPS01.md` (`Named tests:`, `Causes:`), `autobuild/reports/TVSPS03.md`
  (what changed in the workers and the setup)
- `packages/server/test/custom-domains-safety.test.ts` (the test at "email the admins of the
  tenant" and its helpers at the top), `packages/server/src/adapters/email.ts` (`readFakeInbox`,
  `readFakeInboxSince`), `packages/server/test/procedures/support.ts` (`crmWorkspace`)
- `packages/permissions/test/service.test.ts` (the `describe` "rewrites a role variable like
  user.id", from its generators to "the guarantee ends where…")
- `docs/HOWTO.md`, section "Write a test that runs beside the whole suite"

## Owns

- `tools/test/under-load.mjs`, `tools/test/under-load.test.ts`
- `packages/server/test/custom-domains-safety.test.ts`, `packages/permissions/test/service.test.ts`
  and the test helpers they use
- only as described above: `packages/server/src/adapters/email.ts` (test-only readers),
  `packages/permissions/src/**`
- `docs/DECISIONS.md`: lines `- TVSPS04: …` at the end (each cause and its repair)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: `vitest.config.ts`,
`tools/verify.mjs`, `tools/db/global-setup.mjs` (TVSPS03's), the count tool and its baseline,
`tools/accept/suites.json`, frozen contract files (`packages/*/test/contract/**`,
`docs/contracts/**`), `.github/`.

## Interfaces

- Consumes: `tools/test/count.mjs` and its baseline (TVSPS01); the structure of TVSPS02 and
  TVSPS03.
- Provides: `tools/test/under-load.mjs` with the arguments above; TVSPS06 runs it again for KVSP3
  and documents it.

## Done when

- `pnpm verify` is not the gate of this step (the whole command may still exceed 1,000 s): the
  gate runs typecheck, lint, check, the three vitest shards and the count compare.
- `pnpm exec vitest run packages/permissions/test/service.test.ts packages/server/test/custom-domains-safety.test.ts tools/test/under-load.test.ts` passes.
- `node tools/test/under-load.mjs --runs 20 --file packages/permissions/test/service.test.ts --name 'nor through the union of several roles'` exits 0 (20/20).
- `node tools/test/under-load.mjs --runs 20 --file packages/server/test/custom-domains-safety.test.ts --name 'email the admins of the tenant, and nobody else, once per event'` exits 0 (20/20).
  Each harness run takes many minutes: run it in the background (`> .tmp/tvsp/s04-load-<n>.log
  2>&1`) and wait with blocking waits of up to 9 minutes.
- `packages/permissions/test/service.test.ts` still has `round < 150;` and `round < 300;`.
- The report has the `Cause custom-domains:`, `Cause permissions:` and `Changed sensitive files:`
  lines, and the two harness summaries (`under-load: …`).
- `docs/DECISIONS.md` ends with your `- TVSPS04:` lines.

Review focus (for the reviewer): compare both test files with their version at the plan commit: every assertion, round count, user count, row set, threshold and failure message is still there; the harness never passes a timeout and really fails a run over 5,000 ms; any product file changed is behaviour-identical.

## Out of scope

- Any other slow test (TVSPS05); the vitest configuration and the global setup (TVSPS03); the
  documents (TVSPS06).
