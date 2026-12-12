# TPERFS04b · K4 p95 back at main's level: the repair by the cause TPERFS04a found

## Outcome

Requests during an upgrade are as fast as on `main` before track T12C: on this machine
`node tools/kpi/k4-compare.mjs --base 42269c6 --head-harness --gate` answers `at level` for this
working tree (the median p95 of the tree's runs is at most 600 ms, or at most 1.1 times what
`42269c6` reads in the same alternating series when that is above 600 ms), and every run meets
K4's own, unchanged target: 0 failed of at least 5,000 requests, no job lost or run twice, the
old session working (QPERF.3 of `autobuild/SPEC.md`). The spec's target, a median of at most
600 ms, is never loosened: when the tree is `at level` only by the 1.1 times rule, the result's
`specTargetMet` is false and the report says "0.6 s not met on this machine", never "met".

**Start from TPERFS04a**: `autobuild/reports/TPERFS04a-cause.json` (`cause`, `where`, `repair`),
`autobuild/reports/TPERFS04a.md` and, if it exists, `autobuild/reports/TPERFS04a.review.md`.

**Repair by cause.**

- **`request-cost`** (T12C made an ordinary request dearer). Remove the work the report names
  from the path of a request that does not need it. Design part 12, section 2.8, and Q12.25 say
  what is allowed per request: attributes are loaded through one process-wide cache of 30
  seconds, and only when the published configuration has a role that uses a variable (a flag per
  configuration version); a tenant without such a role sends no extra statement. What is
  computed per request although it depends only on the configuration version, the roles held
  and the attributes hash is computed once per those (and the user) and kept in a bounded cache. Add a test
  that counts the work (the statements or the calls of the function the report names) for a
  request of a tenant without variable rules and for one with them.
- **`stall`** (the window around the migration, the switch or the online steps got longer).
  Repair what the report names in the product code path (for example work a build does on its
  first request for each tenant). Never change what the rehearsal does or measures.
- **`none`** (the two trees read the same within the rule). Change no product code. Write the
  `docs/DECISIONS.md` line with TPERFS04a's medians, then prove that this working tree is at
  level (below). If it is not, although `70afa92` was: measure the working tree against
  `70afa92` (`--base 70afa92 --rounds 5 --head-harness --out autobuild/reports/TPERFS04b-k4-vs-70afa92.json`), find what this track's earlier steps
  made slower (TPERFS01, TPERFS02b, TPERFS03) and repair that.

**Bounds, whatever the cause.**

- Who may see or do what does not change: the same policy, the same rows, the same fields, the
  same refusals for every request. A cache never crosses tenants or users: its key holds the
  tenant, the user and everything the cached value depends on (configuration version, role ids,
  attributes hash); a change of roles, units or groups reaches every answer within 30 seconds,
  as before (permissions.md §7.5); the cache is bounded.
- A change under `packages/permissions/src`, `packages/server/src/context.ts`,
  `packages/server/src/middleware`, `packages/server/src/auth`, `packages/config/src/server` or
  `packages/records/src/store` is a change to permissions, sign-in or tenant isolation: name the
  files in the report line `Changed sensitive files:`. The review of this step, by an agent that
  did not see your work, is then the independent review of `docs/REQUIREMENTS.md` section 12,
  and the gate runs K1 and K2.
- K4's target, `tools/kpi/k4.mjs`, `tools/kpi/k4-compare.mjs` and `tools/rehearse` are not
  changed. No test or check is weakened.
- A migration or online step is not expected. If the cause proves one is needed: additive; this
  track is part 0 (numbers `0008` to `0089` are free in both folders), and a file that needs a
  table of a later part takes the next free number from `0261` to `0299` (`0260` is kept for
  TPERFS02b): that lies in part 2's block, against rule 1 of `autobuild/CHAIN.md`, so check first
  that neither `main` nor a running track's branch holds it, with the command of rule 8 of
  `autobuild/steps/TPERFS02b.md`, and name rule 1, the number and why in a `- TPERFS04b:` line
  of `docs/DECISIONS.md`; `pnpm db:migrate` and `pnpm check:migrations` pass; work on
  existing rows is an online step that can be stopped and resumed (`docs/HOWTO.md`, "Add a
  migration", "Add an online step"); no new table (one would also have to be classified in the
  `TENANT_TABLES` manifest of `docs/design/part-38.md`). The reason goes into `docs/DECISIONS.md`.

**Measure once, after your last change** (`pg_ctlcluster 16 main start` first; nothing else
running; in the background, waited for with a few blocking waits of up to 9 minutes; about 50
minutes):
`K4_STEP=TPERFS04b node tools/kpi/k4-compare.mjs --base 42269c6 --rounds 5 --head-harness --gate --out autobuild/reports/TPERFS04b-k4.json`.
The gate does not take a series of its own: it checks that this file is newer than every file
under `packages` and `apps`, and runs the same command into it only when one is newer (so a
change after the series costs a new one). One series is noisy (`main`'s own S083 runs read 391,
376, 620, 347, 325 and 1,402 ms): when a series flips on noise (`above level` with no change
that explains it), copy the file to `autobuild/reports/TPERFS04b-k4-first.json`, run one more
series and report both, never "repair" noise. When a sensitive
change touches `packages/records/src`, the gate also runs `pnpm test:legacy`,
`pnpm kpi:k3 --scoped --gate` and `pnpm kpi:k3 --gate`; run them yourself first.

Builder rule 14 of `autobuild/RULES.md`: the request path and the permission service are this
platform's own code; no search. A cache follows `createRoleCache`
(`packages/permissions/src/server/index.ts`) and `createAttributeCache`
(`packages/permissions/src/server/org.ts`; `packages/config/src/server/loader.ts` only makes one).

## Read

- `autobuild/SPEC.md` (QPERF.3, QPERF.5); the TPERFS04a files above
- `docs/design/part-12.md` section 2.8; `docs/contracts/permissions.md` §7.5 (read only)
- Only the files `where` names, and around them: `packages/server/src/context.ts`,
  `packages/config/src/server/loader.ts` (the shared attribute cache, the flag per version),
  `packages/permissions/src/server/org.ts` (`createAttributeCache`),
  `packages/permissions/src/server/index.ts` (`createRoleCache`),
  `packages/permissions/src/service.ts`, `policy.ts`, `vars.ts`
- `packages/server/test/request-path/access-attributes.test.ts` (how statements per request are counted)

## Owns

- The source files `where` names and their tests (new test files beside the existing ones);
  for the cause `none`, nothing under `packages/` unless the working tree is above level
- `autobuild/reports/TPERFS04b.md`, `TPERFS04b-k4.json`, `TPERFS04b-k4-first.json`,
  `TPERFS04b-k4-vs-70afa92.json`; `docs/KPI_LOG.md`,
  `docs/acceptance/k3-scoped.json` and `autobuild/kpi.json` (written by the commands)
- `docs/DECISIONS.md`: lines `- TPERFS04b: …` at the end (the cause, what changed and why it
  removes the cause, the medians before and after)

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: `tools/kpi`, `tools/rehearse`,
  the TPERFS04a report files, frozen contract files, the tests that say what a scope means
  (`packages/permissions/test/matrix`, `packages/permissions/test/vars.test.ts`,
  `packages/permissions/test/harden-scopes.test.ts`, `packages/records/test/org-unit-field`,
  `via`, the three `index-plan*.test.ts`), `e2e/`, `templates/`, the visual packages; and the
  tests of earlier steps (`packages/records/test/scope-index`, `scope-index-review`, the four
  round-trip tests of TPERFS01), which the gate checks with git. If a protected file stands in
  the way, report `STATUS: BLOCKED` and say exactly where.

## Done when

- `pnpm verify` exits 0.
- `autobuild/reports/TPERFS04b-k4.json`, newer than every file under `packages` and `apps`: at
  least 5 runs of each tree, every head run with `targetMet: true`, verdict `at level`,
  `specTargetMet` as the head median gives it.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0; `pnpm test packages/records/test/scope-index`
  passes where it exists (at least 16, none skipped); with a change under `packages/records/src`, also
  `pnpm test:legacy`, `pnpm kpi:k3 --scoped --gate` and `pnpm kpi:k3 --gate`.
- For a cause other than `none`: the new test fails on the code as it was and passes now, and
  `pnpm test packages/server/test/request-path packages/permissions/test/matrix/scopes.test.ts`
  passes.
- The report has the lines `Cause:` (from TPERFS04a), `Repair:` (files and functions, or `none`),
  `Before and after:` (the medians of steady p50, steady p95 and total p95 of `42269c6`,
  `70afa92` and this tree; every series you took; "0.6 s met" or "0.6 s not met on this
  machine") and `Changed sensitive files:` (the files, or `none`).
- `git worktree list` shows this repository only, and no server or worker of a rehearsal is
  left running.

## For the reviewer

When `Changed sensitive files:` is not `none`, this review is the independent review of
`docs/REQUIREMENTS.md` section 12. Answer each item in `autobuild/reports/TPERFS04b.review.md` as
a line `Item <n>: tried how, result, the test that holds it`, and add a line `Findings:` tagged as
in `autobuild/steps/TPERFS03.md` (`[high open]` and so on, or `Findings: none`):

1. Every cache key holds the tenant, the user, the configuration version, the role ids and the
   attributes hash (whatever the cached value depends on).
2. Every cache is bounded.
3. A change of roles, units or groups reaches every answer within 30 seconds.
4. No entry is shared across tenants or users.
5. The test that counts statements or calls per request holds, and fails on the old code.
6. The K1 and K2 case counts in `autobuild/kpi.json` are not lower than at the plan commit.

If you change product code, the gate takes a new K4 series (about 50 minutes); otherwise it
reads the builder's.

## Out of scope

- The comparison tool and the rehearsal (TPERFS04a); the acceptance readings (TPERFS06);
  documents (TPERFS07); any screen (builder rule 16).
