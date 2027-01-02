# TOF2S02a: review

One problem found and repaired. No frozen contract file changed, by the step or by this review.

## 1. A standby database could no longer be set up or rebuilt (serious, repaired)

`pnpm standby:init`, also with `--rebuild`, empties every published table of the standby in one `truncate` as the owner. Migration 4220 brings the first TRUNCATE trigger of the repository, and it refuses the owner too, so the command failed with "a price is a record: no line is removed". The gate could not see it: the tests of it are slow tests. Reproduced before the repair: `tools/standby/test/setup.slow.test.ts` had 6 of 10 cases failing, the first with that message.

Changed:
- `tools/standby/setup.mjs` (outside "Owns"; the step broke it, and it is not under "Do not change"): `truncateAll` switches the TRUNCATE triggers of the tables it empties off for that one statement, in the same transaction on the fenced standby, and then back as they were. The rule of the migration is unchanged.
- `tools/standby/test/setup.slow.test.ts`: the primary now holds two price lines, so the copy and the rebuild run with real ones. A new case checks that they arrive, that the standby refuses TRUNCATE, DELETE and a change of amount afterwards, and that a later `plan_price_use` on the primary reaches the standby.
- `docs/DECISIONS.md`: one line, with the alternative not chosen.

## The questions of the brief

- **Can a role, function or cascade change an amount or remove a line?** No. `erp_admin` and `erp_client` cannot write the tables, no function updates a guarded column, and no foreign key cascades. The owner is refused by the triggers; the owner can still switch a trigger off by altering the table, which no trigger can prevent and which the repair above uses.
- **Two or none in use after calls at once or a rollback?** No. The plan's row is locked first, the old line goes out and the new one comes in within one transaction, and the partial unique index stands behind it. Locks go plan, lines, signups in every function; I found no cycle.
- **What does a client process learn of a plan that is not public?** Its amounts, currency, seller, mode, Stripe price ids and that it has prices. CF-7 says so.
- **Is anything of 59xx used?** No.
- **Do tests that commit lines use their own plan keys?** Yes, one set per run, never `standard`.

Also read and found right: the condition of `v_ever_subscribed` (word for word in both functions), the refusals of `signup_set_price`, the rule of the sale currency, the export entry, the isolation inputs, and the deletion of a company (its signups and billing row go, no line does).

## Commands run

| Command | Result |
| --- | --- |
| `ERP_SLOW_TESTS=1 pnpm test packages/db/test/platform/plan-prices packages/db/test/security/` | exit 0, 8 files, 123 passed (before the repair, which touches nothing it runs) |
| `pnpm test packages/server-admin/test/export-delete/ packages/server/test/isolation/` | exit 0, 97 files, 5047 passed (before the repair, likewise) |
| `ERP_SLOW_TESTS=1 pnpm test tools/standby/` | exit 0, 25 files, 406 passed (after the repair) |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each (after the repair) |
| `node tools/checks/frozen.mjs` | exit 0 |

Not run: a whole `pnpm verify` (the brief forbids it to the reviewer), the rest of `packages/db/`, `packages/server/` and `packages/server-admin/`, and `pnpm rehearse:standby`.

Left as the builder reported it: the alert `billing_price_differs` has no text and no way to be closed by hand on the staff page yet (S03 or S04). Nothing calls the function before then.
