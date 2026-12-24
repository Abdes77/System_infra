STATUS: DONE

Verify: exit 0 in 935 s (1578 test files, 60423 tests)

**That run is from before the repair below, so it no longer counts for this code**: `verified TADSS22a` fails until the orchestrator's new full run. I did not start one, on its order. Built in lane 3, reviewed there (four faults repaired, see `TADSS22a.review.md`), then repaired once more in the main checkout.

**Repair after the gate.** `keep.test.ts` "keeps the sum of archive and rows at every slice" ran over 5 s in the gate. While the statistics said that `ads_figures` is empty, PostgreSQL computed the slice again for each row. Every statement of both files was then run on 5,000 rows of one tenant (plans: 5,000, half of them ended) with the statistics of an empty table; "runs" is how often the busiest node of the plan ran:

| Statement | Before | Now |
| --- | --- | --- |
| `clearFigures`, one slice | 5,000 runs, 9,994 ms | 1 run, 17 ms or less |
| `clearReads` | 5,000 runs, 4,744 ms | 1 run, 21 ms or less |
| `completeRead`, account missing | 3,576 runs, 2,656 ms | 1 run, 37 ms or less |
| `completeRead`, unknown campaigns | 5,000 runs, 2,640 ms | 1 run, 37 ms or less |
| `clearChanges` | failed: over the 10 s of a transaction | 1 run, 21 ms |
| `clearPlans`, count of versions | 1,000 runs, 3 ms (by index) | 1 run, 21 ms or less |
| the upsert of `storePage`, the zeroing, `accountSpent` | linear already | 30, 37 and 11 ms; not changed |

("or less": below the slowest three that were printed.) The row of 0 for a quiet day also looked up once per day; it is repaired too. With statistics taken after the rows were written, every statement also has 1 run. The slice is now computed once and deleted by `ctid` (figures, readings) or by an array of ids (changes); each "not there" is an uncorrelated, hashed `not in`. The `ctid` stays right because every writer of figures locks the account first; for readings the rows are locked in the same statement.

`test/advertising/linear.test.ts` proves it without a stopwatch. It runs the real statements under `explain analyze` with index scans, hash and merge joins off, and no node may run more than twice; a planted lookup per row is found. It fails on the old code of each: figures, changes, readings, plans, and the three of `completeRead`. No setting of the database was changed: `set local` inside a savepoint only.

Done when (in the main checkout, after the repair):

- **The cleaning leaves a change in flight, an old applied create of a living object, and the changes of a running plan.** `keep.test.ts`, "leaves what is in flight, not ended, too young, of a plan that runs, or of a living object": 17 changes stay, 8 go. "waits for the lock of the tenant": an object that comes back to life while the cleaning waits keeps its change.
- **`figures-store.test.ts`**: in one go; stopped and resumed (also between the last page and the end); taken over after the lease; two workers; a day that lost a row; a correction; 20 broken figures (A6-2); a half reading; the daily reading of 10:00 after the watch of 10:05 (A6-8); five dead days (A7-9); TikTok without level `account`; an account connected on the 20th; 10^15 clicks (A6-3); tenant B.
- **`keep.test.ts`**: archive plus rows is the same after each of 5 slices over 4,693 old rows; two cleanings at once; the staff role is refused; versions go with their plan; `accountSpent` with a day missing, without a campaign, over archive and rows; only `core/keep.ts` deletes from a `tenant.ads_*` table.
- **`tads-checks.mjs tests`** with both files and `linear.test.ts`: `Tests 41 passed (41)`, ok, with the statistics of empty tables (`vacuum analyze`) and again after `analyze`. The slowest test takes 0.35 s.
- **`tads-checks.mjs free`, `scope`, `attacks --step TADSS22a`**: `ok` each.
- **`node autobuild/steps/phases.mjs`**: typecheck, lint and check exit 0 each.
- **`pnpm test packages/server/test/advertising`** (holds the check for wrong ways to read time): `Test Files 20 passed (20)`, `Tests 540 passed (540)`.

**Do the tests bite?** Before the review, 29 changes to the two files, one at a time, each put back: 26 were caught at once. Of the other three:
- without `lockSettings` in the cleaning: a test was added, now caught;
- without the kind in the search for a create's object: a case was added, now caught;
- a cast through `text` in the comparison of the lease made no difference, so the cast was removed.

Rule 14: no search made; this is platform code of our own. Used what exists: `commitChange`, `lockSettings`, `core/clock.ts`, `checkedMinor`, the factories of `packages/db/test/tenant-rows.ts`, the helpers of `limits/setup.ts`. No package added, nothing copied.

Deviations: eight; the first five are also lines in `docs/DECISIONS.md`
- **A row of 0 at level `account`.** A complete reading of that level writes 0 for a day of its span the platform gave no row for. Meta gives none for a day without delivery, and `accountSpent` would then be null after every quiet day. If a campaign spent on such a day, the reading fails with `account_missing` and nothing becomes 0. For TADSS22b: "level `account` missing for one day leaves the reading incomplete" holds for days with spending, not for quiet ones.
- **`accountSpent(on, accountId, now)` takes `now`**; the brief has two arguments. Without it a day cleared into the archive looks like a day nobody read. TADSS09b, 13b and 16 must pass it.
- **`storePage` has a fourth argument**, the cursor of the next page (null: the level ends). The cursor in `ads_reads` also holds `pages`, which `readPages` wants back.
- A reading may begin at most 24 months back (`RangeError`), so that a cleared day never gets rows again. `complete_at` is the start of the last complete reading.
- An applied create whose object is not in the mirror stays. Keywords count as gone with their ad group. `proposed`, `waiting` and `ready` changes are never deleted, whatever their age.
- Two functions the brief does not name: `stopRead` gives the lease back, `failRead` ends a reading with a code. `storePage` needs the second itself; without the first every stop waits 5 minutes for the lease.
- `packages/server/test/advertising/linear.test.ts` is a new test file, not under "Owns".
- `accounts/rows.ts`, listed under "Read", does not exist in this checkout; the account is read here directly. `test/advertising/figures-setup.ts` is a new helper, not under "Owns".

For the reviewer:
- A row that only an older reading had is stored after a newer one completed (A6-8 asks for it). Its `read_at` is then earlier than `figures_read_at`. It can only add spending, until the next complete reading of that day.
- Since the review a reading never starts after its lease was taken by the database's clock (`notAfter` in `core/clock.ts`).
- `clearOld` still sorts all old figures of the tenant for each slice of 1,000: linear per slice, not over the whole clearing.
- Two rows of one page for the same day and id with different numbers fail the reading (`figure_twice`); in two pages the later one wins.
- Locks: settings (cleaning only), account, `ads_reads`, figures.

Provides: `sync/figures-store.ts` and `core/keep.ts`, with these exports:
- `beginRead(db, actor, { accountId, kind: 'watch' | 'daily' | 'corrections', from, to, levels, now }): Promise<FiguresRead | null>`; null: another worker has it. Throws for an account that is unknown or has no `external_id`.
- `storePage(tx, read, figures: readonly WireFigure[], next: string | null): Promise<{ state: 'stored', read } | { state: 'failed', code } | null>`. Go on with the `read` it answers; null: no longer ours. **Commit on `failed` too**: it wrote the failure.
- `completeRead(tx, read, { judgedFrom, mustStartBy, levelsNeeded }): Promise<{ state: 'complete', moved, unknownCampaigns } | { state: 'failed', code } | null>`; it throws when `read.level` is not null.
- `stopRead(tx, read): Promise<boolean>`, `failRead(tx, read, code): Promise<{ state: 'failed', code } | null>`
- `accountSpent(on: TenantDb | TenantReadTx | TenantWriteTx, accountId, now): Promise<number | null>`
- `clearOld(db, actor, { now }): Promise<{ more: boolean }>`, one transaction a call; `KEEP_MONTHS`
- Types `FiguresRead`, `FiguresKind`, `FigureLevel`, `StoredPage`, `CompletedRead`. The lease is 5 minutes and is renewed by each page.
- Codes in `last_error`: `figure_level`, `figure_day`, `figure_id`, `figure_amount`, `figure_twice`, `account_missing`.
- Audit actions `advertising.figures.read` and `advertising.keep`; events `advertising.figures.changed` and `advertising.keep.changed`.

Size: 706 lines of code + 1,308 of tests in the files of this step (without what the review changed in `core/clock.ts` and its test). There is no clean cut.

Skipped: only the new full `pnpm verify`, as said above. No live check, no screen, no new attack case (the brief names none).
