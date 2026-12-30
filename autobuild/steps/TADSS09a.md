# TADSS09a · Steps of a change

- Mark: needs TADK and TADH. Exactly: `ChangeAction`, `CAPABILITIES` of `@erp/ads`; `binding.ts` (TADSS07b). Read what TADSS01 wrote
  in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1104. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1104`

## Outcome

A pure function says the next request of any change from what is done so far, so that a change can go on after a crash, and nothing
that can spend is sent before everything else is done.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A: `ApplyStep`, points 8 and 9
- packages/ads/src/change.ts, capabilities.ts
- packages/server/src/advertising/binding.ts, wire.ts
- autobuild/specs/part-41/NOTES.md section 8, "From TADB", "From TADF", "From TADT"

## Owns

- packages/server/src/advertising/core/steps.ts
- packages/server/test/advertising/steps.test.ts, fixtures/steps.json

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `defaultStep(ctx, action, facts, done)` by the eight rules of Q41.1104. Cases first: `fixtures/steps.json` lists per action kind
  and platform the sequence of step keys, `after`, and which step raises, before the code.
- `set_budget` uses `after: 'value'`, always, at TikTok on an ad group as well: an ok answer there does not prove the budget (NOTES,
  TADT). `set_status paused` is one step, `after: 'repeat'`: a stop that is `unknown` is sent again.
- Checks before a start are read in the same run; an older `done` entry of a check does not count.
- The start day sent is the later of the plan's and today in the account's zone (`ctx.now`); a `done` entry `start_day` wins over
  both. TADSS16 writes that entry when LinkedIn answers `DATE_TOO_EARLY`.
- A step whose body would pass 262,144 bytes is split where the rules allow (keywords 100 at a time) and otherwise fails at build:
  only an `uploadImage` may be larger.
- **A key holds our own id of the object, never a position** (Q41.1519, 9; differs from `setEndDay:<n>` of Q41.1104): `end_day:<our
  id of the ad group>`. The change is finished when every ad group that is **now** not removed has its entry.
- **Which entries a step may see is the core's to say** (Q41.1519, 8): pure function `doneFor(action, done, runStartedAt)` here,
  used by TADSS10c: for `set_status` active only the entries of this run; for `set_budget` and `set_end_day` older entries of reads
  are left out, those of changes stay; a key that comes again replaces its older entry.
- `defaultStep` has no `open_group`: LinkedIn's start is its binding's. It fills none of the new members but `after` and `keep`, so
  a binding without them behaves as before.
- **`fineWhen` with class `transient`** counts only on a step with `after: 'repeat'` that neither raises nor creates **nor sets a status, a budget, an end day or a cap**, and only with `whenFine` (a `tie:` step
  must never fail a create; a pause is `repeat` too, and one whose answer was lost must never count as done: contract section 15); on any other step it is a mistake of ours and throws (`checkStep`, here). There `transient` keeps its
  rule: unknown, read back.

**Replan of 25 December 2026** (it wins over the lines above):

- `defaultStep` gives each id of `objectIds` with its kind (`ObjectId`, TADSS07b), and every fact it reads may be missing for a kind of
  change but `account`.

## Done when

- every row of `fixtures/steps.json` names the kind of each id
- `fineWhen: ['transient']` on a tie step is accepted, on a create, a budget, a start, **a pause of campaign, ad group and ad**, a cap, a step with `after: 'value'` and a tie without `whenFine` it throws
- every row of `fixtures/steps.json`; each of the eight rules has a named test
- the same `done` gives the same step for 2,000 generated states
- three ad groups A, B, C: A done and removed between two runs, or D added: each that is there now gets its request, by its own key
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/steps.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS09a` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `isRaising`, `assertOrder` and the exception of LinkedIn (TADSS09c); finding places and files (TADSS09b), sending (TADSS10b, 10c).

## Review

By an agent that did not see the work, on Fable at high effort. Write a binding that tries to spend early and see it refused. A
reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: `defaultStep`, `doneFor` and the keys by object (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS09a | second look at `defaultStep`, `doneFor` and the keys by object (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS09a'` |
```
