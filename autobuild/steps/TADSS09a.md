# TADSS09a · Steps of a change

- Mark: needs TADK and TADH. Exactly: `ChangeAction`, `CAPABILITIES` of `@erp/ads`; `binding.ts` (TADSS07b). Read what TADSS01 wrote
  in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1104. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1104`

## Outcome

A pure function says the next request of any change from what is done so far, so that a change can go on after a crash, and nothing
that can spend is sent before everything else is done.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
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
- `isRaising(operation, input)`: `setStatus` active, `setBudget`, `setEndDay`. `assertOrder(steps so far, next)` throws before
  anything is sent when a raising step is not the last, is in a change of another kind, or is followed by another (only `setEndDay`
  repeats, once per ad group). It judges a binding's own `nextStep` too.
- `set_budget` uses `after: 'value'`, always, at TikTok on an ad group as well: an ok answer there does not prove the budget (NOTES,
  TADT). `set_status paused` is one step, `after: 'repeat'`: a stop that is `unknown` is sent again.
- Checks before a start are read in the same run; an older `done` entry of a check does not count.
- The start day sent is the later of the plan's and today in the account's zone (`ctx.now`); a `done` entry `start_day` wins over
  both. TADSS16 writes that entry when LinkedIn answers `DATE_TOO_EARLY`.
- A step whose body would pass 262,144 bytes is split where the rules allow (keywords 100 at a time) and otherwise fails at build:
  only an `uploadImage` may be larger.

## Done when

- every row of `fixtures/steps.json`; each of the eight rules has a named test
- the same `done` gives the same step for 2,000 generated states; no generated sequence has a raising step before the last
- a planted `nextStep` that raises early, twice, or in a create throws
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/steps.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS09a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Finding places and files (TADSS09b), sending (TADSS10b).

## Review

By an agent that did not see the work, on Opus at high effort. Write a binding that tries to spend early and see it refused. A
reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS09a | second look at `defaultStep` and the rule that the raising request is last (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS09a'` |
```
