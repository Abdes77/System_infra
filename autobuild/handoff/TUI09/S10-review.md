# Review of TUI09S10

**The full verify is not green for the reviewed code.** Three runs were started and none passed: two ran to the end with
exit 1, one was stopped by me once it was red. Every red is a 200 ms time limit in
`packages/ads-text/test/hardening.test.ts`, which this step does not touch. That file is not in `KNOWN`, so
`node autobuild/steps/tui09-checks.mjs verified TUI09S10` refuses the log and the gate will be red. See "Full verify".

## Found and changed

1. **Medium (access): records of a source that is refused later stayed on the screen.** `useRecords` keeps its rows when a
   refetch answers `FORBIDDEN` or `NOT_FOUND`. The timeline showed the "could not be loaded" line and still showed the
   titles, labels and dates; the block's comments and changes disappear in that case. `RelatedChain.tsx` now drops
   the source's rows until a read succeeds; after any other failure they stay. Test: `related.component.test.tsx`,
   "hides the loaded records of a source that is refused later, until it is read again". It fails without the fix, and
   so did a scratch test on the real `RuntimeDataProvider`.
2. **Medium: the settings form offered title fields that made the source vanish.** `titleFieldId` accepted any text, so the
   picker offered system fields ("Created at"). They are not among a type's fields, so `visibleRelated` dropped the source
   without a word. It is now a custom field id, as `fieldId` and `dateFieldId` are. The builder's test held the wrong
   expectation (`titleFieldId: 'x_status'` accepted): corrected, and `createdAt` is now refused by a test.
3. **Low: a field with several references gave a source that always fails.** The server refuses `eq` on `multiReference`.
   The picker now offers only `reference` fields, and `visibleRelated` leaves out any other type. Two tests.

Also changed: `packages/server/src/ai/block-catalogue.json` (by `pnpm ai:catalogue`), `docs/BLOCKS.md`, two
`- TUI09S10 (review):` lines in `docs/DECISIONS.md`. No frozen contract file changed; nothing was copied from elsewhere.

## Noted, not changed

- Each shown related entry asks for its own label (`records.labels`): 12 entries gave 12 calls, and the client does not
  batch. The builder recorded this choice in `docs/DECISIONS.md`.
- A failed source counts as ended, so older entries of other feeds may show until it is read again. Also recorded there.
- A very long `add` label does not wrap inside its button (from the classes; not checked in a browser).

## Full verify

`erp_test` was rebuilt before each run; nothing else ran beside them.

- Run 1: exit 1 in 4830 s, 3 failed, 114376 passed: "100,000 characters within 200 ms" > "letters of another script"
  (211 ms), "full-width letters" (234 ms), "signs for letters".
- Run 2: stopped by me after about 3500 s, when "letters of another script" and "signs for letters" were red. Not a
  complete run.
- Run 3: 1 failed, 114378 passed: "letters of another script" (221 ms). Its log is `.tmp/TUI09S10-review-verify.log`:

Verify: exit 1 in 4640 s

- The file alone: green 2 of 2 after run 1. After run 3, beside 20 other test files: "letters of another script" red again.
- Cause outside this step: main has the repair ("Ad texts: check a long line in about half the time", pull request 224,
  closed 25 December 2026); this branch does not have it. `packages/ads-text` is frozen here, so I did not touch it, and
  I changed no limit and no known-red list.
- **Needed to close the step:** main merged into this branch (or those commits), then one full verify.

## Ran:

- The step's tests before my change: 13 files, 336 tests passed.
- After it, with `packages/builder/test/forms` and `packages/runtime/test/timeline-block.test.tsx`: 21 files, 418 passed.
  Again after run 3 (without the runtime file, with `hardening.test.ts`): the one red was the `ads-text` limit.
- `node autobuild/steps/tui09-checks.mjs static`: typecheck, lint and check exit 0, before run 1 and after run 3.
- `git grep` for a floating `fc.assert`: two hits in `packages/experiment-rules/test` (`guard.test.ts`, `move.test.ts`), both
  returned by an arrow function, neither of this step. The step has no file under `e2e/`.

## Tried:

On the real `RuntimeDataProvider` with a faked API, in a scratch test since deleted:

- 12 records in pages of 5 with cursors, beside a comment: 13 entries, none twice, the comment in its place by date.
- A refetch answered `FORBIDDEN`, then "Try again": problem 1; the records come back after a good read.
- A source, then the whole related type, hidden while a comment is being typed: the text stays, and in the next 65 s
  nothing is asked for the hidden source.
- The query through the real filter evaluator: matches a dated record that points here; not one without a date, nor one
  that points elsewhere; `multiReference` throws "eq on multiReference" (problem 3).

## Read:

- The whole diff and all of `timeline/` it touches; `timeline-merge.ts`, the calendar's `query.ts`, `settings.ts` and source chain.
- Callers and what is below: `useRecords`, `useLabels`, `useTimeline` and `shownOf` in the runtime, the settings form and
  field pickers of `packages/builder`, `solo-settings.ts`, the filter checks of `packages/records`, the `interaction` type
  of `templates/crm` (its reference and date fields fit these settings).

Untouched save: the step adds no record form. For the block's settings, `related` and `add` have no default, so version 1
settings gain neither when parsed or migrated (`definition.test.ts`); a missing one reads as "none". By test of the parse
and by reading the form, not by a save in a browser.

Two people in one browser: the step keeps nothing beyond the runtime's cache. The component state is keyed by the user id,
and nothing is written to localStorage or sessionStorage. Read, not run.
