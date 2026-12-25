import sys,json
root=sys.argv[1]
def edit(name,pairs):
    p=f'{root}/steps/{name}.md';t=open(p).read()
    for a,b in pairs:
        assert t.count(a)==1,(name,a[:60],t.count(a)); t=t.replace(a,b)
    open(p,'w').write(t)
def cut(name,a,z,b):  # replace from a up to (not including) z
    p=f'{root}/steps/{name}.md';t=open(p).read()
    assert t.count(a)==1,(name,a); i=t.index(a); j=t.index(z,i); open(p,'w').write(t[:i]+b+t[j:])
edit('T12HS02a',[
("The merge takes nothing away and blocks nothing: no migration needs the role.",
 "The merge takes nothing from `erp_admin` and blocks nothing: no migration needs the role. From `erp_ops` it takes every right `erp_admin` lacks: once `erp_ops` is in the default privilege of `0001`, a new table goes to both, and the files that narrow revoke from `erp_admin` by name."),
("one set-based comparison and what it lacks:","one set-based comparison in both directions, what `erp_ops` lacks and what it holds beyond `erp_admin`:"),
("holds less. Role missing or not plain: skipped;","holds less or more. Role missing or not safe (next point): skipped;"),
("missing or not plain (`plainRoleProblem`) → nothing granted, a warning, the run goes on.",
 "missing, or `unsafeRoleReason(sql, 'erp_ops', 'ops')` not null (it holds `plainRoleProblem`, the membership rule of tenancy §1.1 and the rules of T12HS01c) → nothing granted, a warning with the reason, the run goes on."),
("all in one `lock table … in access exclusive mode nowait`; not got →",
 "all in one `lock table … in access exclusive mode` under `set local lock_timeout = '150ms'` (set back afterwards; `nowait` was measured under steady writes: 2 of 148 tries got the lock, with 150 ms 134 of 134); not got →"),
("Inside a file's transaction a policy that cannot be locked at once is left to the pass.",
 "Inside a file's transaction the lock is tried once, under a savepoint (a refused lock otherwise aborts the file with 55P03, which `isTransient` counts as a retry); not got → left to the pass."),
("gets a fixed list of functions:","gets `USAGE` on schema `platform_api` and a fixed list of functions:"),
("`packages/db/test/ops-role/{reach,order,template}.test.ts`;",
 "`packages/db/test/ops-role/{reach,order,template}.test.ts`; in `role.test.ts` and `record.test.ts` there the cases that pin `erp_ops` as holding nothing or as refused (`git grep -n 'permission denied\\|42501\\|holds nothing'`): each is rewritten to the new right, none deleted; `packages/server/test/isolation/record-type-moves.test.ts` (it lists the default privileges and grants of `tenant`);"),
("- `reach.test.ts`: both roles equal in effect;",
 "- `reach.test.ts`: both roles equal in effect; on a fresh database `erp_ops` has neither `UPDATE` nor `DELETE` on `tenant.audit_log` and nothing on `tenant.restore_stage`, and `reachDifference` names a surplus as a difference; a role with a member that §1.1 refuses gets nothing;"),
("no writer fails or waits longer than the pass's transaction,","no writer fails or waits longer than 150 ms plus the pass's transaction, a pass beside steady short writes completes,"),
])
edit('T12HS02b',[
("are locked by one `lock table … nowait` **before the first change** (S02a point 2)","are locked by one `lock table …` with a lock timeout of 150 ms **before the first change** (S02a point 2, never `nowait`)"),
("So no tenant write ever queues behind it.","So a tenant write queues behind it for 150 ms a try at most."),
("(objects, defaults, policies), is the truth.","(objects, defaults, and each policy whole: table, name, command, permissive or not, roles, `USING`, `WITH CHECK`), is the truth."),
("the list is given again and the oid renewed.","the list is given again (a policy that is gone is created again) and the oid renewed."),
("`erp_admin` gets what `erp_ops` holds in the catalog **at that moment**, generated tables included; `erp_ops` keeps it; state A.",
 "`erp_admin` gets every entry of `rights` whose object exists and, beyond the list, what `erp_ops` holds in the catalog **at that moment** (generated tables); `erp_ops` keeps what it has; state A. It refuses, changing nothing, rather than end with an `erp_admin` that lacks usage on `tenant`."),
("another role a member of `erp_ops` with inherit or with set;","another role a member of `erp_ops` with inherit or with set; a role without `CREATEROLE` a member with admin only; `erp_client` a member with admin only; a member with no option;"),
("one sentence, no file applied; a dump restored without the role.",
 "one sentence, no file applied; a dump restored without the role (its policies for `erp_ops` are missing): after the role is made and one run `erp_client` writes `feed.ticks` again; in B after `drop owned by erp_ops`: `--state` says rights lost, give-back gives `erp_admin` everything, the next run `erp_ops`."),
("`OPS_REACH_GATE=open` flips a local target and never an address that is not loopback, nor a run without a target.",
 "The decision to flip is one exported function, tested without a database: true only for a loopback address with one of the ten targets or a scratch database. The flip by a run is shown on a scratch database; **no test flips a shared target**, others run beside it."),
])
cut('T12HS02b',"**no membership in `erp_ops` counts**.","A membership of `erp_admin` in `erp_ops`",
"**`unsafeRoleReason(sql, 'erp_ops', 'ops')` is null**: S01's rule as tenancy §1.1 states it, called, never written a second time. `roleAdministrators(sql, 'erp_ops')` are **named in the output, not refused**: PostgreSQL 16 makes the role with `CREATEROLE` that created it such a member, and a host such as Neon never lets it give that back. ")
edit('T12HS03',[("reads the environment's\n     addresses only and opens a connection to each;","reads the environment's\n     addresses only and opens a connection to each. In state A `reachDifference` counts both directions. A **null** id in the answer (no pass has written it yet) is no other database: the role is `admin`, `why` `incomplete`;")])
# S01c joins the plan
pl=json.load(open(f'{root}/plan.json'));S=pl['steps'];ix={s['id']:i for i,s in enumerate(S)}
import copy,re
a=S[ix['T12HS02a']]
old1=S[ix['T12HS01']]
n=copy.deepcopy(old1)
n.update(id='T12HS01c',title='The safety check of erp_ops knows its role and every kind of ownership',depends_on=['T12HS01b'],
 why='The start-up check that every later right of erp_ops rests on; four gaps found by a second reading: isolation, so opus at high builds and fable at high reviews.')
gate=a['checks'][0]; new=[]
for c in old1['checks']:
    s=c if isinstance(c,str) else c['cmd']
    s=s.replace('T12HS01.review.md','T12HS01c.review.md').replace("'^- T12HS01'","'^- T12HS01c'").replace('reports/T12HS01.md','reports/T12HS01c.md').replace('T12HS01: the report','T12HS01c: the report').replace('Verify: open, GitHub decides on this commit','Verify: open, the full verify on this commit decides')
    new.append(s if isinstance(c,str) else {**c,'cmd':s})
n['checks']=[gate]+new
S.insert(ix['T12HS02a'],n)
a['depends_on']=['T12HS01c']
raw=json.dumps(pl,indent=1,ensure_ascii=False)
t=raw.replace('for s in T12HS01 T12HS01b T12HS02a','for s in T12HS01 T12HS01b T12HS01c T12HS02a')
pl=json.loads(t);S=pl['steps']
a=[s for s in S if s['id']=='T12HS02a'][0]
a['checks'][0]=a['checks'][0].replace('T12HS01 T12HS01b;','T12HS01 T12HS01b T12HS01c;')
k=0
for c in a['checks']:
    if isinstance(c,dict) and c['cmd'].startswith('pnpm test packages/db/test/ops-role'):
        c['cmd']+=' packages/server/test/isolation/record-type-moves.test.ts';k+=1
assert k==1
ind=2 if open(f'{root}/plan.json').read(20).startswith('{\n  "') else 1
open(f'{root}/plan.json','w').write(json.dumps(pl,indent=ind,ensure_ascii=False)+'\n')
import shutil,os
shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)),'T12HS01c.md'),f'{root}/steps/T12HS01c.md')
for s in S[:5]: print(s['id'],s['depends_on'],(s['checks'][0] if isinstance(s['checks'][0],str) else s['checks'][0]['cmd'])[:75])
