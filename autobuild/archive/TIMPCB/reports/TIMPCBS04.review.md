# TIMPCBS04 · Review

No error found in `ops.ts`; it is unchanged. The tests had gaps, which are closed.

## Found and changed

All in `packages/server/test/intake-setup/ops.test.ts`. I changed one rule of `ops.ts` at a time (19 changes, each put back) and ran
`ops.test.ts` and `expected.test.ts`. For the five rules below no test failed; now one does for each. Before that TIMPCBS05 or a later
repair could have broken them unseen.

1. **Middle.** Only a type of the workspace's own gets a label field (brief, line 5). New: `review 2: a type of the template without a label field gets none`.
2. **Low.** One new option id with two labels in the same field is `stale`; else the rows of one option would go into the other. New test in `problems:`.
3. **Low.** `order` is 10 after the highest one, not after that of the newest field (line 4). New test in `ops:`.
4. **Low.** `first` counts also when the item that says so adds nothing itself (line 6). One more case in the test of `first`.
5. **Low.** An item listed twice gives no problem. The test looked at the operations only; it now looks at `problems` too.

## Left as it is

- Three other changes were not noticed by a test either, and I added none: a batch of exactly 1,000,000 bytes, which of two published themes is used (a workspace
  has one), and a lost target of a mapped field whose role makes it a choice. A fourth, the code `too_many_options` by the note of the item, was not noticed
  because the count of the options gives the same code in the tested case.
- **For TIMPC:** `stale` can stay after `reviseSetup`. It happens when a person sets an `options` item to `create`, or to `map` with `order`, and its field is hidden from
  them: the item then gets no ids. A client must not repeat `reviseSetup` until `stale` is gone; after one try the item needs another choice. Nothing is
  written in that case. `stale` instead of `not_fitting` does tell that the field exists.
- **For TIMPC:** `setupOps` trusts `objectId` and `optionIds`. A `create` item of a type whose `objectId` is that of a published type counts as made by the set-up
  (brief, line 9), so roles with `customize` that have no rule for it get the allow-all rule. The ids must come from the stored items, never from the client.
- The "Known limit" of the step report (a formula that a second reference makes invalid) stands; I kept `quote` types out of my generator.

## Checked

- The diff against the brief, Q40.509, Q40.512 to Q40.515, the review lines 1 to 6 and the plan review; what the reviews of TIMPCBS02b and TIMPCBS03 left to this step.
  The new tests read in full. The builder's test calls the real functions of the editor, and neither test writes the shared file.
- A generator of my own, not kept: 18,000 set-ups on the CRM and the small template, with an earlier set-up, hidden fields and random choices, with and without
  `reviseSetup`. Nothing threw; equal input gave equal output; no object had two updates; no published member, rule or option was lost; every
  result was sound; the same items on the result gave nothing; a cut at a random place led to the same end. In 5,682 of them the result was compared with the
  editor's own functions called one after the other: equal each time. In 6,000 a colleague published something in between: accepted and sound, no doubled
  label, `stale` gone after `reviseSetup`, and `room` right to the entry. Only the first point for TIMPC above showed.
- `node autobuild/steps/timpcb-checks.mjs tests 135 ...` with all texts of the brief -> `242 tests passed`, ok; `expected`, `types` and `pure` ok.
- `pnpm verify`, two full runs on the final code. The first ended with 1: no test failed, but the clean-up (`afterAll`) of
  `packages/permissions/test/matrix/scopes.test.ts` went over its limit of 10 s. That is a time limit outside this step; the file alone passed (3,604 tests).
  The second: `verify: ok in 1567.8 s`, `exit 0`; 51,002 tests passed, none failed, 46 skipped. Typecheck, lint and check ran as phases of it.
- No frozen contract file changed. Rule 14: no file copied, no package added, so no row in `THIRD_PARTY.md` is due.

Verify: exit 0
