No changes needed.

# Review of TADRS01d

The diff was judged without seeing the work, against the brief, `TADR-common.md` and Q41.1502, Q41.2202, Q41.2208 to Q41.2214. No code, case or document was changed, so the full verify of the build stands (`C verified`: "the review changed no code"); it was not run again here.

## What was checked

1. **`places.json`, played by hand** against Q41.2210 and Q41.2211: all 37 cases, each answer, each number `waiting`, and the rows where given. No answer differs. The edges hold as written: a place has ended at the instant `until`; 36 hours still counts and a minute more does not; a renewal is `taken` at a full platform and at limits 1 and 0; a running account of the same tenant leaves no row; `passes` and `on: false` count afterwards.
2. **A second play by a throw-away script** outside the repository, written from the requirements and not from the build's script: `places.json`, `limit.json` (limit, setting, broken keys) and `live-file.json` (answer or refused member). 0 differences. The two ids of points at the edge have 40 and 41 characters.
3. **`claim.json`, read row by row** (78 cases, 57 of them changes) against the brief: a start always waits; `set_budget` and `set_end_day` pass with `lowers` alone; pauses, removals, creates, bids, keywords and lead forms always pass; whoever waits is asked again after one hour; deposits and alerts are as Q41.2208, 4 and 7 say.
4. **The kernel's part**: `judge` in `packages/ads/src/guard.ts` lets only what lowers pass under a stop, and an item has one `endDay` for the campaign. So the exception for `end_day_between_two_ad_groups` is right and is what the brief asks for.
5. **Ruling TADR-E1**: `pause_transient` and `pause_unknown` ask for the repeat at once and for a read before the change is done; the new case holds bound 2. No other shared case changed, and every remaining `looked` belongs to a create.
6. **The tests** fail on an unknown member at the top, in a call and in a change. None was weakened: the count of cases in doubt went from 11 to 12, and a pause now has a stricter word of its own.
7. **Scope**: only owned paths, the report, the state and added lines at the end of `docs/DECISIONS.md`. No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row. `autobuild/steps/tadr-checks.mjs` and `autobuild/specs` are untouched.

## Commands run here

- `C quick PS/ CT/`: typecheck, lint and check exit 0; 5 files, 460 tests passed
- `C types`, `C free`, `C scope TADRS01d`, `C verified TADRS01d`: ok

## Judged and left as they are

- **Two sentences of Q41.2212 have no case** (the audit row; keys that are off). "Done when" asks for one for every sentence, but a table of answers cannot hold them. Both stand under "Done when" of TADRS11a.
- **No row `lowers` for a higher budget and a later end day.** The brief asks for the other two words where the kernel does not say `lowers`, and those rows exist. `heldByFacts` of TADRS02a sees neither amounts nor days, so the rows of the lower budget and the nearer end day hold the same answer.
- **An id of a point of 41 to 80 characters is refused**, where the brief contradicts itself. The strict reading is safe and stands in `docs/DECISIONS.md`.
- **The answers no case gives** (two that asked at the same instant, a turn after a hold that ended, and the others) are named in the build's report. TADRS10 has to settle the first two.
