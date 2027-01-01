# TBLK4S07b · Which draft may hold a general block

## Outcome

While `blocks.general` is off for a workspace, the server refuses a draft that puts a general block on a page. It stands before the builder offers one (TBLK4S08), so there is no moment in which a page can be stored that the plan does not have. This rule is an entitlement: it gives nobody a right and takes none.

## Read

- autobuild/SPEC.md Q60.68; docs/design/part-60.md 2 D12 and 4.4 (last sentence)
- packages/server/src/config-edit-rules.ts lines 1 to 60, 225 to 330, 338 to 560 and 620 to 685 (the rule of `records.formulas` is the model; `rollbackFeatureIssues`); packages/server/test/procedures/builder-formulas.test.ts, builder-rollback-features.test.ts
- packages/config/src/format/refs.ts (`nodesOf`); packages/server/test/ai/builder-help.test.ts (how a proposal is judged)

## Owns

- packages/server/src/general-blocks.ts (new) and its call in config-edit-rules.ts; packages/server/test/procedures/builder-general-blocks.test.ts (new); docs/DECISIONS.md

## Do not change

- packages/blocks/**, packages/builder/**, packages/config/**, apps/**; docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4*

## Interfaces

Today `featureIssue` knows no block at all, and a block whose key is off is only not drawn; the design's "as it refuses a block whose key is off" describes a rule that does not exist yet. The new one stands in a file of its own, because TBLK3 adds `runOperation` to it:

- `GENERAL_BLOCKS = ['settings']`, a list later tracks add to. Blocks in `children` and in every slot count, at any depth.
- While the key is off an `add` or `update` may not write a page with a general block the page did not hold before the call. **Held** means: a node of the same id and the same type stood in this page, as the draft over the layers below showed it before the call; compared with that state, never with an earlier operation of the same call, so nothing can be split over operations. Moving such a node inside the page and changing its settings pass; a copy (a new id) and another type under the old id do not.
- A `restore` is judged as for `records.formulas`: by the body it shows again. `remove` passes, and so does every page that has none.
- **A rollback passes** and `rollbackFeatureIssues` stays as it is: the key governs what the plan offers, not access, and the block is not drawn while it is off. The same holds for a template's own page.
- The refusal is the one the other rules give, with the key. No procedure asks this rule about reading or changing a setting: that stays with the settings' own feature and grant.

## Done when

- builder-general-blocks.test.ts over `builder.draftApply`: key on and off; `add`, `update`, `restore`, `remove`; nested in children and in a slot of `tabs`; split over two operations; taken away after the page was published: the page still opens in the builder, a title and another block change, the block's own settings change, a second one and a copy are refused; another type under the id
- one test that a rollback to a version with the block passes while the key is off, and that nothing of it is drawn (`BlockBoundary`'s rule, by name)
- a proposal of the assistant with the block is refused by the same rule
- the gate's commands exit 0; a whole run follows the review

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). After the review one whole run covers every test of the repository, on GitHub or here, and the step does not end before it is green; a red one costs an hour, so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Try to store the block with the key off: split over operations, nested in a slot, as a copy, by another type under an id that is held, by restore, by the assistant. Is a page that already has it still editable elsewhere? Does any refusal of today change?
You never run the whole verify and never wait for one. If you are called because a whole run of this code was red (`.tmp/tblk4/whole.log`, or the jobs the track session names): repair its cause, prove it with the test that failed, and add it to the review report. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- The builder (S08, S10); the action `runOperation` in the same rule (TBLK3).

## Agreed with the chain session on 31 December 2026

- This step writes the rule for `blocks.general` in `config-edit-rules.ts`. TBLK3 adds beside it one call of its own finder, for the action `runOperation` only, with its own test. Keep our call a separate line, so that both stand side by side at the join; do not write TBLK3's part.
- The report lists every way a draft or a published configuration is written (editor, import, template, rollback, the assistant's proposals, API) and says for each whether the rule is asked, with the test, or why not. Rollback passes, as said above.
