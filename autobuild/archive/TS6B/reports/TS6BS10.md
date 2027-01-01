STATUS: DONE

# TS6BS10: `createDatabase`

Built: `packages/db/src/create.ts` (the seven stages), `packages/db/test/hosts/create.slow.test.ts` (40 cases),
`packages/db/test/hosts/support.ts` (helpers for TS6BS10a, TS6BS11 and TS6BS12), the line in `exports.test.ts`, seven lines in
`docs/DECISIONS.md`, and one hook in the Neon host (see "Deviations").

## Done when

- `pnpm verify`, full, in the background, `NEON_API_KEY` unset. It took two runs:
  - Run 1 (`.tmp/ts6bs10-verify.log`) exited 1 after 200 s at `pnpm check`: `egress-only` refused a call of the global `fetch` in
    `create.ts`. That was a defect of this step. I took the call out; the check and its allow list are unchanged.
  - Run 2, on the final code (`.tmp/ts6bs10-verify-2.log`): `Test Files 1811 passed | 28 skipped (1839)`,
    `Tests 72624 passed | 51 skipped (72675)`, `verify: ok in 1885.1 s`. Slow test files are not part of it.

Verify: exit 0 in 1885 s

- `node autobuild/steps/ts6b-checks.mjs tests …` (the command of the brief, after run 2):
  `ts6b tests: ok, 82 test(s) of 4 file(s) passed, none skipped`. Afterwards no database with `ts6b`, `erp_neon` or `ts6a_create` in
  its name and no role `ts6b_…` was on the server.
- `docs/DECISIONS.md` has seven `- TS6BS10:` lines: the loopback rule, one server per database, a configured standby, `accepts_new`
  false for both kinds; and three more: which stages a later run repeats, the look at the lock, `already` with other values.

## For the later steps and the reviewer

- Errors: `createDatabase` throws `CreateDatabaseError`, `HostError`, `DatabaseRolesError` or `DatabasesError`, each a fixed sentence.
  What `onStage` throws passes unchanged. `onStage` is called for every stage, also one an earlier run had done.
- `deps.log` gets warnings only: the standby line, "another run for database … is under way", and an `active` id asked for with
  another kind, region or host. The lines of `migrate` are not passed on.
- `exclusively(id, env, onWait, work)` in `create.ts` holds the lock `erp:db-create:<id>` and turns errors into sentences;
  `removeDatabase` can use it. It is not exported.
- The lock is a session lock, and the driver opens a new connection without an error. So the run compares its session before each
  stage that changes something (`host`, `roles`, `credentials`, `migrated`, `active`), directly before the roles are changed, before
  a reference is stored, and before each call to Neon. A test ends the session after Neon's list: no `POST` follows.
  What remains: a session lost while a `POST` or the roles' transaction is already under way.
- A stored credential that opens is trusted: its password is kept even if the server no longer accepts it. The run then fails at a
  later stage each time, until the credential is replaced (`pnpm db:databases set-credential`) or its row deleted. Not tested.
- The host `local` refuses production, or a server that is not localhost, only at stage 2, so that refusal leaves a `preparing` row.
- `docs/RUNBOOK.md` has no section "Create a dedicated database" yet, though the standby sentences name it (documents: TS6BS16).

Deviations:
- `packages/db/src/hosts/index.ts` and `neon.ts` are outside "Owns": `HostOptions.beforeCall`, awaited before each call to Neon, is new
  (three lines). It carries the look at the lock described above. No call to Neon was added.
- Stages 2 to 4 run again also when every credential is stored; stored passwords are kept. Only the host `postgres` without an owner
  URL skips them. So a role that is gone is made again, but a run at Neon needs Neon's API also for stages 5 to 7.
- Stage 6 calls `requireMigrated` and `requireSafeRoles` of `registry-write.ts`, which contain the checks the brief names, instead of
  a second copy. Stage 7 also refuses when the row is no longer `preparing`.
- With scratch roles a run already ends at stage 5 (the first migration, 42501), before the gate of stage 7.

Rule 14: no search, as the brief says. Rule 16: no screen left out.

Skipped: none. No live check belongs to this step; nothing was created at a real host.
