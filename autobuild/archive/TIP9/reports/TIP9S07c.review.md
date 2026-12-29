# TIP9S07c: review

No changes needed.

## What I checked

- **The eleven points against the diff.** Each is done, and the report's line for each names the right case. The
  points marked "found done" (part of 2 and of 8) are indeed in the review of TIP9S07b.
- **Planted faults of my own**, in a scratch test that is removed again:

  | Fault or harness | Result |
  |---|---|
  | `unitSales` by first day; by the unit asked | the new order case fails, both times |
  | `unitCostEntries` by day; by the unit asked | the new order case fails, both times |
  | margin of the old sale's price while on sale again | the case of point 10 fails, with five others |
  | a second hold that answers with the first one | the new case with two holds fails |
  | `bringInUnits` that writes 200 rows and then refuses | `D26 at most 200 units: bringInUnits` fails |
  | the fields TIP3 writes are all `null` | every `unit` and `checks` case passes |
  | the events of costs, prices and sales are missing | every `unit` and `checks` case passes |
  | holds that throw | every `unit` and `money` case passes |

- **The repair of the stand-in** (order across units): the noted order is part of the data, so it follows
  `snapshot`, `restore` and an undone change; the extra steps of the counter do not change which sale is waiting.
- **The decision lines** agree with each other, with the stand-in and with design part 48 (D19, D21, D22, 10.2).
- **Security:** `unitHolder` and `unitHolders` are both held to `{ kind: 'unknown' }` when either holder field is
  hidden. Only the stand-in and the suite changed; no server code did.
- No rule file, `src/types.ts`, `src/api.ts` or frozen contract file changed, nothing was copied from elsewhere, no
  dependency was added, and no test was weakened.

## Seen and left (low)

- `unitHoldings` asked for several units is "oldest first" in 10.2, and the stand-in sorts across all of them. No
  case holds that: an answer grouped by unit passes. The brief asks for order cases on costs and sales only, and the
  sentence can be read per unit. TIP2 should settle it.
- The stand-in's harness also accepts the required field by its key in `profile.fields`, where the server would
  not. No case passes it to `receiveUnit` by key.

## Commands

- `node tools/db/ensure.mjs && pnpm vitest run packages/units`: 19 files, 782 tests passed, none skipped, 3.2 s. The
  reversed order is one of these tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not repeated, as the brief says. The builder's report has `Verify: exit 0`, and this
  review changed no code after it. I did not see the log of that run.
