STATUS: DONE

# TAS5S23 The store reads and deletes in bounds

Verify: exit 0 in 3138 s
(`pnpm verify`: 2639 files and 114558 tests passed, 34 files and 63 tests skipped; the run ended after the last change under `packages/`.)

## Done when

1. **`describe('openings in slices')`, at least 5 tests** - `pnpm test packages/server/test/share/expire.test.ts`: `Tests 24 passed (24)`, three times in a row. Its 5 tests:
   - a share with 10,001 openings goes in two runs; it stands after the first with 1 opening left; the first is committed with `openings: 10000` in its audit row and its event;
   - 9,999 openings go in one run with their share, 10,000 are a full slice;
   - with 1,000 shares due, the old address is emptied and the stuck share closed in the run whose slice was full;
   - openings of a share that stands (made before or after the ended one) and of another tenant stay;
   - two calls that wait for the same share at the same moment: 20,002 openings lose 10,000 each, 2 are left with the share; the next two calls remove the share once. Without the row lock this test fails (tried).
2. **The plan of the rule on old addresses** - same file, `the rule on old addresses is bounded by the time in its index`: takes the statement the job sent, explains it, and finds `created_at <` in the condition of `shared_screens_recipients_idx`. Without the new bound it fails: the planner takes `shared_screens_expiry_idx` (tried). A second test finds both statements on openings on `shared_screen_opens_pkey` with `share_id` in the condition.
3. **`store.test.ts`** - `reads the stored screen to open a share, never for a list, a lock or a close` looks at every statement sent by `listShares`, `endShare` (which begins with `lockShare`) and the close of `expireShares`; the control is the statement of `readShare`, which does name `screen`. "lists a person's own shares, newest first, ended ones too" compares with `readShare` less `screen`: the one case of today that changed, because the list no longer reads what nobody used.
4. **No other case of today edited** - `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`: `Test Files 16 passed (16)`, `Tests 457 passed (457)`. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3985 cases, 0 failed; ...)`.
5. **`pnpm verify`** - the line at the top. `--only typecheck`, `--only lint` and `--only check` exited 0 before it.

## Measured

On 1.8 million openings (100 shares, 200 people, 90 days; in a transaction that was rolled back) the end of a slice was found in about 60 ms and 10,000 openings were removed in 86 ms, before the planner had figures of the tenant. After `analyze` finding the end took as long (63 ms); the removal timed there took only 2,000 rows, so it is no measure of a slice.

## Notes

Deviations:
- In a run whose slice is **not** full, the fewer than 10,000 openings are not removed by a statement of their own first: they go with their shares, in the "small statement" that was there. The result, the commit and the counts are what the brief asks; no statement removes more than the slice.
- The run locks the shares past their end (`for update`) before it looks at their openings. The brief does not name a lock. Without it, two runs of one moment choose the same openings, the second removes none and would take the shares for cleared.
- The openings of a slice are removed as a range of the primary key up to the 10,000th one, not as a list. A first version that joined with a list ran over 5 minutes on 300,000 rows without the planner's figures of the tenant; I stopped it.
- The rules on old addresses and stuck shares are now read with their whole slice and cut down in the commit, because only there it is known whether the slice of openings was full.
- `packages/server/test/share/support.ts` is not under "Owns": it got one helper, `watched` (the statements a run sends), which both suites use.
- `share/send.ts` needed no change: it reads its share with `readShare` and uses the screen, so `ShareRow` stays its type. The type without the screen is called `ShareFacts`.

The three lines of the brief and two of my own choices are in `docs/DECISIONS.md`.

Rule 14: no search; everything here is specific to this product or small glue.

Reuse: `commitChange`, `changeOrAnswer`, `writeEnd`, `endedRecipients` and the helpers of the share suites (`inTenant`, `holding`, `opensOf`, `shareTenant`).

Skipped: none.
