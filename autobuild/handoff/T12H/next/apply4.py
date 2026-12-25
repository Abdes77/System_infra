import sys,json
root=sys.argv[1]
def edit(name,pairs):
    p=f'{root}/steps/{name}.md';t=open(p).read()
    for a,b in pairs:
        assert t.count(a)==1,(name,a[:70],t.count(a)); t=t.replace(a,b)
    open(p,'w').write(t)
edit('T12HS07a',[
("(definer, no argument, ended tasks only).","(definer, no argument): it first ends what is overdue, whatever database it names (`queued` older than 10 minutes → `expired`; `running` older than 10 minutes with an ended lease → `failed` `interrupted`), then clears and deletes ended tasks. Every pass of every host calls it, also with no task to take."),
("inserts the task in the transaction of its staff audit row, whose\n   detail holds task id, kind, tenant and input hash;",
"inserts the task and, in the same transaction, a row of its own in\n   `platform.staff_audit` (`staffAudit` with a new id, kept in `audit_id`; never `context.audit`, which writes nothing for a read, `audit.ts:273`): action `staff_task.queued`, target `task:<id>`, detail `{ kind, tenantId, inputHash }`, for every kind. No task row has a procedure path as action.\n   **The request's own row stays as today:** a kind's result may name `audit: { target?, detail? }`, and when the task is `done` the request calls `context.audit.record(undefined, audit)`; a failed or refused task leaves none. Then it"),
("answers the result or the task's own error exactly as the\n   handler did.","answers the result or the task's own error exactly as the\n   handler did. An error is stored as one of three: a contract error (code, data, message); a hosting refusal (code and retry seconds: the request throws it again, so that the interceptor of `app.ts` answers `TENANT_MOVING` with `Retry-After`, and the runner reports nothing); `internal` (the runner reports it once, the request answers 500 and reports nothing)."),
("   - a process started by `start()` runs it in the process, bound at module load (`AsyncLocalStorage.snapshot()`), so that no scope or guard of the request reaches it;\n   - the hosted function (`apps/admin/server/hosted.ts`) calls its own",
"   - every process runs it in the process, bound at module load (`AsyncLocalStorage.snapshot()`), so that no scope or guard of the request reaches it, unless it said otherwise: this is the default of `createAdminApp`, so `start()`, `staffApp()` and `adminTestApp()` need nothing;\n   - only `apps/admin/server/hosted.ts` sets the other way, at module load: it calls its own"),
("then a staff audit row for the end.","then, in the transaction that ends the task, a row `staff_task.ended` (target `task:<id>`, detail `{ state }`)."),
("the lists of platform functions;","`packages/server/test/isolation-inputs/{definer-functions,platform-api}.ts`;"),
("expiry; clearing;","expiry; clearing; a task of a database no host reaches is `expired` and empty after 10 minutes;"),
("- `forged.test.ts`:","- `request.test.ts`: a hosting refusal in the runner answers 503 `TENANT_MOVING` with `Retry-After` and is reported nowhere; an unknown error is reported once.\n- `forged.test.ts`:"),
])
edit('T12HS07b',[("bodies unchanged, mode `write`,","bodies unchanged but for the request's audit row (`resolveOpen`, `procedures/jobs.ts:333-345`): the kind answers `audit: { target: 'job_failure:<id>' }` in its result and the request records it after `done` (S07a point 3), so `jobs.test.ts` finds exactly one row for a change and none for a refused call; mode `write`,")])
edit('T12HS08',[
("| `lifecycle.link` | `procedures/lifecycle.ts:255` `logLink`, for `exportLink` and `archiveLink` | write |","| `lifecycle.exportLink` (access `export`), `lifecycle.archiveLink` (access `audit_read`) | `procedures/lifecycle.ts` `logLink` (:242), called at :289 and :479 | write |"),
("only after the task wrote","only after the task of its own kind wrote"),
("them; no expectation loosened),","them; no expectation loosened; in `test/experiments/procedures.test.ts:96-101` the helper leaves out `staff_task.%` as it leaves out `experiments.staff_read`: the one changed line, the request's rows keep action, target and detail),"),
])
edit('T12HS09',[
("takes three more things**","takes two more things**"),
("A wrapper around their own code, not a second lease.","A wrapper around their own code, not a second lease. The pass takes them whatever `LIFECYCLE_TICKS` and `FLEET_TICKS` say: the switches stop the scheduled ticks, not work a staff member asked for."),
("it carries the operation's id and is looked up **in the tenant's own log**","its `request_id` is the operation's id (`tenant.audit_log.request_id`); the detail stays `{ procedure: 'tenants.export', staffName }`; it is looked up by action and request id **in the tenant's own log**"),
("""the request checks and writes the row in `platform.tenant_restore_runs` as now and marks in `phase_cursor` that the tenant's entry
   (or the end of a cancel, `finishCancel`) is due. The pass writes `tenantEntry` with its events, which start the job, **under the run's own lease** (`claimRun`), so that pass, job and a cancel that comes meanwhile never write the row side by side. `advanceRun` does nothing while the entry is due.""",
"""`requestRun` and `cancelRun` get the option `entry: 'now' | 'due'`, default `'now'`: today's behaviour, for the command `tenant:restore`, the rehearsal and the tests, which drive `advanceRun` themselves. **Only the three procedures pass `'due'`:** the request writes the run row with the mark `entryDue: { job: true }`
   (for a cancel `cancelDue: true`) in `phase_cursor` and opens no tenant. `advanceRun` and the pass both write a due entry first, **under the lease `claimRun` gave them**, with the job's event rebuilt from the mark, then take the mark away: so pass, job and command never write it side by side. **The end of a cancel** has no such lease (`cancelRun` ends the run and clears it, `claimRun` takes no ended run):
   the pass takes it by one guarded update of the mark (its owner and time put into `phase_cursor` where the state is `cancelled` and `cancelDue` stands and nobody took it in the last 60 s), runs `finishCancel`, which can be repeated, and removes the mark."""),
("a signup that is not this staff member's request is refused.","`input_hash` is the hash of the request's input (name, subdomain, owner e-mail, plan), `input` the signup id only; a repeat with the header is answered from the task **before** the request's own checks (else the first call's signup answers `subdomain_taken`). The kind refuses a signup that is not `paid` or `provisioned`: `provision` would mark a customer's `started` one paid (`provision.ts:162`)."),
("points 2, 4 and 5 answer `CONFLICT` `background_off` before they create anything.","points 2, 4 and 5 answer `CONFLICT` `background_off` before they create anything, and `isolation.run` when no host reaches any listed database."),
("- A provisioning killed half way","- `tenants.create` repeated with the header after a lost answer: the same workspace. `LIFECYCLE_TICKS=off`: an export a staff member asked for still ends. `pnpm tenant:restore` and the rehearsal work with no pass beside them.\n- A provisioning killed half way"),
])
edit('T12HS10',[
("`results` as today, `rolloutId` new","`results` as today (below), `rolloutId` new"),
("→ `background_off` for the call, nothing created.","""→ `background_off` for the call, nothing created.
   **Results:** `1208` also adds `outcome jsonb` to `platform.rollout_targets`: the tick writes there what `applyUpgrade` answered for the tenant (`version`, `from`, `to`, `items`, or `code`, `message`, `issues`) in the statement that ends the target; a target found already upgraded has `items: []`. The request builds `results` from it in the input's order; an id that is no UUID or
   names no tenant is that entry's failure as today, answered by the request without a target and never `background_off`. `outcome` and `choices` are set null 10 minutes after the rollout ended; `rollouts.get` and `rollouts.targets` never return them.
   **Before each target of a one-off** the tick checks, as the task runner does, that `created_by` is active and still holds `upgrades.run` and that a still `planned` target is younger than 10 minutes; else it ends `failed` (`forbidden`, `expired`) and nothing is opened."""),
("3. **`upgrades.plan`** is a staff task (`read`), not a rollout preview:","3. **`upgrades.plan`** (1 to 100 tenants) is one staff task (`read`) per tenant id, made in one transaction, as `rollouts.rollback` below. The tasks of one call share `request_id`; `task_pending` names the first, and a repeat with that header answers from all of them (so do `rollouts.rollback`'s: the rollout's id would not tell two calls apart). A task that expired or was interrupted is that tenant's entry\n   with `code: 'ERROR'`. Not a rollout preview:"),
("else `task_pending` with the rollout's id, as for `apply`. The answer has an entry for **every** tenant of the rollout: a task that expired, was interrupted or refused is a failed entry, never left out.",
"else `task_pending`. The request checks the state and picks the targets as today (`rollout_running`; at most `ROLLBACK_MAX`, the rest in `left`); `rollout_busy` while tasks of an earlier call on this rollout are open, in place of today's lease. Each task runs `rollbackUpgrade` with `expectVersion` and marks its own target. The answer keeps its shape:\n   `rolledBack` counts the tasks done, and every other task, one that expired, was interrupted or refused, is an entry of `refused` with its code, never left out."),
("three entries, one failed.","`rolledBack` 2 and one entry in `refused`; a staff member who lost `upgrades.run` between two targets; a target older than 10 minutes; `outcome` and `choices` gone after 10 minutes; `upgrades.plan` of three tenants, one with an unknown id."),
])
pl=json.load(open(f'{root}/plan.json'));S={s['id']:s for s in pl['steps']}
def app(sid,extra,timeout):
    k=0
    for c in S[sid]['checks']:
        if isinstance(c,dict) and c['cmd'].startswith('pnpm test '):
            c['cmd']+=' '+extra;k+=1;c['timeout_s']=timeout
    assert k==1,(sid,k)
app('T12HS07a','packages/server/test/isolation/definer-temp-types.test.ts',1500)
app('T12HS08','packages/server-admin/test/hosting-refusal.test.ts packages/server-admin/test/overrides/no-record-data.test.ts packages/server-admin/test/lifecycle/export.test.ts packages/server-admin/test/export-delete packages/server/test/isolation/part-32.test.ts packages/server/test/isolation/lifecycle.test.ts packages/server/test/api-keys/leak.test.ts',1800)
app('T12HS09','packages/server-admin/test/logs packages/server-admin/test/intake-profiles/leaving.test.ts packages/server-admin/test/totals-lifecycle.test.ts tools/tenant-restore tools/rehearse/test/tenant-restore.test.ts',2100)
app('T12HS10','packages/server/test/isolation/rollouts.test.ts packages/server-admin/test/views/views-staff.test.ts packages/server-admin/test/overrides/no-record-data.test.ts',2100)
open(f'{root}/plan.json','w').write(json.dumps(pl,indent=2,ensure_ascii=False)+'\n')
