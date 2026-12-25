# TPO9S07: Slots

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S07` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), `pnpm install --frozen-lockfile`, `pnpm test tools/checks`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

`slotsBetween(plan, from, to)` gives the times of an automatic plan: always the same for the same plan, right when the clocks change.

## Read

- `docs/design/part-58.md` lines 354 to 358 and the table of limits near 370 (7.7)
- `packages/posts/src/plan.ts`, `src/time.ts`, `test/pure.test.ts`; `packages/intake/package.json` (it uses `@date-fns/tz`)

## Owns

`packages/posts/**`; `pnpm-lock.yaml`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S07: `.
- Rule 14 of `autobuild/RULES.md`: the offset of a zone comes from `tzOffset` of `@date-fns/tz` (in the catalog, MIT), used only in `src/time.ts`, which also stays the only file with `Date`; add it to the list of `test/pure.test.ts`. No table of zones of ours, no other package.

## Interfaces

- `src/slots.ts`: `slotsBetween(plan: PlanDoc, from: string, to: string): string[]`: instants as `instantOf` gives them, `from` included, `to` not, in order, without doubles. A plan outside its type (`perWeek` 1 to 14, days, hours, unknown zone), an instant that is none, `to` before `from`, or more than 400 days: TypeError with the member's name.
- `slotRoom(plan): number`: the most slots a week its days and hours can hold; TPO5 tells the user when it is less than `perWeek`. `slotsBetween` then gives `slotRoom` a week.

## How

- A week runs from Monday 00:00 in the plan's zone. Each week has the same pattern of wall times, made from the plan's `id`, its days, hours and `perWeek`: a company sees a regular rhythm, and two plans differ. A number is made from the id by a small mixing function in `src` (no chance, no package).
- **At most 3 slots on one wall day**, also in `slotRoom`: all slots of a plan go to all its channels, and a channel takes at most 3 automatic posts a day (`posts_day_channel`, design 7.7).
- Slots are spread over the days as evenly as they go, and inside a day over equal pieces of the window, the plan's number choosing the minute. Between two slots at least 3 hours, over midnight and from Sunday to Monday too: of a window longer than 21 hours only the first 21 count. A window of one minute gives one slot a day, at that minute.
- The answer for a span is the pattern of its weeks cut to the span: two spans side by side give together what the whole gives.
- Clocks: a wall time that does not exist moves forward by the gap; one that exists twice is the first. After that two slots can be less than 3 hours apart: then the later is left out, compared with the pattern's slot before it, so that the answer does not depend on where a span begins.

`docs/DECISIONS.md`: the same pattern each week; at most 3 a day; fewer slots than `perWeek` when there is no room (`slotRoom`); the slot left out in a night the clocks change.

## Done when

- `test/slots.test.ts` with 10,000 generated plans, each over a span of 3 weeks, in several tests: the same answer twice; exactly `min(perWeek, slotRoom)` in every week without a change of clocks; never two within 3 hours, never more than 3 on a wall day; every wall time on a chosen day inside the hours, judged with `Intl.DateTimeFormat` in the test and not with `src/time.ts`; a span cut at any point gives the same.
- Written cases with their UTC instants: Stockholm 28 March and 31 October 2027, New York 14 March and 7 November 2027, Lord Howe (half an hour), Troll (two hours), Kathmandu, a week over New Year, `hours` 00:00 to 23:59 with 14 a week on five days, and on one day (3).
- Every zone of `Intl.supportedValuesOf('timeZone')` over the weeks of 2027 in which its offset changes, without an exception and without two slots within 3 hours.
- 200 plans with one setting and different ids: at least 100 different first minutes.
- The gate's commands exit 0.

## Out of scope

Choosing kind and subject, the rows of `post_slots`, the 15 minutes by tenant (TPO5).
