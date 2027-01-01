REVIEWED: PASS

Independent review of the repair TUI02-F3 (one commit on main `f91b68c121`), by a reviewer who did not see the work. No changes needed; this report is all the review adds. The review does not change what is refused.

## The rule

With `access.rules` off, a rollback of a workspace's configuration that would take away or change what the key governs is refused with `VALIDATION` `feature_off` at `objects.<id>`, and nothing is written. Platform staff on `tenantConfig.rollback` are asked now as they are on `tenantConfig.draftApply`; staff who may switch the key switch it on first. A `feature_off` of `builder.rollback` and `builder.draftApply` has the key as the issue's `message`, for members and staff. Staff without a user are still not asked for the delegation rule (`exceeds_own_rights`). A support session is judged as its member.

## The contract clause

Changed frozen file: `docs/contracts/configuration.md` (§7.15). No file under `packages/*/test/contract/` changed.

- True as written: staff without a user are asked at the rollback; the `message` is the feature key at `objects.<id>` and at `ops.<index>`; `upgrades.rollback` gives the check of §10.7.
- Allowed: the change is the ruling, and it is additive. `issueSchema` had the optional `message` already, so no schema changes. A rollback by staff that passed before can now be refused, which is what the ruling orders.
- The `CONTRACT` line of `docs/DECISIONS.md` names the clause, the reason and this report. Its hash is the hash of the file, computed again here (`8215148c…c4e852`), and the one in `tools/contract-frozen.json`.
- The lines of `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` are true, and none tells a way round a permission.

## What was checked

- **What is refused is the same.** The functions of the commit and of its parent ran side by side, outside the repository and without a database. No difference in refused or not, index, path, code, error thrown, or ids asked of the history:
  - drafts, every combination of 10 bodies of roles and fields (template layer, draft, published version, history), each of `add`, `update`, `remove` and `restore`, and `access.rules`, `builder.role_apps` and `portal` each on and off: 743,424 cases;
  - drafts, random calls of one to four operations over 32 bodies of nine kinds, malformed ones among them, with random sets of 13 keys: 600,000 cases;
  - rollbacks: 317,160 cases, 66,477 of them refused, each with `access.rules` as its `message` and no other member added.
- **Which key is named.** The first missing one in the fixed order of the rules: theme, workflow (`workflows.core` first, then the keys of the body by name), view, data source, formula, `builder.role_apps`, `access.rules`. In the 264,804 refused drafts looked at for this (the random calls and every seventh of the others) the key named was always off and always a declared feature key, and switching on what is named always ended in a pass. In 78 of them, made-up cases, the key named was not needed once the others were on: an `update` of an entry that is removed, with nothing below it. The store refuses such an `update` in any case (`not_found`), and the refusal is as before.
- **What the message tells.** A constant or a declared key of a step type, never a value of the request or of a body. Readers of `message` were searched: the workflow editor parses it for `run_as_exceeds`, `invalid_formula` and `missing_ref` only and takes `too_many_active` by its code; the other readers belong to other procedures.
- **The roads to a rollback.** `builder.rollback` and `tenantConfig.rollback`, which calls it, reach the check with the workspace's own features. `upgrades.rollback` and `rollouts.rollback` both go through `rollbackUpgrade`, whose check is `workflowUpgradeIssues` and asks no feature key; it undoes only the newest version, and only when that is an upgrade. A template upgrade writes with `commitVersion`. The restore of a workspace to a point in time (`tenant_restore`) publishes the configuration of that point again on a road of its own, with its own key, permission and confirmation of changed roles; the ruling does not name it, and nothing changed there.
- **The screen.** The builder, in the client and in the staff app, showed `objects.<id>: feature_off` and now shows the key behind it. It is still a raw code, as known; nothing got worse. The literal-text check passes.
- **Changed assertions.** Theme, data sources, formulas, views of staff, overrides and the last-known cases only got the key's name, which makes them stricter; `workflows/permissions.test.ts` has a comment changed. The test that held the former staff exemption is replaced by its opposite, in both storages, with versions, draft, audit rows and outbox compared.

## Faults planted

Each planted alone, the tests run, the file restored and compared by hash.

| Area | Tests that turned red |
| --- | --- |
| staff not asked at a rollback | 4 of 34 |
| the delegation exemption gone | 4 of 34 |
| staff judged as if the key were on | 2 of 7 |
| a wrong key named at a rollback or a `restore` | 30 of 85 |
| `access.rules` named for `builder.role_apps` | 19 of 105 |
| `workflows.core` named for every workflow key | 1 of 22 |
| the keys of theme, views, data sources and formulas mixed up | 4 of 39 |
| the key not shown by the builder | 1 of 5 |

## Runs

- The changed test files and their neighbours, before the faults: 12 files, 214 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 3,992 cases, 0 failed; 133 of 133 tables, 316 of 316 procedures, 69 of 69 jobs. `autobuild/kpi.json` is as it was.
- `pnpm lint`: exit 0. `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed`: ok.
- `pnpm typecheck` and `pnpm check` were not run again, since no code changed; the builder's runs exited 0.

## Not proven

- No full `pnpm verify` and no browser suite was run, as ordered; the text in the staff app was read in the code and tested in the shared builder.
- The roads of upgrades, rollouts and the restore were read, not run.
- Main has moved since (`1a94b9df16`). A trial merge conflicts in `docs/DECISIONS.md` only (lines added at its end); the merged tree was not tested.
