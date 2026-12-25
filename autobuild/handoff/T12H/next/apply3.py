import sys,json
root=sys.argv[1]
def edit(name,pairs):
    p=f'{root}/steps/{name}.md';t=open(p).read()
    for a,b in pairs:
        assert t.count(a)==1,(name,a[:70],t.count(a)); t=t.replace(a,b)
    open(p,'w').write(t)
edit('T12HS02a',[("holds less or more. Role missing or not safe (next point): skipped;",
 "holds less or more. Role missing or not safe (next point): skipped, and so is every file before `0095` on a new database, where `PUBLIC` still has `TEMP` and the check answers `may-create`: equality holds from `0095` on;")])
edit('T12HS03',[
("Promise<{ role: 'ops' | 'admin' | 'off'; why? }>`**","Promise<{ role: 'ops' | 'admin' | 'off'; why?; state: 'A' | 'B' | null }>`**"),
("   `ops` and `admin` are kept at most 60 s,","   `state` is what `staff_reach.state()` answered over the pool the answer rests on, for `off` over whichever pool named this id; null when none did or the function is missing.\n   `ops` and `admin` are kept at most 60 s,"),
])
edit('T12HS04b',[
("it asks `tenantReach`, reads `staff_reach.state()` **over the connection it would work on** and, only when that database says it is this id, calls `platform_api.staff_reach_seen(id)`",
 "it asks `tenantReach` (which has read the state over the pool it answers for and refused another id; its `state` is the look's state, null is `unknown`) and, when the role is not `off`, calls `platform_api.staff_reach_seen(id)`"),
("A failed look never stops a tick","The looks of a pass run at once, each given up after 5 s (model `answerOf`, `experiments/walk.ts:26-36`); the cron route awaits them after its ticks, within what is left: a look never spends a tick's budget. A failed look never stops a tick"),
("because it answers without a sign-in and an id may name a customer;","because it answers without a sign-in and an id may name a customer. It opens no database: it answers the counts of this process's last look, all `unknown` before the first;"),
("""   - alert **"staff role still holds rights"** per database (`fleet/alerts.ts`): open while its state is A, whatever the reach; `critical` once the ticks have worked there as `erp_ops`, and not as `erp_admin`, for 48 hours (`staff_reach_use`); closed only by state B;""",
"""   - **two rules per database** (`defineAlertRule` in `ops/`, added at `fleet/tick.ts:226`; a rule has one severity and an open alert keeps it): `staff_rights_held` (`warning`), open while its state is A, whatever the reach; `staff_rights_held_late` (`critical`), open while its state is A, the `erp_ops` row of `staff_reach_use` has `first_at` at least 48 hours old and
     `last_at` younger than 10 minutes, and no `erp_admin` row has a `last_at` of the last 48 hours. Both close only by state B. Each is evaluated with `databaseIds` set to the ids whose state this host read (`alerts.ts:650-668` reconciles only those). The evidence is what hosts say of themselves: a host on an older build says nothing, so the text never claims that nobody uses `erp_admin`;"""),
("the alerts of one that left the list are closed.","the alerts of one that left the list are closed by one statement."),
("- `signal.test.ts`: reach `ops` in state A keeps the alert open; critical after 48 hours,","- `signal.test.ts`: reach `ops` in state A keeps the alert open; the second alert opens after 48 hours,"),
("state B closes it; an unreachable","state B closes both; an unreachable"),
("`packages/server-admin/src/ops/` (new), the places above,","`packages/server-admin/src/ops/` (new), `packages/server-admin/src/fleet/locales/en.json`, the places above,"),
("- `evidence.test.ts`: a worker only","- One database that hangs: every tick of the cron route still runs, its look is `unknown`; `/api/health` answers at once.\n- `evidence.test.ts`: a worker only"),
])
edit('T12HS04c',[
("`everySeconds` stays.","`everySeconds` stays.\n   The reach of a claim is a seam of each part (`reachOf?: (databaseId) => Promise<{ role }>`, default `tenantReach`); a caller that passes the seam `databaseIds` with its own `probe`, `status` or `tenantDb` and no `reachOf` claims every id it names, as today (three suites do, with databases that do not exist).\n   A part that lacks here what it needs (`NEON_API_KEY`, the project, a store) says so **before** the claim and takes no hour: `ready?(): string | null` on the entries of `LIFECYCLE_HOURLY`."),
("slot per id; one run covers the ids just claimed, under the one lease of today.","slot per id; one run covers the ids just claimed, under the one lease of today. The lease is taken **before** the slots (lease, claim each reached id that is due, probe, release): without the lease nothing is claimed, so no hour passes unprobed."),
("has one with a defect" if False else "`ok` is false when one has a defect or no entry of the last 2 hours.","`ok` is false when one has a defect or no entry of the last 2 hours; `checkedAt` stays the time of the newest check."),
("(`partitions_short`, `default_rows`; mark them in `defineAlertRule`)","(`partitions_short`, `default_rows` and S04b's two rules of a database's state; mark them in `defineAlertRule`)"),
("a defect planted in the second is found.","a defect planted in the second is found; the state alert of the second opens, and closes after its flip."),
("- A host that reaches nothing still","- A host without `NEON_API_KEY`, first in every slot: the other host sweeps the branches within the hour. A host without the lease claims no hour of the isolation check.\n- A host that reaches nothing still"),
("`packages/server-admin/test/ops/two-hosts.test.ts` (new); tests that pin","`packages/server-admin/test/ops/two-hosts.test.ts` (new); the opener lines pinned in `packages/server-admin/test/tenant-access/logged.test.ts`; `packages/server/test/isolation/{fleet,lifecycle}.test.ts` only for a cursor's name; tests that pin"),
])
edit('T12HS05',[
("""In product code (`packages/*/src`, `apps/*/{src,server}`) these appear only in
   the allowed places: `'ops'` as a role in a database call (`getTenantDb`, `platformApi`, `authDb`, `openTenantPool`, `loadDbEnv`,
   `tenantDatabaseIds`, `withConn`, `role:`), `withTickReach(`, `tenantReach(`, `tenantReachPool(`, `tenantRole:`, `setDbRole('ops')`, and the names
   `OPS_PLATFORM_DATABASE_URL`, `OPS_TENANT_DATABASE_URL`.""",
"""In product code (`packages/*/src`, `apps/*/{src,server}`), over `tokens()` of `lib.mjs`,
   these fail outside the allowed places: (a) the identifiers `withTickReach`, `tenantReach`, `tenantReachPool` and the property `tenantRole`;
   (b) a string or identifier that begins with `OPS_PLATFORM_DATABASE_URL` or `OPS_TENANT_DATABASE_URL`; (c) a string that is exactly `ops` or `erp_ops` (a whole template string too)
   inside the parentheses of a call of `getTenantDb`, `platformApi`, `authDb`, `openTenantPool`, `loadDbEnv`, `tenantDatabaseIds`, `withConn` or `setDbRole`, or as the value of a property,
   variable or constant named `role` or ending in `Role`, or in a statement that names the type `DbRole`. Every other `'ops'` passes: four stand in the tree and are no role
   (`packages/config/src/ops.ts:207`, `packages/server-admin/src/config/change-sets.ts:158`, `procedures/change-sets.ts:77`, `packages/server/src/ai/builder-help.ts:442`)."""),
("Comments do not count; a role held in a constant or a template string does.","Comments do not count."),
("the role in a constant; a new tenant migration","`const tickRole = 'ops'`; a new tenant migration"),
("""one without a transaction that uses `staff_role()`; and that
  must pass: the words in a comment, `role: 'ops'` of something that is no database, a migration with `staff_role()`.""",
"""one without a transaction that uses `staff_role()`. Every fixture folder must fail (`selftest.mjs:27-43`).
- What must pass is a test on a temporary tree (`tools/checks/test/{ops-role,migrations-roles}.test.ts`, as `log-tables.test.ts` does it): the words in a comment, `path: 'ops'` and
  `fail('ops', …)` as the four lines have them, a migration with `staff_role()`."""),
])
edit('T12HS06',[
("3. **Rollout tick:** after each applied upgrade or rollback (`fleet/rollouts/waves.ts`, `control.ts:317`) it writes that tenant's state itself, so the staff\n   screen does not wait for the client worker. Provisioning publishes version 1 and is reported by the job; check that it raises\n   `config.published`, else report at its end.",
"3. **Every staff-side change reports itself, in the call that made it.** `applyUpgrade` and `rollbackUpgrade` (`packages/server-admin/src/config/upgrade.ts:233,304`: the one place the rollout tick, `control.ts:317`, `tools/seed` and, until S10, `upgrades.apply` and `upgrades.rollback`\n   go through) write that tenant's state after their tenant transaction. `provision` (`packages/server/src/provision.ts`) reports version 1 before it answers, for `tenants.create` and the sign-up alike. The job reports what a tenant publishes itself."),
("it reports the page of tenants it could read in **one** statement.","it reports the page of tenants it could read in **one** statement, which leaves out a tenant whose row has `reported_at` later than the platform's `now()` read before the page's tenant reads began (else it would put an older version over a newer report)."),
("   version; reports may arrive in any order.","   version; reports may arrive in any order. `feature: 'core'`, no new feature key: a new key starts off and no tenant would report."),
("resumable (`ctx.saveState`), a second run\n   changes nothing.","resumable (`ctx.saveState`), with the same rule for a row reported meanwhile, a second run\n   changes nothing."),
("A tenant without\n   a row is shown as today's unreadable tenant, never as \"no configuration\".",
"A tenant that was read and has\n   no published configuration is reported as version 0 without pins; all three read version 0 as today's `null`. **Without a row:** `templates.versions` and `upgrades.candidates` leave the tenant out, as their `.catch(() => null)` does; `tenants.get` answers `config: null` and the rest of the page, never today's 500."),
("the report in `fleet/health.ts`;","the report in `fleet/health.ts`, `packages/server-admin/src/config/upgrade.ts` and `packages/server/src/provision.ts`;"),
("- The three readers answer as before","- `tenants.create` then `tenants.get`, and `upgrades.apply` then `upgrades.candidates`, in the next call with no worker: the new version. A publish between the read and the statement of the health refresh keeps its newer row.\n- The three readers answer as before"),
])
pl=json.load(open(f'{root}/plan.json'));S={s['id']:s for s in pl['steps']}
def app(sid,start,extra,timeout=None):
    k=0
    for c in S[sid]['checks']:
        if isinstance(c,dict) and c['cmd'].startswith(start):
            c['cmd']+=' '+extra;k+=1
            if timeout:c['timeout_s']=timeout
    assert k==1,(sid,k)
app('T12HS04b','pnpm test packages/server-admin/test/ops','packages/server-admin/test/gate packages/server-admin/test/tenant-domain packages/server-admin/test/tenant-access/logged.test.ts',1500)
app('T12HS04c','pnpm test packages/server-admin/test/ops','packages/server/test/isolation/fleet.test.ts packages/server/test/isolation/lifecycle.test.ts packages/server-admin/test/tenant-access/logged.test.ts',2100)
w=S['T12HS04b'];a='it adds a definer function that names the role';assert a in w['why'];w['why']=w['why'].replace(a,'it calls the definer function of S01b')
c=S['T12HS05']['checks'];i=[k for k,x in enumerate(c) if isinstance(x,str) and x.startswith('test -d tools/checks/fixtures/ops-role')][0]
c[i+1:i+1]=['node -e "if(require(\'./package.json\').scripts[\'check:ops-role\']!==\'node tools/checks/ops-role.mjs\')process.exit(1)"','test "$(ls tools/checks/fixtures/migrations | grep -c role)" -ge 3','test -f tools/checks/test/ops-role.test.ts && test -f tools/checks/test/migrations-roles.test.ts']
S['T12HS06']['why']='A job, an online step over every database, three readers and a new body of a definer function in three packages: opus at high by the table of COORDINATION section 13. The function decides who counts as staff: fable at high reviews.'
for x in ['autobuild','tools']: pass
open(f'{root}/plan.json','w').write(json.dumps(pl,indent=2,ensure_ascii=False)+'\n')
