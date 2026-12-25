import sys,json
root=sys.argv[1]
def edit(name,pairs):
    p=f'{root}/steps/{name}.md';t=open(p).read()
    for a,b in pairs:
        assert t.count(a)==1,(name,a[:70],t.count(a)); t=t.replace(a,b)
    open(p,'w').write(t)
SLEEP="a database that sleeps (`databaseAsleep`, `packages/jobs/src/sleep.ts`, part TS6C: a dedicated one, at most 1 h)"
edit('T12HS03',[("`ops` and `admin` are kept at most 60 s,","The local address that `loadDbEnv('ops')` falls back to where only `ADMIN_*` is set counts as an `ops` address on a loopback host only; a hosted process without `OPS_*` has none.\n   `ops` and `admin` are kept at most 60 s,")])
edit('T12HS04b',[
("   Each look also keeps what this host found",f"   **Never wake one:** {SLEEP} is not opened by a look, and its evidence then counts for 75 minutes instead of 10, in both rules below and in `backgroundRuns` (S07a): one function `evidenceFresh`, beside the look, holds the two limits.\n   Each look also keeps what this host found"),
("- `signal.test.ts`:","- A sleeping database: no connection by the look, no alert at 30 minutes, the alert at 76; awake again → looked at in the next pass.\n- `signal.test.ts`:"),
])
edit('T12HS07a',[("has an `erp_ops` row younger than 10 minutes.","has a fresh `erp_ops` row (`evidenceFresh` of S04b: 10 minutes, 75 for a database that sleeps).")])
edit('T12HS09',[("- A provisioning killed half way","- A copy that a tool or the restore makes for `erp_ops` to work in (`tools/backup/restore.mjs`, the copies of `snapshot-fake.ts`) gets `REVOKE TEMPORARY … FROM PUBLIC` from whoever creates it, or `erp_ops` is refused there with `may-create`: one case each.\n- A provisioning killed half way")])
edit('T12HS15b',[("\n## Read\n","""4. **Rights that walk past row security.** Kind `ops` also refuses an effective `TRUNCATE`, `REFERENCES` or `TRIGGER` on any table outside the system schemas (no role of the application holds one today), `EXECUTE` on a function of `pg_catalog` that `PUBLIC` does not have, and a right on any parameter (`pg_parameter_acl`), each with the reason that names its repair.
   In `role-safety.ts` a reason that is missing in `ORDER` must refuse too (`:260`), and the exception for `pg_toast` in the `may-create` question goes (`:145`).

## Read
"""),
("- `test` and `split` are still in state A;","- Point 4: each right planted alone (private cluster) → refused, and passes after it is taken back; a correct role on a migrated database, a hot standby and a hosted layout stays safe.\n- `test` and `split` are still in state A;")])
edit('T12HS15c',[("   No value is ever printed. The client target never gets one.","   No value is ever printed. The client target never gets one.\n3. **Refuse before anything is fenced.** `preflight` asks the role checks that stage `open` asks (`switch.mjs:889-898`), read only, on the standby: a planned switch that would end there with `may-create` or another reason is refused while the old primary still works; a disaster switch goes on and names it."),
("- `hosting.test.ts`: all four cases of point 2;","- A planned switch to a standby where `PUBLIC` still has `TEMP`: refused in `preflight`, nothing fenced, the statement for the owner printed.\n- `hosting.test.ts`: all four cases of point 2;")])
edit('T12HS16b',[
("(`has_*_privilege`, not ACL entries) in **every schema","(`has_*_privilege`, not ACL entries: usage and create on a schema; all seven table rights and the column rights; sequences; `EXECUTE`; not types, which `PUBLIC` has) in **every schema"),
("`staff_reach.state()` is the one thing it keeps;","usage on schema `staff_reach` and `EXECUTE` on `staff_reach.state()` are the two things it keeps, asserted as exactly these;"),
("§2.5, §4.3, line 205;","§2.5, §4.3, §5.5 (queue `staff`, \"whose jobs run as `erp_admin`\") and the sentence on `purgeTenant` in §9 (line 208 at d71d79971: search, do not trust the number);"),
("that run now grants and flips. After it the script","that run now grants and flips. Only with held migrations is `prior` main's code (:988-989); when `prior` is this code the first migrate flips already: then the script gives the database back (`giveBack`) before the load starts, so that :1054 flips under load in every mode. After it the script"),
("and prints `rehearsal database: state B`.","and prints `rehearsal database: state B`, in every mode. `pnpm rehearse:archive` and `pnpm rehearse:split` pass in state B.\n6. **Slow tests in state B.** The usual runs skip them, so S15 did not see them and S18 may repair nothing. `git grep -lE \"'admin'|erp_admin\" -- '*.slow.test.ts'`: each hit that opens a tenant database moves to `ops` or pins `42501` for `admin`; at least `packages/db/test/lifecycle/purge-all.slow.test.ts:34`, `archive-drop.slow.test.ts:310-318,443,560` and `packages/server/test/limits/import-job.slow.test.ts:93`.\n7. **Back from B:** `docs/HOWTO.md` says what to do before a checkout older than this track runs against local databases: `pnpm db:ops-reach --give-back` from this one, or drop the database and `pnpm db:setup`."),
("the new test, the files of points 3 to 5,","the new test, the files of points 3 to 7,"),
("- One whole `pnpm test:split` shows","- One whole `pnpm test:split` run to its end (more than 70 minutes on this machine: start it first, in the background) shows"),
("(table, column, default, function, usage, policy, `PUBLIC`, membership).","(table, `TRUNCATE`, column, sequence, default, function, usage, policy, `PUBLIC`, membership).\n- The slow tests of point 6 and `pnpm accept:run --only kpi:k1` pass, the last inside its limit."),
])
edit('T12HS17',[
("rollout is open, roll back, preview and start a restore, delete it. Both tenant databases.","rollout is open, roll back, preview and start a restore, delete it. Both tenant databases. One more case: a dedicated database that sleeps is not woken by the looks, opens no alert, a staff request for it is answered, and `--revoke` accepts its evidence for 75 minutes."),
("nothing fails; new code without `OPS_*`:","nothing fails (roles are the cluster's: the cases without the role run on a private cluster, `startCluster` of `tools/standby/pg-local.mjs`, stopped in `afterAll`, in `release-order.slow.test.ts`; never drop or rename `erp_ops` on the shared one); new code without `OPS_*`:"),
("are restored and migrated and end right.","are restored and migrated and end right: `tools/backup/test/reach-restore.slow.test.ts` (private cluster). A copy from B where `erp_ops` is missing → `ROLES_MISSING` naming it (`tools/backup/restore.mjs:342-356`); where it exists the record and the rights agree; a copy from A into a cluster whose databases are in B → state A."),
("(the grants; the hourly run does it for `main`, a further database needs its migrator address);","(the grants; no job of the merge migrates a hosted database, `docs/ACCOUNTS.md:41-45`, so by hand, and a further database needs its migrator address);"),
("`pnpm db:ops-reach --check`; after a day `--revoke all --dry-run`, then `--revoke all`","`pnpm db:ops-reach --state` (A everywhere; not `--check`, which exits 1 in state A); after a day `--revoke all --dry-run` until it exits 0, then `--revoke all`"),
("end the membership first). Way back:","end the membership first), then `--check`, which exits 0. Until the revoke both roles hold the rights, so no moment leaves the ticks or the staff API without them. Way back:"),
])
edit('T12HS18',[
("than `origin/main`'s `autobuild/kpi.json`.","than `autobuild/kpi.json` at the merge base with `origin/main`."),
("6. KS6 from the K1 run:","   `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6`, or for each a line `<KPI>: not touched, <reason>` (`autobuild/CHAIN.md` wants none worse than main).\n6. KS6 from the K1 run:"),
])
edit('T12HS19',[
("(and lines 3623, 4561 on","(line numbers here are those of d71d79971: search for the sentence; and lines 3851, 4789 on"),
("4. **`docs/THREAT_MODEL.md`** (:680","4. **`docs/THREAT_MODEL.md`** (:701"),
("a 503 `tenant-privilege` and how to end it.","a 503 `tenant-privilege` and how to end it; a dedicated database that sleeps, and its evidence of 75 minutes; `has-setting` on `erp_ops` (a role may set its own settings: `alter role … reset all`)."),
("one line with the exact commands: make the role `erp_ops`, set the addresses, `pnpm db:ops-reach --check`, `pnpm db:ops-reach --revoke all`;","one line with the exact commands in the order of S17's `Deploy:` line, word for word: the role by SQL, migrate, the addresses, `pnpm db:ops-reach --state`, `--revoke all --dry-run` until it exits 0, `pnpm db:ops-reach --revoke all`, `--check`;"),
("correct 3.1 and 3.2 where they list the roles.","correct 3.1 and 3.2 where they list the roles, and 3.1 (:264-272) where it makes roles on Neon's page: `erp_ops` is made by SQL, and a role made in the console leaves its group before the revoke."),
])
pl=json.load(open(f'{root}/plan.json'));S={s['id']:s for s in pl['steps']}
def chk(sid,start,fn,new=None):
    k=0
    for c in S[sid]['checks']:
        s=c['cmd'] if isinstance(c,dict) else c
        if start in s: k+=1; hit=c; 
    assert k==1,(sid,start,k); return hit
def rep(sid,find,a,b):
    k=0
    for i,c in enumerate(S[sid]['checks']):
        s=c['cmd'] if isinstance(c,dict) else c
        if find in s:
            assert s.count(a)==1,(sid,a,s.count(a)); s=s.replace(a,b);k+=1
            if isinstance(c,dict): c['cmd']=s
            else: S[sid]['checks'][i]=s
    assert k==1,(sid,find,k)
def ins(sid,find,new):
    L=S[sid]['checks'];i=[k for k,c in enumerate(L) if find in (c['cmd'] if isinstance(c,dict) else c)];assert len(i)==1,(sid,find,i)
    L.insert(i[0]+1,new)
chk('T12HS16b','pnpm test:split >',None)['timeout_s']=6600
ins('T12HS16b','pnpm test packages/db/test/ops-role',{"cmd":"ERP_SLOW_TESTS=1 pnpm test packages/db/test/lifecycle/archive-drop.slow.test.ts packages/db/test/lifecycle/purge-all.slow.test.ts packages/server-admin/test/lifecycle/archive.slow.test.ts packages/server-admin/test/lifecycle/delete-all.slow.test.ts packages/server-admin/test/lifecycle/export-full.slow.test.ts packages/server/test/limits/import-job.slow.test.ts","timeout_s":1500})
ins('T12HS16b','pnpm kpi:k4 --gate',{"cmd":"pnpm rehearse:archive && pnpm rehearse:split","timeout_s":1800})
rep('T12HS17','test -f packages/server-admin/test/ops/end-to-end.slow.test.ts','packages/server-admin/test/ops/release-order.test.ts','packages/server-admin/test/ops/release-order.test.ts && test -f packages/server-admin/test/ops/release-order.slow.test.ts && test -f tools/backup/test/reach-restore.slow.test.ts')
rep('T12HS17','ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/ops/end-to-end','packages/server-admin/test/ops/end-to-end.slow.test.ts','packages/server-admin/test/ops/end-to-end.slow.test.ts packages/server-admin/test/ops/release-order.slow.test.ts tools/backup/test/reach-restore.slow.test.ts')
rep('T12HS18','origin/main:autobuild/kpi.json','git show origin/main:autobuild/kpi.json',"git show '+sh('git merge-base HEAD origin/main')+':autobuild/kpi.json")
rep('T12HS19','more than 12 lines removed','\\$2 > 12 {','\\$2 > (\\$3 ~ /ARCHITECTURE/ ? 40 : 12) {')
rep('T12HS19','more than','more than 12 lines removed:','too many lines removed:')
open(f'{root}/plan.json','w').write(json.dumps(pl,indent=2,ensure_ascii=False)+'\n')
