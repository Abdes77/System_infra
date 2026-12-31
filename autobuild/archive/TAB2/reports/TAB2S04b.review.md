# TAB2S04b: review

## Found and changed

1. **Should fix: figures that no units could have added up to were stored without a word** (`packages/server/src/experiments/totals.ts`, `checkTotals`). The builder's report named some of them as "not refused, because the brief does not list it". The brief asks the reviewer where a wrong figure would be taken without a word, and this is the place: a reading adds the sources up (part 44 hands in one source per tenant), and after that the rules of the verdict cannot see that one source was wrong. If the sum itself is impossible, the whole test gets no verdict, long after the caller was told that all went well. Now refused as `invalid`, the whole call, in both homes:
   - `share`: `sum` or `squares` that are not `hits` (design P5; a value is 0 or 1): `not_hits`
   - `amount`: a `sum` with a part of a minor unit, for example whole euros instead of cents: `whole`
   - `amount`: more hits than the sum has minor units, or a sum without hits (also `n` 0): `impossible`
   - `amount`: `squares` below `sum² / n` or above `sum²`, with 1e-9 for rounding: `impossible`
   - `amount`: a `sum` above that of its `:uncut` row, the two totals mixed up: `above_uncut`

   A `rate` has none of these checks: only its `n` and `hits` are read, and design 10.3 (TADX) sends `squares` 0. The comment on `PutTotals` says what a caller must send. This is stricter than the list in the brief; recorded in `docs/DECISIONS.md`.

   Tests: nine more refusals in `packages/server/test/experiments/handed-totals.ts`, each alone behind good rows, run in both homes. "stores every digit" (`packages/server-admin/test/experiments/totals.test.ts`) handed in a share with the sum 0.1, which no share can have; that row is now one of the `rate` goal, with `squares` 0, so the test also shows that TADX's rows are taken. What it asserts about the digits is the same.

## Checked, no change needed

- Order and races: the test's row `for share`, then the advisory lock per (test, source), then `seq` read by a statement of its own; a new stage or the end takes `for update` and waits. Ten calls at once, a late lower `seq` and a test ending in the middle are tested against the database.
- The same day twice, a day corrected with the same `seq`, a lower `seq` after an empty call: right in both homes.
- Tenant: `mustBeAllowed` in `authorize`, all five statements carry the tenant as `$1`, B's test through A's `TenantDb` is `not_found`; one audit row and one outbox entry per change, no figure in either; a late message rolls its change back. TAB2S09 still reviews isolation independently.
- SQL: parameters only; `sum` and `squares` go in as text with every digit.
- The change to `measure.test.ts` (TAB2S03a) only waits for the counter; it asserts the same.
- No frozen contract file changed, nothing copied, no stub, no second copy of existing code.

## Left as it is, for later steps

- A call that sends only the new stage deletes the rows of the stages before ("set, not added"; the comment on `PutTotals` says so). TADX and part 44 must send every stage each time.
- Figures of a version for a stage in which it has no share are accepted: an outside platform may still show a dropped version for a while, and refusing them would refuse the whole day.
- `ads` and `ads ` (with a blank) are two sources and would both count. A caller uses an id as its source.

## Commands

- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: 24 files, 604 tests passed
- `node autobuild/steps/tab2-checks.mjs named ...` (the command of the brief): 20 tests passed, every asked name among them
- `pnpm test:split packages/server/test/experiments`: 13 files, 297 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
- The full `pnpm verify` was not run again after these changes: `autobuild/steps/TAB2-common.md`, "For every reviewer", leaves it to the next step's full run. The builder's recorded run (exit 0) is of the code before this review.
