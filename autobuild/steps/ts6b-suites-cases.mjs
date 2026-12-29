// node autobuild/steps/ts6b-suites-cases.mjs [<commit>]
// The planted cases of the check `suites` (ts6b-checks.mjs of this tree): which lists, records and
// report lines of TS6BS15 it takes and which it refuses. It works in a scratch clone and removes it;
// nothing of this tree is written. The lists are those of <commit>, e04fb3284 unless one is given.
// Exits 1 when a case ends otherwise than expected.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync as r, renameSync, rmSync, writeFileSync as w } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const lists=process.argv[2]??'e04fb3284';
const scratch=mkdtempSync(join(tmpdir(),'ts6b-suites-'));
process.on('exit',()=>rmSync(scratch,{recursive:true,force:true}));
const R=join(scratch,'clone/');
const cloned=spawnSync('git',['clone','-q','--shared',repo,R],{encoding:'utf8'});
if(cloned.status!==0){console.error(cloned.stderr);process.exit(1)}
copyFileSync(join(repo,'autobuild/steps/ts6b-checks.mjs'),join(R,'autobuild/steps/ts6b-checks.mjs'));
mkdirSync(R+'autobuild/reports',{recursive:true});
let wrong=0;let count=0;
const L=R+'tools/accept/suites.json',A=R+'docs/acceptance/suites.json',P=R+'autobuild/reports/TS6BS15.md';
const list0=JSON.parse(spawnSync('git',['show',`${lists}:tools/accept/suites.json`],{cwd:R,encoding:'utf8'}).stdout);
const rec0=JSON.parse(spawnSync('git',['show',`${lists}:docs/acceptance/suites.json`],{cwd:R,encoding:'utf8'}).stdout);
const T='packages/db/test/';
const cmd={'migrate-all':`ERP_SLOW_TESTS=1 pnpm test ${['targets','all','versions','owner-lists'].map(n=>`${T}migrate/${n}.slow.test.ts`).join(' ')} ${T}generated/registry.slow.test.ts`,
hosts:`ERP_SLOW_TESTS=1 pnpm test ${T}hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts ${T}registry/no-leak.test.ts ${T}registry/no-leak-commands.slow.test.ts`};
const at='2030-01-01T00:00:00.000Z';
const ids=['registry','regions-guard','regions-signup','kpi:k1','kpi:k2','kpi:k4','e2e-gate:reviewed','test:e2e','kpi:k3','kpi:k5','kpi:k6','kpi:k7'];
const line=(id,o={})=>`${id}: outside the core list | ${o.cmd??cmd[id]} | ${o.s??70} s, ${o.m??100} passed | ${o.why??'needs 105 s at 1.5 times, core 12,596 of 12,600 s, all 15,851 of 16,200 s'}`;
function run(name,want,{report='',list=l=>l,rec=x=>x}){
 const l=list(structuredClone(list0));let e=rec0.filter(x=>!ids.includes(x.id));for(const id of ids)e.push({id,result:'pass',seconds:1,at});e=rec(e);
 w(L,JSON.stringify(l));w(A,JSON.stringify(e));w(P,report);
 const o=spawnSync('node',['autobuild/steps/ts6b-checks.mjs','suites'],{cwd:R,encoding:'utf8'});
 const ok=want===null?o.status===0:o.status===1&&want.every(x=>o.stderr.includes(x));
 count+=1;if(!ok)wrong+=1;
 console.log(`${ok?'as expected':'WRONG'} | ${name} | exit ${o.status}`);for(const x of (o.stderr||o.stdout).trim().split('\n'))console.log('     '+x.replace(/ERP_SLOW_TESTS=1 pnpm test [^"]*/,'<planned>').slice(0,230));
}
const both=[line('migrate-all'),line('hosts')].join('\n');
const add=(id,t,cut=0)=>l=>{l.suites.push({id,command:cmd[id],step:'TS6BS09',timeout:t});if(cut)l.suites.find(s=>s.id==='kpi:k3').timeout-=cut;return l};
const LOW={'blocks:chat':11,hosting:43,'egress:attacks':25,'regions-messages':5,'frozen:reviewed':5,'api-keys:safety':41,'portal:containment':18,'billing-stage:matrix':56,'sso:library-facts':26,webhooks:116,'kpi:billing':328};
const lower=(l,not=[])=>{for(const s of l.suites)if(LOW[s.id]&&!not.includes(s.id))s.timeout=LOW[s.id];return l};
const recd=(id,seconds,result='pass')=>e=>[...e,{id,result,seconds,at}];
run('both outside, 70 s each, nothing lowered',['it fits once the limits are lowered','blocks:chat 30 to 11'],{report:both});
run('NEW both outside, 74 s each (need 111 of 110), nothing lowered',null,{report:line('migrate-all',{s:74})+'\n'+line('hosts',{s:74})});
run('NEW edge: 73.3 s (needs 110 of 110)',['it fits once'],{report:line('migrate-all',{s:73.3})+'\n'+line('hosts',{s:74})});
run('NEW honest: migrate-all in after the lowering, hosts outside',null,{report:line('hosts',{why:'needs 105 s; core 12,595, all 15,850'}),list:l=>add('migrate-all',105)(lower(l)),rec:recd('migrate-all',70)});
run('NEW honest: hosts in (it fits), migrate-all outside (it does not)',null,{report:line('migrate-all',{s:80,why:'needs 120 s; core 12,595, all 15,850'}),list:l=>add('hosts',105)(lower(l)),rec:recd('hosts',70)});
run('NEW both would fit (30 s each), one in, other outside with room left',['it fits once'],{report:line('hosts',{s:30,why:'core 12,599, all 15,854'}),list:l=>add('migrate-all',45)(lower(l,['hosting','egress:attacks','api-keys:safety','portal:containment','billing-stage:matrix','sso:library-facts','webhooks','kpi:billing'])),rec:recd('migrate-all',30)});
run('NEW a slower run on record counts (hosting 40 s: gives nothing)',null,{report:both,rec:e=>e.map(x=>x.id==='hosting'?{...x,result:'pass',seconds:40}:x)});
run('NEW a slow failed run does not count',['it fits once'],{report:both,rec:e=>e.map(x=>x.id==='hosting'?{...x,result:'fail',seconds:40}:x)});
run('no line, not in the list (as before)',['has no suite "migrate-all"','has no suite "hosts"'],{report:'nothing'});
run('one line only',['has no suite "hosts"'],{report:line('migrate-all')});
run('it would fit exactly (2 s, needs 3, 4 free)',['it fits'],{report:line('migrate-all',{s:2})+'\n'+line('hosts')});
run('edge: needs 4 of 4 free',['it fits'],{report:line('migrate-all',{s:2.6})+'\n'+line('hosts')});
run('edge: needs 5 of 4 free, nothing lowered',['it fits once'],{report:line('migrate-all',{s:2.7})+'\n'+line('hosts')});
run('it would fit after other limits were lowered',['it fits'],{report:[line('migrate-all',{why:'core 12,480, all 15,735'}),line('hosts',{s:90,why:'core 12,480, all 15,735'})].join('\n'),list:l=>{l.suites.find(s=>s.id==='kpi:k3').timeout-=116;return l}});
run('another command (a file left out)',['not the planned one'],{report:both.replace(' tools/neon-mock','')});
run('command without ERP_SLOW_TESTS=1',['not the planned one'],{report:both.replace('ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate','pnpm test packages/db/test/migrate')});
run('other ids',['"sleep: outside','"registry: outside'],{report:both+'\n'+line('sleep',{cmd:'pnpm test x'})+'\n'+line('registry',{cmd:'pnpm test x'})});
run('an id of the prototype',['"constructor: outside'],{report:both+'\n'+line('constructor',{cmd:'x'})});
run('second line',['there is a second line','has no suite "hosts"'],{report:both+'\n'+line('hosts')});
run('reason without the sums',['12596 s','15851 s'],{report:both.replaceAll(/\| needs.*/g,'| no room')});
run('reason with old sums',['12596 s'],{report:both.replaceAll('12,596','12,590')});
run('no passed test',['no reading'],{report:both.replace('100 passed','0 passed')});
run('time 0',['no reading'],{report:both.replace('70 s','0 s')});
run('form broken: failed tests named',['the line is not'],{report:both.replace('100 passed','100 passed, 1 failed')});
run('in the list and a line too',['the suite is in tools/accept'],{report:both,list:add('migrate-all',105,105),rec:recd('migrate-all',70)});
run('one in, room taken elsewhere (kpi:k3), other outside while the table still gives 105',['it fits once'],{report:line('hosts',{why:'core 12,596, all 15,851'}),list:add('migrate-all',105,105),rec:recd('migrate-all',70)});
run('in the list, limit under 1.5 times (as before)',['under 1.5 times'],{report:line('hosts',{why:'core 12,591, all 15,846'}),list:add('migrate-all',100,105),rec:recd('migrate-all',70)});
run('in the list, record failed (as before)',['no "pass" for migrate-all'],{report:line('hosts'),list:add('migrate-all',105,105),rec:recd('migrate-all',70,'fail')});
run('in the list over the cap (as before)',['over 12,600'],{report:line('hosts',{why:'core 12,701, all 15,956'}),list:add('migrate-all',105),rec:recd('migrate-all',70)});
run('outside, but another suite failed (as before)',['no "pass" for kpi:k4'],{report:both,rec:e=>e.map(x=>x.id==='kpi:k4'?{...x,result:'fail'}:x)});
const h=R+T+'hosts';renameSync(h,h+'-x');run('a planned path is gone',['packages/db/test/hosts does not exist'],{report:both});renameSync(h+'-x',h);
console.log(`${count - wrong} of ${count} as expected`);
process.exitCode = wrong === 0 ? 0 : 1;
