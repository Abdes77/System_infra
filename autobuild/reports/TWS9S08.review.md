# Review of TWS9S08

Six problems found and fixed in `tools/kpi/payments.mjs`, `tools/kpi/payments-worker.ts` and `tools/kpi/test/payments.test.ts`. No product code was touched and no frozen contract file changed. The product shows 0 for all five counts after the fixes too.

## Found and fixed

1. **Medium: the harness could die without cleaning up.** `Child.call` sent to a child without a callback. When the child had just been killed (the harness arms workers while another lane kills them), Node throws the error as an uncaught `error` event, checked in a small script. The database and the children would stay. The send now has a callback and the call is refused. No test of its own: it needs a process that is dying.
2. **Medium: `refundedBeyond` took the look of the wrong call.** For a command called more than once, the least of all its looks counted, so an early call that was refused could excuse a later one that ignored a refund by hand. A look after the reservation could count as well. Now only the call under way at the reservation counts (the time in the refund's id), and only looks answered before it. A refund reserved while no call for it was under way is `wrongState`. Three tests.
3. **Medium: a refund of ours without our reference passed as one by hand** and was not judged by `refundedBeyond`. Ours is now every refund the harness did not make itself, by id. One test.
4. **Medium: a history whose payer never got a page counted as "left alone", so as good.** Ten more openings without a page now end the run without a reading. Shown with a fault put in (below); no unit test, because the class that does it is not exported.
5. **Low: an event our hook refused six times counted as one of the 200 lost events** a recording run needs. It is now counted apart and shown in the detail. It was 0 in both runs below. No unit test for the count.
6. **Low: SIGTERM had not been tried.** Tried at 25 s: exit 1, no process, database or folder left.

`docs/DECISIONS.md` has two lines for 2 to 5.

## Checked and left as it is

- The exemption in `foreignAccount` (`intents.read` and `sessions.list` for the account and intent of a forged event): right. The account is the one the signed event names, the stand-in answers 404, and anything stored or asked beyond that counts. The number is shown (128 in the run of 1,000).
- The look is the first one the process got during the call. Where another request of that process looked at the same moment, a fault inside those milliseconds can be missed, as the build report says.
- The order of the end of the run, the moving of the clock, the kills, the thresholds, and `--dry` recording nothing.

## Faults put in (a copy outside the working tree, deleted)

| Fault | Result |
| --- | --- |
| one payment in four gets no page | the run ends without a reading, exit 1 |
| refunds by hand seen by the look are not stored (400 histories) | `refundedBeyond` 6, exit 1 |
| the reservation does not count earlier refunds | `payments.refund` answers 500, so the run ends without a reading, exit 1; not shown as a count |

## Commands, on the final code

- `pnpm test tools/kpi/test/payments.test.ts`: 32 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `typecheck` does not cover `tools/`; a separate `tsc` over the worker and the test showed no error in them.
- `--histories 150 --dry --gate` (seed 378723): exit 0 in 152 s, `never met: nothing`, all counts 0.
- `--dry --gate --seed 77`, 1,000 histories: exit 0 in 424 s, 174 kills (19 to 31 of each kind), 546 lost events, 259 foreign ones, 283 races, all counts 0. Not a recorded reading.
- `autobuild/kpi.json` and `docs/KPI_LOG.md` unchanged (md5); no process and no database `erp_payments_kpi` left.
- The full `pnpm verify` was not run, as the brief says for the reviewer.
