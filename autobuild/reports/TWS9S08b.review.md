# Review of TWS9S08b

No code changed. The new rule of the reading, the suite and the lowered limits are right. I added two lines to `docs/DECISIONS.md`. Two things need a decision by somebody else; they come first.

## Open

1. **SHOULD, needs a decision before the merge: the race in `isBehind`** (`packages/server/src/tenant-payments/facts.ts`). The builder left it, and says the total can only be too high. It can also be too low. I called `mergeFacts` with a refund by hand of 500 that had failed earlier, and a second one of 300 made between the lists of two overlapping looks. The look that began later but read first is stored last: the total goes 0, 300, 0, and back to 300 only with the next look.
   - While it is too low, a refund of ours that is too large could be reserved. That needs the old look to be stored between our own look and the reservation. Then only Stripe's own limit stops it.
   - No run met it, neither the builder's nor mine.
   - Not repaired: TWS9S14 accepted this limit, the brief repairs what a count above 0 shows, and it needs new columns in 4531. One column, as the builder proposes, is not enough. It takes two: how many refunds the stored list had, and how many of them had failed. Changing 4531 in place is possible only until the track is merged. Recorded in `docs/DECISIONS.md`.
2. **SHOULD, not caused by this step: `kpi:k1:selftest` is far over its limit.** It passed here in 774 s (builder: 858.1 s), and its limit is 300 s, so an acceptance run stops it. At 1.5 times it needs about 1,290 s. The candidates of the brief cannot free that. TWS9S10 does not run this suite; a full acceptance run does.

## Corrections to the builder's report

- It says no test of the hook covers the comparison `payment.accountId !== accountId`. There is one: "is worked off on the account it was made on, also when that was replaced" in `hook.test.ts`. I took the comparison out, and exactly that test failed. So no test is missing.
- It names six KWS20 rows in `docs/KPI_LOG.md`; there are seven. The last one (seed 524486, all counts 0) is also the reading in `autobuild/kpi.json`. The report does not mention that run.

## Mistakes I planted (each taken out again; `git diff` shows nothing under `packages` or `tools`)

| Mistake | Run | Result |
| --- | --- | --- |
| a refund that may have been sent is sent again without looking for it | 200 histories, seed 779 | caught, exit 1: `refundedBeyond` 2, `wrongState` 2 |
| the idempotency key of a refund random | 200 (seed 778) and 1,000 (seed 780) | not caught, all counts 0 |
| the same | `refund*.test.ts` | caught, 3 tests failed |

KWS20 does not see the random key, because whoever sends again looks for the refund first. The unit tests hold it. Recorded in `docs/DECISIONS.md`.

## Checked and right

- **The new rule.** The purpose writes its effect inside `apply`, and `commitChange` makes the id of the audit row after it, so a right event is never earlier than its effect. Events that are only noted, and the end of a page whose method pays later, are left out. Runs on the unchanged product: 200 histories (seed 777), all counts 0, `never met: nothing`.
- **Repairs.** The step changed no product file, so there was no repair to read.
- **Limits.** All suites add up to 16,200 s and the core to 12,155 s, computed from the file. No cap and no `minPassed` changed.

| Suite | My time | Longest known | Limit | Factor |
| --- | --- | --- | --- | --- |
| `kpi:fleet` | 34.3 s | 36.3 s | 60 s | 1.65 |
| `kpi:rollout` | 20.0 s | 36.6 s | 60 s | 1.64 |
| `records:slow` | 16.4 s | 24.5 s | 60 s | 2.4 |
| `kpi:payments` | 152 s (dry, with a planted mistake) | 182 s | 280 s | 1.54 |

- `autobuild/kpi.json` and `docs/KPI_LOG.md` have the same md5 as before my runs; I put them back after running the suites.
- No frozen contract file changed, and nothing was copied from elsewhere.

## Commands, on the final files

- `pnpm test tools/kpi/test/payments.test.ts tools/accept/test packages/server/test/tenant-payments`: 18 files, 709 passed.
- `node tools/checks/kpi-log.mjs KWS20`: `kpi-log ok: row for KWS20`.
- `tws9-par.sh` with typecheck, lint and check: three times `ok`.
- Not run: the full `pnpm verify`, as the brief says for the reviewer; the three full recorded runs and the builder's five planted mistakes were not repeated either.
