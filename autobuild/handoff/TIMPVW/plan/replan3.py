import json,shutil,copy
P='autobuild/plan.json'; raw=open(P).read(); p=json.loads(raw); st=p['steps']
i=next(k for k,x in enumerate(st) if x['id']=='TIMPVWS05b'); b=st[i]
G='node autobuild/steps/timpvw-gate.mjs '
T='packages/server/test/intake/'
own=['packages/server/test/intake/connected/expected','templates']
prot=[x for x in b['protect'] if x not in own]+['templates/crm/objects','templates/crm/intake/profiles','templates/crm/intake/fixtures','templates/crm/intake/setup.json','templates/crm/intake/concepts.json','packages/server/src/intake/connected','packages/server/src/procedures']
n={'id':'TIMPVWS05d','title':'No less than the file: further addresses and numbers','milestone':'M2','kind':'build','model':'opus','effort':'high',
'why':'Four merged sources change what they give, one of them its query and its cost: opus at high; opus reviews.','depends_on':['TIMPVWS05b'],'covers':['Q40.342'],'review':{'model':'opus','effort':'high'},
'checks':[G+"paths '^packages/server/src/intake/sources/(pipedrive|jobber|jobber-fields|google_contacts|microsoft_contacts|microsoft-contacts-parts)\\.ts$' '^packages/server/test/intake/sources/(fakes/)?(pipedrive|jobber|google|microsoft)[a-z0-9-]*(\\.slow)?(\\.test)?\\.ts$' '^packages/server/test/intake/connected/(expected/[a-z_]+\\.json|(expected|profiles|all-sources)\\.test\\.ts)$' '^templates/crm/intake/(connected/[a-z_]+\\.json|README\\.md)$'",
G+"report TIMPVWS05d 'Rule 14:' 'Deviations:' 'Skipped:' 'KIMP1:'",
{'cmd':G+'static','timeout_s':900},
{'cmd':G+"tests --wait 1800 packages/server/test/intake/sources,packages/server/test/intake/connected 300 'more:>=4' 'service address:>=5' 'KIMP1:>=4' 'lists:>=4' 'no JSON:>=4'",'timeout_s':5400},
G+'figures KIMP1-profiles'],
'protect':prot,'skip_verify':True}
assert not any(x['id']=='TIMPVWS05d' for x in st)
e=copy.deepcopy(n); e.update(id='TIMPVWS05e',title='Names in the place of ids',why='Every plan of a connected project passes here, and a wrong name is silent: opus at high; opus reviews.')
drop=('packages/server/src/intake/propose.ts','packages/server/src/jobs','templates')
e['protect']=[x for x in b['protect'] if x not in drop]+['templates/crm/objects','templates/crm/intake/profiles','templates/crm/intake/fixtures','templates/crm/intake/setup.json','templates/crm/intake/concepts.json','packages/server/src/intake/connected','packages/server/src/intake/sources','packages/server/src/procedures','packages/server/src/jobs/intake-collect.ts']
e['checks']=[G+"paths '^packages/server/src/intake/(option-names|propose)\\.ts$' '^packages/server/src/jobs/intake-propose\\.ts$' '^packages/server/test/intake/connected/names\\.test\\.ts$' '^packages/server/test/intake/propose-job\\.test\\.ts$' '^templates/crm/intake/connected/pipedrive\\.json$'",
G+"report TIMPVWS05e 'Rule 14:' 'Deviations:' 'Skipped:' 'Plan changes needed:'",{'cmd':G+'static','timeout_s':900},
{'cmd':G+"tests --wait 1800 packages/server/test/intake/connected,packages/server/test/intake/propose-job.test.ts,packages/server/test/intake/propose.test.ts 160 'names: stage' 'names: pipeline' 'names: meets an option' 'names: same name twice' 'names: deleted stage' 'names: list missing' 'names: a later read' 'names: by the rules' 'names: another workspace' 'KIMP1:>=4'",'timeout_s':5400},G+'figures KIMP1-profiles']
n['depends_on']=['TIMPVWS05e']
st[i+1:i+1]=[e,n]; s7=next(x for x in st if x['id']=='TIMPVWS07'); s7['depends_on']=['TIMPVWS05d']
open(P,'w').write(json.dumps(p,indent=2,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
shutil.copy('autobuild/handoff/TIMPVW/plan/TIMPVWS05e.md','autobuild/steps/TIMPVWS05e.md')
shutil.copy('autobuild/handoff/TIMPVW/plan/TIMPVWS05d.md','autobuild/steps/TIMPVWS05d.md')
f='autobuild/PLAN_REVIEW.md'; t=open(f).read(); a='   | E | S05b | S07 |'; assert t.count(a)==1
open(f,'w').write(t.replace(a,'   | E | S05b, S05e, S05d (names for ids; a connected account brings no less than the file; agreed by the chain session on 30 December 2026) | S07 |'))
import glob
for g in glob.glob('autobuild/steps/TIMPVWS*.md'):
    t=open(g).read(); u=t.replace('runs typecheck, lint and check; it may run beside tests.','runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.')
    if u!=t and 'S01' not in g and 'S02' not in g and 'S03' not in g: open(g,'w').write(u)
f='autobuild/PLAN_REVIEW.md'; t=open(f).read(); a='   compare the briefs S06a to S06c'; assert t.count(a)==1
open(f,'w').write(t.replace(a,"   compare S06 with TIMPS's contract of preview, load and report (stable at f8d3c62224 of claude/final-build-timps: tables by key; `load.start` refuses with CONFLICT and three lists under `missing`),\n"+a))
