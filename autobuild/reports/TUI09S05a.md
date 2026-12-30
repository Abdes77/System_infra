STATUS: DONE

# TUI09S05a · Calendar: two faults, a source nobody may read and a phone that scrolls sideways

- **Fault 2 is repaired.** On a phone the month fits the screen; a day shows a dot and the number of its entries, and a press lists their titles.
- **Fault 1 is real and is still there** for a calendar whose only source the resolver takes out: the sentence about settings still shows. It cannot be repaired inside the calendar block, so the change stands under `Resolve:` for the track session, as the brief asks.
- **A related fault was found and repaired in the block:** a source whose type may be made but not read was asked for and drawn as an empty calendar. It now says "This calendar is not available."

## Reproduced:

Through the real path: `resolveConfig` over a page with the calendar as its root, then `BlockBoundary` on what it gives (a temporary test, removed). "Placeholder" is "This block cannot be shown: its settings could not be upgraded."

| Case | What the resolver gives | What the member saw before this step | Now |
|---|---|---|---|
| Only source, type not readable (no action allowed) | `sources: []` | Placeholder | Placeholder, see `Resolve:` |
| Only source, type may be made or changed but not read | the source, whole | An empty calendar; the records were asked for | "This calendar is not available."; nothing is asked for |
| Only source, start hidden | `sources: []` | Placeholder | Placeholder, see `Resolve:` |
| Only source, end hidden | `sources: []` | Placeholder | Placeholder, see `Resolve:` |
| Only source, a field of its filter hidden | `sources: []` | Placeholder | Placeholder, see `Resolve:` |
| `visibleWhen` of the block names a hidden field | the block is removed (here with its page) | Nothing | Nothing |
| Status as colour field hidden, or title hidden | the source without that member | The calendar | The calendar |
| One of two sources hidden (start, end, filter, type) | the other source | The other source | The other source |
| One of two, its type may be made but not read | both sources | Both; the unreadable one was asked for | The other source only |

So the reported cause is right: `prune` keeps an outermost array that lost every element as `[]`, and the block's schema (`sources` has `.min(1)`) refuses it.

## Resolve:

Not made; `packages/config/src/resolve.ts` is unchanged.

**Why not in the block.** `migrateNode` (member) and the builder (`PageEditor.tsx`, `SettingsForm.tsx`, `save.ts`) both call `calendarBlock.settings.safeParse` on the settings. For `{ sources: [] }` they get the same answer, so accepting it for the member lets the builder save a calendar with no source; `definition.test.ts` (unchanged) forbids that. `migrate` does not run at the current version, and `definition.test.ts` fixes the version at 1.

**Smallest change proposed (not built, not tested).** A data list beside `SOLO_SETTINGS`, for example `REQUIRED_LISTS = { calendar: ['sources'], detail: ['sections'], form: ['sections'], list: ['columns'] }` in `solo-settings.ts`. In `copyOf` of `trimBlocks`, after `prune` of `settings`: when a listed member was a non-empty array and is now `[]`, return `null`. The node then goes as it does for a hidden required field. A stored empty list stays as it is.
- When the block is the root, its page and navigation item go too, as §5.9 already does elsewhere.
- It changes clause 5.9 of `docs/contracts/configuration.md` ("kept empty when there is none"), so it needs a DECISIONS record and an independent review. A test like `hidden-settings.test.ts` should hold the list against the block schemas.

**Every caller.** `trimBlocks` is called by `pagesFor` only, and `pagesFor` by the shared body of `resolveConfig` and `resolvePreview` (a second time with nothing hidden, for `pagesAsStored`, which does not change).
- `resolveConfig`: `packages/config/src/server/loader.ts:527`, `packages/server/src/context.ts:116`, `packages/server-admin/src/procedures/tenant-config.ts:109`, `apps/admin/src/views/tenants/config-source.ts:67`, `apps/admin/src/routes/templates/source.ts:115`
- `resolvePreview`: `packages/config/src/server/loader.ts:435` and `:442`

**Other blocks with the same fault**, read from the JSON schemas of all standard blocks (minimum of 1) and the rule of `prune`; not run one by one:
- `list.columns`, when every column is hidden
- `detail.sections` and `form.sections`, when every field of every section is hidden
- Not affected: `tabs.tabs` (names no field) and `form.copyFrom[].fields` (its element of the optional `copyFrom` goes). Printed documents and reports read the page as stored.

## Before:

`document.documentElement.scrollWidth - clientWidth` in Chromium on the gallery's Calendar page, at TUI09S05's code, with entries on today (temporary spec, removed):

| Language, width | Month | Week | Agenda |
|---|---|---|---|
| en, 390 px | 0 | 0 | 0 |
| en, 320 px | 0 | 0 | 0 |
| ar-XB, 390 px | 0 | 0 | 0 |
| ar-XB, 320 px | 0 | 0 | 0 |

The 2 px and 12 px of the brief were already gone: TUI09S05 put `relative` on the grid's card. What remained was the month: 640 px wide in its card, so at 390 px only Sunday to Wednesday were on screen and Thursday's entries were out of sight.

## After:

| Language, width | Month | Month, a day open | Week | Agenda |
|---|---|---|---|---|
| en, 390 px | 0 | 0 | 0 | 0 |
| en, 320 px | 0 | 0 | 0 | 0 |
| ar-XB, 390 px | 0 | 0 | 0 | 0 |
| ar-XB, 320 px | 0 | 0 | 0 | 0 |

All seven days are on screen and the month no longer scrolls inside its card. Also 0 on a phone with an 80-letter block label. The week still scrolls inside its card.

Browser seconds: 2.8

That is the new spec inside the "Done when" command, where the dev server is already warm. **Alone on a cold dev server it takes about 6 s (6.2 s in the last run), over the 5 s of the brief**; about 2 s of an instrumented cold run was the first page load.

## Done when

1. `pnpm test packages/blocks/test/calendar packages/blocks/test/standard.test.ts`: `Test Files 13 passed (13)`, `Tests 220 passed (220)`. No existing test changed. Red first, seen by running the two new files against the old `Component.tsx` and `query.ts`: 7 failed, 4 passed.
   - Red: all five cases of `phone.test.tsx`, and the two "may be made but not read" cases of `hidden-source.test.tsx`.
   - **Not red:** the other four cases of `hidden-source.test.tsx` (one of two sources hidden). They held already and are kept as guards.
2. `pnpm test:e2e e2e/calendar-phone.spec.ts e2e/blocks-calendar.spec.ts e2e/a11y/calendar.spec.ts`: `11 passed (51.1s)`, the last two unchanged. The new spec against the old `Component.tsx`: red (no short form). With `relative` taken off the card: red (`en, week, 390 px`, expected 0, received 37).
3. The lines `Reproduced:`, `Before:`, `After:`, `Resolve:` and `Browser seconds:` stand above.
4. Full verify on a rebuilt `erp_test`; no product file is different since:

Verify: exit 0 in 2133 s

`node autobuild/steps/tui09-checks.mjs static`: `typecheck exit 0, lint exit 0, check exit 0`.

Also run once with a temporary spec, removed: axe on the phone month, closed and with a day open, at 390 and 320 px in both languages, no serious or critical finding; Enter opens a day and then an entry's menu. The committed accessibility spec scans the calendar at desktop width only.

## What changed

- `calendar/Component.tsx`: the short form below 640 px (`PhoneDayCount`, `PhoneDay`), one-letter weekday heads with their long names for the screen reader; long labels and messages wrap.
- `calendar/phone.ts` (new): whether the window is below 640 px.
- `calendar/query.ts`: `visibleSources` leaves out a type that may not be read; component, `data()` and print all use it.
- New tests: `phone.test.tsx`, `hidden-source.test.tsx`, `e2e/calendar-phone.spec.ts`. `docs/BLOCKS.md` two lines, `docs/DECISIONS.md` five.
- No catalog text added: `common:items` is reused.

Existing code (rule 14): no search, nothing generic. `useIsMobile` of `@erp/ui` was looked at and not used: it turns at 768 px and calls `matchMedia` unguarded, which the unchanged calendar tests do not have.

Deviations:
- The new spec is over 5 s when run alone on a cold server, see `Browser seconds:`.
- A calendar left with no source still shows the sentence about settings, see `Resolve:`. `hidden-source.test.tsx` says so at its top and has no case for it.
- In the list of an open day a title longer than the row is cut with an ellipsis, as in the agenda.

Skipped: none.
