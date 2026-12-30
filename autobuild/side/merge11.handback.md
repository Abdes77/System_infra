# T15I merge 11: main b7b7de539b into the track

Merge commit 273fd8ae2c, pushed. Parents 5b14c53533 and b7b7de539b; merge base 287ac68c80, the main of merge 10.
Main brings TUI08 (platform migrations 5980 to 5989), TSI1 (4400 to 4402), TIP1, the end of TVSP2 and keeper repairs 17 and 18.
Second commit 44924679e8: the two test repairs of T15U, only the named file of 0d4c815bc6 and of 8719eea1bf.

## Conflicts (15 files) and how they were joined
- **DECISIONS, KPI_LOG, FINDINGS:** main's block, then ours; the T15I section stays last in DECISIONS. **FABLE_OWED:** our rows, then main's.
- **OPEN_QUESTIONS:** one hundred and one open (97, our C15I-1, main's C59P-1 to 3); all are named in the sentence.
- **contract.test.ts:** main's title with `invoicing.core` after `finance.periods`; the key list was joined by git.
- **client-role.extras.json, testing.ts, billing/support.ts:** our entries, then main's `automation*`.
- **tenant-tables.test.ts:** 66 restore, 70 keep, eight guard (75 keep in all).
- **isolation/world.ts:** our two invoices and the payment, then main's row of `automation_units`.
- `autobuild/{plan,state}.json`, SPEC, PLAN_REVIEW: ours. kpi.json, suites.json, count-baseline.json: main's, byte for byte.
- Proof by script: for the 28 other paths both sides changed, ours + main's - base was counted per line; the only differences are the titles, counts and commas above and one new line in DECISIONS. No other path differs from the side that changed it.

## Files that our pull request would have deleted
- Restored from main: the 52 run files of TUI02 and TUI09 (50 in `autobuild/steps`, 2 in `failed`). Those of TUI08 came by the merge itself. `git diff --diff-filter=D origin/main HEAD` is now empty for the whole tree.
- T15I tools, by reading: `t15i-checks.mjs` reads no folder of `autobuild`. `ab.mjs` lists `steps/*.md` only for its guard; it compares only the files it listed when the step was issued, so the added briefs do not disturb the open step T15IS16. No `ab.mjs` command was run.
- NEEDS.md, "A merge, in exact commands", still has the line that removes other tracks' new files under `steps` and `failed`. The next merge must leave it out; I did not change it.

## Silent repairs
- None needed in code.

## Looked for, nothing needed
- **Frozen contracts:** `contract:record` had nothing to record; `frozen --reviewed` ok, 54 files.
- **Migrations:** no new number twice; both local databases took main's 13.
- **New checks:** `automations-registered` and `neutral-words` are green with our code; we add no schedule and no exception.
- **New page `/settings/modules`:** draws the settings registry; the invoicing settings are per company in a table of their own, so no text is owed.
- **Undo blocks of TVSP2 (HOWTO):** `invoicing/settings.test.ts` mocks a module without the block, so it runs isolated; allowed.

## Ran here
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0, on 44924679e8.
- One vitest run on 44924679e8, the folders of the order and db client-role and automation-units, config feature-texts: 221 files, 8,816 passed, 1 skipped (`post-latency`, by its switch), **1 failed**.
- The red one is `billing/advance-notices.test.ts`, main's file: it shares one cursor row with `billing/ended-debt.test.ts`. Alone 9 of 9, three times; the two together red again (3 cases). Not repaired (rule 7 of CHAIN.md); FINDINGS T15I-M11-1. A whole verify can go red by it.
- NOT run: full verify, K1 to K7, browser suites (so the case of `formulas.spec.ts` is unproven here), `t15i-checks`, packages/records, permissions, builder.

## Doubts
1. The drafts in `side/drafts6` for T15IS16, 16b and 17 do not apply plainly (`git apply --check`; 17 only in THREAT_MODEL). Not compared with their state before this merge.
2. Nobody has reviewed this merge yet.
