# TADMS03 · Tenant tables, review

Three problems found and repaired. No frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or
by this review.

Changed after the full run: `packages/db/migrations/tenant/4120_ads_managed.sql`, `packages/db/src/schema/tenant.ts`, `packages/db/test/ads-managed-tables.test.ts`, `docs/DECISIONS.md`

The builder's full `pnpm verify` ran on the code before these changes. By contract section 1 it was not run again here.

## Found and changed

1. **High: a column of the contract was missing.** Contract section 6, point 10 names `no_answer_since` on the advertisers (Q41.1217,
   needed by TADMS13c). It stood there before this step was issued. The migration did not have it, and the report says that every
   column of point 10 exists. The test did not show it because its list for `ads_advertisers` was empty.
   Added to the migration, to the Drizzle description and to the test's list. The other columns of point 10 were compared by hand:
   all are there.
2. **Medium: a deposit of ours could be `done`, or `failed` by `silence`, without `sent_at`, `request_id` and `balance_minor`.** Both
   states are only reached after a claim. TikTok's list is matched to a row by `sent_at` (Q41.1242), so such a row can never be
   matched: the entry becomes a second row `outside`, and money back would count twice and be free to send again.
   `ads_deposits_sent_check` now covers both states. `failed` by `answer` or `staff` stays free, because a `ready` row can be given up
   before it was sent.
3. **Medium: an `outside` row could stand without a `transaction_id`.** It is known again by that id only, so each read of the list
   would write it once more. New check `ads_deposits_outside_entry`.

Tests: bad rows for each new case (all three columns for `done` in and back and for `silence`; `outside` done and failed). Four sorts
of good rows, and rows of the open-deposit and transaction tests, were `done`, `silence` or `outside` rows that the rules cannot make;
they now carry what a real one has. No assertion was removed. One good row was added: a `failed` deposit that was never sent.

**For later builders** (besides the list in `TADMS03.md`): a test row of `ads_deposits` in `done` with a cause of ours, or `failed` by
`silence`, needs `request_id`, `sent_at` and `balance_minor`; an `outside` row needs `transaction_id`. No case of
`expected/money.json` breaks this. One line in `docs/DECISIONS.md`.

The migration was corrected in the file itself (contract section 5): the five local databases were dropped, with no session on them,
and rebuilt. 147 files were applied to each target; a second run of both `db:migrate` commands applied 0.

## Checked without a finding

- Two open deposits: the partial unique index covers all three open states, by insert, by update and from two connections; no open
  state is outside it.
- Other tenants: `protect` on all four tables, every key and unique index starts with `tenant_id`, no foreign key; B neither sees,
  changes nor writes a row of A; no delete on `ads_deposits` for both app roles.
- Null in the checks: none passes by null where the rule needs a value.
- The Page: every column of contract section 6, point 18 is in `identity_absent`; only `identity_changed_at` may stand.
- The extra checks of the builder against Q41.1220, Q41.1226, Q41.1241 to Q41.1243 and points 14 and 17: none refuses a state the
  rules can reach.
- The Drizzle description against the migration, by reading.

## Seen and left

- A request with an `identity_id` may have no `identity_proof`. Point 18 always writes one, but the brief asks for no check, and a
  missing proof is treated as not signed in, the strict side. TADMS10 may judge it.

## Commands, after the changes

- `tadm-checks.mjs tests` on the two files: 28 passed; `ads-managed-tables.test.ts` with `ERP_TEST_ENV=split`: 20 passed
- `pnpm test packages/db`: 108 files, 2992 tests passed
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 100 of 100 tenant tables
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- `tadm-checks.mjs free`, `contract`, `scope TADMS03`: ok
