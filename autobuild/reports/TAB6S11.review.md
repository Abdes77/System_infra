# Review of TAB6S11, and of milestone M1 as a whole

Two problems found and fixed, both in `packages/server/src/experiments/kinds/text-rules.ts`, each with cases in `packages/server/test/experiments/text-rules.test.ts` that fail with the builder's file.

1. **Medium: harmless sentences refused as an amount of money.** Lower-case currency codes count since this step, and a mark is also read as the number 2026. So `Matatapos sa {{date}} ang inyong trial.` was `text_money`: `ang` and `mga`, two of the commonest small words of Filipino, are the codes ANG and MGA. Both now count in capitals only, like `all`, `try` and `top`.
2. **Low: a telephone number that passes since this step.** Numbers in threes are now taken out before the marks are filled in, so `Call 123,456,{{date}}` lost its first six digits and passed; before the step it was refused. A mark after a comma now keeps the number, as a digit does.

One line was added to `docs/DECISIONS.md`. No existing expectation was changed.

## Run after the fixes

- The `pnpm test` command of "Done when": 57 files, 1,350 tests passed.
- `node tools/checks/frozen.mjs --reviewed`: exit 0. `node autobuild/steps/tab6-checks.mjs phases`: lint, typecheck and check exit 0.
- **The full `pnpm verify` was not run again** (TAB6-common.md: a reviewer who changed a file runs the step's commands and the phases). The builder's `Verify:` line and its record are of the code before these fixes. The build pauses after this step, so the next full run may be days away.

## Checked: this step

- `check`, old against new: 60,000 random mixtures of numbers, dates, marks, codes and links. Besides problem 2, the refusals that went away were real dates in the new forms and times beside a mark, both decided in the step. Twelve repeated units at 15,000 bytes: 61 ms at most.
- `undo` by the time of the change instead of the brief's `rev`: read for two applies, returns in both orders, the same words twice, a second return, a clock set back and a transaction that breaks. The time is compared and restored in the one update, so what is in use is always one of the wordings asked for. The interface `ApplyFns` on TAB3's pushed branch passes `before` and `after` on unread, so `{ versionId, at }` fits it.
- `apply` reads the version before its first statement and uses its own copy alone.
- Tests: the seams run on the real modules and roll back; the changed expectations follow the new shape and are not looser, except that three files now look at their own rows only, as the brief asks.
- The row in `docs/THREAT_MODEL.md` agrees with migration 4350.

## Checked: TAB6S05a and the milestone

TAB6S05a (its only review) was read in full except its tests of refusals, which were read through the further reading. Of the other steps I read the check, the migration and the staff page's list and dialogs; for the rest I relied on their own reviews.

- Both procedures carry `experiments.read` and are refused without it, without a second factor and without a session. Neither writes or names a company.
- A wording with a fault, of the other group or under a wrong `ref` is refused before the first statement; the foreign key stops the other group a second time.
- Every statement runs on the caller's transaction, so no lock is held while a second connection is waited for.
- Only `texts-race.test.ts` commits words in use, and it is in `ALONE_FILES`. `text-seams.test.ts` locks both groups in one transaction; every other file read locks one, so they cannot lock each other out.

## Left as it is

- `ils` (French "they") and `nok` (Norwegian "enough") beside a number or a mark are refused: they are the codes of currencies in wide use.
- `check` accepts a wording of 16,308 to 16,384 bytes that `experiments.create` then refuses with `size`. The builder reports it; the limit is the engine's.
- `月額49円` and `49,-` still pass, as the builder says; the brief lets nothing else of the check grow.

No frozen contract file was changed by the step or by this review, no path the builder was barred from was touched, and nothing was copied from elsewhere.
