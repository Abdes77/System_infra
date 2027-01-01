STATUS: DONE

# TUP3S04 Opening an own page: cut to the rights of the moment, and the judge of it

Verify: shared run of TUP3S06, not run yet

## Done when

All run on 31 December 2026 on the finished tree; nothing but this report was written afterwards.

1. `pnpm test packages/server/test/personal/pages-open.test.ts packages/server/test/personal/pages-generated.test.ts packages/server/test/personal/pages.test.ts packages/server/test/personal/matrix.test.ts packages/server/test/assistant/screens.test.ts`: exit 0, `Test Files 5 passed (5)`, `Tests 411 passed (411)`, 49 s.
2. `pnpm test packages/api-contract/test packages/server/test/assistant/rules.test.ts packages/server/test/assistant/card.test.ts packages/server/test/billing-stage packages/i18n/test/i18n.test.ts`, with `api-keys/access.test.ts`, `assistant/find.test.ts` and `assistant/parity.test.ts` in the same call: exit 0, `Test Files 24 passed (24)`, `Tests 511 passed (511)`.
3. `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts`: exit 0, `Test Files 3 passed (3)`, `Tests 1318 passed (1318)`. `node tools/checks/assistant-actions.mjs --only-groups=personal`: exit 0, `assistant-actions ok: 5 procedures have a row (groups personal), 14 files say whether they react to a save`. Also `node tools/checks/personal-tables.mjs`: `personal-tables ok: 9013 files`.
4. The places that read the column `screen` in the two server files (`packages/server/src/personal/pages.ts`, `packages/server/src/procedures/personal/pages.ts`), one word each:
   - `readOwnPage`, the one `select` with `screen`: internal (not exported; its only caller is `openOwnPage`).
   - `openOwnPage`: cut (its answer takes `screen` from `cutOwnPage` alone).
   - `updateOwnPage`, `screen = coalesce($5::jsonb, screen)` inside the `update`: kept (it returns the version only).
   - The procedures file: none (`get` answers what `openOwnPage` gives; `create` and `update` handle the input, not the column).
   - `createOwnPage` writes the column and does not read it; `listOwnPages`, `ownPages`, `forgetPages` and `removeOwnPage` do not name it.
5. `node tools/verify.mjs --only typecheck`: `verify: ok in 64.9 s`; then `--only lint`: `verify: ok in 23.4 s`; then `--only check`: `check ok`, `verify: ok in 136.1 s`.

Generated: seed 4704, pages 70, answers 140, with something hidden 61 (field 42, type 35, record 11), nothing left 12, leaks 0, hidden sorts 0, missing 0, world 4.2 s
Rule 14: no search was made; the step is platform code (permissions, own pages) and a test helper for it, which rule 14 leaves out. No package added, no file copied, nothing of rule 15 concerned. Reused: `trimScreen`, `screenSchema`, `personalCaller`, `ownRows`, `mapped`; in the tests `generateScreens`, `signature`, `nodesOf`, `valuesIn`, `withoutMade`, `judge`, `SEEN`, `READABLE`, `memberContext`, `grant`, `countStatements`, `createPersonalWorld`.

## What was built

- `personal.pages.get` as the brief has it. `readOwnPage` takes `who` alone and stands apart from the cut; `cutOwnPage(ctx, screen)` runs at each call; `openOwnPage` puts them together.
- The assistant's row (`read`, grounds `overflow`), its title in both catalogs, the test language made anew.
- `packages/server/test/personal/pages-gen.ts`: `rightsWorld`, `judgeOpened(world, { read, clock })`, `judgeAnswer`, `byRound`, `lineOf`. It imports no vitest; loaded with `tsx` alone, the placing of 500 pages gave 72 or 71 to each of the seven rounds. The world itself was not made with 500 pages here.
- The seven rounds: the roles `hidden`, `noRider`, `createOnly`, `conditional`, `none`, the field `hours` (with `effort`) and the record type `bike` taken out of the configuration. After each the right is given back and every page of the round is judged again.
- `pages-open.test.ts` (16 cases) and `pages-generated.test.ts` (14 cases; the raw judge ran over 500 screens of seed 470410 with no failure).

## Planted faults

Each put in alone, with `pages-open`, `pages-generated` and `matrix` run (51 tests); the code was put back after each and `git diff --stat` was the same at the end.

| Fault | Red |
| --- | --- |
| `get` answers the stored screen | 20 |
| `cutOwnPage` with configuration, policy and store of whoever sees all | 10 |
| the same with the policy alone | 3 |
| an answer kept in memory for the next call | 9 |
| `removed` dropped | 19 |
| the texts cut too | 11 |
| the cut screen written back | 7 |
| the log line carries the error's text | 1 |
| the row read without its owner | 2 |
| the judge takes `SEEN.full` for `SEEN.hidden` | 3 |
| the judge takes one hidden field for seen | 2 |
| the judge takes `READABLE.full` for `READABLE.conditional` | 1 |

What the judge does not count: a list that goes whole where only a column had to go (no leak; `pages-open.test.ts` and `screens.test.ts` have the case), a wrong size of `removed` above 0, and a difference between a hidden and an invented id (the raw judge over 500 screens counts that one).

Deviations:
- The pages are not spread over the rounds by their number. Spread so, only 25 of the 70 named something their round took away, below the 40 the brief asks. `byRound` now gives a page to a round that takes something from it, ten to each round, and fills the rest with the others. The threshold was not touched. So the 61 says how strong the sample is, not how often a random page is cut.
- `cutOwnPage` has a third, optional argument that is told when a stored value is no screen; the two-argument form of the brief works unchanged. It is needed because its context names no tenant for the log line.
- A stored page is judged by the strict `screenSchema` first: `trimScreen` alone takes the looser draft form, so a page without `format` would still have been opened.
- An error of the record store is an error of the request, not an empty page (as `openShared`).
- In `screens-gen.ts` the word `export` stands before six things; `screens-support.ts` needed none.
- Lines outside "Owns", each because an existing test lists every procedure: `docs/ARCHITECTURE.md` (the row of `personal.pages`), `api-keys/access.test.ts`, `assistant/rules.test.ts`, `billing-stage/matrix.test.ts`.
- `docs/DECISIONS.md` has four lines `- TUP3S04:`.

Skipped: no live check; the step needs no account or key.
