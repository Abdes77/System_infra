# TS7C merge 2: the repairs of the findings M1 to M6

Review: `autobuild/reports/TS7C-merge-2.md` (head 886bdce9ca). Nothing was pushed, no live service or hosted database was used, no `ab.mjs` command was run. These repairs touch the gate of stored credentials, so an independent review that did not see this work is still due.

Commits: `818a644c29` (M1, M4), `08f4d7ba33` (M5, M2 in `packages/db`), `cdf4e7a9f0` (M2, M3, M6 in `tools/standby`). M2 to M6 share functions and files, so they are not one commit each.

"Red before": M1 and M4 were seen red before their code was written. For M2, M3, M5 and M6 the code came first; the tests were then run against the old sources (put back to `818a644c29`) and were red there: 39 of 174 tests in 8 files, among them every test named below.

## M1: closed
- `packages/db/src/queue.ts` exports nothing new. The lane tells a refused login by `isDbUnavailable`, which `@erp/db` exported already, and the code 42501 (`packages/jobs/src/lane.ts:536-538`). The contract text and its test are unchanged.
- Test: `packages/db/test/queue-contract.test.ts` (1 of 5 red before, green now).

## M2: closed
- One implementation in `packages/db/src/registry-write.ts`: `requireStandbyUrls` (274), `requireStandbyLogins` (577) and `standbyRoleProblems` (604) stand on `credentialUrlProblem`, `checkLogin` and `assertSafeDbRoleAt`. `requireSafeRoles` and `replaceCredential` share `requireOwnLogin` (502) and `requireLoginsBeside` (514) with them. `readLogin` (`hosts/roles.ts:180`) can also read a named role.
- Door 1, sealing: `setStandbyCredential` (`standby-registry.ts:200`) refuses a URL the registry would refuse. No login is tried there: a closed standby refuses the application roles.
- Door 2, the swap: `tools/standby/swap.mjs:183` and `208`, for every credential that moves, `dispatch` and `backup` among them.
- Before any change: `registry.mjs:226`, `roles.mjs:191` and `240`, and the preflight. The check names it, a planned switch is refused, a disaster leaves the database out with id, role and rule. The attributes of the roles are read from the standby's catalog.
- Tests: `standby-seal.test.ts` (URL rule, loopback), `registry.test.ts` (four cases), `registry-commands.test.ts` (no connection is opened), `switch-registry.slow.test.ts` (preflight, check and disaster plan; at the swap eight cases with the registry unchanged).
- Limit: whom a login really is (`alter role ... set role`) shows only at the swap, after the standby was opened. The swap is refused then and the registry stays as it was.

## M3: closed
- `queueOf` (`tools/standby/registry.mjs:275`): a `dispatch` credential the registry has and the standby lacks is an item of the check and refuses a planned switch; a disaster goes on and says it in the plan and the report.
- Tests: `registry.test.ts`, `switch-registry.test.ts`, `switch-registry.slow.test.ts` (no state file, old side open, rows unchanged).

## M4: closed
- `lost()` (`packages/jobs/src/lane.ts:765`, read at `worker.ts:397`): refused, or no heartbeat answered for 30 s. An error of the server counts as an answer; a database of the environment keeps its lane. The new lane opens after the old one has closed.
- Test: `registry-databases.test.ts`, three cases (2 red before; the third, an error that must not reopen, was green).
- Limit, read in the code and not tried: where a server drops packets, `pg` gives its connect timeout no code, so `openQueue` does not read the credential again at once; the new address comes when the remembered one expires (5 minutes). Closing a lane with hanging sockets may take long too.

## M5: closed, with one difference from the review
- `hasStandby` (`registry-write.ts:398`) and `lineProblem` (421): the replicator and `pg_signal_backend` pass only with a row in `platform.database_standbys`, read on the gate's connection.
- A `retired` row counts, where the review asked for one that is not: giving a standby up removes neither the credential nor the membership, so the database could never pass the gate again.
- Test: `registry-commands.slow.test.ts`, on a private cluster.

## M6: closed
- The plan names each sealed `dispatch` credential that is deleted, its database, and the gate with its command (`switch.mjs:1143`, `1175`, `1716`); the report repeats the gate. The lines are in the state file (`notes`), so a resume before the swap says them again.
- Tests: `switch-registry.test.ts`, `switch-region-lost.slow.test.ts`.

## Existing tests changed
- `registry.test.ts`: "that opens is no login to prove" expected no item when the standby lacks `dispatch`, the faulty behaviour of M3; it expects the item now. "that does not open ..." expects the missing one beside it. Its URLs got `sslmode=verify-full`; its opener gives no `backup`.
- `standby-seal.test.ts`: the URL of another host got `sslmode=verify-full`; assertions unchanged.
- `registry-commands.test.ts`: the opener gives the four roles that are stored, not any role asked for; assertions unchanged.
- `switch-many.test.ts`: `requireStandbyLogins` is replaced by a note of whom it was asked for, because it opens real connections and this file has no servers; each finished switch now also asserts that note. The fake answers the facts of a role.
- `switch-registry.test.ts`: rows can have a `dispatch` credential; the report test gained the gate line.
- `switch-registry.slow.test.ts`: `b` has `dispatch` on both sides, because without it the planned switch is refused now. So the places expect `dispatch`, `missing` is `backup` alone, and "no jobs run for b" became its opposite.
- `switch-region-lost.slow.test.ts`: `b` has a queue whose ring is not in the shell; "no jobs run for b" is asserted here.

## Runs, all with the committed code
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. `pnpm check` ran again with the decisions and this report: exit 0.
- With `ERP_SLOW_TESTS=1`, one group at a time:
  - `tools/standby/test`, `tools/rehearse/test/standby.test.ts`: 37 files, 641 passed.
  - `packages/db/test/{registry,hosting,hosts,platform}` and `queue*`: 77 files, 1,169 passed.
  - `packages/jobs/test`, `tools/db`: 44 files and 568 tests passed, 1 file and 3 tests skipped by conditions of their own, not looked into.
  - `tools/backup`, `tools/kpi/test/kpi.test.ts`, `dispatch-role.test.ts`, `packages/server-admin/test/databases`, `packages/db/test/{role-safety,regions,migrate,write-path,connection}`: 50 files, 637 passed.
- No test failed in these runs.

## Not run
- The full `pnpm verify` (the order excluded it; the review asked for one), the rest of `packages/db/test`, `packages/server` and `packages/server-admin`, the contract suites, `test:split`, `test:replica`, `accept:run`, browser suites, anything live.
- By mistake `pnpm accept:run --help` was called; it ignores `--help` and began a full acceptance run with `pnpm verify`. It ran from 02:30 to 02:38 UTC and was stopped in its test stage, without a result: it proves nothing either way. Its processes are gone and no file of the repository changed; rows or scratch databases of the tests it cut off may still stand on the local test cluster. The second `pnpm check` ran beside it.
- M4 against a server that is really gone: the test makes the heartbeat fail.
