# Review of TIMPCBS03 · Stages, tags, pipelines and the template hints

One problem found and changed; it does not block the step.

1. **Medium: an open stage could be put into the lost (or won) option.** When one pipeline has two stages with the same label and
   different outcomes ("Demo" lost, "demo" open), `wantedOptions` makes them one option and keeps the first outcome. `closingPick` saw only
   that one, so open records went to `lost` or `won`; with one won and one lost, lost records went to `won`. Between two pipelines the step
   already prevents this (settled detail 4). `closingPick` now gets the options as the wishes have them, and the rule holds within one
   wish too: such stages meet in one new option, with `shared_stage`. An item that may add nothing names no option for them.
   `stages.ts`, `match.ts`; test `stages: ... closes no open stage that has the label of a closing one of the same pipeline`.

A line in `docs/DECISIONS.md` records it. No frozen contract file was changed.

## Left as it is

- The "Known limit" of the step report is real: my generator met it 5 times in 9,000 set-ups, also for `Wishes.options` of the stage
  field. An ordinary or pipeline wish of another source that uses the stage field by its label can add a label that a stage wish has as won
  or lost; a run after publishing then sends that stage to the added option. Nothing is added twice. For TIMPCBS05 (hardening): its
  generator will meet it, so repair it there or make it a stated exception.
- For TIMPCBS04, nothing new beyond the step report's `For TIMPCBS04:` lines.

## Checked

- The diff against the brief, P8, P9, Q40.510, Q40.511, review line 7 and the plan review's lines 2 to 5; the two new test files, read in
  full: every "Done when" item has a test that asserts it. `setup.json` holds exactly what the brief lists.
- A generator of my own, not kept, on the CRM and the small template: 9,000 set-ups on the final code with roles, outcomes and up to 209
  options, each published into a hand-made `live`, proposed again, and revised with up to three random choices. No field above 200
  options, no label twice in a field, one field per role and type, the hint's field always used, no open stage in a closing option of
  another label, no second run that adds, every revision made twice equal without a new id. Only the known limit showed.
- `node autobuild/steps/timpcb-checks.mjs tests 95 'stages:>=11' 'tags:>=2' 'pipeline:>=3' 'hints:>=8' 'review 7:'` ->
  `159 tests passed`, ok; `types` and `pure` ok.
- `pnpm verify`, one full run on the final code -> `verify: ok in 1649.2 s`, `exit 0`; typecheck, lint and check ran as phases of it;
  50,899 tests passed, none failed, 46 skipped.
- Rule 14: no file copied, no package added, so no row in `THIRD_PARTY.md` is due.

Verify: exit 0
