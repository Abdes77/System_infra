STATUS: DONE

# TPO1S03 · Tables of the channels and the feature keys (5802, 5803)

`tenant.post_channels` (5802) and `tenant.integration_oauth.refresh_ends_at` (5803) exist, the use of a connection counts channels, and the eight `posts.*` keys exist, off and in no plan.

Verify: exit 0

(`pnpm verify`, 3,678 s, log `.tmp/verify-TPO1S03.log`: 2,645 test files passed, 34 skipped; 117,783 tests passed, 63 skipped. This was the second full run. The first ended with exit 1: two cases of `tools/seed/platform.test.ts` failed, caused by this step, see Deviations. No code changed after the second run.)

## Done when

After the verify, the test files of the plan's check and `tools/seed/platform.test.ts` ran again: 13 files, 2,222 tests passed. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended with exit 0.

1. **Both migrations run twice and on a filled database.**
   - `pnpm db:migrate && pnpm db:migrate`: the first time `applied tenant/5802_post_channels.sql to erp_dev` and `applied tenant/5803_oauth_refresh_end.sql to erp_dev`, then `0 file(s) applied`.
   - `packages/db/test/post-channels-table.test.ts`, "migrations 5802 and 5803": on a scratch database each file itself runs twice. Columns, checks, indexes, policy and row security are the same after each run; on a database with rows every row stays as it was, and an older sign-in has `refresh_ends_at` null.
2. **Tenant A neither reads nor writes B's channel, also when its row names B's `connection_id`.** Same file: A and B hold the same network, account id and connection id. A sees only its own row; its update by connection changes one row; update and delete by B's id reach none; an insert for B and a move of its own row to B fail with `42501`; B's row is unchanged. `packages/server/test/isolation/tables.test.ts` covers the table as well, and the isolation world now holds a channel for A and for B.
3. **An active channel without a connection, a malformed network or code, and a second row for the same account are refused by the table.** Same file: 21 bad values, each with the one check it breaks (`23514`); a second row for the same account fails with `23505`, also when the first is `removed`.
4. **A new row has `checked_at` and `check_due_at` null, and the two are written apart.** Same file, "a new channel".
5. **The eight keys exist, are off and in no plan.** `packages/api-contract/test/contract.test.ts` holds the list. `tools/seed/platform.test.ts` holds the plans: `standard` exactly its eight features, `basic` exactly its three.
6. **The use of a connection counts channels that are not removed.** `packages/server/test/connectors/uses.test.ts`, case U-31: active, paused and removed on one connection count 2; a connection with only a removed channel has no use. U-16 finds the table registered. `tenant-tables.test.ts` passes with 66 and 64.

No file under `packages/db/test/contract` or `docs/contracts` changed. Rule 14: nothing was searched for, the step is platform-specific.

## Columns against design section 4

All columns of the design are there. Added, with a DECISIONS line: `checked_at`, `check_due_at`, `created_at`, `created_by`, `updated_at`.

## Deviations:

- **Two files outside "Owns"**: `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` now leave `posts.*` out of the test plans, as they do for every key added after the MVP. Without it the billing tests put the eight keys into plan `standard` of the test database, and `tools/seed/platform.test.ts` failed in the first full run. No assertion changed. The eight rows that run had left in plan `standard` of the local database `erp_test` were deleted by hand, once.
- `consent_text_rev` is a whole number; neither the brief nor the design names its type.
- `status` has the default `active`, as `inbox_channels` has; a row with neither status nor connection is therefore refused.
- Checks beyond the brief, as the tables beside it have: `facts` is an object, `parent_external_id` has 1 to 300 characters, `version` is at least 1.
- The comment on `ConnectionUse.table` in `uses.ts` now says that a table without it is not registered.

## Skipped:

none

Open points: the table does not tie `consent_by`, `consent_at` and `consent_text_rev` together, nor `automatic` to a consent; the procedures have to (TPO1S06, TPO1S08b).
Open points: helper test plans do not hold `posts.*`; a test of a later step gives the keys through `platform.tenant_overrides`.
For Fable: 5802 drops the policy `tenant_isolation` and `tenant_fn.protect` makes it anew in the same transaction, so that the file can run again; please confirm that this is as safe as the plain form.
For Fable: `org_unit_ids` has no limit on its length and no check against a null element in the table; look whether the input of `posts.channels.set` bounds it.
For the live check: none
Plan changes needed: none
