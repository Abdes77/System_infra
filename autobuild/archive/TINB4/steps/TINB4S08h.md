# TINB4S08h · The two "after hours" tests of the booking tools do not depend on the clock

**If you review this step: do not open `autobuild/reports/TINB4S08h.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Read

`autobuild/steps/TINB4-common.md` sections 2 and 3; `packages/server/test/schedule/calendars-flow.test.ts` from "TINB4's merge with the booking tools: after hours" (about line 1036) and how the file's other cases and `replyHooks.now` set the time;
`packages/server/src/inbox/ai/settings.ts` (`weeklyHours`, `hours`) and `inbox/ai/hours.ts`; where the settings are saved (`inbox.settings.*` in `packages/server/src/procedures/inbox.ts`) and what its contract says of a day that is left out.

## Outcome

1. This track's merge of main (f5f1912d7) added the cases `after hours (silent)` and `after hours (auto_reply)`. They mean "closed all week" and write `weekly: {}`, which the settings fill with the default hours, so they are red from 15:00 to 24:00 UTC on weekdays.
   They say what they mean in the form the settings really take, and they fix the time through the seam that is there already, so that no day and no hour changes the result. No assertion goes or gets weaker.
2. Proven at two fixed times each: a weekday inside 08:00 to 17:00 in Denver, and one outside. The case holds at both because the week is closed. The report quotes the red run of the OLD case at the time inside the hours.
3. Look for the same mistake (`weekly: {}`, or a clock nobody set) in the tests this track added: `git diff d156b873f --stat -- packages/server/test packages/db/test packages/config/test` names them. Repair what has it; name what you looked at.
4. Is `weekly: {}` as "the default hours" right in the product? Say in the report, with file and line, what a company gets that saves no hours at all, that leaves out one day, and that closes one day, and whether it is told. If it saves something and gets
   something else without being told, that is a `FINDINGS:` line `F-TINB4-S08h-<n>`; the settings are TINB3's and on main, so nothing in `packages/*/src` is changed here.

## Owns

- `packages/server/test/schedule/calendars-flow.test.ts`: the two cases named above only; the other test files of point 3; one line at the end of `docs/DECISIONS.md`

## Do not change

- Any product code; any other test.

## Done when

- `calendars-flow.test.ts` passes as a whole, and the two cases at both fixed times.
- The checks of `autobuild/plan.json` for this step. No full `pnpm verify` here: only tests change, and TINB4S08e, right after it, runs the full one.

## Out of scope

- The product's default hours; a screen.

## For the reviewer (independent: you did not see the work)

Would each case still fail if a turn after hours got a booking tool? Break that rule in `inbox/ai/reply/**` for a moment, see both red at both times, and put it back. Set the container's idea of the time to a weekday afternoon in UTC and to a Sunday: is anything of the file red?
