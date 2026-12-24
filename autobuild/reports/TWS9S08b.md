STATUS: DONE

# TWS9S08b: the full run of KWS20, and proof that it can fail

Verify: exit 0 in 1340 s

Found: nothing in the product. All six full runs gave 0 for all five counts, so no product file changed. One gap in the measurement was found and closed (see "Mistakes caught"). A real but unmeasured race in the product is named under "Not repaired".

Mistakes caught: all five, each on 200 histories with `--dry --gate`, exit 1. Two were caught only after a change: for one I added a rule to the reading, the other I planted in a wider form. Details below.

Room: `kpi:payments` got 280 s. It comes from `kpi:rollout` 180 to 60, `kpi:fleet` 130 to 60 and `records:slow` 150 to 60. All suites together stay 16,200 s, the core 12,155 s. **`kpi:k1:selftest` now takes 858 s and its limit is 300 s, so an acceptance run will stop it.** See "Room in figures".

## Done when

| Item | Command and result |
| --- | --- |
| the full run exits 0 with three seeds | `node tools/kpi/payments.mjs --only KWS20 --gate --seed <n>`, table below |
| the five mistakes were caught and are gone | next section; `git diff --stat -- packages` is empty |
| tests | `pnpm test tools/kpi/test/payments.test.ts tools/accept/test packages/server/test/tenant-payments`: 18 files, 709 passed. `node tools/checks/kpi-log.mjs KWS20`: `kpi-log ok: row for KWS20` |
| the gate's commands, the full verify | `tws9-par.sh` with typecheck, lint and check: three times `ok`. `tws9-verify.sh TWS9S08b`: `VERIFY-END exit 0 in 1340 s`; the md5 of every changed file is the same after it |

Full runs on the final reading (1,000 histories each, exit 0, all counts 0, `never met: nothing`):

| Seed | Time | Kills | Lost events | Foreign events | Differed (accepted) | Refunds failed later |
| --- | --- | --- | --- | --- | --- | --- |
| 101 | 176 s | 194 | 1,168 | 310 | 184 (83) | 83 |
| 20261223 | 182 s | 193 | 1,239 | 280 | 181 (76) | 86 |
| 908070 | 174 s | 192 | 1,209 | 309 | 184 (71) | 84 |

The same three seeds ran before the reading was changed: also 0, in 172, 171 and 179 s, with 195, 194 and 193 kills. So docs/KPI_LOG.md has six KWS20 rows; the last three are of the final reading.

## The planted mistakes

| Mistake | Seed | Caught by |
| --- | --- | --- |
| the event id stored in a transaction of its own, before the look | 11 | `paidWithoutEffect` 119, after the new rule |
| the check of the account left out: the payment is looked for in every tenant | 12 | `foreignAccount` 37 |
| the look before a refund, the lock and the trigger's sum left out | 13 | `refundedBeyond` 2 |
| the idempotency key of the session random | 14 | `wrongState` 67 (several sessions for one payment) |
| a differing sum taken as paid | 15 | `effectWithoutPayment` 56, `wrongState` 89 |

- **Event id.** It gave 0 with 200 histories (seed 11) and 0 with 1,000 (seed 21). More histories cannot help: the daily job puts a lost effect right before the end is read. Q45.905 wants the id and the effect in one change, so the reading now also counts an event that was worked off before the money it tells of. The rule has a unit test. A run of 200 on the unplanted product gives 0 (seed 11).
- **Account.** Taking out only the comparison `payment.accountId !== accountId` (and its twin in `findNamed`) gave 0 with 200 (seed 12) and 0 with 1,000 (seed 22). The tenant already comes from the account, and each tenant of the measurement has one account. I therefore planted the wider form. **The comparison alone is not measured by KWS20**: it matters only for a tenant that had another account before, and I found no test of that case in the hook tests either.
- **Refund.** The three parts were taken out together, as the brief says. The finding rests on two histories, both with a refund by hand that the missing look did not see. It does not prove that the lock or the trigger's sum alone would be missed.
- The last three mistakes ran before the new rule was added. It only adds to `paidWithoutEffect`, so I did not repeat them.

## Room in figures

| Suite | Now | Last recorded | Limit before | Limit now | Limit against the longer time |
| --- | --- | --- | --- | --- | --- |
| `kpi:payments` | 182 s | - | - | 280 | 1.54 |
| `kpi:rollout` | 22.6 s | 36.6 s | 180 | 60 | 1.64 |
| `kpi:fleet` | 36.3 s | 18.5 s | 130 | 60 | 1.65 |
| `records:slow` | 24.5 s | 14.1 s | 150 | 60 | 2.4 |
| `rehearse:split` | 278.5 and 280 s | 277.8 s | 600 | 600 | not needed |
| `kpi:k1:selftest` | 858.1 s | 53.9 s | 300 | 300 | over its limit |

- `kpi:k1:selftest` passes, but its recorded time is from when it had 343 cases; now it has 2,585. At 1.5 times it would need about 1,290 s, which this step cannot free. TWS9S10 and the chain session have to know this before an acceptance run.
- `rehearse:split` missed KS1 in its first run: 1 of 10,995 requests failed (502, `proxy: B failed: socket hang up`). The second run met it with 0 of 10,929. I did not look for the cause. Both rows are in docs/KPI_LOG.md.
- Running these suites also wrote new readings of KF1, KF2 and KF3 (all met) into docs/KPI_LOG.md and autobuild/kpi.json.

## Not repaired: the lead in `isBehind`

The review of TWS9S15 suspected a race in `packages/server/src/tenant-payments/facts.ts`. It is real in the merge function: I called `mergeFacts` with two overlapping looks at a refund by hand that failed between them. The look that began later read the list first and is stored last. The total goes 400, 0, 400, and to 0 only with the next look; the purpose is told -400, +400, -400.

- No run showed it. While it lasts, the total given back is too high, so it can block a refund but not allow one too many.
- The brief repairs what a count above 0 shows, and this needs a new column, so I left it.
- Possible repair: keep the number of failed refunds seen in the row (4531). It never falls at the provider, so a list with fewer is the older one.
- If the harness ever meets it, KWS20 will count `effectWithoutPayment`.

Tests changed: tools/kpi/test/payments.test.ts: one test added; the hand-made event got its `type` and the audit row its time, which the new rule reads (Q45.905). None removed or loosened.

Deviations:

- The reading of KWS20 got one more rule, as described above. The brief allows changes there for faults of the measurement; the rule makes it stricter.
- The second mistake was planted in the wider form.
- The mistakes were planted in the working tree, one at a time, and restored from copies.

Search for existing code (rule 14): none, the change is specific to this measurement.

Skipped: nothing. No live check belongs to this step.
