// node autobuild/steps/ts6b-suites-cases.mjs [<commit>]
// The planted cases of the check `suites` (ts6b-checks.mjs of this tree): which lists, records and
// report lines of TS6BS15 it takes and which it refuses. It works in a scratch clone and removes it;
// nothing of this tree is written. The lists are those of <commit>, ac70546eec unless one is given;
// the sums and the room are counted from them, so the same cases hold for every commit. The main that
// the clone's branch holds has that list, so `suites` compares each planted list with it.
// Exits 1 when a case ends otherwise than expected.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync as r, renameSync, rmSync, writeFileSync as w } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const lists=process.argv[2]??'ac70546eec';
const scratch=mkdtempSync(join(tmpdir(),'ts6b-suites-'));
process.on('exit',()=>rmSync(scratch,{recursive:true,force:true}));
const R=join(scratch,'clone/');
const cloned=spawnSync('git',['clone','-q','--shared',repo,R],{encoding:'utf8'});
if(cloned.status!==0){console.error(cloned.stderr);process.exit(1)}
copyFileSync(join(repo,'autobuild/steps/ts6b-checks.mjs'),join(R,'autobuild/steps/ts6b-checks.mjs'));
mkdirSync(R+'autobuild/reports',{recursive:true});
let wrong=0;let count=0;
const L=R+'tools/accept/suites.json',A=R+'docs/acceptance/suites.json',P=R+'autobuild/reports/TS6BS15a.md';
const list0=JSON.parse(spawnSync('git',['show',`${lists}:tools/accept/suites.json`],{cwd:R,encoding:'utf8'}).stdout);
const rec0=JSON.parse(spawnSync('git',['show',`${lists}:docs/acceptance/suites.json`],{cwd:R,encoding:'utf8'}).stdout);
// The main the clone's branch holds: a commit with the lists' list, which the branch then stands on.
// It is dated before every planted commit, so it makes no reading old.
const EARLY={GIT_AUTHOR_DATE:'2026-12-01T00:00:00Z',GIT_COMMITTER_DATE:'2026-12-01T00:00:00Z'};
const gitR=(...a)=>spawnSync('git',['-c','user.name=cases','-c','user.email=cases@example.test',...a],{cwd:R,encoding:'utf8',env:{...process.env,...EARLY}}).stdout.trim();
/** A commit on `parent` whose list of suites is `l`; HEAD and the working tree stay. */
const withList=(parent,l)=>{
 const blob=spawnSync('git',['hash-object','-w','--stdin'],{cwd:R,encoding:'utf8',input:JSON.stringify(l)}).stdout.trim();
 const env={...process.env,...EARLY,GIT_INDEX_FILE:join(scratch,'index')};
 const git=(...a)=>spawnSync('git',['-c','user.name=cases','-c','user.email=cases@example.test',...a],{cwd:R,encoding:'utf8',env}).stdout.trim();
 git('read-tree',parent);git('update-index','--cacheinfo',`100644,${blob},tools/accept/suites.json`);
 return git('commit-tree',git('write-tree'),'-p',parent,'-m','the main this branch holds');
};
const mainIs=(commit)=>gitR('update-ref','refs/remotes/origin/main',commit);
const held=withList('HEAD',list0);
mainIs(held);gitR('checkout','-q','-f','--detach',held);
copyFileSync(join(repo,'autobuild/steps/ts6b-checks.mjs'),join(R,'autobuild/steps/ts6b-checks.mjs'));
const S=R+'autobuild/state.json';
const state0=JSON.parse(r(S,'utf8'));
const stateAt=(current)=>w(S,JSON.stringify({...state0,current}));
const T='packages/db/test/';
const cmd={'migrate-all':`ERP_SLOW_TESTS=1 pnpm test ${['targets','all','versions','owner-lists'].map(n=>`${T}migrate/${n}.slow.test.ts`).join(' ')} ${T}generated/registry.slow.test.ts`,
hosts:`ERP_SLOW_TESTS=1 pnpm test ${T}hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts ${T}registry/no-leak.test.ts ${T}registry/no-leak-commands.slow.test.ts`};
const at='2030-01-01T00:00:00.000Z';
const ids=['registry','regions-guard','regions-signup','kpi:k1','kpi:k2','kpi:k4','e2e-gate:reviewed','test:e2e','test:a11y','kpi:k3','kpi:k5','kpi:k6','kpi:k7'];
// The room of these lists: what is free under the cap, and what the limits of LOW still give.
const fmt=(n)=>n.toLocaleString('en-US');
const sum=(l,all)=>l.suites.filter(x=>all||!x.extras).reduce((n,x)=>n+x.timeout,0);
const LOW={'blocks:chat':26,hosting:51,'egress:attacks':25,'regions-messages':6,'frozen:reviewed':9,'api-keys:safety':45,'portal:containment':29,'billing-stage:matrix':83,'sso:library-facts':26,webhooks:116,
'access-delegation':73,'logs:slow':42,'test:replica':95,'rehearse:standby':116,'regions-signup':41};
const core0=sum(list0,false),all0=sum(list0,true),free=12600-core0;
const gives=list0.suites.reduce((n,x)=>n+(LOW[x.id]?Math.max(0,x.timeout-LOW[x.id]):0),0);
const room=free+gives;
const words=(d)=>`core ${fmt(core0+d)}, all ${fmt(all0+d)}`;
/** The time of a run that needs `n` s at 1.5 times. */
const run4=(n)=>Math.floor(n/1.5*10)/10;
const big=run4(room+1),fits=run4(room);
const line=(id,o={})=>`${id}: outside the core list | ${o.cmd??cmd[id]} | ${o.s??70} s, ${o.m??100} passed | ${o.why??`needs more at 1.5 times, core ${fmt(core0)} of 12,600 s, all ${fmt(all0)} of 16,200 s`}`;
const cmdOf=(id)=>list0.suites.find(x=>x.id===id)?.command??cmd[id];
function run(name,want,{report='',list=l=>l,rec=x=>x,after}){
 const l=list(structuredClone(list0));let e=rec0.filter(x=>!ids.includes(x.id));for(const id of ids)e.push({id,command:cmdOf(id),result:'pass',seconds:1,at});e=rec(e);
 w(L,JSON.stringify(l));w(A,JSON.stringify(e));w(P,report);stateAt({id:'TS6BS15a',base:gitR('rev-parse','HEAD')});after?.();
 const o=spawnSync('node',['autobuild/steps/ts6b-checks.mjs','suites'],{cwd:R,encoding:'utf8'});
 const ok=want===null?o.status===0:o.status===1&&want.every(x=>o.stderr.includes(x));
 count+=1;if(!ok)wrong+=1;
 console.log(`${ok?'as expected':'WRONG'} | ${name} | exit ${o.status}`);for(const x of (o.stderr||o.stdout).trim().split('\n'))console.log('     '+x.replace(/ERP_SLOW_TESTS=1 pnpm test [^"]*/,'<planned>').slice(0,230));
}
const both=[line('migrate-all',{s:big}),line('hosts',{s:big})].join('\n');
const add=(id,t,cut=0)=>l=>{l.suites.push({id,command:cmd[id],step:{'migrate-all':'TS6BS09',hosts:'TS6BS12'}[id],timeout:t});if(cut)l.suites.find(s=>s.id==='kpi:k3').timeout-=cut;return l};
const lower=(l,not=[])=>{for(const s of l.suites)if(LOW[s.id]&&!not.includes(s.id))s.timeout=Math.min(s.timeout,LOW[s.id]);return l};
const recd=(id,seconds,result='pass')=>e=>[...e,{id,command:cmd[id],result,seconds,at}];
// The suite whose limit still gives most: a slower run of it on record takes that away.
const givesOf=(x)=>LOW[x.id]?Math.max(0,x.timeout-LOW[x.id]):0;
const donor=list0.suites.reduce((a,x)=>givesOf(x)>givesOf(a)?x:a),donorGives=givesOf(donor);
const slowDonor=(result)=>e=>[...e.filter(x=>x.id!==donor.id),{id:donor.id,command:donor.command,result,seconds:donor.timeout,at}];
const need=Math.floor(room/2)+1; // one of these fits after the lowering, two do not
run('both outside, one would fit once the limits are lowered',['it fits once the limits are lowered','blocks:chat 30 to 26'],{report:[line('migrate-all',{s:fits}),line('hosts',{s:fits})].join('\n')});
run('NEW both outside, each needs one second more than there is, nothing lowered',null,{report:line('migrate-all',{s:big})+'\n'+line('hosts',{s:big})});
run('NEW edge: one needs exactly what there is',['it fits once'],{report:line('migrate-all',{s:fits})+'\n'+line('hosts',{s:big})});
run('NEW honest: migrate-all in after the lowering, hosts outside',null,{report:line('hosts',{s:run4(need),why:`needs ${need} s; ${words(need-gives)}`}),list:l=>add('migrate-all',need)(lower(l)),rec:recd('migrate-all',run4(need))});
run('NEW honest: hosts in (it fits), migrate-all outside (it does not)',null,{report:line('migrate-all',{s:big,why:`${words(need-gives)}`}),list:l=>add('hosts',need)(lower(l)),rec:recd('hosts',run4(need))});
const third=Math.floor(room/3);
run('NEW both would fit, one in, other outside with room left',['it fits'],{report:line('hosts',{s:run4(third),why:words(third-gives)}),list:l=>add('migrate-all',third)(lower(l)),rec:recd('migrate-all',run4(third))});
run(`NEW a slower run on record counts (${donor.id} ${donor.timeout} s: gives nothing)`,null,{report:[line('migrate-all',{s:run4(room+1-donorGives)}),line('hosts',{s:run4(room+1-donorGives)})].join('\n'),rec:slowDonor('pass')});
run('NEW a slow failed run does not count',['it fits once'],{report:[line('migrate-all',{s:run4(room+1-donorGives)}),line('hosts',{s:big})].join('\n'),rec:slowDonor('fail')});
run('no line, not in the list (as before)',['has no suite "migrate-all"','has no suite "hosts"'],{report:'nothing'});
run('one line only',['has no suite "hosts"'],{report:line('migrate-all')});
run('edge: needs exactly what is free, nothing lowered',['it fits:'],{report:line('migrate-all',{s:run4(free)})+'\n'+line('hosts',{s:big})});
run('edge: needs one second more than is free, nothing lowered',['it fits once'],{report:line('migrate-all',{s:run4(free+1)})+'\n'+line('hosts',{s:big})});
run('it would fit after other limits were lowered',['it fits:'],{report:[line('migrate-all',{s:run4(room+1),why:words(-gives-1)}),line('hosts',{s:run4(room+40),why:words(-gives-1)})].join('\n'),list:l=>{l=lower(l);l.suites.find(s=>s.id==='kpi:k3').timeout-=1;return l}});
run('another command (a file left out)',['not the planned one'],{report:both.replace(' tools/neon-mock','')});
run('command without ERP_SLOW_TESTS=1',['not the planned one'],{report:both.replace('ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate','pnpm test packages/db/test/migrate')});
run('other ids',['"sleep: outside','"registry: outside'],{report:both+'\n'+line('sleep',{cmd:'pnpm test x'})+'\n'+line('registry',{cmd:'pnpm test x'})});
run('an id of the prototype',['"constructor: outside'],{report:both+'\n'+line('constructor',{cmd:'x'})});
run('second line',['there is a second line','has no suite "hosts"'],{report:both+'\n'+line('hosts')});
run('reason without the sums',[`the sum ${core0} s`,`the sum ${all0} s`],{report:both.replaceAll(/\| needs.*/g,'| no room')});
run('reason with old sums',[`the sum ${core0} s`],{report:both.replaceAll(fmt(core0),fmt(core0-6))});
run('no passed test',['no reading'],{report:both.replace('100 passed','0 passed')});
run('time 0',['no reading'],{report:both.replace(`${big} s`,'0 s')});
run('form broken: failed tests named',['the line is not'],{report:both.replace('100 passed','100 passed, 1 failed')});
run('in the list and a line too',['the suite is in tools/accept'],{report:both,list:add('migrate-all',105,Math.max(0,105-free)),rec:recd('migrate-all',70)});
// In the list: `cut` takes the room from kpi:k3, which no table allows, to look at one rule at a time.
const IN=105,cut=Math.max(0,IN-free),now=words(IN-cut);
run('one in, room taken elsewhere (kpi:k3), other outside while the table still gives enough',['it fits once'],{report:line('hosts',{s:run4(12600-(core0+IN-cut)+gives),why:now}),list:add('migrate-all',IN,cut),rec:recd('migrate-all',70)});
run('in the list, limit under 1.5 times (as before)',['under 1.5 times'],{report:line('hosts',{s:big+40,why:words(100-cut)}),list:add('migrate-all',100,cut),rec:recd('migrate-all',70)});
run('in the list, record failed (as before)',['no "pass" for migrate-all'],{report:line('hosts',{s:big+40,why:now}),list:add('migrate-all',IN,cut),rec:recd('migrate-all',70,'fail')});
run('in the list over the cap (as before)',['over 12,600'],{report:line('hosts',{s:big+40,why:words(room+IN)}),list:add('migrate-all',room+IN),rec:recd('migrate-all',70)});
run('outside, but another suite failed (as before)',['no "pass" for kpi:k4'],{report:both,rec:e=>e.map(x=>x.id==='kpi:k4'?{...x,result:'fail'}:x)});
run('test:a11y failed or was stopped',['no "pass" for test:a11y'],{report:both,rec:e=>e.map(x=>x.id==='test:a11y'?{...x,result:'fail',timedOut:true}:x)});
run('test:e2e was stopped by its time, without the line of the coordinator\'s decision',['test:e2e was stopped by its limit, and'],{report:both,rec:e=>e.map(x=>x.id==='test:e2e'?{...x,result:'fail',timedOut:true}:x)});
run('a reading made with another command',['the reading of registry was made with another command'],{report:both,rec:e=>e.map(x=>x.id==='registry'?{...x,command:'pnpm test packages/db/test/registry'}:x)});
run('a KPI reading made with another command',['the reading of kpi:k6 was made with another command'],{report:both,rec:e=>e.map(x=>x.id==='kpi:k6'?{...x,command:'true'}:x)});
// The list against the one of the main this branch holds.
const NOT='is not the one of the main this branch holds';
const entryOf=(l,id)=>l.suites.find(x=>x.id===id);
const edit=(id,change)=>l=>{Object.assign(entryOf(l,id),change(entryOf(l,id)));return l};
const limitOf=(id)=>entryOf(list0,id).timeout;
run('minPassed of test:e2e lowered',[NOT,'the suite test:e2e changed in more than its limit'],{report:both,list:edit('test:e2e',()=>({minPassed:1}))});
run('the command of regions-guard replaced, and run',[NOT,'the suite regions-guard changed in more than its limit'],{report:both,list:edit('regions-guard',()=>({command:'true'})),rec:e=>e.map(x=>x.id==='regions-guard'?{...x,command:'true'}:x)});
run('the limit of test:a11y raised',[NOT,`the limit of test:a11y went from ${limitOf('test:a11y')} to ${limitOf('test:a11y')+5} s, and it is none of those`],{report:both,list:edit('test:a11y',s=>({timeout:s.timeout+5}))});
run('the suite test:pwa taken out',[NOT,'the suite test:pwa is gone'],{report:both,list:l=>{l.suites=l.suites.filter(x=>x.id!=='test:pwa');return l}});
run('a suite that is new and not planned',['the suite sleep is new'],{report:both,list:l=>{l.suites.push({id:'sleep',command:'true',step:'TS6BS09',timeout:1});return l}});
run('a new suite with extras',['the new suite migrate-all is not the planned entry'],{report:both,list:l=>{l=add('migrate-all',IN,cut)(l);entryOf(l,'migrate-all').extras=true;return l}});
run('a new suite not at the end',['stand in another order'],{report:both,list:l=>{l=add('migrate-all',IN,cut)(l);l.suites.unshift(l.suites.pop());return l}});
run('a suite twice',['stand in another order'],{report:both,list:l=>{l.suites.push(structuredClone(l.suites[0]));return l}});
run('a new suite twice',['or one stands there twice'],{report:both,list:l=>add('hosts',1)(add('hosts',1)(l))});
run('something beside the suites changed',['something beside its suites changed'],{report:both,list:l=>({...l,x:1})});
run('a limit lowered that the table does not hold',['the limit of kpi:k3 went','none of those that may change'],{report:both,list:edit('kpi:k3',s=>({timeout:s.timeout-1}))});
run('a limit of the table raised',['the limit of webhooks went','may only be lowered'],{report:both,list:edit('webhooks',s=>({timeout:s.timeout+1}))});
run('a limit of the table under 1.5 times its slowest run',['the limit of webhooks went','under 116 s'],{report:both,list:edit('webhooks',()=>({timeout:115}))});
// Each limit of the table: as low as 1.5 times its slowest run, one second lower, and higher than main's.
for(const [id,least] of Object.entries(LOW)){const from=limitOf(id);
if(from>least)run(`${id} lowered to ${least} s`,null,{report:[line('migrate-all',{s:big,why:words(least-from)}),line('hosts',{s:big,why:words(least-from)})].join('\n'),list:edit(id,()=>({timeout:least}))});
run(`${id} lowered under 1.5 times its slowest run`,[NOT,`the limit of ${id} went from ${from} to ${Math.min(from,least)-1} s, under ${least} s`],{report:both,list:edit(id,()=>({timeout:Math.min(from,least)-1}))});
run(`${id} raised`,[NOT,`the limit of ${id} went from ${from} to ${from+1} s, and it may only be lowered`],{report:both,list:edit(id,()=>({timeout:from+1}))})}
const reg=limitOf('registry'),up=reg+3,read=Math.floor(up/1.5*10)/10; // 1.5 times it, rounded up, is `up`
const raised=`registry: limit raised | from ${reg} s to ${up} s | measured ${read} s`;
const wide=[line('migrate-all',{s:big,why:words(3)}),line('hosts',{s:big,why:words(3)})].join('\n');
run('registry raised by the measured rule',null,{report:`${wide}\n${raised}`,list:edit('registry',()=>({timeout:up}))});
run('registry raised without the line',['has no single line "registry: limit raised'],{report:wide,list:edit('registry',()=>({timeout:up}))});
run('registry raised over the measured rule',['no raise to 1.5 times'],{report:`${wide}\n${raised.replace(/measured .*/,'measured 1.0 s')}`,list:edit('registry',()=>({timeout:up}))});
run('regions-guard lowered',['no raise to 1.5 times'],{report:`${both}\nregions-guard: limit raised | from ${limitOf('regions-guard')} s to 3 s | measured 2.0 s`,list:edit('regions-guard',()=>({timeout:3}))});
// The commit for GitHub's run comes after the readings: it makes none old, a change of code does.
const g=(...a)=>spawnSync('git',['-c','user.name=cases','-c','user.email=cases@example.test',...a],{cwd:R,encoding:'utf8',env:{...process.env,GIT_COMMITTER_DATE:'2031-01-01T00:00:00Z',GIT_AUTHOR_DATE:'2031-01-01T00:00:00Z'}});
const start=g('rev-parse','HEAD').stdout.trim();
const back=()=>{g('reset','-q','--hard',start);copyFileSync(join(repo,'autobuild/steps/ts6b-checks.mjs'),join(R,'autobuild/steps/ts6b-checks.mjs'))};
const save=()=>{g('add','-A');g('commit','-qm','TS6BS15: WIP')};
run('a changed list, committed after the runs',[NOT],{report:both,list:edit('test:e2e',()=>({minPassed:1})),after:save});back();
run('a changed list, committed, and no current step in the state',[NOT,'the suite test:e2e changed in more than its limit'],{report:both,list:edit('test:e2e',()=>({minPassed:1})),after:()=>{stateAt(null);save()}});back();
// What an earlier step of the track changed and committed counts as well: the state's step began after it.
const earlier=(change)=>{const l=change(structuredClone(list0));return{report:both,list:()=>l,after:()=>{save();stateAt({id:'TS6BS15a',base:g('rev-parse','HEAD').stdout.trim()})}}};
run('a floor that an earlier step lowered',[NOT,'the suite test:e2e changed in more than its limit'],earlier(edit('test:e2e',s=>({minPassed:s.minPassed-1}))));back();
run('a suite that an earlier step took out',[NOT,'the suite test:pwa is gone'],earlier(l=>{l.suites=l.suites.filter(x=>x.id!=='test:pwa');return l}));back();
run('a limit that an earlier step changed and no rule allows',[NOT,'the limit of kpi:k3 went','none of those that may change'],earlier(edit('kpi:k3',s=>({timeout:s.timeout-1}))));back();
// Main raises a floor. Not merged yet: the branch owes nothing. Merged: its old floor is refused, main's is taken.
{const raisedFloor=structuredClone(list0);entryOf(raisedFloor,'test:e2e').minPassed+=9;const next=withList(held,raisedFloor);
run('main raised a floor after the merge',null,{report:both,after:()=>mainIs(next)});mainIs(held);
const merged=()=>{const kept=[A,P].map(f=>[f,r(f)]);mainIs(next);g('checkout','-q','-f','--detach',next);copyFileSync(join(repo,'autobuild/steps/ts6b-checks.mjs'),join(R,'autobuild/steps/ts6b-checks.mjs'));for(const [f,was] of kept)w(f,was)};
run('main raised a floor, merged, and the list keeps the old one',[NOT,'the suite test:e2e changed in more than its limit'],{report:both,after:()=>{merged();w(L,JSON.stringify(list0))}});
run('main raised a floor, merged and taken',null,{report:both,after:()=>{merged();w(L,JSON.stringify(raisedFloor))}});mainIs(held);back()}
// Branch and main each merged the other's commit of before: two bases.
{const tree=gitR('rev-parse',`${held}^{tree}`),a=gitR('commit-tree',tree,'-p',held,'-m','a'),b=gitR('commit-tree',tree,'-p',held,'-m','b');
const ours=gitR('commit-tree',tree,'-p',a,'-p',b,'-m','main into the branch'),theirs=gitR('commit-tree',tree,'-p',b,'-p',a,'-m','the branch into main');
run('two merge bases',['have 2 merge bases'],{report:both,after:()=>{const kept=[L,A,P].map(f=>[f,r(f)]);mainIs(theirs);g('checkout','-q','-f','--detach',ours);copyFileSync(join(repo,'autobuild/steps/ts6b-checks.mjs'),join(R,'autobuild/steps/ts6b-checks.mjs'));for(const [f,was] of kept)w(f,was)}});mainIs(held);back()}
run('no main to compare with',['could not be read at the main this branch holds'],{report:both,after:()=>gitR('update-ref','-d','refs/remotes/origin/main')});mainIs(held);back();
run('the readings, the list and the report committed after the runs',null,{report:both,after:save});back();
for(const f of ['packages/db/src/create.ts','tools/accept/run.mjs','e2e/signup.spec.ts','package.json','docs/contracts/tenancy.md']){run(`${f} changed after the runs`,['before the code last changed','kpi:k3 was not run in this step'],{report:both,after:()=>{w(R+f,'x');save()}});back()}
run('a merge with older code after the runs',['before the code last changed'],{report:both,after:()=>{save();const tree=g('rev-parse','HEAD').stdout.trim();spawnSync('git',['checkout','-q','-b','side',start],{cwd:R});w(R+'packages/db/src/x.ts','x');g('add','-A');spawnSync('git',['-c','user.name=c','-c','user.email=c@example.test','commit','-qm','side'],{cwd:R,env:{...process.env,GIT_COMMITTER_DATE:'2020-01-01T00:00:00Z',GIT_AUTHOR_DATE:'2020-01-01T00:00:00Z'}});g('checkout','-q',tree);g('merge','-q','--no-ff','-m','merge','side')}});spawnSync('git',['checkout','-q','-f','--detach',start],{cwd:R});back();
run('a merge with documents only after the runs',['before the code last changed','kpi:k3 was not run in this step'],{report:both,after:()=>{save();const tree=g('rev-parse','HEAD').stdout.trim();g('checkout','-q','-b','papers',start);w(R+'docs/x.md','x');g('add','-A');g('commit','-qm','papers');g('checkout','-q',tree);g('merge','-q','--no-ff','-m','merge','papers')}});g('checkout','-q','-f','--detach',start);back();
for(const f of ['tools/build/x.mjs','docs/contracts/tenancy.md','pnpm-lock.yaml']){run(`${f} changed and not committed`,['changed and not committed',f],{report:both,after:()=>{mkdirSync(join(R+f,'..'),{recursive:true});w(R+f,'x')}});back();rmSync(R+'tools/build/x.mjs',{force:true})}
run('a document changed and not committed',null,{report:both,after:()=>w(R+'docs/KPI_LOG.md','x')});back();
const h=R+T+'hosts';renameSync(h,h+'-x');run('a planned path is gone',['packages/db/test/hosts does not exist'],{report:both});renameSync(h+'-x',h);
console.log(`${count - wrong} of ${count} as expected`);
process.exitCode = wrong === 0 ? 0 : 1;
