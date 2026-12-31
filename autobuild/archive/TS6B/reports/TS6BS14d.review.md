No changes needed.

Review of step TS6BS14d and of the early review's own repairs (`80b4efde5`). No fault that justifies a code change. Four minor points are below.

## The early review's repairs (`80b4efde5`), read line by line

- **`answerOf` and `NoAnswer` in packages/server-admin/src/fleet/budget.ts:** the code is the same as it was in `experiments/walk.ts`. The timer is cleared on every way out, and a rejection that comes after the 5 s is handled by the race, so it cannot end the process. `walk.ts` still exports `answerOf`, so its other users (`close.ts`, `steps/mend-index.ts`) are unchanged, and `budget.ts` still imports nothing.
- **The limit in `queue-results.ts`:** it covers the read and the write of `queueJob`. `no_answer` does not begin with `TENANT_`, so the database is passed over for the rest of that call. A write that lands late stands, and the next pass finds its waiting event, so no second one is written. The part ends about 5 s after its own 2 s at the latest, because `left` stops the loop after the first hang.
- **The sentence in `hosts/roles.ts`:** the command it gives fits what `lookAgain` reads (the comment on the owning role, `erp_migrator` in `DATABASE_ROLES`). It holds no secret and not the foreign mark. The new case proves the refusal, that no password changed, and the way out. It takes the mark away as superuser, not as the host's owner.

## The step against its brief

- **Which ring opens `dispatch`:** reader, cache key, gate, `set-credential`, `db:create` and `reseal` all take the ring by role. The one place where an old row opens with `DATABASE_SECRET_KEYS` is `reseal`. I found no other way: no fallback, no cache entry of another ring, and `migrate-targets.ts` does not carry the variable.
- **Who calls the queue:** outside packages/db and packages/jobs, only the two cron routes (`drainOnce`) in product code.
- **A missing or malformed ring:** stops no process and does not block the other ring. The line names the variable and ids only.
- **`reseal`:** a malformed queue ring lets the other ring finish first and ends with exit code 1.
- **Searches of "Done when":** repeated for `loadSecretKeys(`, `openCredential(` and `openSecret(`, not for `sealSecret(`. No hit handles a `dispatch` credential outside the one place.
- **Tests:** the two red tests and the cases beside them assert the behaviour itself (a trap server that counts connections, equal key names in both rings).
- **Documents:** `.env.example` and the added lines of RUNBOOK, HOWTO and THREAT_MODEL agree with the code.

## Minor, not changed

1. **A hung database with many due tenants slows the hourly pass.** In the real tick the part has 2 s, so after a 5 s wait the page ends with one tenant done. The set of unreachable databases lives for one call only, so the next minute asks the same database again: one tenant a minute until the walk is past them, and tenants of healthy databases behind them wait. The new case has a budget of its own that hides this ("once for all its tenants"). The daily schedule still runs for all, and before the repair each such wait could last 30 s.
2. **5 s without an answer is taken as the database's fault**, also when only one tenant's row was locked. The others of that database then wait for the next pass or the daily run.
3. The title of that case says "not longer", but only its 20 s time limit checks an upper bound.
4. The builder says that the further tests were written after the code, so nobody saw them fail first. I did not repeat that.

## Run

- `ts6b-checks.mjs frozen`, `ci`, `hourly`: ok.
- `ts6b-checks.mjs tests` with queue-results, registry/dispatch, registry/seal, isolation/dispatch-role, tools/db/databases and hosts/create.slow: 143 tests of 6 files passed, none skipped.
- Not run: the rest of the gate's files, typecheck, lint and the full `pnpm verify` (as told; GitHub's run 52706154893 was green for this code).
- Neither the step's commit nor the repairs changed a frozen contract file.
