# Review of TADCS09b

One problem, mended. `cursor.ts` needed no change.

## 1. The stricter choice went too far (medium, mended)

The builder withheld `qualified` from every sale with a win before `startedAt` anywhere in its history.

- **Right, kept:** last won before the switch, then opened again as good. Q41.1705: an old customer whose record is edited
  "stays unknown". Still no result, `before_start`, although the brief's letter gives a `qualified` here.
- **Wrong, changed:** won before the switch and **won anew after it**. Its `won_at` is the newest win, so Q41.1705 takes the
  sale. Q41.1709 gives a sale never qualified by its history both rows, and default 7 gives both to one qualified after
  `started_at` by a person. The builder sent `won` alone, so a platform that bids by `qualified` lost a real sale.
- **The rule now** (`moment.ts`): when the newest win is before `startedAt`, no result, `before_start`; otherwise each kind is
  judged by its own entry. Good before the switch and won anew after it still gives only `won`.
- **Tests** (`moment.test.ts`): the builder's row "a customer from before the switch who buys again" expected `won` alone. It
  was wrong by Q41.1709 and now expects both. Four rows added: opened again with more steps; good and won anew after the switch;
  good and won before and won anew; a made-up instant one second before `startedAt` (default 7, not tested before).

Changed after the full run: `packages/server/src/advertising/results/moment.ts`,
`packages/server/test/advertising/results/moment.test.ts`

Lines for docs/DECISIONS.md (this replaces the **first** line in the builder's report; its other two stand):
- TADCS09b: a sale whose newest win is before `started_at` gets no result, also when it is opened again as good (counted `before_start`; Q41.1705, an old customer stays unknown); won anew after `started_at` it gets what its history gives any sale (Q41.1709, default 7).

The first point under `Deviations:` in the builder's report is likewise out of date.

## 2. For TADCS09d (not a fault of this step)

- `checked_at` becomes `since` of the pass after a gap, and records with an older `updatedAt` are passed over. `updated_at` is
  the start of the writing transaction (`now()`), so a write that was still open at the last read before a gap can carry a time
  before `checked_at` and be lost to both feed and pass. Store `checked_at` some minutes earlier than the read, more than the
  longest write transaction. Not changed here: brief and frozen cases fix `since` as the stored `checked_at`.
- Move `checked_at` only when `more` is false. After 20 reads that still overflow, the feed was not read up to now.

## 3. Checked and left

- Reads: overflow, a transaction that fills a read, a cursor above the horizon, `bigint` throughout: no sequence skips a row
  without `stuck`. The generated feeds assert this at every read and count both sorts.
- The pass: exactly 10,000 (`all`), one more (`cut`), a second gap, the cause `binding`.
- An old customer imported as won and later made good by hand gets `qualified`: Q41.1705 asks the entry that set **this** kind.
- Now won with no readable win: nothing, `no_time`, also when a `qualified` entry is readable. The brief says "no result".
- No frozen file changed, nothing copied, no secret, no I/O, no stub.

## 4. Commands, all after the change

- `tadc-checks.mjs tests` on both files: `Tests 72 passed (72)`, ok. `free`, `attacks TADCS09b`, `scope TADCS09b`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The session was cut off after typecheck;
  lint and check were run again from the start on the same files.
- The full `pnpm verify` was not run (TADC-common section 1).
