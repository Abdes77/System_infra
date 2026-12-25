# TAB6S11 · The first milestone put together, on `main` alone

## Outcome

Everything TAB6 built before the merge of the needs works together on `main`, was read by somebody who did not build it, and the briefs that wait for TAB2 and TAB3 fit what was really built. After this step the build stops until the needs are there (TAB6-session.md), perhaps for days: nothing half done may lie here.

## Read

- autobuild/steps/TAB6-common.md; the reports TAB6S01a, S03a, S04a, S02, S05a, S09a and their reviews (`Settled details:`, `Plan changes needed:`, `Flaky:`, `Not verified:`)
- `.tmp/fable/TAB6S02.md` and `.tmp/fable/TAB6S05a.md`, **if they are there**: further readings of the tables and function, and of the limits, the check and the way back (S03a and S05a)
- the briefs TAB6S10, S05b, S01b, S04b, S06, S09b, S07 (only to compare names)

## Owns

- packages/server/test/experiments/text-seams.test.ts (new); docs/THREAT_MODEL.md (its one row); repairs in every file that TAB6S01a to S09a made or changed, with a case beside each; autobuild/reports/{TAB6S02,TAB6S05a}.fable.md (TAB6S02's is there already); docs/DECISIONS.md

## Do not change

- packages/server/test/experiments/text-cases/** (a wrong answer there: `Plan changes needed:`), 4350_text_versions.sql once it is applied (a repair is 4351), the briefs and plan.json

## What to do

1. **The seams**, in `text-seams.test.ts`, on the real modules and the test database, in one transaction that is rolled back (TAB6-common.md, "Tests that share the texts"): a wording goes through `experiments.texts.check`, into use with `textApply.apply`, is read in the same transaction by `texts_in_use()` and `textInUse` (that the client role may call the function is shown in TAB6S02), is laid over by `billingNoticeMessage`, and comes back with `undo` to the golden mail; `ref`, `builtIn` and content are the same at each place (canonical JSON, after the way through `jsonb`); a content of 16,384 bytes fits the table; the two groups never mix.
2. **The further readings**: for every finding that says MUST and shows how it goes wrong, repair it with a case that failed before; one that does not hold gets its reason in the report. Copy each file unchanged to autobuild/reports/<step>.fable.md. Of TAB6S05a.md, Part 1 (also kept as autobuild/reports/TAB6S03a.fable.md; copy it to .tmp/fable/TAB6S05a.md if that is missing), repair these SHOULD findings too: the harmless sentences refused (`(23:59 UTC)`, the dates `12/30/2026`, `30-12-2026`, `2026/12/30`), a scheme after a digit, `Call 0800 123,456`, a content of 16,384 bytes that has no fault but is `text_size` for `textVersion`, and a test that holds the values of `TEXT_LIMITS`; every other SHOULD is repaired or gets its reason in the report. A file that is not there: say so in the report, line `Fable:`, with the line of autobuild/FABLE_OWED.md that stands for it.
3. **The later briefs**: compare every name, signature and file of TAB6's own code that they quote with the code. Differences go under `Plan changes needed:`, one line each: brief, what it says, what is true. Nothing to change: `Plan changes needed: none`.
4. Look at the diff of the milestone as a whole (`git diff <commit before TAB6S01a> -- packages apps e2e tools`): two ways of doing one thing, code nobody calls and nobody will, a text without a catalog key.
5. **Amounts of money that still get through** (review of TAB6S03a): `49 usd` and `usd 49` (lower-case codes beside a number), and currency words in Arabic (`49 دولار`, `يورو`, `ريال`, `درهم`, `جنيه`), which matter once Arabic texts are proposed. Refuse them, in text-rules.test.ts one case each; the codes that are also common words (`all`, `try`, `top` and their like) stay allowed in lower case, as TAB6S01a's cases say. Names of currencies come from `Intl.DisplayNames` where that is shorter than a list. Nothing else of the check grows.
6. **docs/THREAT_MODEL.md**: a CF-8 row for `platform_api.texts_in_use` (review of TAB6S02). The missing rows of TAB1's four `experiment…` functions are not TAB6's: write them under `Settled details:` as a finding for the chain session.
7. **Two tests of TAB6S02** (its reading, autobuild/reports/TAB6S02.fable.md, SHOULD 1 and 2; copy that file to .tmp/fable/TAB6S02.md if it is missing there):
   - `packages/server/test/isolation/text-versions.test.ts`, the case that `erp_client` touches neither table: all its statements are refused at the schema, so add the catalog line (`has_table_privilege` and `has_any_column_privilege` of `erp_client` on both tables: none).
   - `packages/db/test/text-tables.test.ts` and `text-versions.test.ts`, where a whole answer of `texts_in_use()` is compared: compare only the groups of this run and do not update pointer rows the test did not make, so that another run's committed pointer cannot turn them red. Order and left-out rows stay proved.
8. **The four SHOULD of Part 2 of .tmp/fable/TAB6S05a.md** (kept as autobuild/reports/TAB6S05a.fable.md; copy it back if it is missing), each with a case that fails before the repair:
   - `check` never hands out a version that `textApply.apply` refuses, and nothing in use reads as `text_size` (the size with and without `builtIn`; T24 through both).
   - `undo` takes back only the change it is given: when staff took the words back and put the same ones into use again by hand, the answer is `changed_since`. TAB3's engine keeps `before` and `after` as opaque JSON, so the pointer's `rev` may stand in `after` beside `versionId`. Trap: after changes 1 and 2, taking back 2 and then 1 must still work, and a bare compare of a growing `rev` would answer `changed_since` for 1. Prove both orders. If no small change does both, leave `undo` as it is and write under `Plan changes needed:` which order of returns TAB6S05b must prove at the engine.
   - `apply` takes one plain copy of the content first, and checks, hashes and stores that copy.
   - The test places it names compare only the groups, rows and sessions of their own run.

## Done when

- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/db/test/text-tables.test.ts packages/server/test/isolation/text-versions.test.ts packages/server/test/email packages/server/test/billing` passes
- `node tools/checks/frozen.mjs --reviewed` exits 0
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report has `Verify:`, `Fable:`, `Repaired:`, `Plan changes needed:` and `Settled details:`

## For the reviewer

This is the independent review of the **whole of milestone M1**, and the only one of TAB6S05a. Your prompt names the diff of this step; read besides it `git show` of each commit that `git log --format='%h %s' -E --grep='^TAB6S(01a|02|03a|04a|05a|09a): '` names, S05a first and in full:

- packages/server-admin/src/experiments/texts.ts, packages/server/src/experiments/kinds/text-in-use.ts, procedures/experiments-texts.ts and its entries in procedures/index.ts, audit.ts (`READ_ONLY_PROCEDURES`), the group `experiments.texts` of the admin contract, the line in tools/checks/experiments-imports.mjs, and each test list that grew.
- Is each procedure refused without `experiments.read`? Does either write anything, or say anything of a company?
- After every order of two applies, an undo and a transaction that breaks: is what is in use exactly one of the wordings asked for, and `before` right? Can a wording with a fault, or of the other group, get into use?
- Is a lock held while something waits for a second connection?
- Does a test commit words in use, a list or an open test of `text` without its entry in `ALONE_FILES`, or stand there although it could roll back?

## Out of scope

- Anything of TAB2 or TAB3; new behaviour.
