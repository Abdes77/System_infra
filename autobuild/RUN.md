# Track TAS5: where the run stands (25 December 2026, 02:40 UTC, chain F)

Chain F builds this track on `claude/final-build-tas5-f`. Main b069e2035 is merged and reviewed. 11 of 25 steps are done.

- **Rescue of TAS5S11r** (03:35 UTC): it is built, but the merge of main brought the register `packages/records/test/owner/callers.test.ts`, which lacks this
  track's two files and is protected for it. The reviewed step **TAS5S11m** completes the register first; then S11r starts from `autobuild/failed/TAS5S11r.patch`
  and `TAS5S11r.decisions.txt` with a brief that also answers the independent reading of `sharedGet`.
- **After S11r is done** and no step is open: install `autobuild/wip/plan-draft-2/install-2` (its COMMANDS.md; the paths there name the old scratchpad, use this
  folder). It adds TAS5S26 to S28 and corrects briefs; reviewed three times, all findings applied. Then delete `autobuild/wip/`.
- Check-in: `trig_01K5ouqBah5roK3tsKCYxYvF`, minute 6.

New container: `git fetch --unshallow origin`, `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, then `pnpm db:migrate` and `pnpm db:migrate --target test`
(setup first), then `node autobuild/ab.mjs start` (`takeover` in a new session).

Traps: K1 takes about 310 s by the clock, over its 240 s, with 0 leaks. `packages/db/test/migrate/migrate.test.ts` can miss its 5 s beside other database tests.
A red verify only in a test that compares ids or their times, green alone: known cause (order 591), run once more.
`assistant.share` stays off. TUI01 rebuilds the sign-in page and the shell: it keeps `/login`'s search member `shared` and adds the menu entry `/settings/shared`.
