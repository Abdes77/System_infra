# TADSS18b · Plans: launch and end

- Mark: needs TADK and TADH. Exactly: `planChanges`, `fundedUntil`, `largestMovableDaily`, `largestBudget` of `@erp/ads`. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1163. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1163`

## Outcome

A plan is launched, launched again as a new version, and ended, without a second object and without an end day nobody can move.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/ads/src/{diff,budget}.ts; packages/ads/test/kad1/pipeline.ts, "A plan's new version"
- packages/server/src/advertising/plans/{store,preview}.ts, changes/write.ts

## Owns

- packages/server/src/advertising/plans/launch.ts
- packages/server/test/advertising/plans/launch.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `launchPlan(db, actor, { planId, version })`, `endPlan` as Q41.1163, the third argument an object (TADA adds a member later; none
  now). One transaction: lock `ads_settings`, live objects, `planChanges`, write.
- End days: `fundedUntil` with the plan's campaigns as active items, or 35 days ahead for connected accounts.
- **A new version with a nearer last day at Google**: moving the end day starts the month's allowance anew and the guard may refuse
  it. Then the end day stays and the campaign is paused on the plan's last day: `launch` writes each campaign's `plan_last_day` (the
  record does it for a campaign it creates), and TADSS20b pauses it. `launch` alone sets `running_version`; saving a version changes
  neither. A last day that is over is never sent: a pause instead.
- Budget and end day of one Google campaign in one version are two changes one after the other, the lowering one first.
- `gone_at_platform` is shown and not made again; an account the version drops is paused (`LiveObject.platform`).
- The difference is one list, made in one place and filterable there, before anything is written; the modes of the tenant and of the
  plan's accounts are read in that place too, under the lock on `ads_settings`. TADA adds two options there after the merge; build
  none.
- What `paused_by` `policy`, `staff` or `safety` paused is not started by a later launch (TADSS16's table; the kernel's rule).
- **A newer version cancels what the older one still wanted**: in the launch's own transaction every open change (`proposed`,
  `waiting`, `ready`, not `partial`) of an older version of that plan that the new one does not want, such as the `create_ad` of a
  dropped ad, is `cancelled`, reason `plan_moved_on`. `sending`, `unknown` and `partial` are finished; what they make is paused by
  TADSS16b.
- A `set_account_cap` that is under way is no change of a plan's version and is never cancelled here (`isCapUnderWay`, TADSS15a).
- From TADSS03b: a plan that is `running` has a `running_version`, a `draft` has none, and it is never above `current_version`:
  status and version are written in one statement. Lock `ads_plans`, never a version.

**From the finished steps (23 December 2026, chain C):**

- `cancelOpen` with `reason: 'plan_moved_on'`; without a reason it is `stopped`.
- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)
- ads_plans is locked last, after ads_changes and ads_objects (docs/ARCHITECTURE.md; clearOld does so too): read the plan without a lock under lockSettings, write changes and objects, then lock and write the plan. savePlan takes lockSettings first as well. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- A new ad group in a running campaign gets the **earliest** of the plan's end day, the account's and the campaign's present one (TADK,
  point 7).
- `planChanges` pauses the campaigns of a dropped account by itself; `account_unknown` comes only for an object of a platform that is
  none of the six (5): its campaigns are paused with `pauseCampaign`, and `account_malformed` tells staff.
- Two keywords that differ only in capitals: another spelling in a new version makes one and pauses the other (8); a test shows it,
  nothing is built for it.

## Done when

- **the preview equals what a launch writes**, change by change, for a first version, a second with less and more, and one refused by the guard (from TADSS18a); and: a third ad group added to a campaign whose end day is nearer than the plan's; a keyword written in capitals in version 2; and: version
  2 drops an ad whose create is ready, waiting, proposed, sending, unknown and partial: the first three are cancelled, the others end
  paused; a change both versions want is kept
- an ad paused by the basis `test`, then version 2 with that ad: it stays paused
- version 2 saved with another last day and not launched: nothing moves
- launch, repeat after a stop at every write (a fault seam), version 2 with less, more, another ad, no campaign for one account
- the nearer day at Google, refused: end day unchanged and a pause due
- two launches at once; a second plan on the same account
- a launch while `stopping`: refused
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/plans/launch.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS18b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Moving end days (TADSS20b); the whole with figures (TADSS18c).

## Review

By an agent that did not see the work, on Fable at high effort. Launch twice in every way you can think of and count the objects. A
reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: launching and ending a plan (money path), and what a newer version cancels. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS18b | second look at launching and ending a plan (money path), and what a newer version cancels (independent review done on Opus at high) | `git log --oneline --grep '^TADSS18b'` |
```
