import {execFileSync as x} from 'node:child_process';import {writeFileSync,readFileSync} from 'node:fs';import assert from 'node:assert';
const git=(...a)=>x('git',a,{maxBuffer:1<<28}).toString();const P='tools/test/count-baseline.json';
const g=r=>JSON.parse(git('show',`${r}:${P}`));const b=git('merge-base','HEAD','origin/main').trim();
const [B,O,M]=[g(b),g('HEAD'),g('origin/main')];
assert.equal(JSON.stringify(M,null,1)+'\n',git('show',`origin/main:${P}`),'format differs');
const same=(a,c)=>JSON.stringify(a)===JSON.stringify(c);
const ours=Object.keys(O.files).filter(f=>!same(O.files[f],B.files[f]));
assert(!ours.some(f=>!same(M.files[f],B.files[f])&&!same(M.files[f],O.files[f])),'clash');
assert(Object.keys(B.files).every(f=>f in O.files));
const F={...M.files};for(const f of ours)F[f]=O.files[f];
M.files=Object.fromEntries(Object.keys(F).sort().map(k=>[k,F[k]]));
M.sources.push(...O.sources.filter(s=>!M.sources.includes(s)));
M.tests=0;M.skipped=0;for(const v of Object.values(F)){M.tests+=v.tests;M.skipped+=v.skipped}
writeFileSync(P,JSON.stringify(M,null,1)+'\n');console.log(ours,M.tests,M.skipped);
const D='docs/DECISIONS.md';let t=readFileSync(D,'utf8').split('\n');
if(t.some(l=>l.startsWith('<<<<<<< '))){t=t.filter(l=>!/^(<<<<<<<|>>>>>>>) /.test(l));const i=t.indexOf('=======');assert(i>0&&t.lastIndexOf('=======')===i);t[i]='';writeFileSync(D,t.join('\n'))}
