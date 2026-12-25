import sys,json
root=sys.argv[1]
def edit(name,pairs):
    p=f'{root}/steps/{name}.md';t=open(p).read()
    for a,b in pairs:
        assert t.count(a)==1,(name,a[:70],t.count(a)); t=t.replace(a,b)
    open(p,'w').write(t)
edit('T12HS02b',[("rather than end with an `erp_admin` that lacks usage on `tenant`.","rather than end with an `erp_admin` that lacks usage on `tenant`. A database already in A counts as done: nothing changes.")])
edit('T12HS07b',[("`packages/server-admin/test/staff-tasks/kinds.test.ts` (new; a table that later kinds extend)","`packages/server-admin/test/staff-tasks/{kinds.test.ts,kind-inputs.ts}` (new; the table of inputs that later kinds extend stands in `kind-inputs.ts`, which registers no test: S14 imports it)")])
edit('T12HS08',[("- `kinds.test.ts` has a row for each kind:","- `kinds.test.ts` (inputs in `kind-inputs.ts`) has a row for each kind:")])
edit('T12HS11',[
("Text in the admin catalog, every locale.","Text in the admin catalog, every locale. The Audit sentence says what exists: the log is read through the tenant's API and `GET /api/audit/export` under a support sign-in, with `audit.log` on; the client app has no audit screen (TUI20)."),
("and `packages/server/test/isolation/audit-log.test.ts:578` follow;","`packages/server/test/isolation/audit-log.test.ts:578` and `packages/server/test/support/staff-access-flow.test.ts` (:230-240, :323) follow;"),
("5. **Browser specs:** `e2e/admin/overrides.spec.ts` tells the same story through the support sign-in and the client builder; `e2e/extras/admin-audit-usage.spec.ts` its tenant audit part likewise. No browser test is dropped.",
"""5. **Browser specs.** `admin-audit-usage.spec.ts` test 1: the Audit tab shows the sentence and the button to Members; staff switch `audit.log` on for the tenant (`overrides.setFeature`), sign in as the owner through the support sign-in (as `e2e/support.spec.ts`), and `call(page, host, 'audit.list', { action: 'member.add' })` answers that one row; `:83-84` expect the sentence.
   `overrides.spec.ts` test 3: the Configuration tab shows the sentence; after the support sign-in `Customize` opens the client builder on the tenant's draft (`No unpublished changes`). The assertion that the staff preview shows no record goes with its subject: under a support sign-in staff see what the member sees (design 2.24); the report says so. No test is dropped."""),
("Use the **tenant's own** `audit.list` of the client API with a\n   tenant admin's session, the same months and the same number of requests.",
"Use the **tenant's own** `audit.list` of the client API, the same months and the same number of requests. The planted tenants have\n   no member, no configuration and no `audit.log`: read one tenant the seed provisioned (`pnpm seed --target rehearsal` already runs, :1455), switch `audit.log` on for it, sign its admin in as the load does, and plant its rows of the old month beside the 1,000 (`archiveRowsSql`). `planted` and the comparison keep the 1,000; the verdict (`auditReads >= 1`, `auditReadsFailed === 0`) stays; the report names the tenant."),
])
edit('T12HS12',[
("The queue reads of `jobs.overview`","The refusal sits where a pool is handed out (the three callers of `poolOfUrl` and the snapshot's connection) and in `inTenantTransaction`, so a later opener is covered without being listed.\n   The queue reads of `jobs.overview`"),
("is called through the staff app with a valid input (reuse the table of `coverage.test.ts` or `packages/server/test/isolation/staff.test.ts`); a\n     procedure without an input fails the test, so a new one must be added;",
"is called through the staff app with an input from a hand-written table `test/reach/inputs.ts`: path, input, expected status and code. A row whose input holds a tenant, operation, rollout, run, failure or task id names an object of the test's own\n     tenant in that scratch database, so the handler reaches the place where it used to open the tenant. A path of `procedurePaths(adminContract)` without a row fails. The generated `sample()` of the other suites is not used: its ids are `'x'` and reach no tenant;"),
("none answers `42501`, an internal error or a changed code.","none answers `42501` or an internal error; each answers the status and code of its row."),
])
edit('T12HS13',[
("in each person's language, message key and text","in the language of the person's notification settings (`readUserSettings(tx, userId).locale`, `notifications/prefs.ts:233`; `en` when none), passed as `lang` as `webhookPausedMessage` takes it; message key and text"),
("two emails, right language,","two emails, each with its person's `lang` (the catalog has `en` only, so the text is English either way),"),
])
edit('T12HS14',[("(`kinds.test.ts` of S07b has the inputs: reuse them)","(inputs from `packages/server-admin/test/staff-tasks/kind-inputs.ts`; never import `kinds.test.ts`, its cases would run inside K1)")])
edit('T12HS15b',[
("a check that could not run at the next call.","a check that could not run at the next call: it refuses nothing, the call is served and `/api/health` answers `database-unavailable` as today."),
("`packages/db/src/role-safety.ts`, the two server files","`packages/db/src/role-safety.ts`, `packages/db/src/contract.ts` (the type of the reasons; `tenant-privilege` stands after `owns-tenant-table`; frozen tenancy §4.3 follows in S16b), one line in `docs/RUNBOOK.md` (the list of reasons), the two server files"),
("one that does not answer is \"unavailable\".","one that does not answer is \"unavailable\": calls are served, health is 503 `database-unavailable`, never `tenant-privilege`."),
])
edit('T12HS15c',[("refuse a primary in B with a standby in A and name `--revoke`; a disaster switch","refuse a pair whose sides differ or where one side has no record, and name the way out: `--revoke <id>` when the primary is in B; `--revoke <id>` again or `--give-back <id>` when only the standby is; a disaster switch")])
edit('T12HS16a',[
("no membership in `erp_ops` that counts (S02b's rule: inherit or set; an admin-only one of the role's creator is printed by name and refuses nothing; `erp_admin`'s refuses in every kind),","`unsafeRoleReason(sql, 'erp_ops', 'ops')` null (the names of `roleAdministrators` are printed and refuse nothing; a membership of `erp_admin` refuses in every kind),"),
("from the rows `reach.host.*` (S04b);\n","""from the rows `reach.host.*` (S04b);
   - **every staff host has said so itself,** because a host on an older build writes no evidence at all: a row `reach.host.cron` or `reach.host.api` of the last 24 hours names this database with role `ops` (else: `the staff API has not reported its reach for <id>: deploy this build there with OPS_* first`); and every row of `jobs.workers` in that database of kind `staff` or `drain` that counts as alive has a `build` that a row `reach.host.*` of the last 24 hours carries (else: `a staff worker of build <b> reports nothing`; one without a build refuses too);
   - a database without `staff_reach.record`, or a platform without `platform.staff_reach_use`, is refused with one sentence (`migrate it with this build first`), never an SQL error. A refusal by `unsafeRoleReason` prints its reason; for `may-create` also the statement the database's owner runs: `REVOKE TEMPORARY ON DATABASE <name> FROM PUBLIC` (`docs/HUMAN_TODO.md` 3.1);
"""),
("while `STANDBY_URLS` is not set is refused.\n","while `STANDBY_URLS` is not set is refused. Which side is the primary is read from `standby.state.role` on each, never from the variable that names it (after a switch they still have the old names); the evidence comes from the platform side that says `primary`. Two primaries, none, a side that does not answer, or an address that leads to a standby alone: refused, nothing changed.\n"),
("for the eye: an old worker writes no evidence.","for the eye. It runs the transaction of the real run and rolls it back, so a right that would stay (through `PUBLIC`, or on an object the migrator does not own) is named beforehand."),
("`giveBack(sql, id)` (S02b), standby included, for a return to staff code from before this track. State A,","`giveBack(sql, id)` (S02b), for a return to staff code from before this track, or out of a revoke that stopped between the two sides. It asks no evidence. The primary first, then its standby, so a stop between the two leaves the same pair a stopped revoke leaves; a side already in A counts as done. Without `STANDBY_URLS` for a database that has a standby the primary is given back, the standby is named as still in B, exit 1. State A,"),
("- An `admin` row of 3 minutes:","- A fresh `erp_ops` row and no `reach.host.cron` or `api` row → refused; a live worker whose build no row carries → refused; both name what lacks. No record, `may-create`, a right through `PUBLIC` in `--dry-run`: one case each.\n- An `admin` row of 3 minutes:"),
("stopped between the two and run again.","stopped between the two and run again; stopped between the two, then an `erp_admin` row of 3 minutes: `--revoke` refuses and `--give-back` leaves both in A; a give-back stopped between the two and run again; the variables still naming the sides from before a switch: refused or right, never the wrong side's evidence."),
])
pl=json.load(open(f'{root}/plan.json'));S={s['id']:s for s in pl['steps']}
k=0
for c in S['T12HS11']['checks']:
    if isinstance(c,dict) and c['cmd'].startswith('pnpm test '):
        c['cmd']+=' packages/server-admin/test/templates/ai-propose.test.ts packages/server-admin/test/logs packages/server/test/support';c['timeout_s']=1500;k+=1
assert k==1
S['T12HS15b']['protect']=[p for p in S['T12HS15b']['protect'] if p not in('docs/RUNBOOK.md','packages/db/src/contract.ts')]
open(f'{root}/plan.json','w').write(json.dumps(pl,indent=2,ensure_ascii=False)+'\n')
