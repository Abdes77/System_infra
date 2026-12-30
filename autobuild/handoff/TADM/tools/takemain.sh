#!/bin/bash
set -e
# takemain.sh <report json|-> : in a lane during a conflicted merge: keeps both sides of added lines, joins the count list
python3 - <<'E'
import re,subprocess
for f in subprocess.check_output(['git','diff','--name-only','--diff-filter=U'],text=True).split():
    if f.endswith('count-baseline.json'): continue
    assert f in ('docs/DECISIONS.md','autobuild/FINDINGS.md'), f
    t=open(f).read()
    t=re.sub(r'<<<<<<< HEAD\n(.*?)\n?=======\n(.*?)>>>>>>> origin/main\n',lambda m: m[2].rstrip('\n')+('\n' if m[2].strip() else '')+m[1].strip('\n')+'\n',t,flags=re.S)
    assert '<<<<<<< ' not in t; open(f,'w').write(t)
    from collections import Counter
    g=lambda r: Counter(subprocess.check_output(['git','show',f'{r}:{f}'],text=True).split('\n'))
    want=g(':2')+g(':3'); want.subtract(g(':1')); r=Counter(t.split('\n'))
    print(f,'lines off',{k[:70] for k in set(r)|set(want) if k and r[k]!=want[k]})
E
cat > .tmp/bl.mjs <<'E'
import { execFileSync } from 'node:child_process'; import { writeFileSync, readFileSync, existsSync } from 'node:fs';
const N='tools/test/count-baseline.json', sh=(...a)=>execFileSync('git',a,{encoding:'utf8',maxBuffer:1<<28});
const base=sh('merge-base',process.env.OURS??'HEAD','origin/main').trim();
const o=JSON.parse(sh('show',`${process.env.OURS??'HEAD'}:${N}`)), m=JSON.parse(sh('show',`origin/main:${N}`)), b=JSON.parse(sh('show',`${base}:${N}`));
const both=[], RUN=new Map(), SK=new Set(['pending','skipped','todo']);
const entry=(r)=>{const names={};let sk=0;for(const a of r.assertionResults){const n=[...(a.ancestorTitles??[]),a.title].join(' > ');const e=names[n]??[0,0];e[0]++;if(SK.has(a.status)){e[1]++;sk++}names[n]=e}return {tests:r.assertionResults.length,skipped:sk,names}};
const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
for (const f of new Set([...Object.keys(m.files),...Object.keys(b.files)])) {
  if (eq(m.files[f],b.files[f])||eq(m.files[f],o.files[f])) continue;
  if (!eq(o.files[f],b.files[f])) { both.push([f,o.files[f],m.files[f]]); continue; }
  if (m.files[f]) o.files[f]=m.files[f]; else delete o.files[f];
}
const rep=process.argv[2];
if (rep&&rep!=='-') {
  const add=['packages/server-admin/test/export-delete/delete-both-money.test.ts','packages/permissions/test/matrix/part-41.test.ts',...['deposit-need','details-procedures','invoice-rules'].map(x=>`packages/server/test/advertising/managed/${x}.test.ts`)];
  const like=Object.entries(o.files).find(([f])=>f==='packages/server/test/advertising/managed/deposit-amount.test.ts')?.[1]; console.log('shape',like&&Object.keys(like));
  for (const r of JSON.parse(readFileSync(rep,'utf8')).testResults) { const c=both.find(([x])=>r.name.endsWith('/'+x)); if(c){const e=entry(r); console.log('from the run',c[0],e.tests,'ours',c[1].tests,'main',c[2].tests,'lost:',[...Object.keys(c[1].names),...Object.keys(c[2].names)].filter(n=>!e.names[n]).map(n=>n.slice(0,140))); o.files[c[0]]=e; c.done=true; continue;}
    const f=add.find(x=>r.name.endsWith('/'+x)); if(!f) continue; if(o.files[f]) continue; if(!existsSync(f)) throw new Error(f);
    o.files[f]=entry(r); console.log('added',f,r.assertionResults.length); } }
if(both.some(c=>!c.done)) throw new Error('both changed, no run: '+both.filter(c=>!c.done).map(c=>c[0]));
o.files=Object.fromEntries(Object.entries(o.files).sort(([x],[y])=>x<y?-1:1));
o.tests=Object.values(o.files).reduce((n,f)=>n+f.tests,0); o.skipped=Object.values(o.files).reduce((n,f)=>n+f.skipped,0);
o.sources=[`main's baseline (${sh('rev-parse','--short=10','origin/main').trim()}) and the reports of the test files of TADM`];
writeFileSync(N,`${JSON.stringify(o,null,1)}\n`); console.log(o.tests,o.skipped,Object.keys(o.files).length);
for (const f of Object.keys(o.files)) if(!existsSync(f)) console.log('gone',f);
E
node .tmp/bl.mjs "$1"
