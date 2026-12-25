# Review of TAS8S02r

No changes needed.

## Checked by reading

- **`tenant.assistant_settings` (4600).** The key is `(tenant_id, user_id)`, both not null; `tenant_fn.protect` is called; the defaults are the brief's (ask: true, speak: false); no foreign key. The restore kind is `keep`, with its reason, and the counts rose by one.
- **`platform.assistant_switch` (4601).** At most one row, the four modes, null refused, the one row inserted as `on`. `assistant_mode()` is a definer function with `pg_temp` last and qualified type names. It answers one word, `off` without a row, and not the reason or the staff id.
- **Feature keys.** Neither key is in `STANDARD_PLAN`, in the overrides of `tools/seed`, or in a migration. Both test plans that take every key (`billing/support.ts` and `packages/server/src/testing.ts`) leave them out. The second file is outside the brief's list; the change is needed, and `docs/DECISIONS.md` has its line.
- **Surroundings.** Drizzle, `contract.ts` and `platform-api.ts` match the SQL. The isolation entries, the `CF-8` sentence and the grants in `client-role.extras.json` are there. The old line in `docs/HUMAN_TODO.md` is gone.
- **Tests.** Each case the brief asks for exists and asserts a result. Every change to the shared switch row is made in a transaction that is rolled back. No existing test was weakened.
- **Scope.** No code reads or writes the tables yet, as asked. No frozen contract file changed. I saw no copied file in the diff.

## Checked in the databases

In `erp_dev`, `erp_test` and `erp_rehearsal`:

- The switch table grants rights only to its owner and `erp_admin`; `erp_client` has none. `assistant_mode()` may be run by its owner, `erp_admin` and `erp_client`, not by `public`.
- The row stands at `on`; I read it after the table tests and before the isolation files.
- No plan has the new keys, except the plan `isolation` in `erp_test`. I take it for the K1 suite's own test plan, from its name in `packages/server/test/isolation/world.ts`.

## Commands

- `pnpm db:migrate` twice, and twice with `--target test`: exit 0, 0 files applied (both files were in already, so I did not see them applied for the first time).
- The `pnpm test` command of "Done when": exit 0, 9 files, 123 tests.
- The `pnpm test:contract` command of "Done when": exit 0, 2 files, 1037 tests.
- `platform-api.test.ts` and `client-functions.test.ts` of the isolation suite, with `tools/seed/platform.test.ts`: exit 0, 591 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run, as the brief says: the full `pnpm verify` (no product code changed), K1 and K4. The builder's log of the last full run ends with `verify: ok in 1867.4 s`.

## For the orchestrator

The builder reports that three full runs failed before the fourth passed, on tests this step does not touch. I did not look into those failures. By that report, one of the files, `packages/server/test/isolation/schedule.test.ts`, is part of K1 and can fail when a run crosses a half hour.
