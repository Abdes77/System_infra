# TADSS09c · What raises, and what may follow

- Mark: needs TADK and TADH. Exactly: as TADSS09a. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Requirements: Q41.1104. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1104`

## Outcome

Before anything is sent the core knows whether a request can raise spending and refuses one that does not come last, whatever a
binding says; LinkedIn has one narrow exception.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/core/steps.ts, binding.ts, core/refuse.ts
- autobuild/steps/TADS-part-a.md, A (`name`, `raises`, `confirm`, point 4) and C (Q41.1588, Q41.1589)

## Owns

- packages/server/src/advertising/core/order-of-steps.ts, one export line in core/steps.ts
- packages/server/test/advertising/order-of-steps.test.ts, fixtures/open-group.json

## Do not change

- `defaultStep` (TADSS09a).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `isRaising(step)`: `setStatus` active, `setBudget`, `setEndDay`, and every step that says `raises: true`. `assertOrder(steps so
  far, next)` throws before anything is sent when a raising step is not the last, is in a change of another kind, or is followed by
  another (only `setEndDay` repeats, once per ad group). It judges `defaultStep` and a binding's own `nextStep` alike. Both are
  exported by `core/steps.ts` too.
- **A step whose operation has `effect: 'change'` and is not one of `wire.operations` carries `name` and `raises: true | false`**;
  else it throws. A `name` that is the name of a known operation throws. In a change of kind `set_account_cap` a step says `raises:
  false`.
- A step with `confirm` counts as one with its read: nothing follows a raising request.
- **LinkedIn's exception, exactly the list of Q41.1588 ("The exception in the core")**: `setStatus` active on the group with the key
  `open_group` counts as setup only when **every** line of it holds. The core reads this from `done` of this run and from the mirror
  rows, never from the binding's word: `state_group` of that group says `DRAFT` or `PAUSED`; `under` is complete with one row that
  is not removed, the only ad group of ours, `dailyMinor` and `endDay` not null and equal to the mirror's; both mirror rows `ours`;
  `state_run` says `DRAFT`; at most 60 seconds old by `adsNow()`. After `open_group` only `start` of that one campaign may follow in
  the same run, and a change may not end `applied` after it.
- **No other platform and no other action has an exception**, and no member of a binding can switch one on.

## Done when

- `fixtures/open-group.json` first: the good case, and one for each line of the exception broken alone: each makes it raising and
  `assertOrder` throws before anything is sent; the good case at each other platform throws
- a planted `nextStep` that raises early, twice, in a create, or as an extra without `raises` throws
- no sequence of 2,000 generated states has a raising step before the last but the exception
- the attack cases of TADSS09a that need `assertOrder` are run here (contract section 4: their `step` moves)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/order-of-steps.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS09c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Sending `open_group` (TADSS10c), its settling (TADSS15d), the binding of LinkedIn (TADL2).

## Review

By an agent that did not see the work, on Fable at high effort. Break the exception: find a state in which a group is opened with
something under it that can spend. Then write a binding that tries to spend early. A reviewer does not run the full `pnpm verify`
(contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: **first the exception of LinkedIn (`open_group`), line by line**; then `isRaising` and `assertOrder` (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS09c | second look at **first the exception of LinkedIn (`open_group`), line by line**; then `isRaising` and `assertOrder` (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS09c'` |
```
