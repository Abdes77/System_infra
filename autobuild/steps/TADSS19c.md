# TADSS19c · Stops: the pause job, the seal, going on

- Mark: needs TADK and TADH. Exactly: `registerPlatformStop` of the door; the basis `safety` of `@erp/ads`. Read what TADSS01 wrote
  in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1141, Q41.1142, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1141 Q41.1142
  Q41.1180`

## Outcome

From the commit of a stop on, nothing that can spend is claimed, every active campaign of ours gets its pause before all other work,
and a pause that fails is tried until it works.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 287 to 294
- packages/server/src/advertising/changes/{journal,write,claim,apply-job,outside}.ts, accounts/disconnect.ts, core/apply.ts
- tools/ads/platform-switch.mjs

## Owns

- packages/server/src/advertising/changes/{pause-job,resume}.ts, changes/stop.ts (platform and everything), jobs.ts, start-up line
  for the seal in jobs.ts
- packages/server/test/advertising/changes/{stop,pause-job,resume}.test.ts
- packages/server/test/isolation-jobs/advertising-tads.ts: this job; packages/server/test/jobs/accounts.test.ts: its line in `SETTLES`

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `stopIn` exists (TADSS15b). Platform and everything: rows of `ads_platforms`; each tenant's own watch writes its pauses.
- Job `advertising.pause` (`interactive`), `priority: 'safety'`, no fresh read, no mode; every minute while one is open. **A stop
  answered `unknown` is sent again**, then confirmed by reading back. `pause_failed` after the third try, once an hour.
- The seal: `registerPlatformStop(async (p) => (await state(p)).sealed)`, registered where jobs and procedures start, read at most
  once in 5 seconds; a failing read is "sealed" for raising calls and "not sealed" for safety ones only if the door lets us tell
  them apart: it does not, so it answers sealed and alarms.
- `resume`: read structure, then propose `set_status active` for the campaigns of Q41.1142; each passes the guard.
- A `partial` create is paused at the platform, not cancelled.
- `advertisingStopped(tx): Promise<{ level: 'tenant' | 'all'; cause: string } | null>` in `changes/stop.ts` (part 39 asks before
  each letter): `all` first, from `ads_platform_state('all')`, cause `stopped` or `sealed` (no text of staff); then the tenant's own
  stop, as long as it is noted in `ads_settings`, so in `stopping` and in `off` after it, cause a code. Two reads, no SQL over both
  schemas. It cannot read the platform's state: it throws, never null.
- A pause that LinkedIn answers with class `invalid` is read back before it counts as failed: read as `paused`, `DRAFT` too, it is
  confirmed; read as active it is tried again. No other class and no other status is treated so (`autobuild/steps/TADS-part-a.md`,
  C, Q41.1589).
- A stop cancels no cap that is under way (`isCapUnderWay`, TADSS15a): it is read back and ended, and sends nothing new.
- **Registered with the feature `core`** (contract section 8): `runJob` skips a job whose feature is not in the plan. The first act
  is not a check of a feature. **A stop only pauses or removes, never lowers.**
- Without the feature a pause leaves and is read back like any other (TADSS07e: the read names the change, `readBackOf`, and is sent while its `open_step` stands, before the step is recorded; contract section 8). Only when the door refuses that read, as with a token that has run out
  (`feature_off`): the platform's good answer counts, `noted.unread` true, and the alarm `pause_failed` tells staff to look once; a
  lost answer is sent again as always; where a good answer proves nothing (TikTok), it is sent once more after an hour and then
  counted so.

**From the finished steps (23 December 2026, chain C):**

- Out of `sending` or `unknown` to `ready`, `waiting` or `failed`, a row that still has an `open_step` needs `open_step: null` in `set` (TADSS15a). Give it only when the answer or the read-back settled the step, or when sending twice does no harm (a pause). To `unknown` give nothing: the step goes along.
- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)
- When the pause job is in place, remove the paragraph "Today a stop alone pauses nothing" from docs/RUNBOOK.md, "Stop, seal or start advertising", and "(see above: not yet)" in its table; if the pauses also need TADSS23, that step does it. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- `resume` gives each start a basis from `runnerBasis` with the pause it ends as `cause` (contract section 12): a second going on of one day is written, also when the first start was cancelled before it left. Going on makes `end_days` due
  first: a cap that a stop cancelled is judged anew, and no start leaves while the caps do not fit. It may be asked for some accounts alone (`start` after a platform's key came back, TADSS19d).
- A pause is confirmed with the step's own `readBack` when it has one (LinkedIn asks `readState`, because a wrong currency makes its wire refuse `getObject`), else with `getObject`.
- The seal and the stop hold for a cap too: `watchSpend` and the guard are asked again when it goes on.
- `defineJob` names `account: 'settles'` for `advertising.pause` (contract section 8; the check `job-account` refuses a job without it). Its line with the reason goes into `SETTLES` of `packages/server/test/jobs/accounts.test.ts`; why, and what it may do in a closed workspace: contract section 8.
- **The pause job repeats a lost pause without a look** (Q41.1154, 25 December 2026) and stops repeating when the pause is no longer wanted; `confirmed` comes from a read alone.

## Done when

- stop, on, stop before the starts left, on: they run; a pause whose object cannot be read, but its state can: confirmed; and: stopped and started twice on one day by staff: the campaigns run again both times; and: a stop while a cap is `unknown`, and between
  two of its steps: not cancelled, read back, ended
- the pause of a draft at LinkedIn; without the feature a pause leaves and is read back; with a door that refuses the read:
  `applied` with `noted.unread` and one alarm
- `advertisingStopped`: never started, on, stopped by the tenant and by staff, `off` after a stop, started again, `all` stopped,
  `all` sealed, one platform only (null), the platform database down
- a stop at each point of a running raise: before the claim, between read and commit, after it, while the answer is out: at the end
  nothing runs
- a workspace that is closed while a pause fails: the job goes on by its own `again` until the platform says paused, and sends nothing else there
- a stop of a platform with three tenants; a stop with 40 campaigns
- a pause that fails 60 times and then works, is unknown, is refused; the alarm
- going on: only what `safety` paused; a stop by staff cannot be ended by the tenant
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/stop.test.ts
  packages/server/test/advertising/changes/pause-job.test.ts packages/server/test/advertising/changes/resume.test.ts` passes, and so
  do the other commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS19c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `start` and `stop` for a tenant (TADSS19d), the watchdog (TADSS23).

## Review

By an agent that did not see the work, on Fable at high effort. Get one more dollar spent after a stop. A reviewer does not run the
full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the stop switch and the pause job (money path). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS19c | second look at the stop switch and the pause job (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS19c'` |
```
