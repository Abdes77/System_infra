# TS7AS06 review (independent review: tenant isolation)

Reviewed the changes from 59fafe69 to 0237844a: `tools/standby/switch.mjs`, the parameterised query in `packages/db/src/role-safety.ts`, the fast, slow and no-leak tests, DECISIONS, `package.json` and `.gitignore`. I read the whole path from start to finish: options, confirmation, state file, then preflight, fence, final beat, detach, sequences, open and report.

## Problems found and fixed

1. **Repeating one name confirmed a switch of other pairs (serious: it bypassed the confirmation).**
   - Cause: `sameSet` compared list lengths and then checked that every confirmed name was in the run. So `--confirm main,main` matched the run `platform,main`, and the switch of `platform` ran without being confirmed.
   - The same function also compares the names on `--resume`.
   - Fix (`tools/standby/switch.mjs`): `sameSet` now compares de-duplicated sets.
   - Test: `switch.test.ts` has a new case, "--confirm of one pair repeated" (`--planned --confirm main,main`). It must print the plan, open no connection and write no state file. It would fail without the fix.
2. **`--resume` accepted a state file that skips a stage (serious for disaster mode).**
   - Cause: `readState` checked only that the recorded stages were known, in order and unique. A file holding `[preflight, detach]` therefore resumed at `sequences`, then went to `open`.
   - Effect: in disaster mode the fence was never attempted. In planned mode the final beat could be skipped. Only planned-mode `open` re-checks the old primary's fence.
   - Fix: the recorded stages must be exactly the first stages of the mode. Otherwise the file is refused with `skips the stage "<id>"`. This still holds once TS7AS07 inserts `hosting`, `after` and `health` before `report`.
   - Tests: two cases added to "readState refuses a damaged file, …" (`[preflight, detach]` gives `skips the stage "fence"`; `[fence]` gives `skips the stage "preflight"`). The existing cases are unchanged and still pass.

## Checked, no change needed

- **Role-safety query.** Parameterising it does not change the check:
  - `coalesce($1::name, current_user)` with `r.rolname` in `pg_has_role`, `has_table_privilege` and `has_any_column_privilege` is the same check as before for `current_user`.
  - `assertSafeDbRole` passes null.
  - `packages/db/test/role-safety/**` is unchanged and passes.
- **Order of the stages.** A planned switch cannot reach `open` without `fence` (it is required) and `final-beat`. `open` also re-reads on the old primary that no application role can connect.
- **Fence.**
  - It revokes CONNECT from `public` and from every other holder, and grants it to the roles the fence allows.
  - It rolls back if an application role (including `erp_ops`) can still connect through a membership or as a superuser.
  - It then ends application backends with a deadline-polled loop.
- **Opening.** It is one transaction: no subscription may remain, the grant, `role = 'primary'`, then `unsafeRoleReason` for `erp_client` and `erp_admin`. A failure rolls the opening back.
- **Sequences.** The maxima are read as `erp_replicator` (BYPASSRLS) with `row_security = off`, so a hidden row raises an error instead of giving a smaller maximum. `pg_read_all_data` and `pg_write_all_data` cover `last_value` and `setval`.
- **No secrets.** The state file holds only names, times, results and cleaned reasons. It is created with `wx` and mode 0600. `no-leak.test.ts` covers the plan, the refusals and the state file.
- **Tests are honest.** In (b), every acknowledged id is checked on the new primary, the old primary must refuse with `42501`, and the final beat must have arrived. (c) must end in exactly (b)'s state.
- **Copied files.** None, so no `THIRD_PARTY.md` row is needed. The frozen contract files are unchanged.

## Findings left as they are (outside what this step may change)

- **MUST, for a later step: the fence statements exist twice.**
  - `fenceDatabase` in `switch.mjs` repeats the fence statements of the private `fenceAndEmpty` in `tools/standby/setup.mjs`.
  - `setup.mjs` is frozen for this step and the duplicate is not a defect, so I could not make `setup.mjs` call `fenceDatabase` here. The builder recorded this in DECISIONS.
  - A later step that may change `setup.mjs` should replace its fence with a call to `fenceDatabase`.
- **Minor: a planned switch can get stuck at `open`.** If the old primary becomes unreachable after `detach`, `open`'s re-check refuses, and a disaster run cannot take over because the subscription is gone. The fence's revoke is a stored catalog change, so a later step could let `open` go ahead in that case when the state file records `fenced` for the pair.
- **Minor: a wrong label in disaster mode.** A fence that reached the primary but failed (for example, an application role that is a superuser) is recorded as `unreachable`. The brief allows only `fenced` or `unreachable`, and the report warns about every pair that was not fenced, so I left it.

## Commands run

- `pnpm test tools/standby/test packages/db/test/role-safety`: 9 files and 169 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch.slow.test.ts`: 3 passed in 12.9 s. Nothing was left under `.tmp/standby`.
- `env -u STANDBY_URLS pnpm -s standby:switch --planned`: printed `standby:switch refused: no standby is configured (STANDBY_URLS is empty)`, exited 1, and wrote no state file.
- `pnpm verify`, run in the background with its log in `.tmp/verify.log`: 935 files passed and 17 skipped; 33,666 tests passed and 30 skipped; `verify: ok in 905.8 s`, exit 0.
- Because 905.8 s is close to the limit, I then ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, which deleted 74 tenants with 0 failures.
