# TADMS28 · Look for what breaks it

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1284, Q41.1272. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1284 Q41.1272`.

## Outcome

Every procedure, job and function of the track was tried with another tenant's ids, every attack case that needs no invoice is run,
and nothing of a customer leaks.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 8`
- with `req`: Q41.1284, Q41.1272
- `packages/server/test/advertising/managed/attacks/*.json`: `node autobuild/steps/tadm-checks.mjs attacks --all` lists what is not
  run yet
- `packages/server/test/isolation-inputs/advertising-tadm.ts`, `packages/server/test/isolation-jobs/{README.md,advertising-tadm.ts}`
- the lines `Provides:` of the reports (one `grep`)

## Owns

- `packages/server/test/{isolation-inputs,isolation-jobs}/advertising-tadm.ts`,
  `packages/server/test/isolation/part-41-managed.test.ts`
- `packages/server/test/advertising/managed/attacks.test.ts`
- to mend a defect with its test: `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`,
  `packages/server-admin/src/procedures/advertising/`, `packages/server/src/procedures/advertising/managed.ts`
- `docs/THREAT_MODEL.md` (rows of this track)

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `packages/server/test/advertising/managed/review-1.test.ts`: protected in this step. When it is wrong, report `STATUS: BLOCKED`
  with what is wrong.
- `packages/server/test/advertising/managed/review-2.test.ts`: protected in this step. When it is wrong, report `STATUS: BLOCKED`
  with what is wrong.
- `packages/server/test/advertising/managed/review-3.test.ts`: protected in this step. When it is wrong, report `STATUS: BLOCKED`
  with what is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- By an agent that did not build a step. Fingerprints of tenant B's rows and of the simulator's truth before and after; every job of
  A with an id of B does nothing and **sends nothing**.
- Leaks: marked values (name, address, amount, note, platform message, token) are searched in tasks, events, audit, logs, job
  payloads, answers and the browser bundle.
- `ads_watch_next` and `sendForSlot` with every state of a slot: never an account that is open (no `closed_at`, and its tenant not
  closed), never a tenant id; the closed account of an open tenant is handed out.
- No normal page asks this track anything: count the queries of the home page and `records.list` (Q41.1272).
- Every procedure of the track has its feature key, its rows in the matrix, its exported schema, and a test named `… needs no
  second call`: list them in the report under `Procedures:` for TADU1 and TADU2.
- The gate (contract section 6, point 37): try to give a managed account money or a raise without a comparison, through every
  procedure, job and registration; nothing in production code registers one.
- A defect is mended at its cause. A finding left open: docs/HOWTO.md, "Close a security finding"; an open high one is `STATUS:
  BLOCKED`.

## Done when

- every attack case but those of later repairs is run
- the three kinds of isolation inputs name every procedure, job and function of the track
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `T` pass
- the report has `Found:` with what was mended
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed
  packages/server/test/isolation/part-41-managed.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS28`, `pnpm
  kpi:k1 --gate`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS28`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS28` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Found:`

## Out of scope

- KAD proofs (TADMS29a on).

## Review

By an agent that did not see the work, on Opus at high effort. Pick ten cases: would the test fail if the protection were taken out?
Try it for three. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS20b: in this repository's fast-check (5.0.1) `fc.assert` returns a promise: every property test awaits it.
- TADMS05c (review): a model of "which accounts are open" must take the computed billing state, not the stored one.
