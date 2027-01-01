# logs-staff: second look (Fable), main 20ffb91152

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Independent review of the dated log tables and their readers, the staff procedures that reach into a company, and
background error reports. The reviewer did not see the work. Nothing was repaired. No high or medium finding.

## Verdict per row

- [34] TOBS03: sound. The K1 cases of the job reports were run again and are green; two planted faults turned them red.
- [35] TOBS04: sound. The admin API's error handler, its oRPC interceptor and both cron routes were read; four planted faults red.
- [194] T11DS04: sound. The six fleet and alert handlers were read whole; three planted faults red.
- [195] T11DS02: sound. The health pass was read whole: no record read, nothing written to a tenant.
- [196] T11DS03b: sound for the hourly isolation check and the rules file; finding LS-3. The texts, the engine's reconcile and
  email half and the later tracks' rules were not judged (see below).
- [197] T11DS05: sound. The K1 cases of the fleet were run again and are green; one planted fault red.
- [198] T11DS04b: sound. One planted fault red.
- [229] T11ES04: finding LS-1; the other handlers sound.
- [230] T11ES05: findings LS-2, LS-3 and LS-4; the K1 cases of rollouts and change sets were run again and are green.
- [249] T11AS01: sound (schema, flag, dated tables, grants).
- [250] T11AS02: sound. The owner function of the design is gone; the owner run that makes and drops parts, with row security
  off inside its transaction, was read whole; four planted faults red on scratch databases.
- [251] T11AS03: sound (the write path).
- [252] T11AS04: sound (readers of both tables, `jobs.retry`, the staff `audit.list`).
- [253] T11AS05: stays owed for the part not judged; sound for the readers' use of the two sources at their call sites; the insides of export, restore and
  deletion belong to another subject and were not judged here.
- [254] T11AS07: sound (the migrator's copy and delete; stops half-way).
- [296] T11A merge of main (T06A): sound.
- [306] T11A merge of main (T20A): sound.
- [720] Bundle E1's last merge: stays owed for the part not judged; sound for the quota rule, `limits.status`, the feature list and the joined list of fleet
  rules (two planted faults red); the merge's other files not judged: left unread when the review was told to close.

## Open findings

- LS-1: staff side; low; reproduced.
- LS-2: staff side; low; read.
- LS-3: tests of background error reports on the staff side; low; reproduced (a planted fault stayed green).
- LS-4: tests of the rollout's lease; low; reproduced (a planted fault stayed green).

All four are new: none is in the findings list or the threat model.

## What was read

- Contract: `docs/contracts/tenancy.md` §2.1 to §2.5 and §5.1 to §5.5; `docs/design/part-11.md` 2.1 to 2.8, 3.1, 4.1, 4.4 and
  section 5; the T11E contract, sections 1 to 3; the two merge reviews of T11A.
- Whole: `packages/db/src/logs.ts`, `logs-switch.ts`, `dated-parts.ts`, `write-path.ts`; tenant migrations 1120 to 1122;
  `packages/jobs/src/report.ts`; `packages/server/src/procedures/audit.ts`, `middleware/report.ts`;
  `packages/server-admin/src/gate.ts`, `audit.ts`, `staff-rules.ts`, `procedures/fleet.ts`, `rollouts.ts`, `change-sets.ts`,
  `audit.ts`, `fleet/health.ts`, `isolation.ts`, `databases.ts`, `alert-rules.ts`, `fleet/rollouts/control.ts`, `tick.ts`,
  `waves.ts`, `config/change-sets.ts`, `config/upgrade.ts`.
- In part: `packages/db/src/isolation-probe.ts`, `packages/jobs/src/run.ts` and `worker.ts`,
  `packages/server/src/routes/cron.ts`, `limits/quota.ts`, `packages/server-admin/src/app.ts`, `procedures/jobs.ts`,
  `procedures/tenants.ts`, `fleet/alerts.ts`, `fleet/rollouts/plan.ts`, `lifecycle/delete.ts`, and every caller of the log
  helpers at its call site.

## What was run

- Without a fault, all green: 15 files, 219 tests (database logs, the frozen write-path test, the K1 files of logs, queue,
  fleet and rollouts, job reports, limits); 45 files, 498 tests (staff side: fleet, rollouts, change sets, logs, reports,
  tenant access, audit, tenant health, cron, jobs); 5 slow files, 21 tests (the switch, the parts and their isolation on
  scratch databases, waves, tick).
- One throw-away test (1 file, 1 test), removed.

## Planted faults

37 planted in TypeScript, each restored; 32 turned a test red, 5 stayed green. Of the five, two are the two halves of one
double guard (red when planted together) and three are the findings LS-3 and LS-4.

## Not looked at

- Bundle E1's last merge beyond the parts named under [720].
- The alert texts, the alert engine's reconcile and email half, and the rules of later tracks.
- The archive and its drop of a month, the export, the restore's use of the log tables; tenant migrations 1123, 1124, 1135
  and 1136; the command-line tools of the parts and the switch; the admin app's pages; the whole K1 gate.
