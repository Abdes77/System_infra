# Review of TUI26S03a

Two problems, both repaired, each with a test that failed on the builder's code. No path the builder was not allowed to change was changed. Frozen contract files changed by the step or by this review: none.

## Found and repaired

1. **Medium (money): one lost answer left the older subscription without an end and without an alert.** The end of the older one was noted as wished only after the subscription that runs was set to end and that was on record. When Stripe did that one and its answer was lost, or the server died there, the press failed, the event of the end came, and the page said "cancelled". The customer had no reason to press again. The older subscription then had no end, no wish and no alert: whoever paid the debt later would be charged every period, unseen.
   - Now the wish is noted before the subscription that runs is asked for. `billing_end_wish` also notes it while the workspace still goes on, and answers false then, so Stripe is not asked for the older end yet. When the event has told us of the cancellation, the sweep asks a day after the press. When the workspace goes on after all, the sweep reads the older one once, asks for nothing and drops the wish. No alert is opened in either case.
   - A workspace without such a debt still causes no question or statement more.
   - Files: `packages/server/src/billing/cancel.ts`, `packages/db/migrations/platform/5994_end_refused.sql` (one function), `packages/db/src/contract.ts` (comment). Two tests in `end-refused.test.ts`, "the end of the one that runs".
2. **Small (audit): an end that the sweep took back had no audit row.** This happens when the customer takes his cancellation back while a request is under way. The last row about that subscription then went on saying that its end was set. So the next end of it that the sweep found at Stripe (set by staff, say) was taken for one on record, and got no row either.
   - Now the sweep writes a `billing.resume` row that names that subscription alone.
   - Files: `end-wish.ts`, `cancel-record.ts`. The test "it is taken back while the request is under way" goes on through both.

`docs/ARCHITECTURE.md` follows, and `docs/DECISIONS.md` has two new lines at its end. `events.ts` is untouched.

## Looked at, nothing to change

- **Shutting a customer who pays:** a wish touches no clock, no hold and no access. It ends when the subscription is paid or another plan runs. No try ends a subscription at once or before the last paid day; the later of the noted day and the present one counts.
- **Two runs, a run beside a press, a run that dies:** the row locks, the key of each try and the read before each request hold. No second end and no second row.
- **The sweep's budget:** the wishes come last, out of the same 20 questions, and nothing begins with under 13 s left.
- **The alert:** ids, reason and code only; one for a subscription; closed by staff it stays closed for that reason.
- **Tenant boundary:** a wish needs the workspace and its own subscription together. The other functions take the Stripe id, as `billing_end_answered` does.
- **The changed older assertions** follow from the brief.

## Open, not repaired

- When the answer about the running subscription is lost and its event comes more than about 10 minutes later, the wish is dropped before we know of the cancellation. The gap of point 1 then remains.
- By reading, not tested: when the older one already has its end and the customer buys another plan before that day, it ends beside a paid subscription and its debt counts no more (`nothingOwed`). That is TUI26S03's design; the chain session should decide whether buying takes that end back.
- When Stripe refuses to take an end back (point 2's case), we get an error report at every sweep, every 10 minutes, and no alert in the staff list.
- The alert's `code` can be one of our own (`changed_meanwhile`, a database code) when the failure was ours and not Stripe's. It holds no name or text.
- Not tried at the real Stripe: that an `unpaid` subscription takes a `cancel_at`, as the builder reports.

## Commands, on the final code

- The plan's test command (`packages/server/test/billing`, the two isolation files, `packages/server-admin/test/fleet` and `trials`, `tools/stripe-mock`): 86 files, 2775 passed, exit 0.
- An earlier run of it had one failure: `advance-notices.test.ts` over its 5 s, also when run alone. `erp_test` held 5,168 workspaces, the local problem that `autobuild/handoff/TUI26/NOW.md` names. As that note says, I made the database anew: I dropped `erp_test` (test data only, nobody connected) and all 297 migrations ran on it. The limit of the test was not touched.
- `pnpm test packages/db/test/contract/client-role.test.ts packages/db/test/platform`: 33 files, 652 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node tools/checks/frozen.mjs`: ok.
- Not run: `pnpm verify`, which the brief forbids here; the whole run of the group is owed. `frozen.mjs --reviewed` needs this file, so it was not run either. The plan's check for the line of the whole run belongs to the track session.
- `erp_multi_platform` and `erp_moved_platform` had taken the earlier text of 5994: I put the present function and checksum in by hand. Any other database that took it needs the same or has to be made anew.
- `autobuild/state.json` was changed before I began and is not mine.
