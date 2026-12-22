# TSCHS01 review

Scope: the step's own files: `packages/scheduling/**`, `packages/formula/src/dates.ts`, the `./dates` export, `packages/formula/test/imports.test.ts`, `packages/server/package.json`, `tools/checks/layout.mjs`, `.dependency-cruiser.cjs`, `THIRD_PARTY.md` and `docs/DECISIONS.md`. The commit range also holds the merged TVSP track (archive, db/test helpers, vitest config and others). That was reviewed in its own track and is not reviewed again here.

## Findings

1. **Minor, documentation only. The behaviour differs from the source in the hour that repeats when clocks fall back.**
   - The source's own `zonedInstant` picks a different instant depending on the zone:
     - East of UTC it picks the later instant. For Europe/Stockholm, 02:00 on 25 October 2026 is 01:00Z (CET).
     - West of UTC it picks the earlier instant. For America/New_York, 01:00 on 1 November 2026 is 05:00Z (EDT).
     - I confirmed this by running the source algorithm in a scratch script.
   - The port uses `fromLocal`, which always picks the earlier instant. That is consistent across zones, and `test/dst.test.ts` pins it.
   - No source case covers this, so KS1 ("0 differences") still holds. But neither the report nor `docs/DECISIONS.md` recorded the change.
   - Change: added one line at the end of `docs/DECISIONS.md` (`TSCHS01 (review): …`). The code is unchanged.

## Checked, no change needed

- **Ported files.** I cloned the source at `5e75fe36b576617e6b0c1c77781239d5c18196c1` and compared each file after normalising quote and comma style:
  - `busy.ts`, `slots.ts`: only the imports and the type name changed.
  - `rules.ts`: the `AppSettings` pick became a local `SchedulingValues` interface with the same 17 keys. The rest is the same.
  - `preference.ts`: three non-null assertions became `?? ''` or plain checks. The behaviour is the same, because the regex group always matches.
- **Source test cases.** `test/availability.test.ts` has all 17 source cases, and every body and expected value is the same. Only the imports and the `values` builder differ.
- **Test defaults.** I checked `test/defaults.ts` against the source registry (`packages/settings/src/registry/hours.ts`, `scheduling.ts`): all 17 defaults match.
- **No zone arithmetic written anew.**
  - `time.ts` builds `zonedInstant`, `localMoment`, `addDays`, `weekdayOf` and `isValidTimeZone` on `@erp/formula/dates`.
  - `wallClockInstant` still answers null in a spring-forward gap: it checks the local parts of the result.
  - `hours.ts` keeps only `usFederalHolidays`, `hoursOn` and their date helpers. Its `observed` uses `weekdayOf`. These helpers are not duplicates of anything in `dates.ts`.
- **Imports.** `@erp/scheduling` imports only `@erp/formula/dates`. Dependency-cruiser allows only that subpath, and `check:imports` passes.
- **DST cases.**
  - The 12 cases assert what their titles say. Each 09:00 case checks the UTC ids on the day before, the day of the change and the day after, and checks 09:00 local for every slot.
  - The skipped-hour cases check that the grid on the day of the change lacks 02:00 and 02:30, and that the day before has the full grid.
  - The repeated-hour cases check unique ids and that `findSlot` returns null for the second occurrence.
  - The round-trip cases go `parseSlotId` → `slotIdOf` → `findSlot` on both sides of each change.
- **Registration.** The package is registered in layout, dependency-cruiser and `packages/server/package.json`, and the lockfile is updated. The package shape matches `packages/money`.
- **`packages/formula/test/imports.test.ts`.** The only change adds `./dates` to the exact list of entries. This is needed by the brief's new export, it loosens nothing, and it is recorded in DECISIONS.
- **CRM words.** There are no `deal`, `contact` or `company` words in `packages/scheduling/src`.
- **Licences.** `THIRD_PARTY.md` has one row per copied file (9 rows), and each copied file has a header naming its source. The licence is the owner's own code. Nothing was copied from n8n or the SPEC section 4 projects.
- **Frozen contract files.** None was changed (`packages/*/test/contract/**`, `docs/contracts/**`).
- **Noted, not changed.** On a day when the clocks change, a slot's fit inside the open interval is measured in wall-clock minutes. A slot that crosses the gap can therefore really run one hour past the close time. This is the source's behaviour, and the KS1 parity requires it to stay.

## Commands run (after the change)

- `pnpm test packages/scheduling packages/formula`: 25 files, 1413 tests passed.
- `node tools/checks/layout.mjs`: ok.
- `pnpm check:imports`, `pnpm check:no-crm-code`, `pnpm check:licences`: ok.
- `pnpm install --frozen-lockfile`: ok.
- `pnpm verify`: `verify: ok in 808.2 s`, exit 0.
