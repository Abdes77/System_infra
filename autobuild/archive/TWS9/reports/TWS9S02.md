STATUS: DONE

Verify: exit 0 in 1214 s

The full `pnpm verify` ran to its end on the final code (`.tmp/tws9/verify-TWS9S02.log`); only this report was written after it. From its log:

```
 Test Files  1580 passed | 27 skipped (1607)
      Tests  62409 passed | 52 skipped (62461)
verify: ok in 1213.2 s
VERIFY-END exit 0 in 1214 s
```

Rule 14: no search. The step is tenant isolation, which is specific to this platform. No dependency added, no file copied.

## Done when

1. **payment-accounts.test.ts has a case for each rule, called as `erp_client`**: `pnpm test packages/db/test/payment-accounts.test.ts` gave `Test Files 1 passed (1)`, `Tests 16 passed (16)`.
   - All five verbs (select, insert, update, delete, truncate) on both tables are 42501.
   - Two tenants putting one account at once: the first call is held open in a transaction on its own connection, and the second is seen waiting for it (`pg_blocking_pids`) before the commit. It then gets `ACCOUNT_TAKEN`. Ten more rounds run without a fixed order; exactly one tenant wins each time and the loser has no row.
   - One tenant putting two accounts at once: same method. One account is in the row and both answers are equal. Ten more rounds start from a closed row.
   - Also covered: a disconnect that meets a `put`, an old look that arrives late, `closed` with an old, a future and no time, and another tenant's account or id in `set`.
2. **A closed account is still found and never claimable by another tenant**: the cases "a closed account can be bound again or replaced by the same tenant, and stays its own" and "ACCOUNT_TAKEN for another tenant: a live account, a closed one, a replaced one, one of a closed tenant".
3. **The step's test command** passes: `Test Files 14 passed (14)`, `Tests 748 passed (748)`, exit 0. I ran it with `packages/server/test/isolation/definer-temp-types.test.ts` added.
4. **`pnpm test:contract packages/db/test/contract`**: `Test Files 7 passed (7)`, `Tests 1520 passed (1520)`, exit 0. `git status` shows no change under `packages/*/test/contract` or `docs/contracts`.
5. **Gate commands**: `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0.

## For the next steps

- `payment_account_find(accountId)` answers the tenant id itself (`string | null`), not an object.
- `payment_account_put` may answer another account than the one given. It has no `accounts` and no `askedAt`; those come from `payment_account_get`.
- `payment_account_set` needs the `askedAt` of `payment_account_get`. A time still to come is refused (false) for every state but `closed`.
- The isolation world has `ids.paymentAccountId`, state `ready`, for each tenant.

Deviations:

- `packages/server/test/isolation-inputs/types.ts`, not named in the brief, got the id `paymentAccountId`. An account id may hold no dash, and the suite wants the swapped id in the argument as it is. With the raw tenant id every swap would only have met the table's check and proved nothing.
- `payment_account_set` refuses a future `p_asked_at` for states other than `closed`. The brief does not mention it; stored, such a time would shut out every later look. With `closed`, a future or missing time counts as now and `checked_at` never goes back, so there it is not always `p_asked_at`.
- `checked_at` and `asked_at` are whole milliseconds, because a JavaScript `Date` holds no more. With microseconds, a true state could be dropped as too old.

These are in docs/DECISIONS.md under `## Final build, track TWS9`, with the reason for the second table.

One limit for the reviewer: the deletion of a tenant removes its owner rows, as the brief says, so after it the account id is free again. The new CF-8 row in docs/THREAT_MODEL.md says so.

Not run: the independent review that CLAUDE.md requires for a change to tenant isolation; it is the orchestrator's next step (and TWS9S09).

Skipped: none. The step calls no provider. No screen was left out (rule 16): the step has none.
