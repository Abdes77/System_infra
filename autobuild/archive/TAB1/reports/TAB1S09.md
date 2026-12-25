STATUS: DONE

# TAB1S09: staff procedures, three permissions and the off switch

The eight procedures `experiments.*` answer for platform tests and for one tenant's tests; `experiments.read` is held by owner and support, `experiments.manage` and `experiments.limits` by owner only.

Verify: exit 0 in 1751 s

## Done when

**Migrations and the step's tests.** `pnpm db:migrate` for dev, test and split: each applied `platform/4302_experiments_staff_permissions.sql` (4303 and 4304 were there already). `pnpm test packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles packages/db/test/platform apps/admin/test/staff-catalog.test.ts`: 26 files, 856 tests passed.

**`packages/server-admin/test/experiments/procedures.test.ts`**, 26 tests, also passed with `pnpm test:split` (before the lists named below were changed; vitest printed "close timed out" after that run, all 26 had passed):
- Every procedure for both homes: `is created, read, started, grown and stopped, each move with its staff audit row`, `has its events in pages, newest first, in codes`; `switch` in cases of its own. Another `rev` for start, new shares and stop is `changed_since` in both homes.
- `support reads, and is refused every write with no audit row`; `a role with experiments.manage and no experiments.limits makes every write`.
- `has at most 50 rows and the 51st on the next page, whatever their time`, for the three lists; a cursor of another list is `VALIDATION`. One case for each form of `list`, one for the refusals.
- The switch: `kind:<key>` and `tenant:<id>` are committed and asked through `platformApi('client').experiment_off`: true for the case, false for a neighbour, false again after `off: false`. For `all` see Deviations. `leaves no switch of a tenant that is being deleted: it waits, and finds none` runs two sessions.
- `that cannot be written answers nothing of the test`: `noteStaffRead` throws, `list`, `get` and `events` answer 500 without id, name, kind, state or content.
- The planted mark is found by `get` and is in no `platform.staff_audit` row of the staff member, no index row and no page of the list over all tenants.

**`grep -rn "Manage alerts" e2e apps packages/blocks-staff`**: no source file; the one hit is the built `apps/client/dist/locales/en.json`. No list of permissions there must grow, and no screen changed.

**The three phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

**Full `pnpm verify`**: `VERIFY-END exit 0 in 1751 s`, 1,598 files passed (26 skipped), 63,040 tests passed (48 skipped). It was the second full run. The first ended with exit 1 and three failures, all mine: lists of procedures or permissions that did not have the new names (`packages/server-admin/test/gate/gate.test.ts`, `packages/server-admin/test/overrides/no-record-data.test.ts`, `tools/seed/platform.test.ts`). I added the names, and for `no-record-data` also inputs and the expected refusals.

Rule 14: nothing generic (staff procedures of this product), so no search outside the repository and nothing copied. The cursor functions of `rollouts.ts`, `idIssues` of `fleet.ts` and `refuse`/`conflict` of `plans.ts` are used, not written again.

Settled details:
- The rows of the list over all tenants say `scope: 'index'`: a full row of one tenant's test says `tenant`, and the two shapes are to be told apart by `scope`.
- A cursor belongs to its list (platform, one tenant, index, events).
- New shares are not refused to a tenant without `experiments.core`; the brief names `create` and `start` only.
- The code of a stop by staff is `by_staff`. The whole reason stands in the `detail` of the staff audit row, because the input summary cuts at 200 characters.
- `kind:<key>` is accepted for any well-formed key, registered or not.
- 4302 writes only the row `support`; `owner` holds the names by definition (`docs/HOWTO.md`).
- The staff audit row of `create` keeps the subject and name of a test, also of a tenant's; only `versions` and `goals` are redacted, as the brief says.
- These are in `docs/DECISIONS.md`, except the last.

Deviations:
- The switch for `all` is not asked through `platformApi('client')`: committed, it would switch testing off for test files that run at the same time. The case runs the procedure in a transaction that is rolled back and asks `platform_api.experiment_off` there, on a connection of the role `admin`.
- `setTenantShares` (`packages/server/src/experiments/tenant-store.ts`, outside "Owns") now answers `{ stage, rev }`: a read afterwards could give the `rev` of another call. Four assertions of `tenant-store.test.ts` expect the `rev` too.
- `rollouts.ts` and `fleet.ts` export functions that were private; `encode` and `decode` are now `encodeCursor` and `decodeCursor`.

Skipped: none.

For later steps:
- `list` answers rows with `scope` `platform`, `tenant` or `index`; the index row has `testId` and `updatedAt`, the full row `id` and `createdAt`.
- A field of the wrong type, a missing field or a `limit` over 50 is refused by the contract itself: status 400, `BAD_REQUEST`, not `VALIDATION`.
- `experiments.start` does not ask `experiment_off`, and does not refuse a closed tenant that still has the feature; the step `closing` of the tick ends such a test.
- No procedure lists the switches. A screen for them needs one, or shows only what `experiments.switch` answers.
- `create` without `goals` needs the kind registered in the staff process; no real kind exists yet.
- TAB1S13: `docs/ARCHITECTURE.md` does not describe these procedures yet.

Screen: the list of tests and one test (versions, stages, goals, events; create, start, new shares, stop with a reason): `experiments.list`, `experiments.get`, `experiments.events`, `experiments.create`, `experiments.start`, `experiments.setShares`, `experiments.stop`
Screen: the off switch for all, one kind or one tenant, with a reason: `experiments.switch`
