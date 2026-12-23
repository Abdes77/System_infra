# The money model, exactly (read by TLFKS02b and TLFKS09)

Decided in the plan where design 4.3 leaves it open. Types: `packages/finder/src/types.ts` (`ShareState`, `ShareEvent`, `GrantFacts`, `ShareRefusal`).

```ts
export function emptyShare(month: string): ShareState;          // phase 'open', all amounts 0, no holds
export function shareStep(state: ShareState, event: ShareEvent): { state: ShareState; refused: ShareRefusal | null };
export function guardView(states: readonly ShareState[], months: readonly string[],
  paidDays: Readonly<Record<string, number>>, isOn: boolean): { claimedMinor: number; openMinor: number };
```

A `ShareState` is one row: one tenant, one UTC month. `used` = `reserved + charged`. Written `P W G R C B` = planned, wanted, granted, reserved, charged, booked.

**Always true, after every event:** no amount below 0; `B ≤ C`; `R + C ≤ G ≤ W ≤ P`; `R` and `C` are the sums of their holds; a refused event returns the very same state object. In phase `closed`: `R = 0`, `B = C = G = W = P`. In `stopped` and `closing`: `R + C = G = W = P`. **The room `G − R − C` rises through `grant` alone**, the only event that asks the bounds upwards.

**Which refusal, first match wins:** (1) `bad_amount`: an amount is not a safe integer of 0 or more (`receivedMinor` may be negative; `priceMinor` below 1 is not this, see `hold`). (2) phase, in the table. (3) `not_paid`: `paid`, `grant`, `hold` with `paidDays` 0. (4) `unknown`: `grant` with `accountsMinor` or `committedMinor` null (a fall is never refused for this, see the table). (5) the event's own.

| Event | Phase `open` | `stopped` | `closing` | `closed` |
| --- | --- | --- | --- | --- |
| `plan` | below W: `P = W = max(planned, used)`, `G = min(G, W)`. Else only `P = planned` | `planned` above 0 (a new start): the same, and phase `open`. 0: no change, not refused | `closed` | `closed` |
| `paid` | `P = max(planned, used)`, `W = max(min(wanted, planned), used)`, `G = min(G, W)` | `not_running`: money that comes in starts nothing; a new start sends `plan` first | `closed` | `closed` |
| `want` | `W = max(W, min(wanted, P))`: never lowers, never refused for being too high | `not_running` | `closed` | `closed` |
| `month_turned` | `P = W = max(planned, used)`, `G = min(G, W)` | `not_running` | `closed` | `closed` |
| `grant` | `G = max(used, min(W, b1, b2))` | `not_running` | `closed` | `closed` |
| `funds_fell`, `budget_fell`, `ceiling_fell` | `G = max(used, min(G, b1, b2))`; with `paidDays` 0, or `accountsMinor` or `committedMinor` null: `G = used`. Never raises, never refused as unknown. P and W stay | no change, not refused | the same | the same |
| `hold` | below | `not_running` | `closed` | `closed` |
| `charge`, `release`, `lose` | below | below, and after `release` and `lose`: `P = W = G = used` | the same as `stopped`, then the end of closing | `no_hold`, or no change when repeated |
| `book` | `B += minor`; more than `C − B`: `above_charged` | the same | the same, then the end of closing | `minor` 0: no change; else `above_charged` |
| `stop` | `P = W = G = used`, phase `stopped` | no change | no change | no change |
| `close` | `P = W = G = used`, phase `closing`, then the end of closing | the same | no change | no change |

**The end of closing:** a row in `closing` with `R = 0` and `B = C` becomes `closed` at once. So a row whose last hold was charged stays until that charge is booked: "a closed month counts 0", and an unbooked charge in a closed month would be seen by nobody.

**The bounds** (whole amounts, not additions; may be negative):
`b1 = min(budget, ceiling) − accounts` (no ceiling: the budget); `b2 = booked + received − committed − othersOpen`, `booked` being this row's.

**`hold`:** the approach's hold is `reserved`: no change, not refused (also at another price). `charged`: `already_charged`; `lost`: `already_lost`. None, or `released`: price below 1 → `price_not_set`; `price > G − C − R` → `share_used`; else `R += price` and the hold is `reserved` with this price.
**`charge`:** `reserved` → `charged`, `R −= m`, `C += m`. Repeated: no change. Else `no_hold`.
**`release`:** `reserved` → `released`, `R −= m` **and `G −= m`** (W and P stay in phase `open`): the money may have been taken away by a fall or a lowering while it was held, so it comes back only through the next `grant`. The cost: a letter tried again may get `share_used` until then, but only when the share is exhausted. Repeated: no change. `charged`: `already_charged`. `lost`: `already_lost`. None: `no_hold`.
**`lose`:** as `release`, with `G −= m`, to `lost`. Repeated: no change. `charged`: `already_charged`. `released` or none: `no_hold`.

**The caller sends the present `plan` before each `grant`:** after a lowering below what was held, W still stands at the old `used`, and a `grant` alone would fill it again.

**`guardView`.** `newest` = `W` of the row with the latest month, whatever its phase; no row: 0. (A closed row's W is only what was used, so the new month's row is made in the transaction that closes the old one, as design 4.3 says.)

- `claimedMinor` = the highest over `months` of: row not `closed`: `max(W, G)`; `closed`: 0; no row: `newest`. An empty list: 0.
- `openMinor` = the sum over the rows that are not `closed` of: in a month with paid days `max(P, W, G) − B`, else `used − B`; plus `newest` for each month of `paidDays` above 0 that has no row. **`paidDays` holds every month that has a row not closed, and the present and the next month**; so a month without a row can only be one of these two. The old month's share is thus kept until 12:00 UTC on the first.
- `isOn` false: claimed = the highest `used` over `months` (closed or no row: 0); open = the sum of `used − B` over the rows that are not closed; months without a row count nothing.
- The 24 hours of the pending share are not in the model; TLFM adds them on top.

**Numbers worked through** (all in minor units; budget 1,000, no ceiling, unless said):

1. Received 1,000, accounts 500, committed 500, others 0, booked 0; W 400, G 300: b1 500, b2 500 → 400. Again → 400, on every later day.
2. The same after 250 were charged and booked: received is now 750, b2 = 250 + 750 − 500 = 500 → still 400. Who forgets `booked` gets 250; who treats the bound as an addition gets more than 400 or less, by day.
3. Ceiling 800, accounts 500, W 400, G 0: b1 = 300 → 300.
4. Others keep 200 open, W 400: b2 = 300 → 300.
5. Budget falls to 600, accounts 500, R 50, C 120, G 400: b1 = 100 → G = 170, not 100. Then a hold of 1 → `share_used`. The hold of 50 released: R 0, G 120; a new hold of 50 → `share_used`; a `grant` with the same facts: b1 = 100 → G 120.
6. No account: accounts 0, committed 0; received 400, W 400 → 400.
7. January `P W G R C B` = 400 400 400 0 380 360, paid, and paid February 600 400 0 0 0 0: open = 40 + 600 = 640; claimed for both months 400. With February unpaid: open = 40, claimed still 400.
8. February paid and without a row, January as above: open = 40 + 400 = 440, claimed 400.
9. January 400 400 400 10 20 20, `close`: `closing`, 30 30 30, open 10, claimed 30. The hold charged: C 30, still `closing`, open 10. Booked 10: `closed`, open 0, claimed 0. Released instead: 20 20 20, `closed` at once.
10. A booking of m lowers `receivedMinor` and `openMinor` by m each: received − open does not move.
11. Row 400 400 400 30 100 60, `stop`: 130 130 130, open 70. The hold released: 100 100 100, open 40. `plan` 400 opens it again: P 400, W 100 until `want`.
12. 1 February, 06:00 UTC: January 400 400 400 0 380 360, open and paid (`paidDays` 31), no other month paid, no other row: open = 40, not 20.
13. `othersOpen` for February's grant: January as in 12, February 400 400 0 0 0 0, both paid. `guardView([January], …, paidDays without February)` = 40 → b2 = 0 + 1,000 − 500 − 40 = 460 → G 400. With February left in `paidDays` it would be 440 → b2 = 60, and February would wait for ever.
14. Row 400 400 400 50 100 100, `plan` 0: 150 150 150. The hold released: P 150, W 150, G 100. A hold of 50 → `share_used`. `plan` 0 again: 100 100 100, so the next `grant` gives nothing.
15. Row 400 400 400 30 100 100, `funds_fell` with `committedMinor` null: G 130, not refused; P and W stay 400.
16. Stopped row 100 100 100 0 100 100: `paid` 400 400 → `not_running`; `plan` 0 → no change, still `stopped`; `plan` 400 → `open`, 400 100 100 (W rises with `want`).
