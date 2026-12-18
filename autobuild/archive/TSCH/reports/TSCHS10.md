STATUS: DONE

Done when:
- `grep -q '### Track TSCH' autobuild/UI_DEFERRED.md` succeeds; the file names `schedule.slots` and `schedule.bookings.upcoming` (grep -c shows 2 and 1 matches of the new rows).
- `git diff --numstat HEAD -- autobuild/UI_DEFERRED.md` shows only added lines (0 deleted); `git status --porcelain -- packages apps tools templates e2e` prints nothing, so no file under those paths changed.

Work: appended the "### Track TSCH (scheduling), added by TSCHS10" section with the three "Screens for later" rows of autobuild/SPEC.md (TSCH, TSCHS10) to the end of autobuild/UI_DEFERRED.md. The procedure column names the procedures from the brief: schedule.settings.get/set/bind, schedule.calendly.connect/disconnect, connections.*, schedule.slots, schedule.book, schedule.bookings.upcoming, schedule.cancel.

Deviations: none. pnpm verify was not run, as the brief states this step runs without it.

Skipped: none.
