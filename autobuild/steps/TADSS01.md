# TADSS01 · The merged tree is what the plan says

- Mark: `main` with TADK and TADH is merged into this branch. The comparison this step used to make was made on paper on 25 December 2026
  (autobuild/PLAN_REVIEW.md, "Replan of 25 December 2026"): do not make it again. Confirm it on the merged tree and look at what only
  running code shows.
- Requirements: Q41.1101, Q41.1197. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1101 Q41.1197`

## Outcome

It is known that the merged tree has the names the briefs use, that our lines in the shared lists survived the merge, and that the free half
is still green in it.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/PLAN_REVIEW.md, only "Replan of 25 December 2026", its tables "Names" and "Left for TADSS01"

## Owns

- docs/DECISIONS.md: "TADS: names that differ from the specs" (one line per row of "Names" marked "differs", and per new difference)
- packages/server/src/connectors/uses.ts: the line of `ads_accounts`, if the merge did not write it
- a shared list the merge broke (contract section 5), only to join both sides; no migration, no other code

## Do not change

- Any brief or the plan: a needed change goes under `Plan changes needed:`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- A script in `.tmp/` (deleted after use) imports each module of the table "Names" and prints what is missing. Nothing missing: one line.
- The conflicts of the merge were in: `.env.example`, `packages/api-contract/src/schemas/index.ts`, `packages/db/src/{contract,platform-api}.ts`,
  `packages/db/src/schema/{platform,tenant}.ts`, `packages/db/test/{client-role.extras.json,tenant-rows.ts,tenant-tables.test.ts}`,
  `packages/db/test/tenant/base-tables.test.ts`, `packages/server-admin/src/{lifecycle/delete.ts,restore/outside.ts}` (`deleteTenant` moved there with `main`),
  `packages/server-admin/test/export-delete/export-delete.test.ts`, `packages/server/test/isolation-inputs/platform-api.ts`,
  `packages/server/test/isolation/{client-functions,definer-temp-types}.test.ts`, `packages/server/test/isolation/world.ts`,
  `vitest.config.ts`, `docs/*`. In each: every line of `main` and every line of ours stands once (`git diff origin/main -- <file>` shows
  only added lines).
- **One `AdsPlatformKey`**: `packages/db/src/contract.ts` (TADH) and `ads-lists.ts` (ours) both had it; ours stays and is exported where TADH's was.
- `packages/server/src/connectors/uses.ts` (new in `main`) names every table with a `connection_id`:
  `ads_accounts` is registered there with `tableUse`, else its test is red (an added line).
- The kernel answers the two states of A7-4 and A7-5 as the cases want (tried on `main`'s kernel on 25 December, see "Names"): no step waits for it.
- What moved in `main` after `fccd63fb6` below `packages/ads*`, `advertising/`, `packages/db/src`, `packages/jobs/src`,
  `packages/api-contract*/src`: `git diff --stat fccd63fb6 origin/main -- <paths>`; a changed name goes under `Plan changes needed:`.
- **From the review of the merge** (25 December 2026): docs/ARCHITECTURE.md (about line 11586) still describes the purge of a tenant in one call; `main` purges in batches first: correct our section. `wire.ts` lines 1 to 86 double `transport/wire-types.ts`: TADSS07b ends that (one `AdsPlatform`); only name it here. Run the tests of ads-platform-state and ads-routes, which the reviewer left out, with nothing beside them.

## Done when

- `node autobuild/steps/phases.mjs pnpm test packages/db packages/api-contract packages/api-contract-admin packages/server-admin`; `pnpm test
  packages/server/test/advertising packages/server/test/connectors packages/server/test/isolation`
- both `db:migrate` commands run on databases made anew; `pnpm kpi:k1 --gate` once
- docs/DECISIONS.md has its lines; the report has `Names:`, `Differs:`, `Plan changes needed:`, `In main:` (each may be "none")
- `node autobuild/steps/tads-checks.mjs needs tadk tadh` passes
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope` exit 0; last, **builder only**,
  `node autobuild/steps/tads-checks.mjs save TADSS01` (contract section 1); the report has `Verify: exit 0 in <s> s` and the lines `Names:`, `Differs:`, `Plan changes needed:`, `In main:`

## Out of scope

- Code; the comparison of the specs of the bindings (each binding does it for itself).

## Review

By an agent that did not see the work, on Opus at high effort. Take five shared lists and look for a line of either side that is gone; the
lists of permissions and of isolation inputs are two of them. A reviewer does not run the full `pnpm verify` (contract section 1).
