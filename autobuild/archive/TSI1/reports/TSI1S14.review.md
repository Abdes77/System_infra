# Review of TSI1S14: Documents

Reviewed: the recipe in `docs/HOWTO.md` and the section in `docs/RUNBOOK.md`, against the code they describe; the architecture section and the decisions were read more lightly, as the brief asks. Both texts needed corrections. No code, test, check or frozen contract file changed.

## Found and corrected in the recipe (`docs/HOWTO.md`)

1. **Serious.** `noteQuiet` throws a `TypeError` when the process has not registered the automation (`packages/server/src/automations/note.ts`). Only the worker and the cron drain call `registerServerJobs`; a process that serves a person's request does not. Following the recipe, a "stop" or take-over stored in a request would have been undone. The recipe now says to register first.
2. **Serious.** It did not say that what can change during a run (a stop word, a take-over) is no limit (design 5.2). Made a `never` limit, it would count as a touch against sound versions. Added.
3. **Medium.** It did not say that a limit states what must hold while its `code` names the breach, nor list the four `op`. A builder could have written `fact_not_on_page` the wrong way round. Added.
4. **Medium.** In `exceptions.json`, `tools/checks/automations-registered.mjs` wants `registerAutomation` called in the folder of one of the listed files, and refuses a file listed twice. TSI5 and TSI6 have files under `callers` now. Added.
5. **Small.** Added: a quiet run counts only its touches; `tokens` in the outcome; nothing is recorded on number 0; `better` in a figure; `meanBefore` is `null` at a mean of 0 too.

The recipe has 60 lines (at most 60). Two lines are now long, because of that limit and the next point.

## Found and corrected in the runbook (`docs/RUNBOOK.md`)

6. **Small.** It did not say that the switch as a rule repairs nothing when the version in use is already "from the code". Added.
7. **Small.** "In the drawers, save" left out the order: turn the switch, save, then answer the question. Added.

## Not changed, for the chain session

- **Fault of the code:** `noteQuiet` can undo a customer's stop when the automation is not registered in that process (point 1). Nothing calls it yet outside tests. Better repaired in code before the first automation with `quietEnds`.
- **Limit of the check:** `node autobuild/steps/tsi1-checks.mjs docs` compares with `HEAD`, which is the builder's commit during a review. It reports a reviewer's change of most of the builder's own lines as "a line of another track is gone". I did not touch the check; the corrections are added lines, and changes to four lines it allows. The recipe reads less smoothly for it.
- The faults the builder named (an automation without a model cannot stand under `registered`; `{ staff: true }` limits refuse nothing until TSI2) are right by the code.

## Checked

- `node autobuild/steps/tsi1-checks.mjs docs`: `tsi1 docs ok`, exit 0, after the last edit.
- `node tools/verify.mjs --only check`: `verify: ok in 91.8 s`, after the last edit.
- By reading: the recipe against `with-version.ts`, `note.ts`, `results-job.ts`, `totals.ts`, `registry.ts`, the definition rules of `@erp/automations`, `knowledge/automation.ts`, `automation-run.ts` and `extract.ts`; the runbook against the components of `/automations` and their catalog texts.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

Not done: the pages were not opened in a browser; the readings in the architecture section were compared with the reports of TSI1S12a and TSI1S13, not measured; the full `pnpm verify` was not run (chain rule of 29 December).
