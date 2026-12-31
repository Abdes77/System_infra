DRAFT: not finished, no whole run yet

TUP3S03, "Making, changing, removing and listing own pages". Written 30 December 2026, 20:25 UTC, by the builder of the step. It is no report: `autobuild/reports/TUP3S03.md` does not exist on purpose. One test is known to be red (see "Still to do", 1), so the step is not done.

## Done when

1. **HOLDS.** `pnpm test packages/server/test/personal/pages.test.ts packages/server/test/personal/pages-part.test.ts packages/server/test/personal/matrix.test.ts packages/server/test/personal/forget.test.ts packages/api-contract/test packages/server/test/share`: exit 0, `Test Files 33 passed (33)`, `Tests 849 passed (849)`. While it ran, a comment at the head of the contract file `personal/pages.ts` was wrapped anew; no code changed.
2. **HOLDS.** `pnpm test packages/server/test/assistant packages/server/test/billing-stage packages/i18n/test/i18n.test.ts tools/checks/test`: exit 0, `Test Files 62 passed (62)`, `Tests 2374 passed (2374)`.
3. **HOLDS.** `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts`: exit 0, `Test Files 3 passed (3)`, `Tests 1314 passed (1314)`.
4. **HOLDS.** Both checks are unchanged. `node tools/checks/assistant-actions.mjs --only-groups=personal`: `assistant-actions ok: 4 procedures have a row (groups personal), 14 files say whether they react to a save`. `node tools/checks/personal-tables.mjs`: `personal-tables ok: 8839 files`.
5. **HOLDS.** One after the other, on the code as it is now: `node tools/verify.mjs --only typecheck`: `verify: ok in 67.8 s`; `--only lint`: `verify: ok in 22.2 s`; `--only check`: `check ok`, `verify: ok in 117.9 s`.
6. **DOES NOT HOLD.** No whole run has ended, and the one that was begun has a red test.

The logs of 1 to 5 are `.tmp/tup3s03-{a,b,c,d,e,tc,lint,check}.log` on this machine only.

Verify: the run of 19:52 UTC was not awaited (the coordinator's word: end, and leave it running). At 20:21 UTC it was still going, with one test red: `packages/server/test/api-keys/access.test.ts`, "no private handler of scope tenant answers a key's context" (15 tests, 1 failed). It cannot end with exit 0. Log: `.tmp/TUP3S03-verify.log`, process id in `.tmp/TUP3S03-verify.pid`.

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

Each was put into the code alone, `pnpm test packages/server/test/personal/pages.test.ts` (35 tests) was run, and the code was put back. All 12 turned it red; afterwards `git diff` was byte for byte the same.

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

Deviations:
- `docs/ARCHITECTURE.md`, not under "Owns", got one row in section 10: `packages/api-contract/test/contract.test.ts` holds the contract to that table, and its list of exceptions takes only rows of the design tables it reads, which part 47 is not.
- `list` has no input schema (the brief writes `list({})`; that call still works): an empty object schema has no wrong input, and `assistant/parity.test.ts` asks for one of every schema.
- The word `move` is not among the words of the assistant's row for `update`: with it `assistant/find.test.ts` no longer found `records.update` in the first two for "move a deal". The row was changed, not the test.
- `title` has no length and `root` no form in the contract; the server judges both, so that a repeated command is answered first. Missing or malformed members are the contract's own 400.
- `typedLines` moved together with `typedText` to `packages/server/src/typed-text.ts`, because both use one rule of what cannot be seen; behaviour unchanged.
- `whileHeld` and `elsewhere` moved out of `personal/pages-part.test.ts` to `personal/held.ts`, so that both files use them; `whileHeld` now also hands its callback the holder's connection.
- Single lines outside "Owns": `billing-stage/matrix.test.ts` (`personal.pages.list` among the reads), `assistant/rules.test.ts` (the same in the overflow list), the head comment of `assistant/screen-rows.ts`.
- `docs/DECISIONS.md` has four lines `- TUP3S03:` (a removed page is made anew; what the contract leaves to the server; `CONFLICT` and ids; `typed-text.ts`).
- The whole run was left going when the builder ended, against the brief, on the coordinator's word.

Skipped: no live check; the step needs no account or key.

## Still to do

1. **Repair the red test** `packages/server/test/api-keys/access.test.ts` (line 501). It calls every private tenant procedure with an API key's context and wants one exact message; only `changes.since` and `formulas.functions` are named otherwise. The log had not printed the difference yet, and the file was not run alone. Likely cause, read from the code and not proved: `personalCaller`, which the brief wants as the first line, refuses a key with its own `FORBIDDEN` before `tenantContext` can throw that message. See the difference first. If all four `personal.pages.*` are refusals, name them there with their exact message and the reason, nothing broader. If one is `answered`, that is a hole: repair the handler, not the test. This was missed because no named test of the brief covers the file.
2. **Read the rest of the run of 19:52** if the log is still there: it had not ended, so other tests may be red too.
3. **A whole `pnpm verify`** alone, to its end, after 1, then the line `Verify: exit 0 in <n> s`. It is also the first to read the change TUP3S02's review made after its own whole run (`HANDOVER.md`).
4. After 1, run the named tests, typecheck, lint and check again as far as the repair touches them; then write `autobuild/reports/TUP3S03.md` from this draft.
5. The independent review of the step has not begun.
