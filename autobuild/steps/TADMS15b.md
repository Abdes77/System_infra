# TADMS15b · Doubt, and from made to open

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1224, Q41.1225. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1224 Q41.1225`.
- Beside: one at a time of TADMS07, TADMS09b, TADMS18c.

## Outcome

An account whose creation was not answered is found or safely asked for again, and an account opens for spending only when it can be
used, paid and shown under a name.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1224, Q41.1225
- `packages/server/src/advertising/managed/{account-doubt,look-times,create,job,tasks}.ts`
- `packages/server/src/advertising/sync/pages.ts` (`readPages`), `packages/server/src/advertising/core/send.ts` (`readWire`),
  `packages/server/src/advertising/accounts/life.ts`

## Owns

- `packages/server/src/advertising/managed/{find,open}.ts`, `packages/server/src/advertising/managed/job.ts`
- `packages/server/test/advertising/managed/{find,open}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `find.ts` reads all pages with `readPages`, counts complete reads only, adds the time in which reading was not allowed to
  `paused_seconds`, and lets `judgeSearch` decide. A second account: `ads_slot_extra`, the alarm, the task with its id.
- `open.ts`: the times of Q41.1225; all conditions at once; the identity condition asks one function that TADMS16a fills (until then
  platforms that need one stay in `made`).
- Then `setAccountStatus(active)`, `open`, the event, the tasks end.

## Done when

- `find.test.ts`: every bullet of Q41.1224 on the simulator, a list that shows the account after 20 hours, one that never completes,
  a seal of 48 hours
- `open.test.ts`: each condition missing alone; `payable` null with and without the task; not usable after 5 days, `again` and
  `give_up`
- `attacks --step TADMS15b` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/find.test.ts packages/server/test/advertising/managed/open.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS15b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS15b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS15b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Accounts made by hand (TADMS15c), the Page (TADMS16a).

## Review

By an agent that did not see the work, on Opus at high effort. Make a list lie in five ways and see what is concluded. A reviewer
does not run the full `pnpm verify` (contract section 1).
