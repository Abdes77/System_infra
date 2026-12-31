# TUI04S01f review

No fault found in the code of the step, and no test missing: 27 planted faults, each alone, all red. One line added to the
runbook. No product or test file changed, so the builder's full verify counts:
`node autobuild/steps/tui04-checks.mjs verified TUI04S01f` says "exit 0 in 3349 s, of the code as it is now".

## What I found and changed

1. **Low, runbook.** `rollouts.targets` answers a key or a webhook without its name, and the runbook did not say how to find
   out which one it is. `docs/RUNBOOK.md` (step 1 of "An upgrade that asks for a look at a role's condition") now says it: the
   customer's admin finds id, name and role in the workspace's own lists.

Not repaired here, by number, area and severity only:

- **TUI04S01f-R1**, permissions (the notice at an upgrade), low, of this step. Who: the track session decides; the repair
  needs `packages/config/src`, which is protected here. See (a).
- **TUI04S01f-R2**, permissions (outgoing webhooks), low, older than this step and in `origin/main`. Read, not run. Who: the
  track session gives it to the owner of `packages/server/src/webhooks` and `packages/server/src/procedures/webhooks.ts`.

Frozen contract file changed by the step: `docs/contracts/configuration.md` (§10.7, record line at the end of
`docs/DECISIONS.md`). `tools/contract-frozen.json` is its manifest. I changed neither.

## The points to judge

- **(a) An upgrade reads before the write takes its lock: acceptable for a notice.** It cannot be read under the lock without
  changing `packages/config/src`: `commitVersion` takes no check, unlike `publish` and `rollback`. Reading after the write
  would be possible, but it parts from the brief ("the same moment as the stack that is judged", read once), and a read that
  fails there would report a written upgrade as failed. The read is the last thing before the write, so only what is made in
  that moment is missed. The clean repair is an optional check for `commitVersion`. A probe on the real database confirmed
  both sentences of the documents: the upgrade reads before its lock, the rollback under it.
- **(b) `rollouts.targets` without the name: right, although the brief asks for the name.** The row is on the platform, has no
  foreign key to the tenant and stays after its deletion (migration 1115); a customer's own words do not belong there. Reading
  the names at answer time would open every tenant of the page for a list. `upgrades.*` and `rollouts.rollback` have the name,
  and kind, id and role are enough to find the thing (now in the runbook).
- **(c) Paused gives the notice, disabled does not: right.** The fan-out still writes deliveries for a paused webhook
  (`webhooks-fanout.ts`) and `resume` sends them; for a disabled one nothing is written and what waited has ended. Switching
  a disabled one on again asks the caller's rights on the role as it is then (`roleIssues` in `webhooks.update`).
- **(d) No key, hash, last characters, address or secret gets out: holds.** `actingAsRoles` is the only new read and selects
  kind, id, name and role. The entry is built from three named members, the contract lists the same three, a rollout stores
  kind and id. The staff audit keeps a summary of the input, never the answer; no new line is logged. The hash or the address
  handed out in place of the name turns 6 and 5 tests red.

## Planted faults (each alone, file restored at once by the script that planted it)

U = `packages/server-admin/test/upgrades` (144 tests), R = U and `test/rollouts` (204), C = the console test (15).

| Fault | Red |
|---|---|
| The brief: keys left out | U 6 |
| The brief: webhooks left out | U 4 |
| The brief: a revoked key counted; an expired one counted | U 1; U 1 |
| The brief: the tenant id left out of the read of the keys; of the webhooks | U 1; U 1 (by the text of the query; the row policy hides other tenants anyway) |
| The brief: the schema of `before` for both sides; that of `after` for both | U 21; U 21 |
| The brief: the notice a refusal, at the upgrade; at the rollback | U 8; U 4 |
| a disabled webhook counted; a paused one not counted | U 1; U 1 |
| the address as the name; the hash as the name | U 5; U 6 |
| webhooks before keys | U 3 |
| what a condition reached before is told again | U 2 |
| a key told of whatever its role | U 1 |
| no read in the plan; no read in the rollback | U 6; U 2 |
| asked although no condition changed | U 1 |
| the name kept in a planned, an applied, a rolled back target | R 1; R 1; R 1 |
| the staff contract drops `acting` | U 6 |
| console: `webhook` not known; the id for the name; the advice of a workflow | C 4; C 5; C 5 |

## Followed to all callers (read)

- `actingAsRoles`: only `noticesOf` in `packages/server-admin/src/config/upgrade.ts`, from `planTenantUpgrade` (the tenant's
  handle the caller opened, so a staff call has written its row in the tenant's log first) and from the check of
  `rollbackUpgrade` (the transaction of the write). `USABLE` is the same text the limit of keys counts by and says what
  `api-keys/kind.ts` asks of a key at use.
- `planTenantUpgrade`: `upgrades.plan`, `upgradeOne` (`applyUpgrade`: `upgrades.apply`, the rollout wave, `tools/seed`),
  `planCandidate` (rollout). `rollbackUpgrade`: `upgrades.rollback`, `rollbackRollout`. All hand the entries on.
- `storedNotices`: the three writes of `rollout_targets.summary` (planned, applied, rolled back); there is no fourth.
- `changedRoleConditions`: now asks every role of the stack, not only those of workflows. That cannot refuse an upgrade: the
  configuration format refuses a malformed condition earlier, and `buildAccessPolicy` lets one it cannot read allow nothing.
  The workflow entries come in the same order with the same members.
- `UpgradeNotices`: `page.tsx`, `review.tsx`, `rollback.tsx`; no other reader of `workflowId`, which became optional.
- Same judgement as for a workflow: keys and webhooks act with `buildServicePolicy` of the role on the published schema, as a
  run does. The notice can say more than they read (a condition with `user.id`), never less; S01e's review found the same.
- Nothing else in the server acts as a role by a stored row today; the script tables have a role column that nothing reads yet.

## Ran

- Before anything else: U, 144 passed.
- `pnpm test packages/server/test/workflows packages/server-admin/test/upgrades packages/server-admin/test/rollouts
  packages/server-admin/test/contract packages/server/test/api-keys apps/admin/test packages/i18n`: 1,001 passed, 3 skipped.
- `pnpm kpi:k2 --gate`: 100 % (23,864 of 23,864).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok each. After the runbook line again: `--only
  check` ok, the console test 15 passed, `node tools/checks/frozen.mjs` "frozen ok: 54 frozen files match the manifest",
  `verified` as above.
- The 27 faults, and one probe as a temporary test file, removed.
- `git status` at the end: `docs/RUNBOOK.md` and this report are mine; `autobuild/state.json` was changed before I began.
  No server left running.

## Only read

`docs/THREAT_MODEL.md`, `docs/contracts/configuration.md` §10.7, the new lines of `docs/DECISIONS.md` and
`autobuild/FINDINGS.md`, the `en` texts, `procedures/webhooks.ts`, `webhooks/store.ts`, `api-keys/store.ts`,
`packages/config/src/server/tenant-store.ts`. Not run: the full verify (no product or test file changed), `pnpm test:a11y` and
the browser suite (no browser spec draws these lines; `e2e` is protected).

## Left as it is

- When a key and a webhook of one tenant had the same id, the console's list would use one React key twice. Cosmetic.
- The step copied nothing and added no package; `THIRD_PARTY.md` needs no row. No protected path was changed.
