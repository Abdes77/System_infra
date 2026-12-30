// three-way merge of a JSON catalog by key: node jmerge.mjs <file>
import {execFileSync as x} from 'node:child_process'; import {writeFileSync} from 'node:fs';
const f=process.argv[2]; const g=n=>JSON.parse(x('git',['show',`:${n}:${f}`],{maxBuffer:1e9}));
const [b,o,t]=[g(1),g(2),g(3)]; const obj=v=>v&&typeof v==='object'&&!Array.isArray(v); let clash=0;
const eq=(a,c)=>JSON.stringify(a)===JSON.stringify(c);
function m(b,o,t,p){ if(eq(o,t)) return o; if(eq(b,o)) return t; if(eq(b,t)) return o;
  if(obj(o)&&obj(t)){ const B=obj(b)?b:{}; const keys=Object.keys(t); let prev=null;
    for(const k of Object.keys(o)){ if(!keys.includes(k)) keys.splice(prev===null?0:keys.indexOf(prev)+1,0,k); prev=k; }
    const r={}; for(const k of keys){ const v=m(B[k],o[k],t[k],p+'.'+k); if(v!==undefined) r[k]=v; } return r; }
  clash++; console.log('CLASH',p,JSON.stringify(o)?.slice(0,80),JSON.stringify(t)?.slice(0,80)); return t; }
writeFileSync(f,JSON.stringify(m(b,o,t,''),null,2)+'\n'); console.log(f,'clashes',clash);
