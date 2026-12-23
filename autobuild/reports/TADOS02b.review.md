# TADOS02b · review

Changed after the full run: packages/server-admin/test/advertising/overview/cases/stops.ts, packages/server-admin/test/advertising/overview/cases/switches.ts

No expected value of the builder was wrong. Cases were missing; eight were added (five stops, three switches), none
was changed or taken out. No product code, no change to the reader, no frozen contract file.

## Found and changed

1. **High: a way to read as done while something of ours can spend.** An account is disconnected after the stop and confirmed (no open
   account, so the 150 minutes do not count), and connected anew hours later. Until the next reading the row still says `open_accounts` 0, so
   code that goes by the row alone keeps `done` on an answer of the platform that is hours old. It is not path 9 and was not listed as a limit.
   New case "disconnected after the stop, confirmed, and connected anew hours later": not read, because a live route of today is an open
   account. This is my reading of Q41.1922 ("counted from the live routes of today"), which does not name the case; it is a line in
   `docs/DECISIONS.md` for TADOS11. A reconnection while the structure is under 150 minutes old has no case.
2. **Medium: "running" was not held to points 1 and 4.** Code that calls a pair running although its last try failed, or although its tenant is
   switched off by itself, passed every case. New case with both, in a fresh reading with campaigns.
3. **Medium: points the session decided after the build had no case**, so later code could go against them unseen. Added: structure 60 and 61
   seconds after the stop for a disconnected account; a route released at exactly the time of the stop; a repeated seal over live routes
   without `whileRunning` (`changed: false`); `events` and `public` for one platform (`VALIDATION`, `platform`).

In all: 5 stops (63 now) and 3 switches (136 now).

## Checked

- Each `Pausing`: I wrote my own calculation from Q41.1922 and ran it over all cases; it agrees with the builder's 107 values and the new ones.
  It is a throwaway, not in the tree. Of 32 single changes to its rules, 5 were noticed by no case before (points 1 to 3); now each is.
- Switches: read by hand against Q41.1920, Q41.1921 and Q41.1923 to Q41.1925 (order of the wake, stale values, `still_running`, the ceiling's
  limits, kills). No calculation of my own was run over them.
- Permissions: against Q41.1940, Q41.1950 and `src/gate.ts` (one permission by name; no session and no second factor both `UNAUTHENTICATED`).
- An ordinary disconnect holds up no later stop: covered for a released and for a `kept_closed` route. After a failed reading a released pair
  is in the set again until a reading succeeds, as the rule's words ask.
- Still open by decision, not mended here: a campaign a person switches on at the platform after its tenant was closed is not seen
  (session's point 2 in `docs/DECISIONS.md`; TADOS19 names it, the review of TADOS11 judges it).

## Commands

- `tado-checks.mjs tests` on `cases-switch.test.ts` and `cases.test.ts`: 2 files, 1745 tests passed, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `scope cases`, `protected TADOS02b`: exit 0.
- Not run: the full `pnpm verify` (contract section 1, only tests changed), and `verified TADOS02b`, which reads this file.
