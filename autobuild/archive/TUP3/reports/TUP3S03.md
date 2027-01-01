STATUS: DONE

# TUP3S03 Making, changing, removing and listing own pages

The first line stands on the brief's own order (point 3 of "Where this step stands"): items 1 to 5 hold; item 6, the whole run, is **not proved** when this is written. It was started after this report and its result belongs into the next line.

Verify: exit 0 in 5587 s

Log: `.tmp/TUP3S03-verify.log`, process id: `.tmp/TUP3S03-verify.pid`, last line `VERIFY-END exit <n> in <n> s`.

## Done when

All run on 31 December 2026 on the tree with `main` ac70546eec merged. After the test runs only the head comment of `assistant/screen-rows.ts` got its blank line back; lint ran again after it.

1. `pnpm test packages/server/test/personal/pages.test.ts packages/server/test/personal/pages-part.test.ts packages/server/test/personal/matrix.test.ts packages/server/test/personal/forget.test.ts packages/api-contract/test packages/server/test/share`, with `packages/server/test/api-keys` in the same call: exit 0, `Test Files 47 passed (47)`, `Tests 1081 passed | 1 skipped (1082)`. The skipped one is not of the step: `api-keys/latency.test.ts` runs its measured case only with `ERP_KC9=1`, as before.
2. `pnpm test packages/server/test/assistant packages/server/test/billing-stage packages/i18n/test/i18n.test.ts tools/checks/test`: exit 0, `Test Files 62 passed (62)`, `Tests 2374 passed (2374)`.
3. `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts`: exit 0, `Test Files 3 passed (3)`, `Tests 1314 passed (1314)`.
4. `node tools/checks/assistant-actions.mjs --only-groups=personal`: `assistant-actions ok: 4 procedures have a row (groups personal), 14 files say whether they react to a save`. `node tools/checks/personal-tables.mjs`: `personal-tables ok: 9010 files`. Nothing under `tools/` differs from `HEAD`.
5. `node tools/verify.mjs --only typecheck`: `verify: ok in 101.7 s`; `--only lint`: `verify: ok in 21.4 s`; `--only check`: `check ok`, `verify: ok in 134.9 s`. `Rule 14:` and `Refusals:` stand below.
6. Open: the line `Verify:` above.

`pnpm test packages/server/test/api-keys/access.test.ts` alone: before the repair `Tests 1 failed | 14 passed (15)`, after it `Tests 15 passed (15)`.

The earlier whole run (30 December, never ended) had a second red test: `packages/market/test/hostile.test.ts`, "is answered by the parser of a listing, 1,000 from 19000". It holds each parse to a time limit and has nothing of this step in it. Its reason was not in what is left of that run, so a busy machine is likely and not proved; alone, now: exit 0, `Tests 455 passed (455)`. If it is red again in the whole run, that needs a look.

Rule 14: no search was made; the step is platform code (own pages, permissions, audit), which rule 14 leaves out. No package added, no file copied, nothing of rule 15 concerned. Reused: `personalCaller`, `markPersonal`, `ownRows`, `ownColumns`, `commitChange`, `checkScreen`, `jsonbHolds`, `typedText`, `mapped`, `PERSONAL_LIMITS`, `SCREEN_LIMITS`, `removeOwnPage` of TUP3S02, the assistant's `tools.screen`; the handling of PostgreSQL's refusals follows `insertShare`, the repeated command `changeOrAnswer`.
Refusals: none carries a value, a title, a type, a field or the reason of a right; in the order they come:
- The gate's own refusals (no session, the feature off, the payment stage) come before the handler, as for every procedure; this step changed nothing there.
- `BAD_REQUEST` (400), the contract's own: a malformed call, `root` missing in `create`, none of `title`, `root`, `position` in `update`, `position` below 0 or no whole number, `id` or `commandId` over 100 characters. It speaks of the call only.
- `FORBIDDEN`, from `personalCaller`: no member (an API key), every preview, a change in a support session. No reason is said.
- `NOT_FOUND`, from `personalCaller`: the part is switched off (feature, stop, setting, `off_for`). No reason is said.
- `NOT_FOUND`, `update` and `remove`: a colleague's page, another tenant's, a removed one, an id that never existed and one that is no UUID are the same answer.
- `CONFLICT` with `{ reason: 'version' }`, `update`: a stale `expectedVersion`, only for the member's own page; nothing of the page, and before what is wrong with the new content.
- `VALIDATION` (422) `commandId` `invalid_format`: no lower-case UUID.
- `VALIDATION` `title` `required` (nothing left to see) or `too_long` (over 120 characters).
- `VALIDATION` `root` and below, with the codes of `screens.share`: a hidden type, field or record and one that never existed read the same. `root` `shape`: what `jsonb` cannot hold. `root` `too_large`: over 32,768 bytes, or refused by the size constraint of the table.
- `VALIDATION` `pages` `too_many`: the 31st page. A final code (TAS11).
- Any other refusal by PostgreSQL is an internal error with its code and the constraint's name, never the row.
In `create` a repeated command is answered before `title`, `root` and `pages` are refused.

## Planted faults

Planted by the first builder of the step on 30 December, not again today; the code is the same since: the working tree differs from that builder's patch under `packages/` and `tools/` only in one test and one comment (compared today). Each was put in alone and `pages.test.ts` run; all 12 turned it red, and `git diff` was the same afterwards.

| Fault | Red |
| --- | --- |
| the input stored instead of the checked screen | 2 |
| the search for `commandId` without the user | 1 |
| the issues reported before the search | 2 |
| the count before `markPersonal` | 1 |
| the renumbering without `order by id` | 1 |
| the renumbering without `for update` | 1 |
| PostgreSQL's own error passed on | 1 |
| the same at `update` alone | 2 |
| the title in the event | 2 |
| the issues before the stale version in `update` | 1 |
| `markPersonal` last instead of first | 3 |
| a renumbered page gets a new version too | 1 |

## What was built

- Contract `packages/api-contract/src/contract/personal/pages.ts`, handlers `packages/server/src/procedures/personal/pages.ts`, statements in `packages/server/src/personal/pages.ts` (`listOwnPages`, `createOwnPage`, `updateOwnPage`, `changePages`; `removeOwnPage` now goes through `changePages`).
- The assistant: `rules/personal.ts` (`create`, `update`, `remove` are `always`, `list` is `read` with grounds `overflow`), the `IdKind` `ownPage` and its name, two entries in `IDS_SHOWN`, the texts.
- Tests: `personal/pages.test.ts` (35), `personal/rows/tup3.ts`, `isolation-inputs/personal.ts`, two cases in `assistant/card.test.ts` (title, place and every setting shown; a colleague's page and a page that would be refused hide the card).
- Today: the four names in `api-keys/access.test.ts`; the head comment of `assistant/screen-rows.ts` wrapped to the width of the file. The merge of `main` changed none of the step's files wrongly: read in `git diff HEAD`, and by the runs above.

Deviations:
- `docs/ARCHITECTURE.md`, not under "Owns", got one row in section 10: `packages/api-contract/test/contract.test.ts` holds the contract to that table, and its list of exceptions takes only rows of the design tables it reads, which part 47 is not.
- `list` has no input schema (the brief writes `list({})`; that call still works): an empty object schema has no wrong input, and `assistant/parity.test.ts` asks for one of every schema.
- The word `move` is not among the words of the assistant's row for `update`: with it `assistant/find.test.ts` no longer found `records.update` in the first two for "move a deal". The row was changed, not the test.
- `title` has no length and `root` no form in the contract; the server judges both, so that a repeated command is answered first. Missing or malformed members are the contract's own 400.
- `typedLines` moved together with `typedText` to `packages/server/src/typed-text.ts`, because both use one rule of what cannot be seen; behaviour unchanged.
- `whileHeld` and `elsewhere` moved out of `personal/pages-part.test.ts` to `personal/held.ts`, so that both files use them; `whileHeld` now also hands its callback the holder's connection.
- Single lines outside "Owns": `billing-stage/matrix.test.ts` (`personal.pages.list` among the reads), `assistant/rules.test.ts` (the same in the overflow list), the head comment of `assistant/screen-rows.ts`.
- `docs/DECISIONS.md` has four lines `- TUP3S03:` (a removed page is made anew; what the contract leaves to the server; `CONFLICT` and ids; `typed-text.ts`).
- `packages/server/test/api-keys/access.test.ts` (named as part of "Owns" by the brief of 31 December) was red: it names every private tenant procedure that refuses an API key in other words than `tenantContext` does. The file run alone showed that no key is answered: `create`, `update`, `remove` and `list` each refuse with `Not allowed`, the plain message of `FORBIDDEN`, because `personalCaller` is the first line of each and refuses who is no member. The test now names exactly these four with that message and the reason, beside `changes.since`; no handler was changed and nothing else in the test.
- The whole run was started, not awaited, as point 3 of the brief's "Where this step stands" says.

Skipped: no live check; the step needs no account or key.
