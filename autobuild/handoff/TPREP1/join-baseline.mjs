import {execFileSync as x} from 'node:child_process';import {writeFileSync} from 'node:fs';
const git=(...a)=>x('git',a,{maxBuffer:1<<28}).toString();const P='tools/test/count-baseline.json';
const g=r=>JSON.parse(git('show',`${r}:${P}`));const b=git('merge-base','HEAD','origin/main').trim();
const [B,O,M]=[g(b),g('HEAD'),g('origin/main')];const s=JSON.stringify;
console.log(Object.keys(B.files).length,Object.keys(O.files).length,Object.keys(M.files).length,Object.keys(M).join());
const ch=(X)=>[...new Set([...Object.keys(X.files),...Object.keys(B.files)])].filter(f=>s(X.files[f])!==s(B.files[f]));
const o=ch(O),m=ch(M);console.log('ours',o.length,'main',m.length);
console.log('both, differing',o.filter(f=>m.includes(f)&&s(O.files[f])!==s(M.files[f])));
console.log(s(Object.values(M.files)[0]).slice(0,300));
const F={...M.files};
for(const f of o){ if(!m.includes(f)||s(O.files[f])===s(M.files[f])){ if(O.files[f])F[f]=O.files[f]; else delete F[f]; continue;}
 const a=B.files[f].names,q=O.files[f].names,r=M.files[f].names,n={};
 for(const k of [...new Set([...Object.keys(r),...Object.keys(q)])]){const v=[0,1].map(i=>(q[k]?.[i]??0)+(r[k]?.[i]??0)-(a[k]?.[i]??0)); if(v[0]>0)n[k]=v;}
 const sum=i=>Object.values(n).reduce((t,v)=>t+v[i],0);
 F[f]={...M.files[f],tests:sum(0),skipped:sum(1),names:n}; console.log(f,B.files[f].tests,O.files[f].tests,M.files[f].tests,'->',F[f].tests);}
M.files=Object.fromEntries(Object.keys(F).sort().map(k=>[k,F[k]]));
M.sources.push(...O.sources.filter(v=>!M.sources.includes(v)));
M.tests=0;M.skipped=0;for(const v of Object.values(F)){M.tests+=v.tests;M.skipped+=v.skipped}
writeFileSync(P,s(M,null,1)+'\n');console.log(Object.keys(F).length,M.tests,M.skipped);
