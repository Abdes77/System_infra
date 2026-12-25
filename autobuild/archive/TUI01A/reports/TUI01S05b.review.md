# Review of TUI01S05b: the style build reads every package that draws

Two problems found and repaired, neither in code that ships. The style build is right as built.

## Problems

**1. The drawer pictures did not show the drawer (medium: evidence that proves nothing).**
`admin-preview-drawer-rtl.png` was the same file as `admin-preview-window-rtl.png` (same md5), and both "after" halves of `admin-preview-drawer-ltr.png` showed the centred window. So nothing showed the report's line "a drawer is 36rem wide", in either direction.

- Measured in the staff app: template CRM, preview, Companies, "New record". The claim is true.

| Direction, width | Before | After |
|---|---|---|
| ltr 1280 | 1280 px wide | 576 px, at the right edge (x 704) |
| ltr 768 | 768 px | 576 px, at the right edge (x 192) |
| rtl 1280 and 768 | the whole width | 576 px, at the left edge (x 0) |
| both, 390 | 390 px | 390 px |

- Changed: both drawer pictures are taken again, "before" with the two old `tailwind.ts` files put back for that run only. No code change was needed, so no test was added.

**2. A test had a new list of apps by hand (small).**
`apps/client/test/design-tokens.test.ts` used to find the apps in the folder `apps`; the step replaced that with `['client', 'admin']`. An app added later would have dropped out unseen. It now takes every app that has a `tailwind.ts`, and fails when it finds fewer than two.

## Checked, no change needed

- The class table of the report: compiled with the old and the new folders for both apps. The same classes are gained, and none is lost.
- `packages/ui/tailwind.ts`: client reads blocks, builder, runtime, ui; admin the same and blocks-staff. No server package is read.
- The new test finds the packages in the imports, not in `package.json`, and has a lasting case with the builder left out.
- Pages, Data and Roles at 1280, 1100, 1024, 1023 and 768 px, both directions, also with a field open and a block selected. No visible part runs out of its section. The report said this for 1024 px left to right only; it holds right to left too.
- At 768 px in the test language the page is 819 px wide, before and after alike (the row of section buttons, named in the report).
- No frozen contract file and no path under "Do not change" is touched. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm verify`, first run: **exit 1**, one test, server-admin `plans/billing-policies.test.ts:219`. A plan made by another test file appeared between two reads of the list of all plans. It is the known chance red of `TUI01-chance-reds.md` (orders 343 and 360); alone it passed 3 of 3. The step touches nothing it runs.
- `pnpm verify`, second run, same tree:

Verify: exit 0

  2,600.4 s; 2,151 files and 84,318 tests passed, 62 skipped, 0 failed.
- `pnpm test apps/client/test apps/admin/test packages/builder/test packages/ui`: exit 0, 93 files, 1,026 tests.
- `pnpm test:e2e` with the four files of the brief: exit 0, 7 passed.
- `pnpm bundle:report`: shell 334.62 kB (at most 340).

## For later

- The billing-policies test has now made a full run red in S05, S06 and here. Each time costs about 40 minutes; its repair belongs to orders 343 and 360.
