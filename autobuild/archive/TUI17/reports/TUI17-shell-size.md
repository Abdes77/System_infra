STATUS: DONE

# TUI17: the first load of the client

The growth over main is 3.94 kB in the pair with the `sideEffects` line in `packages/ui` (allowance 4.00; it was 8.31).

**Read this first.** Most of the gain is one line, `"sideEffects": false` in `packages/blocks/package.json`. Main could have that line too: main with it reads 325.54, and against that this track still adds 7.10 kB (8.31 before was against main without it). So the first load itself is 4.37 kB smaller than at 1dacf491b, but the track's own part of the growth fell by only about 1.2 kB. The margin is 0.06 kB: a merge of main or one more block that uses a part of the shell can use it up.

## Readings (`pnpm bundle:report`, kB gzip)

| | with the line in packages/ui | without it |
|---|---|---|
| main c61fee73c | 328.70 | 331.54 (given: 331.53) |
| track 1dacf491b | 337.01 (+8.31) | 341.65 as given (+10.1; not measured again) |
| **track now** | **332.64 (+3.94)** | **337.46 (+5.92)** |
| main with the new line in packages/blocks, for comparison only | 325.54 | 328.24 |

Files in the shell (JavaScript and CSS, with the line): main 48, before 64, now 60.

## Where the kB are

No module of main that was lazy is now in the shell. The growth has three parts:

| part (bytes gzip) | before | now |
|---|---|---|
| Stylesheet: Tailwind classes of the new screens (one stylesheet for the app) | 1,623 | 1,676 |
| Code added, by module (next table) | 1,794 | 1,612 |
| Parts of main that left the shell (`FieldInput`, `FieldValue`, `UserPicker` of `blocks/src/fields`) | 0 | -2,723 |
| Lost to smaller files | 4,893 | 3,372 |
| **Total over main** | **8,310** | **3,937** |

The stylesheet and the totals are measured. The figure of a module is an estimate: what its file loses in gzip when the module (or what it grew by) is taken out, each module minified by itself. "Lost to smaller files" is the rest.

### Code added, by module

| module | before | now | pulled in by (static import) |
|---|---|---|---|
| `runtime/src/data/inbox.ts` | 353 | 353 | `RuntimeDataProvider.tsx` |
| `runtime/src/data/live/later.ts` | 222 | 222 | `data/inbox.ts`, `data/meetings.ts` |
| `runtime/src/data/meetings.ts` | 192 | 191 | `RuntimeDataProvider.tsx` |
| `runtime/src/data/keys.ts` (the keys of the inbox and the meetings) | 108 | 0 | in the shell for its other keys; only the lazy `access.ts` files used the new ones |
| `runtime/src/data/RuntimeDataProvider.tsx` | 75 | 75 | itself in the shell |
| `runtime/src/data/cache.ts` (`onRuntimeCacheCleared`, kept because `live/memory.ts` uses it) | 27 | 27 | itself in the shell |
| `blocks/src/blocks/inboxConversation/{definition,settings}.ts` | 112 | 113 | `standard.ts` |
| `blocks/src/blocks/meetings/{definition,settings}.ts` | 103 | 110 | `standard.ts` |
| `blocks/src/blocks/inboxLeads/{definition,settings}.ts` | 71 | 74 | `standard.ts` |
| `blocks/src/{inbox,meetings}.ts` | 115 | 0 | `blocks/src/index.ts` |
| `blocks/src/standard.ts` | 14 | 15 | `blocks/src/index.ts` |
| `apps/client/src/router.tsx` (the settings page's route) | 88 | 90 | itself in the shell |
| `apps/client/src/api.ts` (`bindSchedule`) | 32 | 33 | itself in the shell |
| `@radix-ui/react-dialog`, `ui/dialog.tsx`, `ui/sheet.tsx` (exports nobody used before) | 128 | 128 | in the shell before; now used by the lazy conversation and booking drawer |
| `sonner` | 35 | 35 | in the shell before; `toast` in `BookingDrawer.tsx` |
| about 10 more, under 25 each | 119 | 146 | grew only because they stand in a file of their own |

`packages/api-contract/src/schemas/schedule.ts` (`./schedule`) is not in the shell: it is in the settings page's file.

### What split the files

The bundler makes one file per set of lazy files that reach a module, so a shell module used by a new lazy file leaves its neighbours. The imports:

- `data/inbox/access.ts` imports `keyedType` and `usePageScope` from the index of `@erp/blocks`. Without `sideEffects: false` that kept every module of the index together, with the field inputs, in the shell. **Fixed.**
- `data/live/attempts.ts` imports `MAX_WRITE_RETRIES` from `RuntimeDataProvider.tsx`; the access files use `useQuery`, `onFeed`, `replaceRow` and `newId`. Left: with that import moved away the shell was 0.12 kB larger. Both access files together cost about 1.3 kB.
- `inboxLeads` uses `Avatar`, `useIsMobile` and icons, but not the dialog parts beside them: about 1.1 kB. Left, see below.
- `meetings/DayChoice.tsx` used the icon `ChevronRight`, which the shell's menus use too: 0.10 kB. **Fixed.**
- `BookingDrawer.tsx` uses `toast`: 0.17 kB. Left.
- The settings page uses the router's `Link`, `useQuery` and dialogs: about 0.14 kB. Left.

## What changed

| file | change | step it belongs to |
|---|---|---|
| `packages/blocks/package.json` | `"sideEffects": false`, as `@erp/runtime` and other packages have | the cause came with S03a (`data/inbox/access.ts`); the track's last changes of the file are S02b and S13 |
| `packages/runtime/src/data/inbox/keys.ts` (new) | the inbox's query keys, moved | S02b, S03a |
| `packages/runtime/src/data/meetings/keys.ts` (new) | the meetings' query keys, moved | S04 |
| `packages/runtime/src/data/keys.ts` | gives both on, so no import elsewhere changed | S02b, S03a, S04, S04 review |
| `packages/blocks/src/meetings/DayChoice.tsx` | the "next" arrow is the "previous" one mirrored | S13, S13 review |
| `docs/DECISIONS.md` | one line at the end | - |

`sideEffects: false` is safe here: a scan of every module of `packages/blocks/src` found no import for its effect alone, no CSS, and only three statements at the top level that act (two display names; the keyboard sensor of the board), each on something the same module exports. No module that was in the build before is missing from it now.

## Left, because it changes something

- One file for `inboxLeads` and `inboxConversation`: 1.0 kB less in the shell. They stand on different pages, so the list of leads would wait for about 50 kB more. Not done.
- An avatar of our own in place of `Avatar` of `@erp/ui`: 1.1 kB less. It would copy a part of the design system. Not done.
- The stylesheet, 1.68 kB, goes only by splitting it per screen or changing classes. Not done.

## Checks

| command | result |
|---|---|
| `pnpm bundle:report`, both variants | 332.64 and 337.46; the formula parser is not in the shell |
| `pnpm vitest run --project browser` on `packages/runtime/test/{inbox,live,meetings,data,device}`, `packages/blocks/test`, `apps/client/test` | 156 files, 2264 tests passed. A first run had 1 failure: my first form of the arrow lacked the class `rtl:rotate-180` that `booking-drawer.test.tsx` asks for. I changed the arrow, not the test, and ran everything again |
| `pnpm typecheck` | exit 0, 47 tasks (40 from the cache) |
| `pnpm lint` | exit 0 (92 warnings; none looked into) |
| `pnpm check` | exit 0 |
| The arrow in Chromium, with the built stylesheet, against the old icon | same pixels, left to right and right to left |
| The built client in Chromium without a server | the sign-in page shows, no page error |
| Build of `apps/admin`, which uses `@erp/blocks` too | passes (into a temporary folder) |
| `git diff -- packages/ui` | prints nothing |

## Not checked

- No full `pnpm verify`, K1, K2 or Playwright suite, as told. So the inbox, the meetings and the settings page were not opened in the built client; the new line only acts in a build, and the vitest suites do not use one.
- Main was built from a `git archive` copy of c61fee73c in a temporary folder.
- The size after a later merge of main.

Deviations: a line in `packages/blocks/package.json`, which is not a move behind a lazy import; without it the stylesheet and the added code alone are 3.42 kB, so nearly all of the 4.89 kB lost to smaller files would have had to go by moves. I did not try every combination of moves without the line. Nothing was searched or copied (rule 14: no generic piece).
Skipped: none.
