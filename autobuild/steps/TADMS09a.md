# TADMS09a · The door to our manager

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1210, Q41.1211. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1210 Q41.1211`.
- Beside: one at a time of TADMS07, TADMS11b, TADMS12b, TADMS18c.

## Outcome

Nothing reaches a platform under our manager but through one file, which builds its own context, proves whose account a request
names before it leaves, and says for every answer whether something may have happened.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1210, Q41.1211
- `packages/server/src/advertising/transport/{index,accounts,fake}.ts`; `packages/server/src/advertising/core/{send,outcome}.ts`;
  `packages/server/src/advertising/accounts/rows.ts`
- `packages/server/test/advertising/managed/attacks/swapped-ids.json`
- TADS's `packages/server/test/advertising/door-imports.test.ts`

## Owns

- `packages/server/src/advertising/managed/{door,target}.ts`
- `packages/server/test/advertising/managed/{door,target,manager-imports}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `askManager(env, name, input)` with the closed list of eleven names. It builds `ctx` itself (Q41.1210). Its answers: `{ kind:
  'ok', value }`, `{ kind: 'error', error }`, `{ kind: 'not_sent', reason, retryAfterMs }`, `{ kind: 'lost', code }` and `{ kind:
  'refused', why }` when building threw: with TADS's table in `core/outcome.ts`, not one of its own.
- `noteRate` with the **manager's id**, never null.
- `target.ts`: `ownAccount(db, accountId, name)` by Q41.1211: our id, this tenant, managed, the platform, a slot with the same
  external id; what a closed account still allows. It is asked before the build; `targetOf(request)` after it; the answer's account
  last.
- A refusal sends nothing and raises `wrong_account` once (the door of TADH counts its own: not twice).
- `manager-imports.test.ts` reads every source file: only `door.ts` imports `sendManager`; `askManager` is imported below `managed/`
  only.

## Done when

- `door.test.ts`: every name, every outcome, a `TypeError` with and without cause, a rate answer
- `target.test.ts`: for each of the five operations the id swapped in the input, in the built request and in the answer; a closed
  account; a slot without a tenant after `force`
- `attacks --step TADMS09a` passes; the simulator's count of requests is 0 in every refusal
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/door.test.ts packages/server/test/advertising/managed/target.test.ts
  packages/server/test/advertising/managed/manager-imports.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS09a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS09a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS09a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The three rows in TADH's table (TADMS09b).

## Review

By an agent that did not see the work, on Opus at high effort. Reach another tenant's account by any input, any answer, any order of
a closing and a call. A reviewer does not run the full `pnpm verify` (contract section 1).
