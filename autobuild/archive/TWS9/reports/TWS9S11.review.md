# Review of TWS9S11 The account, and tax inside every price, by the repaired spec

No changes needed.

I read the brief, autobuild/SPEC.md Q45.901, Q45.902 and Q45.910, the two notes of TWS9S02's review, the whole
diff, and around it `accounts.ts`, `events.ts`, `prepare.ts` (`startingAccount`), `provider/stripe.ts`, the stand-in's
account and tax code, and the types of the installed `stripe` 23.2.0. I then tried to move an account to another
tenant, by reading and with probes of my own against the test database. The probe file is deleted; the working tree
is as the builder left it.

## Tried, and held

- **`put` after a disconnect.** A closed account given again is `ACCOUNT_TAKEN` for its own tenant and for every
  other one; the insert is `on conflict do nothing` on the primary key, and no statement of the four functions writes
  `tenant_id` on an existing row. `connect` answers `payments_account_changed` without an alarm when the closed
  account is the tenant's own, and raises the alarm when it is another tenant's.
- **Races.** Calls of one tenant wait on the tenant row; the open row is read with `for no key update` by a later
  statement, so a disconnect under way is waited for. Probes: tenant A's `put` rolled back while tenant B waits for
  the same account: B gets it, A has nothing. A disconnect rolled back while a `put` of another account waits: the
  old account stays open and the new one is stored `closed`. No order of locks can form a circle (tenant row, then
  account row; `set` takes the account row alone).
- **As `erp_admin`** (probe): `insert`, `update`, `truncate`, `merge`, `insert ... on conflict do update`,
  `select ... for update | for no key update | for share`, `alter table` and `create trigger` are all 42501; the
  account's tenant was the same afterwards. The grants in the database are `SELECT, DELETE`. The only writer of the
  table in the migrations is 4530. What is left is `delete` followed by `payment_account_put`, which the CF-8 row and
  DECISIONS state.
- **A closed or deleted tenant.** `put` for a tenant that is not active is `TENANT_NOT_FOUND`, also with a null
  tenant id; its accounts stay its own and are refused to others. After the deletion `find` answers nothing, and the
  events route ignores the event before Stripe is asked (hook.test.ts, export-delete.test.ts).
- **What a browser or Stripe sends back.** No input names an account; the return address has no id; `put` gets only
  the id of Stripe's answer to a key that holds the tenant id. A late `account.updated` or deauthorisation of an old
  account finds its own tenant, and `refreshAccount` answers null before any call because it is not the current
  account. A payment event counts only when the payment's `account_id` is the event's account.
- **`ready` without payouts.** `stateOf` is the only place that makes `ready` and needs cards, payouts and losses at
  Stripe; `payment_account_set` is called only from `refreshAccount` and `disconnect`; `startingAccount` takes
  `ready` alone. Only the status `active` counts, for each capability (provider.test.ts, both clients). The create
  parameters of the SDK have no `stripe_balance` under `merchant`, as the report says; the answer type has it.
- **Tax.** `checkoutParams` sends `inclusive` on every line with Stripe Tax on or off; the byte test shows the two
  requests differ by the switch alone. The stand-in refuses an unknown country before it changes the session, and
  its own test shows 12,500, 11,900 and 12,000 for a line sent `exclusive`.
- **Tests.** Each "Done when" item has a test that asserts on stored rows or the stand-in's books. The removed
  assertions of payment-accounts.test.ts all state rules that Q45.901 replaced (a closed account opening again, the
  second table, `find` answering an id); none of the kept rules lost a test. No frozen contract file changed. No file
  outside `docs` and `autobuild` names `payment_account_owners`. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Remarks, no change made

- Low: `disconnect` reads the current account and stores `closed` in two statements. If another call closes that
  account and a new one is connected between them, the answer is success and the new account stays open. The old
  account is closed, which is what was asked for when the call began; the report and DECISIONS say so.
- Low: an account that loses against another call is stored `closed` here but stays alive at Stripe, unused: no
  page address is ever given out for it, and its events are ignored.
- Low: `setCapability` of the stand-in says "did not ask for card payments" also when payouts are meant. Text of a
  test tool only.
- Not confirmable here, as the report says under `Not confirmed:`: that Stripe sends `stripe_balance.payouts` with
  the configuration `merchant` without being asked. If it does not, no account becomes `ready`; the first live run
  (docs/HUMAN_TODO.md 12.TWS9-1) shows it, and nothing takes money wrongly meanwhile.

## Commands

- `node autobuild/steps/tws9-db.mjs`: dev, test and split in step with the files.
- The step's `pnpm test` command: 29 files, 1206 tests passed, exit 0.
- `bash autobuild/steps/tws9-par.sh` with typecheck, lint, check and the dry run of KWS20 (`--histories 150 --dry
  --gate`): four times `ok`, exit 0; `autobuild/kpi.json` and `docs/KPI_LOG.md` unchanged.
- Not run: the full `pnpm verify`, as the brief says for the reviewer (TWS9S10 runs it). No file was changed, so the
  builder's full run (exit 0 in 1203 s) still stands for this code.
