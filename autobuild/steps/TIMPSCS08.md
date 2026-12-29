# TIMPSCS08 · What the AI may see; the walk and its room; the pictures compared; another user in the tab

## Outcome

The page is whole up to the plan and proved in a real browser, without the browser suite growing; an administrator finds the setting of what the AI may see; nobody sees anything of the person before them.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md Q40.733, Q40.735 (last sentence), Q40.736, section 6 whole; reports of S03 to S07
- packages/server/src/intake/settings.ts, settings-module/**, packages/server/test/intake/settings.test.ts; apps/client/src/router.tsx (is there a route `/settings/modules/$module`?), packages/i18n/locales/en.json (`intake.ai`, `shell`)
- e2e/data-from-outside.spec.ts, e2e/a11y/data-in.spec.ts, e2e/{journey,helpers,db}.ts, e2e/a11y/scan.ts, e2e/README.md, tools/e2e/reset.mjs, e2e/pictures/{pictures.ts,tui01a.shots.ts}
- apps/client/test/{data-in-other-user,another-user}.test.ts; docs/HOWTO.md "Skip or exclude a browser test"

## Owns

- apps/client/src/views/settings/data-imports/** (the link in match/, and what the pictures and the walk show to be wrong), packages/i18n/locales/**, apps/client/src/router.tsx **only if** the test of the route needs an export
- packages/server/test/intake/settings.test.ts (added cases); apps/client/test/data-imports-other-user.test.tsx, data-imports-ai-link.test.tsx (new)
- e2e/extras/data-imports-start.spec.ts, e2e/extras/data-imports-helper.ts (new), e2e/data-from-outside.spec.ts, e2e/a11y/data-in.spec.ts, e2e/README.md, e2e/pictures/timpsc.shots.ts
- docs/KPI_LOG.md, autobuild/kpi.json (by the tool)

## Do not change

- docs/acceptance/suites.json by hand, any limit of time or number, playwright.config.ts. No assertion of the two old specs goes.

## Interfaces

- **The link** (Q40.733): "What the AI may see" to `/settings/modules/intake`, drawn only when the router knows that route (`router.routesByPath`) and the person has `customize` and the feature `settings.module`. Nothing is built in the place of TUI08's page.
  `settings.test.ts`: `settings.module.get` for `intake` answers; each label, help and option has a text in `en` and `ar-XB`, and so have `shell:moduleSettings.modules.intake.title` and `.about`, which this step adds (if main has `shell.moduleSettings` by now, add only the two keys).
  Second test, in `data-imports-ai-link.test.tsx`: with TUI08 (pull request 232) in the tree it draws its form for `intake` and changes the choice. Without it: `Owed: the test of TUI08's form for intake` in the report, and no substitute.
- **The walk**: one test with `test.setTimeout(25_000)`, on `gallery` as `adminOfGallery` (`intake.core` is on there since S04): new import, two files dropped (one refused by name), read, proposed by itself, one field changed, reload, still there; scans of three states in it, English and mirrored; it removes its import and its rows at the end, also after a failure. Every wait is for something on the page; no `waitForTimeout`. No file under `e2e/a11y`.
  What makes an import with one file, read and proposed, and clears it away, stands in **`data-imports-helper.ts`**: TIMPSB's walk starts from it. No test in it.
- **Room**: before any change `node autobuild/steps/timpsc-gate.mjs room before`; then merge visits of one page in the two old specs, every assertion kept; then `room after` and `room walk`. The gate's `room` asks that the old ones are at least as many seconds shorter as the walk is long. One reading each on the final files; too little room is more merging, not another reading. Each merge is listed: which visits, which assertions, before and after. The number of tests must stay at or above `minPassed` of docs/acceptance/suites.json (217, and 46 for a11y) with the walk counted in.
- **Pictures**: S04 to S07 made them each for itself. Now look at all of them side by side and beside the boards: one head, one place of the main button, one way to say a state, one distance; correct what differs, in the page's own files (`Pictures:`).
- **Another user** (Q40.735): sign-out and sign-in as someone else in the same tab, with an upload, a poll, a save and a turn on their way: nothing of the first one's import is shown, asked for or kept.
- **K6**: `K6_STEP=TIMPSCS08 pnpm kpi:k6 --gate`. If main was merged since S03, first the row of that main (`_common.md`): what others added is not this page's. The time is judged by 150 ms only; the difference from S03 is said.

## Done when

- `pnpm test:e2e e2e/extras/data-imports-start.spec.ts e2e/data-from-outside.spec.ts e2e/a11y/data-in.spec.ts` passes; `node autobuild/steps/timpsc-gate.mjs room` passes; the report's `Room:` has seconds before, after and of the walk, and each merge
- `pnpm test packages/server/test/intake/settings.test.ts apps/client/test/data-imports-other-user.test.tsx apps/client/test/data-imports-ai-link.test.tsx` passes
- `pnpm test:pictures timpsc` passes; `node tools/checks/e2e-gate.mjs --reviewed` exits 0
- `node autobuild/steps/timpsc-gate.mjs load TIMPSCS08` and `chunks page files match read` pass (after `pnpm bundle:report`)
- typecheck, lint, check pass; the gate's `owns TIMPSCS08`, `untouched` pass
- The report has `Room:`, `Pictures:`, `Owed:`, `NOT FROM BLOCKS:`
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS08 --detach`, and end
- The reviewer goes through the old specs assertion by assertion against `git show`; its faults, each red: the link without the route; a poll that goes on after sign-out; the walk's import left behind

## Out of scope

- The whole browser suite (S10). Undo (S09).
