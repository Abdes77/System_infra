STATUS: DONE

Verify: exit 0 in 1415 s

Tests changed: listed under "Tests changed in detail". Six existing tests got another expectation or setup, each because the rule about refunds changed. None was removed.

Race: before the repair 20 tests failed (list under "The race"), among them every crossed case of `refunds.test.ts`, in both orders of storing.

## The repair

- `tenant.payments` (4531, changed in place) has `refunds_listed` and `refunds_failed`: how many refunds the list merged last had, and how many of them had failed or were cancelled. Both are `integer not null default 0`, with checks for at least 0 and failed at most as many as listed. The guard refuses them in a new row and leaves them free at a change, like `refunded_minor`. The schema in `packages/db` mirrors this. The guards of 4533 do not name these columns, so 4533 is unchanged.
- `isBehind` in `facts.ts` is replaced by `saysMore`. A list with fewer of either number is older, and nothing of it is used: no sum, no `refund_pending`, no state of ours, no alarm.
- **How a newer list with a smaller sum gets through:** the sum is no longer compared. When a refund fails, the number of failed ones rises, so the list says more and is merged, and its smaller sum with it. Tested by "one of 400 fails between the lists" (400 to 0).
- **A second fault, found on the way:** refunds counted only from the look that began last. When the look that began first read the list last, its newer list was dropped, so storing in the right order was wrong too. A list that says more is now merged whenever its look began. The beginning of the look decides only between two lists with equal numbers, and still decides for disputes.

All three conditions of `isBehind` went, because the two numbers make them needless:

| Old condition | Why it went |
| --- | --- |
| the sum of the list is smaller than the stored total | a list without a refund that the stored one had has fewer refunds |
| a refund of ours is missing | our row gets its id at Stripe only from a list that was counted, so a list without it has fewer refunds |
| a refund of ours that failed is alive | the stored list counted it as failed, so this one has fewer failed ones |

## The premise, checked in the code

- **The whole list:** `readPayment` reads all pages or throws. An existing test covers 205 refunds in 3 pages. New: when the second page fails, the look fails and there is no list.
- **The same intent:** the list is that of the intent of the session, and a look at another session is a `mismatch`. That a Checkout session keeps one intent is Stripe's behaviour; the code does not compare the two intents.
- **Accepted gap 1:** pages are read one after the other. With more than 100 refunds of one payment, two refunds on different pages that fail in that moment, and two overlapping looks, the numbers can be equal while the lists differ. The total is then wrong until the next look.
- **Accepted gap 2:** two lists with equal numbers can differ in what a bank still works on. An older one can then set `refund_pending` until the next look. That field only chooses what the daily run compares; no money, state or message depends on it.

## Done when

| Item | Command and result |
| --- | --- |
| 1 to 4, through `applySnapshot` and the real database | `pnpm test packages/server/test/tenant-payments`: 16 files, 642 passed. The cases are in `refunds.test.ts`, "two looks at one payment that overlap": three histories, each with the looks crossed or not and stored in both orders. Each checks total, state, both numbers, what the purpose and the admins were told, and that the next look changes nothing |
| 2, a refund of ours that is too large | "a refund of ours whose own look read an older list than the one stored ...": `refund_too_large`, nothing reserved, and the right amount goes through |
| 4, equal sums | the total is 400 either way, so the test tells the lists apart by `refund_pending` and the two numbers |
| a refund that fails still lowers the total | the existing tests of this pass unchanged ("the bank returns it" and others) |
| KWS20 | `node tools/kpi/payments.mjs --only KWS20 --histories 1000 --dry --gate`: exit 0, `never met: nothing`, `{"paidWithoutEffect":0,"effectWithoutPayment":0,"foreignAccount":0,"refundedBeyond":0,"wrongState":0}`, 219.3 s beside three other checks |
| typecheck, lint, check | `tws9-par.sh`: three times `ok` |
| full verify | `tws9-verify.sh TWS9S17`: `VERIFY-END exit 0 in 1415 s`; the diff outside `autobuild/` has the same md5 before and after |

## The race

I put the old rule back, with the new columns left in place, and ran `facts`, `apply` and `refunds`: 20 failed, 242 passed.

- `refunds.test.ts`, overlap: the six crossed cases (400 fails; 500 had failed and 300 is made; one fails and one of the same sum is made; each in both orders of storing), and the refund of ours that is too large. The six cases that are not crossed passed before too.
- `refunds.test.ts`, the walk: the new stop "9: one that began later is stored first, without it", six times.
- `apply.test.ts`: "what only grows is merged ...".
- `facts.test.ts`: six, among them "two lists of any history end as the later one has it" (864 pairs).

With the two numbers but still only the look that began last, 6 of the 16 selected tests failed: the three crossed histories stored in the right order, one in `apply` and two in `facts`.

## Tests changed in detail

- `facts.test.ts`: "comes from the latest look alone" expected a newer list to be dropped when its look began earlier, which is the second fault above. It now expects the list to count.
- `facts.test.ts`: the cases "a list read before the stored one" get their stored row from a real merge, because a row now needs its two numbers. The three old cases are kept and three were added. One other test got the number in its row.
- `apply.test.ts`: "what only grows ..." expected 0 given back from an early look that showed a refund of 100. It now expects 100, told once. That the dispute is not taken stays.
- `refunds.test.ts`: the stop "9: that look is dropped, and it is still asked" and the test "5: the look of the next try is dropped ..." made a look an older one through `merged_look_at` alone. That no longer drops a list that says more, so they also set `refunds_listed`. What they expect is unchanged. No order of looks leads to that state any more.
- `payments-tables.test.ts`, `payments-rig.ts` and `apply.test.ts` know the two columns; there is a new test of their checks.
- `provider.test.ts`: the new test of the second page.

Deviations:

- Refunds no longer depend on which look began last, except between equal lists. The brief names only the two numbers, but "stored in the right order" cannot hold without this. It replaces a TWS9S14 decision, and `docs/DECISIONS.md` says so.
- The six cases that are not crossed passed before the repair as well. They are there so that both orders of beginning are covered.

Search for existing code (rule 14): none, the change is specific to this product.

Skipped: nothing. No live check belongs to this step.
