# TS7C: where to go on

Parked on 24 December 2026. 9 of 20 steps are done, reviewed and pushed: TS7CS01, 02a, 03, 04, 08, 09a, 09c, 09b, 09d. `autobuild/state.json` says `paused`. No pull request is open.

**Waits for:** track TS6B, closed (in main or in the lane), and its head, which the chain session names. The check-in of this session is off; the chain session wakes it.

**Then:** autobuild/steps/ORCHESTRATOR_NOTES.md, stop 2 from item 4 on: merge TS6B while paused, repairs, one full `pnpm verify`, an independent review of the merge, `resume`, `next` (it issues TS7CS02b). Switch the check-in on again first (`update_trigger`, `trig_01EEfQaaRtaRF6wYHF98x92V`, `enabled: true`). In a new session: `node autobuild/ab.mjs takeover`, and a check-in of its own.

**Merged here so far:** TS6A, TS7A, main b97228fc. When TS6B is in main by then, compare what main gained since: merging main itself may be simpler than the head alone; the notes were written for the head.

**To look at in that merge**
- Finding TS7C-M5 (autobuild/FINDINGS.md): main 21abb65dc holds a repair of the random networks in the isolation tests (pull request 169). If it covers `cross-cutting.test.ts`, "network: 3.", mark the finding repaired; if not, leave it and say so.
- The interim in CI (`pnpm standby:migrate --all`, then `pnpm db:versions --gate`): what TS6B really merged; TS7CS05b replaces it.
- `.github/workflows/generated-migrations.yml` still runs without the standby's secrets until TS7CS05c and TS7CS05b.

**Not verified anywhere yet:** real Neon and Vercel (stand-ins only), and the independent security review of the whole track (stop 4, on Fable while the account's usage allows it). Nothing waits for the owner.
