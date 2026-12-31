# Review of TAS5S23

No changes needed.

Nothing under `packages/` or anywhere else is changed by this review, so the full `pnpm verify` was not run again: the line `Verify: exit 0 in 3138 s`
in the step's report is the builder's, not mine. What I ran is listed under "Commands".

## Found and left as it is

- **Minor, no test.** The step moved the cut that lets stuck shares share the slice of 1,000 with the shares that go
  (`due.close.slice(0, SHARES_EXPIRE_SLICE - remove.length)`). Without that cut all 71 tests of `expire.test.ts` and `store.test.ts` still pass; the same
  cut for old addresses does have a test. The code reads right, no "Done when" item names it, and the worst case is 100 shares more in one run.
- **Minor, by the brief.** An ended share keeps its own note and addresses until its openings are gone, because the rule on old addresses looks only at shares
  that stand. At 10,000 openings a run and one second between runs that is minutes, also for 1.8 million openings.
- **Minor.** Before the planner has figures of the tenant, the removal starts at the tenant's first opening and filters by share, so it can also read openings
  of older shares that stand. Links all live 90 days and only links are opened, so a share made before an ended one has nearly always ended too.

## Checked

- **The slice.** Shares are locked in the order of their ids, the 10,000th opening is found in that order, and the range up to it is removed only for shares
  that are due. The text order of an id used in the code is the order PostgreSQL uses.
- **Races.** A second run waits for the row locks and then counts anew. `noteOpen` takes a key lock on the share, so no opening appears between the count
  and the removal, and none is left without its share.
- **Counts and "more".** The same as before when the slice was not full; `openings` appears only in a run whose slice was full, and that run is committed.
  A job may ask for `again` without a limit.
- **Plans**, on 810,000 openings of 3 of 1,000 due shares, rolled back, before and after `analyze`: the end of a slice took 11 and 14 ms, the
  removal of 10,000 openings 32 and 21 ms, all through `shared_screen_opens_pkey`.
- **The index of the old addresses.** The planner takes `shared_screens_recipients_idx` with `created_at` in its condition also beside 300, 3,000 and 20,000
  shares of other tenants, so the test does not depend on what other suites left in the table.
- **Without the screen.** `ShareFacts` has no member `screen`; `readShare` and `openableShare` are the only readers of it. `send.ts` needs it.
- **Tests that prove something.** Each of these changes to the source, made for the try only and put back, turned a test red: the removal not limited to due
  shares; old addresses not cut to the slice; a full slice not answering "more"; a close that reads the screen.
- One case of today is changed, the one the brief names. No protected or frozen path is changed. `test/share/support.ts` is outside "Owns"; its one new
  helper is used by both suites. No address, title or note is in an audit row, event or error text. No file was copied, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`: 16 files, 457 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 3985 cases, 0 failed.
- `node tools/verify.mjs --only typecheck` (0.6 s, so most likely answered from its cache), `--only lint`, `--only check`: each exit 0.
