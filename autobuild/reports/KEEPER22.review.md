# KEEPER22 review (commit ed69269223)

Verdict: approved. No findings.

- **`packages/server/test/billing/webhooks.test.ts`:** proves a little more. The list cut short still has to throw
  and leave the clock running; now the same event has to be taken again after that failure (so its claim was given
  back), and end the clock. Nothing the old second event proved is lost.
- **`packages/ads-wire-tiktok/test/results.test.ts`:** proves the same. Only the text of the working folder leaves the
  stack; the message, the cause and the rest of the stack are searched as before, and "finds one that is there" still
  proves the search.
- **`packages/server-admin/test/restore/swap.test.ts`, the comment in `storeFirstLast`:** true for PostgreSQL. `onTenant`
  is one transaction. Each update writes a new row version, HOT or not, and a version replaced by a transaction still
  open can be neither pruned nor vacuumed, so no place comes back. Room left by older dead rows can be used on the way,
  but it is finite. Tried on a temporary table (first row on page 0, second on page 3, the rest vacuumed): 47 writings
  in one transaction took 47 different places before the row lay behind, so 10 were too few; 60 writings in
  transactions of their own used only 12 places. `rt_invoice` had 4 pages when looked at. If 500 do not do, it still throws.
- **What the cases compare:** not disturbed. `before` is read after `storeFirstLast` has committed, and it reads the
  live version only (xmin, hash, text), which is one version with one xmin after 1 or 500 writings. The one trigger
  of the table is a BEFORE guard. What stays is dead versions, which no comparison sees.
- Run, each alone, all pass: webhooks (46), tiktok results (68), swap (the 4 cases of this group; the other 28 not
  run). Not run: `pnpm verify`.
- Frozen contract files changed: none.
