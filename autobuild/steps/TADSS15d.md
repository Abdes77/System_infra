# TADSS15d · A change half done

- Mark: needs TADK and TADH. Exactly: `itemAfter` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that
  differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1153. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1153`

## Outcome

Whatever became of a change, the mirror and the budget days say what the platform was really told.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/changes/{journal,write,stop,outside}.ts, core/objects.ts
- packages/ads/src/item.ts
- autobuild/steps/TADS-part-a.md, A, point 4; C (Q41.1588, "A half-done start"; Q41.1589, "The mirror follows both")

## Owns

- packages/server/src/advertising/changes/effect.ts
- packages/server/test/advertising/changes/effect.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **A change half done** (Meta and TikTok set an end day per ad group). `effect.ts`: `applyEffect(tx, change, steps, { sentAt,
  confirmedAt })` writes to mirror and budget days what the finished steps did, through `itemAfter` only (`end_day_moved` too); a
  campaign's end day is the latest of its ad groups. `settlePartial(tx, change)` calls it and answers `partial: false`. When the
  guard, a stop or a lower limit refuses a `partial` change, the claim does that in the same transaction and only then writes
  `refused`; without it the guard would keep the old end day and the next structure read would stop a managed account as
  `changed_outside`. TADSS16 uses the same function to record.
- **After LinkedIn's `open_group`** the change is `partial`. When it then ends `failed`, `refused` or `cancelled`, `settlePartial`
  writes the group's mirror row as `active`, so that it counts in full, and calls `pauseCampaign`, in the same transaction.
- `applyEffect` also writes the mirror row of every object a finished step kept as `{ object: { kind, id, status } }`, not only the
  change's own; each is looked up in this tenant and account first, an unknown one is left out and logged by its kind.

**From the finished steps (23 December 2026, chain C):**

- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- The record of a create keeps the places that were really sent, each with the platform's own country, in `ads_objects.data.places` of
  the ad group (at most 200 places; what is longer is kept as null, "nobody can say"). TADSS09b gives them to the binding at every later
  start.
- `since` is written by `itemAfter` alone, with `end_day_moved`, and nothing sets it back to null before its week and month are over
  (TADK, point 4). A change sent again after a lost answer is told to `itemAfter` once, with the first sending and the last confirmation
  (21).

## Done when

- places of a create, of one half done and of one found by its marker (null, when the sent ones are not known); a change confirmed at
  its second sending changes the budget days once
- 1 of 3 ad groups moved, then a refusal, a stop, a lowered limit: the guard counts the later end day, nothing is `changed_outside`
- after `open_group`: `failed`, `refused`, `cancelled`: the group counts as active and one safety change waits
- an object of another account in what a step kept: left out
- every row and budget day comes from `itemAfter` (a test compares over 500 generated changes)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/effect.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS15d` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Who calls it: the claim (TADSS15c), the record (TADSS16).

## Review

By an agent that did not see the work, on Fable at high effort. Find a half-done change after which the guard believes less than the
platform was told. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the effect of half-done changes, `open_group` included (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS15d | second look at the effect of half-done changes, `open_group` included (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15d'` |
```
