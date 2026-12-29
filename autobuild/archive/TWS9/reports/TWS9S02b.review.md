# Review of TWS9S02b

No changes needed.

This file was written a second time: the first copy was removed from the working tree when the gate restored two later briefs. Before writing it again I compared the tree with the reviewed commit c81ef7c5: only `autobuild/state.json` differs. The checks below were run once, before the first copy, and not repeated.

## Tried as `erp_client` with plain SQL

A throwaway script on the test database (removed again), besides the step's own tests:

| Attempt | Answer |
| --- | --- |
| change the amount of a paid payment | 42501 |
| make a paid payment unpaid | 42501 |
| bring a failed refund back to `succeeded`, by `update` | 42501 |
| the same by an insert of source `provider` with `on conflict do update set state` | 42501 |
| raise a refund's amount the same way | 42501 |
| set a refund's state to null / to an unknown word | 23502 / 23514 |
| 1000 of 1000 on a second connection while the failure of a refund of 600 is not committed yet | 42501; after the commit it is stored |
| delete a payment, an event, a refund | 42501 |
| switch the trigger off, set `session_replication_role` | 42501 |

`erp_client` is a member of no other role, so it cannot become a role the guards let pass. By name, none of the `security definer` functions it may call concerns these four tables.

Covered by the step's tests, which I read and ran: two refunds at once on two connections, a refund whose payment is of another tenant, `on conflict do update` and `merge` on payments, `truncate`, the same rules for `erp_admin`.

## Also checked, by reading

- 4531 to 4533 against the brief, column by column: types, limits, partial indexes, order of the state rule, revoked verbs, both guards. The Drizzle tables agree with the SQL.
- The sum of the refunds is read by its own statement after the wait for the lock, so under read committed it sees what the other transaction stored. Refusing the two stricter isolation levels is a sound deviation; no code in `packages/*/src` sets an isolation level.
- The tests assert the exact SQLSTATE, and compare the column lists and the indexes with the catalog. None is weakened: the count of `keep` tables went from 38 to 42 for the four new ones.
- `keep` for all four tables fits `docs/HOWTO.md` and part 45 section 4.
- The other deviations in the report are sound and are recorded.
- Nothing copied from elsewhere, so no `THIRD_PARTY.md` row. No frozen contract file changed.

## Run

- The four test paths of "Done when": 9 files, 591 tests passed. `pnpm test:contract packages/db/test/contract`: 7 files, 1520 passed. `payments-tables.test.ts` with `pnpm test:split`: 94 passed.
- `pnpm db:migrate`: 0 files applied. `node tools/checks/migrations.mjs`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (the brief leaves it to TWS9S10; the builder's log ends with `VERIFY-END exit 0`), and no test of whether the suite notices a weakened guard.

## Notes, none a fault of this step

- **For TWS9S07:** the guard fires before a conflict is looked for. The same command inserted again, when nothing is left to refund, is refused with 42501 also with `on conflict do nothing`; it is not a 23505. Look for the command under the payment's lock first, as step 2 of that brief says.
- **For TWS9S07 and TWS9S09:** a `provider` refund takes no lock on the payment in the trigger, as the brief wants. An own refund does not see one that is not committed yet, so the code that stores provider refunds must hold the payment `for no key update`.
- **For TWS9S09:** the database lets `session_url` change after it was set (the brief does not list it as set once). It is where the customer is sent, so check that only the opening of the page writes it.
