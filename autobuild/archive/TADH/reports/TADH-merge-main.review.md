# TADH: review of the merge of main (2d45ccf3b)

Verify: exit 0

The conflict resolutions are right. The cause of the scan in migration 4100 was **not** closed; it is repaired here.

## Findings

1. **Medium (a scan under a lock; TADHS06, third repair incomplete), fixed.** `platform_api.ads_pace_take` could
   still read every bucket and every tenant of the current window while it holds the bucket's lock. Switching
   `enable_seqscan` and `enable_sort` off stops scans of the whole table, not the choice between two indexes. The
   `select ... for update` and the `update` of the bucket row, and the same two of the tenant row, name their row by the
   primary key, but `window_start = ...` also fits `ads_pace_window_idx (window_start)` and its twin. When the
   statistics know each window once (the usual state with windows of a second), both look like one row, and
   PostgreSQL often takes the window index.
   - Measured on tables of their own in a scratch database, 864 combinations: nine states of the statistics (never
     analysed, empty, one row, unique windows, one window, old windows, swollen indexes), four loads, plans made
     before or after the load, `auto`, generic and custom plans, two page costs, nested loop on and off. Merged function: 272
     combinations read 5,003 to 10,043 rows. Repaired: none more than 44, of which 40 are the old windows to delete.
   - Repair: the two window indexes are on `(window_start at time zone 'UTC')`, and only the clean-up names that
     expression. Each statement now has one index it can use, so statistics and cached plans have nothing left to
     choose. The two settings stay: they are what rules out the scan of the whole table.
2. **Low (the same cause), fixed.** `ads_hold_put` read all stops while it holds the account's row (5,000 of 5,000, plan
   made on a small table), and `ads_alarm_note` read all of `platform.tenants` to lock one tenant. Both now switch
   `enable_seqscan` off for that read too and put it back, also on the early return for an unknown tenant.

Not changed, for information:
- `ads_hold_clear` and `ads_hold_get` have no such setting. They are plain SQL functions of one statement; `ads_hold_get`
  takes no lock. Not measured.
- Deleted windows stay in the index until a vacuum. While a very long transaction is open anywhere in the database, the
  clean-up has to step over them. That follows from deleting in the same call, as the brief asks; no plan changes it. Not
  measured.

## How the plan is forced: side effects

- Settings: the caller's values were back after a plain call, after its own `set local` and `set` in the same
  transaction, after an error rolled back to a savepoint, after an error caught in PL/pgSQL, and after a rollback.
- Privileges: owner, `security definer`, `search_path` (its only setting) and grants are unchanged; `ads-pace.test.ts`
  and `client-functions.test.ts` check them.
- Concurrency: the order of the locks, `skip locked` and the limit of 100 are unchanged. The cases of 50 takers, of
  opposite order and of a locked old window pass.
- The expression is safe: UTC has no clock change, so its order is the order of `window_start`.

## Merge resolutions

- Every file both sides changed (28) was compared line by line with base plus both changes. The only differences are
  joined titles and comments, the joined key filters of `testing.ts` and `support.ts`, the K1 reading, the new
  DECISIONS line, and `CHAIN_E.md`, which is main's version. `print.test.ts` is the same on both sides.
- Every file only one side changed is that side's version, except 4100 and its test.
- Read closely: `client-functions.test.ts` (five `portal_domain_*`, ten `ads_*`), `audit.ts` (read-only list, redacted
  input), `procedures/index.ts`, `outside.ts`, `delete.ts`, `export-delete.test.ts`, the staff contract, `features.ts`. Nothing
  is lost, no list is shorter, nothing is loosened.
- Frozen contract files: this review changed none, and the merge holds main's versions; the track changed none.

## Changed files

- `packages/db/migrations/platform/4100_ads_pace.sql`, corrected in place; `packages/db/src/schema/platform.ts` (the two
  indexes)
- `packages/db/test/ads-pace.test.ts`: four new cases, no old one changed. All four were red on a freshly built
  database with the merged 4100 (5,009 to 10,050 rows against a limit of 2,500) and are green now. The custom-plan case
  is red on the old file on a fresh database only: a second run there passed it, because the two indexes then cost
  about the same.
- `docs/DECISIONS.md`: one line at the end

The five local databases were dropped and built again; no hosted one was touched.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/db/test/ads-pace.test.ts`, three times | 45 of 45 |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 |
| `pnpm verify`, nothing beside it (`.tmp/verify-TADH-merge-review.log`) | exit 0 in 1,485 s: 1,481 files, 56,245 tests passed, 48 skipped, as in the merge's own run |

`pnpm kpi:k1 --gate` was not run again: the isolation suites ran inside verify, and no table, procedure or job was added.
