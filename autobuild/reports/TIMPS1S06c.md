STATUS: DONE

# TIMPS1S06c · Writing staging

Verify: exit 0 in 1787 s
Added to verify: 9.6 s

The two lines above are those of the review's run, after its change of code (the build's own: 1682 s, 7.7 s). In both runs: `Test Files 1637 passed | 26 skipped (1663)`, `Tests 65778 passed | 48 skipped (65826)`.
A run before it I stopped myself after 105 s, to correct a type error in `support.ts` that no phase checks. Copy: `.tmp/timps1-verify-TIMPS1S06c.json`.

## Done when

1. `pnpm test packages/server/test/intake/stage.test.ts packages/server/test/intake/collect-job.test.ts`: `Test Files 2 passed (2)`, `Tests 51 passed (51)`.
   Through the real job with the made-up collector (`tablesCollector`): pages, one repeated, a pause, going on, read again; every row once, with
   `places` and short rows. A reading of 7 commits is killed after each of them in turn, with the same end every time.
2. In `stage.test.ts` as well: the same name; a new name with a known signature; the same with `bySignature` false; two tables of one signature; a number
   that a staged row or a ledger row still names; a column that grew; a wrong order and a missing column refused; both limits at the edge, one
   over, and with replaced rows and tables; NUL and broken pairs; a cancelled run (all four functions); two calls at once; a table marked
   `stale` while it is read; 20,000 old rows over two commits; what the log and errors hold.
3. `node autobuild/steps/timps1-gate.mjs cases 1`: `timps1-gate cases: ok`, exit 0. `fences`: ok.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Also run: `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/sweep.slow.test.ts`, because `deleteRows` moved: `Tests 4 passed (4)`.

Measured once (test not kept), 250,000 rows of 10 cells with 20 characters each, with ids, table statistics taken before the rows were written:
a page of 5,000 rows 110 to 260 ms; a page that comes again 232 ms; `endObject` 16 ms; emptying 13 commits of at most 114 ms.
`bytes` was 60,000,000.

## Built

- `packages/server/src/intake/stage.ts`: `beginObject`, `stagePage`, `endObject`, `addSourceInfo`.
- `packages/server/src/intake/store.ts`: `touchStaging` (locks the project, clears the preview, asks for the active run) and `deleteRows` (moved).
- `packages/server/test/intake/support.ts`: `tablesCollector`. Seven `- TIMPS1S06c:` lines in docs/DECISIONS.md.

Rule 14: `detectColumns`, `tableSignature` and `signatureHash` are those of `@erp/intake`. The rest is specific to this platform, so nothing was searched or copied.
Rule 16: no screen left out.

Deviations:

- While old rows are left (`done: false`) a table is `stale`, not `staging`; it becomes `staging` with the last commit. Otherwise a run that ends
  in between would leave half a table that a call with `empty: false` could take for a whole one. `rows` and `bytes` stay until that last commit, so
  they are not in step during the emptying; the limit then counts too much, never too little.
- A `stale` table is emptied also with `empty: false`. `intake_keys` go with the rows; rows and keys together are 20,000 a commit.
- `stagePage` also answers `cleaned`, the count the brief asks for. `rows` and `bytes` are what the table holds after the page.
- A page is one statement of up to 5,000 rows, with arrays, so that it is measured and written together (the design says 1,000 a statement).
- Files outside "Owns": `collect.ts` and `jobs/intake-collect.ts` (`CollectSlice.limits`, one line each and an import: the brief says the collect job
  reads the limits), `jobs/intake-sweep.ts` (`deleteRows` taken out and imported, code unchanged).
- A half of a surrogate pair becomes U+FFFD, which is what `toWellFormed` does; it is not removed.

Skipped: none.

For S06d:

- `bySignature` cannot know which tables the same collect already wrote: a second table with the same columns and a new name would take the first
  one's key and replace its rows. S06d's rule against that needs one more argument of `beginObject` (the keys already taken).
- The limits are in `slice.limits`. The size of a page is up to the collector: 5,000 rows of very long cells may not fit the 5 s of a transaction.
- `object_stale` from `stagePage`, or `{ state: 'stale' }` from `endObject`: begin the table again and read it from its first row.
