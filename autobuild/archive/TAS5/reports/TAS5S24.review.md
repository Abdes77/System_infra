# Review of TAS5S24

Verify: exit 0 in 2925 s

(`pnpm verify` by this review, after the last change under `packages/`: 2639 test files passed, 34 skipped; 114604 tests passed, 63 skipped.)

The earlier review left no change in the working tree. The red test was not caused by TAS5S24; it came with TAS5S23.

## Found and changed

1. **Serious for the gate, no fault of the product: a test that depended on what other suites had written.**
   `packages/server/test/share/expire.test.ts`, "the rule on old addresses is bounded by the time in its index".
   - **Cause.** The planner keeps figures of a whole table, never of a tenant. The file's clock stands in May 2031; the other suites make shares by the real clock, in 2026.
     Beside enough of those, the figures say that nearly no share ends after `NOW` and that nearly all were made more than 30 days before it. Then `shared_screens_expiry_idx` looks cheaper.
     The costs of both plans, for 1,000 shares of the test beside others of 2026 (a third of them with addresses):

     | Others | Recipients index | Expiry index |
     | --- | --- | --- |
     | 1 | 20.92 | 101.01 |
     | 1,000 | 71.24 | 80.52 |
     | 2,000 | 90.71 | 85.28 (taken) |
     | 20,000 | 433.67 | 125.52 (taken) |

   - The `analyze` in the test did run under the role of `inTenant` (`last_analyze` was set). An analyze by another connection computes the same whole-table figures, so it is not the cause.
     The figures at the moment of the two red runs in the gate were not recorded; the same failure was reproduced (below).
   - **Repair.** The statement the job sent is still taken from the job. It is now explained on `pg_temp.shared_screens`, made in the same transaction, which is rolled back: the tenant's own shares,
     every index as `pg_indexes` has it now under its own name, the same row policy (`tenant_fn.protect`), and its own `analyze`. The assertions are unchanged: exactly
     `shared_screens_recipients_idx`, with `created_at <` in its condition.
   - **Tried by hand, each put back:**
     - Beside 12,000 shares of 2026 the old test is red with the gate's message; the new one is green.
     - `created_at < $3` taken out of the rule in `store.ts`: red.
     - `recipients <> '[]'` written as `jsonb_array_length(recipients) > 0`, so that the partial index cannot be used: red.
     - The index left out of the copy, as if the database did not have it: red.
   - **Production does not take the bad plan.** Where all shares have one clock, the recipients index was taken with `created_at` in its condition in all six sizes tried (2,000 to 200,000 shares, 1 to 200 tenants, 40 to 90 days).
     These were made-up rows, with the row policy on and addresses on the shares of the last 31 days. `store.ts` is not changed.
   - The remark in `autobuild/reports/TAS5S23.review.md` that this test does not depend on what other suites left in the table is wrong.

2. **Minor: a sender whose name shows nothing.** A name of zero-width characters only was used as it is, so the mail said " shared a screen of the workspace ..." and named nobody.
   Such a sender is now named by their e-mail address, like one whose name holds a web address (`packages/server/src/share/send.ts`, the `sender:` line and a helper of one line).
   The builder's case in `send.test.ts` now runs for both names. One line in `docs/DECISIONS.md`. The brief asks for this rule only for title and note; the outcome of the step needs it for the name too.

## Checked, nothing to change

- **The mail.** The headline is the catalog's for a link and a copy; the title is quoted after the sentence that names the sender and before the note; the preview is without the title; `missingOne` and `missingOther`.
- **The address rule.** The examples of the brief on both sides and the four hidden forms. The copy that decides is thrown away. An IP address with a path (`192.0.2.1/login`) is not taken for an address: the brief's expression does not take it either.
- **Nothing to see.** One function for `shareTitle`, `noteLines` and what `screens.share` stores.
- **`jsonbHolds`.** `unstorableText` judges exactly what the old line judged.
- **Tests.** The three cases of today that changed are the ones the brief names, changed as it says.
- **Scope.** No protected or frozen path is changed by the step or by this review. No address, title or note is in a log, audit row or event. No file was copied, so `THIRD_PARTY.md` needs no row.

## Commands

- The gate command of the step, after the full verify, with 4,556 shares of 2026 among 17,343 in the table: exit 0, 660 tests, none failed
  (the share mail 45, screens.share 35, the send job 40, a mail nobody answered for 14, the copy from end to end 13).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
