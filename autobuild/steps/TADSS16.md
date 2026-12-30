# TADSS16 · Send and record

- Mark: needs TADK and TADH. Exactly: `itemAfter` of `@erp/ads`; the door. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS:
  names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1152, Q41.1153, Q41.1155, Q41.1156, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req
  Q41.1152 Q41.1153 Q41.1155 Q41.1156 Q41.1180`

## Outcome

A claimed change is sent without an open transaction and recorded with the budget days the guard needs; every error leads to the
state the spec names.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A: `ApplyFacts`, `idsOf`, points 2, 4, 8; C (Q41.1589, "The mirror follows both")
- packages/server/src/advertising/changes/{claim,journal,outside}.ts, core/{apply,outcome,objects}.ts, jobs.ts
- packages/ads/src/item.ts
- autobuild/specs/part-41/NOTES.md section 8, "From the running tracks": TADF, TADL, TADT, TADH

## Owns

- packages/server/src/advertising/changes/{apply-job,record,order}.ts, jobs.ts
- packages/server/test/advertising/changes/{apply-job,record,order}.test.ts
- packages/server/test/isolation-jobs/advertising-tads.ts: this job

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Job `advertising.apply` (`automation`): one tenant's changes one after another in the order of Q41.1156; 17 seconds left for a
  request, else `again`; `next_at` of waiting and unknown rows by `runAt`.
- `record.ts`: one transaction with the locks of the claim, with the claim's `attempt`: null from `moveChange` means a newer claim
  owns the row, and nothing is written. `days`, `since` with `endDayMoved`, `edits` only through `applyEffect` (TADSS15d), so only
  from `itemAfter`; it writes `budget_since`, `budget_previous_max`, `end_day_moved`, `ads_budget_days`. When it fails the row stays
  `sending`. The first applied `set_status active` of an account sets `first_active_at`, once. A `partial` change that ends `failed`
  is settled first.
- **Meta's first `set_account_cap`** takes `spentMinor` from `accountSpent` (TADSS22a: level `account` plus archive, never campaign
  sums; null: no cap is sent, a read is made due and the change waits, `stale`), never from `getAccount`, which answers `cap: null`
  and says nothing about spending (NOTES, TADF).
- **LinkedIn's `DATE_TOO_EARLY`** on a create that starts today (nothing was made): a `done` entry `start_day` with tomorrow in the
  account's zone is stored and the change is `again`; a second time it is `failed`, `start_too_early`, without the alarm
  `our_mistake`. The key does not change.
- Errors as Q41.1155. A limit of one object (TADSS10b, `edit_rate`) and `auth` or `permission` (`account`) go `sending → waiting`;
  they stop nothing else. A stop answered `unknown` is sent again at once, then every minute (TADSS19c).
- `month_turn` rows are taken again at their `next_at` and pass the whole claim.
- `set_status active` of a new campaign waits for every create under it and fails with `nothing_to_show` without an ad.
- **Who paused it**: one table from the basis to `paused_by`, as data (a DECISIONS line): `plan` and `runner` give `plan`, `policy`
  and `test` give `policy`, `staff` and `undo` give `staff`, `safety` gives `safety`; **one exception by reason: `runner` with
  `claim_gone` gives `policy`**, so that neither a later launch nor the going on after a safety pause starts that ad; a start sets
  it to null; `platform` is TADSS14b's. The kernel starts again only what `plan` paused, so the loser of a test stays off.
- It fills `facts.account.shareLeftMinor` from `shareLeft` (TADSS13b) and `carried`, and hands `applyChange` the start of the run.
- **`conflict`** on a change that creates nothing ends `failed`: nothing is in doubt. On a create it is read back by its marker.
- `pauseInstead` of TADSS10c: `pauseCampaign` in the same transaction.
- The record writes the mirror rows of all objects the steps kept (`applyEffect`, TADSS15d), and the ids of `idsOf`.
- **Registered with the feature `core`** (contract section 8): `runJob` skips a job whose feature is not in the plan. The job itself
  raises nothing without `advertising.core`: the claim asks (TADSS15c). So a change that was in flight when the feature went is
  still recorded and cleared up.

**From the finished steps (23 December 2026, chain C):**

- Out of `sending` or `unknown` to `ready`, `waiting` or `failed`, a row that still has an `open_step` needs `open_step: null` in `set` (TADSS15a). Give it only when the answer or the read-back settled the step, or when sending twice does no harm (a pause). To `unknown` give nothing: the step goes along.
- From `sending`, `waiting` is allowed only with `account` and `edit_rate`; the wait `stale` of a first cap is decided in the claim (TADSS15c), else answer `again`.
- A changing step that is not the last sets `partial` true in the same write (review of TADSS15a; see TADSS10c).
- `error_message` holds at most 1,000 characters (4112): cut a longer text first, else the recording transaction breaks.
- `accountSpent(on, accountId, now)` takes `now` (TADSS22a).
- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- Order inside a tenant (TADK, point 24): end days that are moved to an earlier day go before all others; a raise and a start leave in
  the same run in which they were judged.
- The first applied start of an account makes `figures` and `watch` due in 15 minutes: until something was read every day since the
  start counts as still to come (16).
- `DATE_TOO_EARLY` is treated so on a **create** alone; on any other action it is `invalid`, and the change ends (TADL2 asked: a start
  refused so must not come again for ever).
- Facts: `account` for every change, `places` as TADSS09b says; `shareLeftMinor` is filled with `shareLeft`, which holds the platform's
  fee back already.
- `facts.effect` is `guard.effect` of the row (contract section 13), null for a `set_end_day` later than the end day of one of the campaign's ad groups. `guard.spentMinor` and the instant of an applied cap stay on the row: the cap's
  rule reads them (section 12). When a cap ends, `end_days` is made due.
- `defineJob` names `account: 'records'` for `advertising.apply` (contract section 8; the check `job-account` refuses a job without it).
- **A lost answer of a pause** (Q41.1154, 25 December 2026): the row is `unknown`, its first repeat is due at once, and its money counts.

## Done when

- **through claim and job**: a create waits 61 minutes for its video, meanwhile the limit is lowered: the claim refuses, what was made ends paused; with nothing changed it leaves on the new verdict; `facts.effect` for each action kind,
  and null when three ad groups end on different days and the new day lies between them; and: `DATE_TOO_EARLY` on a start: `failed`, once; after the first start figures are due within 15 minutes; and: `conflict` on a budget and
  on a create; a refused lower budget pauses the campaign
- `paused_by` after a pause of each basis and for `claim_gone`, and null after a start
- on all five simulated platforms: a plan's changes in order, each fate, each error class; the mirror equals the platform after
  every step
- the budget days after a raise at 23:50 local, a cut, an end day moved at Google (`end_day_moved` true) and a second budget change
  (false)
- the first cap of an account with 12,345 spent and one with archived spending; `DATE_TOO_EARLY` at LinkedIn: created once, starting
  tomorrow; twice refused: `failed`
- 2 of 3 ad groups done, then `failed`: the effect of the two counts
- a worker that sleeps past a newer claim records nothing and sends no further step; 300 changes of a tenant in slices, none sent
  twice
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/apply-job.test.ts
  packages/server/test/advertising/changes/record.test.ts packages/server/test/advertising/changes/order.test.ts` passes, and so do
  the other commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS16` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Before and after a start, verdicts that wait (TADSS16b). Unknown answers (TADSS17).

## Review

By an agent that did not see the work, on Fable at high effort. For every line of Q41.1155 ask: can money be spent that no row
counts? A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: sending and recording a change (money path). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS16 | second look at sending and recording a change (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS16'` |
```
