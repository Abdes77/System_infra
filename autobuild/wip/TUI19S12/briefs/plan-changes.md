# Changes to autobuild/plan.json for the open steps of TUI19

Only two check lines. `protect`, limits, models, reviews and `covers` stay: `packages/ui/tailwind.ts`, `tools/test` and `e2e/care-pages.ts`, which the corrected briefs open, are in none of the `protect` lists concerned.

## TUI19S13a, `checks[2].cmd` (stricter: three existing test files more; `timeout_s` 600 stays)

Old: `"pnpm test --project browser apps/workspace"`
New: `"pnpm test --project browser apps/workspace apps/client/test/design-tokens.test.ts apps/client/test/style-sources.test.ts apps/admin/test/style-sources.test.ts"`

## REFUSED by the track session (a check is never narrowed): TUI19S15 checks[8] stays as it is

Old: `"node tools/accept/run.mjs --floor"`
New: `"node --input-type=module -e \"import { floor } from './tools/accept/run.mjs'; const red = floor().filter((l) => !l.startsWith('test:e2e:')); if (red.length > 0) { console.error(red.join('\\n')); process.exit(1); } console.log('floor ok but for test:e2e, which is not run whole locally')\""`

Reason: the old line exits 1 today whatever this track does. Main's entry `test:e2e` in docs/acceptance/suites.json is a run stopped at 2,400 s (25 December 2026, `fail`); the step may not run that suite whole (order 139) and is told to leave the entry. The new line, tried on the tree (exit 0), holds every other suite with a lowest number (`test:a11y`) as before. If it is refused, keep the old line and the brief's old wording, and first get a passing entry of `test:e2e` into main.
