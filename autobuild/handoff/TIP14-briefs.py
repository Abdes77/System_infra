import sys,json
def ed(p,reps):
    s=open(p).read()
    for a,b in reps:
        assert s.count(a)==1,(p,a[:70],s.count(a)); s=s.replace(a,b)
    if '--dry' not in sys.argv: open(p,'w').write(s)
R='/home/user/System_infra/autobuild/'
T="(35 to 60 minutes; over 1,000 s is no failure). A red only in a test that compares ids or their times, green alone, has a known cause (order 591: packages/db/test/id/id.test.ts sets the year 2103 in its worker): name it, then the one repeat."
O="(20 to 30 minutes; over 1,000 s is no failure)."
ed(R+'steps/TIP14S03.md',[
(O,T),
("- The branches of TUI06 (schema.ts, SettingsForm.tsx, pickers.tsx) and TUI01 (puck/config.tsx) change the same files: add, do not move or tidy.",
"- The branches of TUI05 and TUI06 (schema.ts, SettingsForm.tsx, pickers.tsx, context.tsx, index.ts), and TUI05 and TUI01 (puck/config.tsx) change the same files. Add, do not move or tidy: leave `const own =` and the `propertiesOf` map in SettingsForm.tsx as they are, put a new scope provider beside `TypeScopeProvider` and the new pickers at the end of pickers.tsx, and keep the `return` of `BlockView` in puck/config.tsx as it is as far as possible (TUI01 wraps `BlockBoundary` there)."),
])
ed(R+'steps/TIP14S04.md',[
("not beside the browser "+O,"not beside the browser "+T),
("   - no new file, no new suite,","   - do not change the import in line 6 of client.spec.ts nor the landing check after payment (about lines 172-174): the branch of TUI01 replaces them.\n   - no new file, no new suite,"),
("one tenant provisioned with `storage: 2`,","the template's operations sent in calls of at most `DRAFT_OPS_MAX` (packages/config/src/contract.ts), `draftRev` rising by one each, because `crm` grows past it; one tenant provisioned with `storage: 2`,"),
])
ed(R+'steps/TIP14S05.md',[
(O,T),
("were not merged","were not merged") if False else ("`pg_ctlcluster 16 main start`.\n2.","`pnpm install --frozen-lockfile` (`main` brought packages), `pg_ctlcluster 16 main start`.\n2."),
("(about 50 minutes; `test:e2e` must stay under its 2,400 s)","(about 55 minutes; `test:e2e` must stay under its 2,400 s, and `main` brought 13 browser tests, about 200 s)"),
("The same rule: one repeat of a failed suite, both reported, then `BLOCKED`.","The same rule: one repeat of a failed suite, both reported, then `BLOCKED`. **`kpi:k2` on time only** (the keeper's ruling, orders 327 and 402: this container cannot meet its 100 s, no limit is raised): when it is stopped at its limit, do not repeat it; with nothing else running, `pnpm kpi:k2 --gate > .tmp/tip14s05-k2.log 2>&1; echo \"exit $?\" >> .tmp/tip14s05-k2.log`, to its end, and report `K2: missed on time, complete run passed` with both readings (cases, percent, seconds of the limit). Never call the suite passed then: BUILD_REPORT says it under *Not met*. A wrong case is a failure like any other."),
("that showing is not the guard, and","that showing is not the guard, that printing does not ask `shown` (a block with both `print` and `shown` needs that change first; also a line in docs/DECISIONS.md), and"),
("`test:a11y` (30 passed or more), `kpi:k2`, `kpi:k5`, `kpi:k6` and `kpi:k7`","`test:a11y` (30 passed or more), `kpi:k5`, `kpi:k6` and `kpi:k7`; `kpi:k2` has `pass`, or the line `K2: missed on time, complete run passed` with its log ending in `exit 0`"),
("TUI01, TUI09 and part 52 must know","TUI01, TUI05, TUI06, TUI09, TUI10, TUI17 and part 52 must know"),
])
P=R+'plan.json'; s=open(P).read()
a="'test:a11y','kpi:k2','kpi:k5'"; assert s.count(a)==1
s=s.replace(a,"'test:a11y','kpi:k5'")
p=json.loads(s); st=[x for x in p['steps'] if x['id']=='TIP14S05'][0]
i=[n for n,c in enumerate(st['checks']) if 'kpi:k5' in c['cmd']][0]
st['checks'].insert(i+1,{"cmd":"node -e \"const {execSync:x}=require('child_process');const fs=require('fs');const t=a=>1000*Number(x('git log -1 --format=%ct '+a).toString());const last=Math.max(t('-- packages apps e2e templates'),t('--merges --first-parent'));const bad=m=>{console.error(m);process.exit(1)};const e=JSON.parse(fs.readFileSync('docs/acceptance/suites.json','utf8')).find(r=>r.id==='kpi:k2');if(!e||Date.parse(e.at)<last)bad('kpi:k2 was not run on this code');if(e.result!=='pass'){const L='.tmp/tip14s05-k2.log';if(!fs.existsSync(L)||fs.statSync(L).mtimeMs<last||fs.readFileSync(L,'utf8').trim().split('\\n').pop()!=='exit 0')bad('kpi:k2: no complete run that passed');if(!/^[*-]* *K2: missed on time, complete run passed/m.test(fs.readFileSync('autobuild/reports/TIP14S05.md','utf8')))bad('the report does not say that kpi:k2 missed its time')}\"","timeout_s":60})
if '--dry' not in sys.argv: open(P,'w').write(json.dumps(p,indent=2,ensure_ascii=False)+'\n')
print(json.dumps(p,indent=2,ensure_ascii=False)[:0]+'ok')
