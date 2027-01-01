STATUS: DONE

Model: Sonnet 5.6

The documents describe what TSCH2 built, as added lines only. No code, test or tool changed.

Deploy: no variable needed to start (OAUTH_GOOGLE_*, OAUTH_MICROSOFT_* optional, for the sign-in only); no start-up check; tenant migrations 3730 to 3733

(Read from `git diff origin/main...HEAD -- .env.example packages/db/migrations packages/*/src apps`: `.env.example` adds only commented `OAUTH_*` lines and the two empty live-test tokens; no added line reads `process.env` at load; TSCH2S08b added no migration.)

For the closing (orchestrator): owner's order 13: delete `autobuild/specs/TSCH2/`, repoint every link to it and archive no patches of `autobuild/failed/`. Links found by `git grep -n 'specs/TSCH2'` outside that folder: `autobuild/SPEC.md:6`, `autobuild/designs/modules-cs.md:20`, `docs/design/part-40-sources-review.md:95`, `autobuild/PLAN_REVIEW.md:70` and `:192`, `autobuild/steps/TSCH2S10.md:85` (and this report). Nothing of it was done by this step.

## Done when

1. `node tools/verify.mjs --only check`: exit 0, `verify: pnpm check ok in 57.4 s`. `pnpm test packages/api-contract/test/contract.test.ts`: exit 0, 1 file, 18 tests passed.
2. The lines `Deploy:` and `For the closing (orchestrator):` are above. The greps of the plan's checks for the headings, `newVisitorToken`, both `test:live` commands, `### Track TSCH2` with `schedule.calendars.connect`, the four ported calendar files and the lead-merge line all pass. `docs/DECISIONS.md` has 15 `TSCH2…reuse existing` lines and 24 `TSCH2 (plan):` lines.
3. `node tools/checks/report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report` and `pnpm check:licences`: exit 0. `git diff --numstat HEAD` of the seven documents of the plan's check, and of `docs/DECISIONS.md`: 0 deleted lines.

No full `pnpm verify` (the brief says so).

## Notes

- `THIRD_PARTY.md` was not changed: every file of the track whose header says "ported" already has a complete row, the `inertLine` part of `text.ts`, `booking-callers.ts`, `ai/tools/schedule.ts` and the two parts of `calendar-fake.ts` among them. TSCH2S05c ported no prompt text.
- Every `TSCH2…: reuse existing` line of the steps was there; only the plan's line was added.
- `autobuild/FINDINGS.md`: the sentence on the second run was added to the line `TSCH2-09-2` (so numstat shows one changed line in that file). Two lines were added, `TSCH2-10-1` (the waiting sweep) and `TSCH2-10-2` (`schedule.slots` and far-off dates), because the brief asks for each known gap to have its line there and these two had none.
- The HOWTO example and tables were written from `booking-callers.ts`, `offers.ts`, `sync.ts`, `busy.ts` and `link.ts`.

Deviations: the two new `autobuild/FINDINGS.md` lines above (outside "Owns").

Skipped: none by this step. The live checks stay owner work (`docs/HUMAN_TODO.md` 12.TSCH2-1, 12.TSCH2-2, 12.TSCH2-3).

## For the chain session:

- TINB4's lead merge (`inbox.leads.merge`) must repoint `tenant.schedule_holds.caller_key` (where `caller_kind` is `inbox_lead`) of the merged lead under the booking lock (`writeHold`'s settings row lock), or a merged lead could hold two future bookings.
- Not repaired, each with its line in `autobuild/FINDINGS.md`: the three restore gaps (TSCH2-07b-2, TSCH2-07b-3, TSCH2-10-1); the hold of a past meeting a member moved ahead (TSCH2-08a-1, track TSCH's sweep); `schedule.slots` has no bound on far-off dates (TSCH2-10-2).
- The comment of `GOOGLE_CALENDAR_LIVE_TOKEN` in `.env.example` still names the scope `calendar.readonly`; since F-3731 the item 12.TSCH2-1 asks for `calendar.calendarlist.readonly` and `calendar.events`. A one-line correction, not in this step's paths.
