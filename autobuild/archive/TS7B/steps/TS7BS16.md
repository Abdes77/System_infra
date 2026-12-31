# TS7BS16 · The isolation cases of regions

**Needs tracks TS6A and TS7A, both merged into this branch** (97c0c027 and 3e2d258f), and TS7BS13 and TS7BS15 done; nothing of TS6B. First run
`ls packages/db/src/region-scope.ts packages/db/test/regions/two-regions.ts packages/server/test/regions/database-loops.test.ts packages/server/test/regions/provision.test.ts`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were compared with the merged code on 23 December 2026 (autobuild/reports/TS7B-name-check.md); where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

`packages/server/test/isolation/regions.test.ts` holds all attack cases of design 5.4, each through the real path and each proven to fail without its rule, and K1 and K2 are complete with this track's functions and procedure (Q31.49, KPI KRG2). A case that finds a hole is repaired here by its cause.

## Read

- packages/server/test/isolation/hosting.test.ts (its frame and how it names cases); packages/db/test/regions/two-regions.ts
- packages/server/src/regions/guard.ts, packages/db/src/{region-scope,region-sweep,regions}.ts, packages/server/src/provision.ts, packages/server/src/routes/cron.ts; packages/db/migrations/platform/3110_regions.sql, 3111_provision_tenant_region.sql
- autobuild/reports/TS7BS02.review.md, TS7BS03.review.md, TS7BS03b.review.md, TS7BS04.review.md, TS7BS09.review.md, TS7BS12.review.md, TS7BS13.review.md (what they left open). A removed founder who comes back in is track T12D's repair, not this step's

## Owns

- packages/server/test/isolation/regions.test.ts; repairs in files this track made or changed, each with a case; docs/THREAT_MODEL.md (added rows `RG-1` …); docs/DECISIONS.md

## Do not change

- packages/*/test/contract/**, docs/contracts/**, migrations 3110 to 3112 (a SQL repair is a new file 3113 to 3119), any isolation case of another file

## The cases (titles start with `regions: `)

Earlier steps wrote theirs where they built the rule: `signup_set_region` (TS7BS01), open regions at sign-up (TS7BS06), the pools and provisioning (TS7BS12), the loops (TS7BS13). You add the two that need everything, and make sure each of the others attacks through the real path.

1. Every client procedure and every route of stage `host`, taken from the contract and the route list and not from a hand-made list, answers 404 for a `na` tenant's address in an `eu` app, and for an `eu` tenant's address in a `na` app; so do the portal's; with a valid session of that tenant too. No row of the tenant is read or written.
2. A support hand-off, a member's hand-off and an open webhook for a `na` tenant in the `eu` app: no session, no write, 404 or the platform's normal hand-off.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS16: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Every case of the file, the earlier steps' too, must fail when its rule is taken out: check each once by taking the rule out in your working copy, put it back, and write in the report which line you took out for which case.
- THREAT_MODEL rows in the file's table form: a request that reaches the wrong region; client code that opens another region's database; the provisioning exception; one position for two crons; a wrong `APP_REGION`; the residual risk that the EU platform database still names every tenant to both.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/server/test/isolation/regions.test.ts` passes with all six cases of design 5.4 and the two above, at least 12 titles written out as `regions: …` (KRG2: 100 %)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0 (0 leaks, every tenant table and procedure covered; 100 %)
- `node tools/checks/frozen.mjs --reviewed` exits 0 (`git fetch --unshallow origin` first when `git rev-parse --is-shallow-repository` says true)
- the report lists each case with the line it was proven against, and each point the named reviews left open with its answer

## Out of scope

New features; what TS6B brings (TS7BS16b runs these cases, K1 and K2 again on the joined code); the independent security review, which comes after TS7BS11b. Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Which case would still pass with its rule removed? Which way into another region has no case?
