# TADRS12a, review

One fault found and repaired (low). The rule itself is right and was not changed.

## Found and changed

1. **Low: the alert's text named a wrong share for two platforms.** The mail said that the use "is at least 80 % of what requests may use that are not for safety". The reserve of `pacing.ts` is a fifth of the rate **rounded down**, so at Google and TikTok (8 a second, reserve 1) such requests may use 7 of 8. The settled threshold of 15,360 is 73 % of that, not 80 %. At Meta, Microsoft and LinkedIn it is exactly 80 %.
   - `packages/server-admin/src/fleet/locales/en.json`: the text says that the alert opens at 64 % of our whole rate and why other requests wait before all of it is used.
   - `packages/server-admin/src/fleet/ads-capacity-rules.ts`: comments only.
   - `docs/RUNBOOK.md`: two lines added with the exact shares. The first sentence stays, because `scope` lets this file only grow.
   - `packages/server-admin/test/fleet/ads-capacity-rules.test.ts`: the case of the text asks for `64 %` and refuses `80 %`.
   - `docs/DECISIONS.md`: one line.
   - The thresholds stay as the brief settles them. **For the track session:** Q41.2213 and the brief call the share "four fifths" for every platform. If 80 % is wanted at Google and TikTok too, their threshold would be 16,800; today the warning there comes earlier, which is the safe side.

## Checked by reading, nothing to change

- Window: 50 full minutes, the start counted and the end not, the present minute left out; whole-number comparison; the clean-up of `ads_pace_take` keeps one hour, so no row of the window is missing.
- `app` is the bucket `takeSlot` writes in production; buckets of objects and prefixed ones are left out. Requests for safety are in `app` too, as Q41.2213 wants.
- No tenant in key, params or text; the values are bound, not put into the statement; `ADS_APP_RATE` is imported, not written again.
- Place in `FLEET_RULES`, severity, interval, key and params as settled; the counts 17 to 18 and 28 to 29 are the only other test changes, none loosened.
- Tests plant rows and compare whole conditions; each boundary has its own row. I did not plant faults in the source to see them go red. The plan test shows that the statement can use the primary key with all three columns; with sequential scans switched off it does not show what the planner picks on a full table.
- No frozen contract file and no protected path changed; nothing copied, so no row in `THIRD_PARTY.md`.

## Commands

- `tadr-checks.mjs apart packages/server-admin/test/fleet packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server/test/advertising/transport/importers.test.ts`: ok, with typecheck, lint and check; 22 files, 259 tests passed. Only `docs/RUNBOOK.md` changed after it.
- `free`, `types`, `scope TADRS12a`, `packaged TADRS12a`: ok. `scope` was red once, over a changed line in `docs/RUNBOOK.md`, which is now an addition.
- The run of the packages, started again because code changed: exit 0 after 853 s; 565 files and 11,055 tests passed, 3 files and 8 tests skipped, the same counts as in the builder's run. It ran before this report, so that the report is the last action.
- Whole `pnpm verify`: not run. `TADR-common.md`, section 3, puts the run of the packages in its place for this step.
