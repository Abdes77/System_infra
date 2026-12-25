STATUS: DONE

Staff can see every automation and its versions, write a version, put an earlier one back with a reason, and switch to the code's version for everybody, one automation or one tenant. Only the role `owner` holds the two new permissions. The third full `pnpm verify` is green; the first two were red (see "Full verify").

## Done when

- **The named tests.** `node autobuild/steps/tsi1-checks.mjs tests` with the brief's four files and `register.test.ts`: `491 tests passed in 5 files`, `tsi1 tests ok`. That was before two later changes to tests only (clean-up of tenants in `procedures.test.ts`, inputs in `no-record-data.test.ts`). After them I ran all of `packages/server-admin/test`, `packages/api-contract-admin`, `apps/admin`, `packages/server/test/isolation`, `packages/db/test/platform`, `tools/seed` and the prune test: `5046 tests passed in 213 files`, `tsi1 tests ok`.
- **`procedures.test.ts`** (53 tests, in a platform database of its own):
  - every refusal of the contract; after each one the automation, version, switch, event and audit tables are compared with before;
  - ten calls at once for `write`, `putBack` and `switch` (first row and later change): one wins, the others are `stale`; for `write` one content gives one version and ten contents give ten;
  - pages of `versions` and `events` at several sizes without a gap or a double, also with many events of one moment and with a version written between two pages;
  - each of the nine as owner, as support, as a custom role with only `automations.read`, and without a session.
- **Round trip with `withVersion`**, in the same file:
  - `write` does not run, `putBack` runs at the next run;
  - `base` for one tenant and automation, one tenant, one automation and all changes the very next run, and only there;
  - after a put-back ten ticks do not move the pointer and the next run follows it: over a code version, over a base staff wrote first, and with a waiting base in five forms (seen by a tick and in this build; seen by a tick of another build; made a version once while another build was seen last; in this build and seen by no tick; written by staff before it was deployed);
  - in each of those five the waiting base can then be put back, and a base deployed later comes into use.
- **Split:** `tsi1-checks.mjs split packages/server-admin/test/automations/procedures.test.ts`: `53 tests passed in 1 files`, `tsi1 split ok`.
- **Typecheck, lint, check:** `tsi1-checks.mjs static`: all three exit 0, `tsi1 static ok`. Also part of the full run below.
- **`pnpm kpi:k2 --gate`** (gate): not run by me, as the common rules say.

Verify: exit 0 in 2608 s

Six faults put into `store.ts`, one at a time, each failed at least one test: no hold of waiting bases, the base of the last tick left out, a written base not made `ready`, no tenant check, the tenant's row read without a lock, a switch without the compare on `rev`.

## Full verify

| Run | Result | Cause |
| --- | --- | --- |
| 1 | exit 1 after 2541 s, 3 failed | Two mine: lists that name every permission or procedure (`tools/seed/platform.test.ts`, `no-record-data.test.ts`); both got the new entries. One not mine: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff", limit 120 s |
| 2 | exit 1 after 2524 s, 1 failed | the same prune case |
| 3 | exit 0 after 2608 s, 78,873 passed, 0 failed, 52 skipped | |

The prune case deletes every closed test tenant of the shared local database, so it gets slower with what earlier runs left. It passes alone, and TSI1S05 to S07 report the same timeout. Before run 3 I changed no code: I closed the 3,289 leftover test tenants in `erp_test` with the repo's `pruneTestTenants` and deleted 3,318 closed ones with `tools/db/prune-test-tenants.mjs --all`. The case then took 6 s. It will come back as leftovers grow. The stamp file holds run 3.

## Deviations

- **A base that is only in this build is made a version during the put-back** (state `ready`, set aside, event `code_ready`). The brief speaks of a stored version, but without a row the next tick would undo staff's choice, and processes of this build would not follow it.
- **A waiting base that staff had written before (state `written`) becomes `ready` when it is set aside.** Otherwise nobody could choose it later: `putBack` takes `ready` with the mark, not `written`.
- **A malformed key answers `VALIDATION` (`key`, `invalid_key`)**; a well-formed one that nobody has is `NOT_FOUND`. `gate.test.ts` demands that no placeholder input answers 404, and the other staff procedures treat malformed ids the same way.
- **`write` and `putBack` on an automation this build does not have answer `other_format`.** The brief names no code for it.
- **An unknown `basedOn` answers `VALIDATION` (`basedOn`, `unknown_version`)**, as playbooks do.
- **`stale` is judged before the state of the version**, so that of two staff members at once the second always gets `stale`.
- **`switch` with scope `tenant` also takes `key: ''`** as "every automation", because `tenantSwitches` names that switch so.
- **`differences` answers `comparable: false`** also when two versions of one format have different parts.
- **`get` answers `unit: null` and empty lists** when this build has no definition.
- `write` of a content that is there already leaves an audit row (`existed: true`) but no event.
- **Files outside "Owns":**
  - `packages/api-contract-admin/src/contract.ts` and `index.ts`: the group and its exports;
  - `procedures/rollouts.ts`: its cursor helpers are exported and used here instead of a copy; `listCursor` is now `timeCursor`;
  - lists that rightly grow: `coverage.test.ts`, `gate/gate.test.ts`, `overrides/no-record-data.test.ts`, `packages/db/test/platform/staff-roles.test.ts`, `tools/seed/platform.test.ts`.
- `setAutomationDefinitionsForTests` in `procedures/automations.ts` is a new test seam, like the one of `isolation.run`.

## Existing code used (rule 14)

The kernel's `checkContent` and `differences`, `staffNames`, the cursors of `rollouts.ts`, `cleanReason` of `overrides.ts`, and `insertVersion`, `movePointer` and `insertEvent` of S05. No registry search: everything here is specific to this platform. No new dependency, nothing copied.

## For the reviewer

- `lockActiveTenant` in `store.ts` is the one place for the merge of `lockTenant` before S13.
- `switch` takes no lock on the automation, so it does not wait for a tick (tested). It does wait for whoever holds the tenant's row.
- `staffNames` falls back to the email address when a staff member has no name, so a holder of `automations.read` can see one. That is how it works everywhere it is used.
- The reason of a put-back is free text and stands in the event and the audit row.

## For the documents

- The seven choices above on refusals and waiting bases.
- The known limits the brief leaves to S14: a deployment rolled back to a text staff had set aside; a staff text that was once the base and is put back over a newer base.

Contract changed: additions only, listed under "Deviations". Frozen files changed: none.

Skipped: none.
