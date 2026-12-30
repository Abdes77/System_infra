// The critic's own model of contract section 12 (nr3.mjs), adapted for round six (`// CHG n`) and by the fresh reader of 29 December 2026 (`// FIX n`, reasons in README.md).
// node critic6.mjs <runs> <mode> <first seed> [plant]; X=marks prints the shortest trace of each mark, X=<text> of each kind that holds the text, SEEDS=1 the seed of each mark, MS the time bound.
// Modes: all | norefund | norefundnoanew, each also with "steady" (ads spend each minute) and "slow" (a reading each 180 minutes instead of 60); "persons" (many limits set by a person) "falls" (many counters that begin anew) and "facts" (confirmed or not, again and again) bring rare cases together.
const [,, SEEDS='20000', MODE='literal', FROM='1', PLANT=''] = process.argv; const P=k=>PLANT===k;
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const RATES=[0,50000,107000], SMALL=500, LAG=60, W=15, UNIT=100, HELD=12, BOUND=+(process.env.BOUND??50), SHUT=+(process.env.SHUT??45); // CHG 1: lag of the figures, minutes a replaced limit still works, the unit, minutes a lowering cap may wait
const most=(x,r)=>x<=0?0:Number(BigInt(x)*1000000n/BigInt(1000000+r));
const wf=(x,r)=>x===Infinity?Infinity:x<=0?0:x+Number((BigInt(x)*BigInt(r)+999999n)/1000000n);
const unit=x=>Math.floor(x/UNIT)*UNIT;
let SEED=0; const stats={}; const ex={}; const note=(k,v,tr)=>{if(process.env.T&&k.includes(process.env.T)&&!ex[k])tr.push(`^^^ minute ${globalThis.NOW?.()}`);if(process.env.SEEDS&&!k.startsWith('info'))console.log('SEED',SEED,k,v);const s=stats[k]??={n:0,max:0};s.n++;if(v>=s.max){s.max=v} if(!ex[k]||(k.includes('over the money')||k.startsWith("...")?v>=s.max:tr.length<ex[k].length))ex[k]=[...tr]};
let events=0; const standing={n:0,sum:0,max:0},plain={n:0,sum:0,max:0}; const byHold={}; const kinds={};
function day(seed){ SEED=seed;
 const r=rng(seed), R=n=>Math.floor(r()*n), pick=a=>a[R(a.length)];
 const N=2+R(2); let received=0,stopped=false,due=true,t=0; const tr=[]; const log=(m)=>tr.push(`${String(Math.floor(t/1440))}d${String(Math.floor(t%1440/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')} ${m}`);
 const A=Array.from({length:N},(_,i)=>({i,rate:pick(RATES),w:1+R(3),spent:0,hist:[[0,0]],read:0,R:0,readAt:-999,limit:null,capRecv:null,full:false,rows:[],figDue:null,dues:[],bad:null,shutSince:null,
   K0:r()<.3?-R(4000):0,oldSince:null,dark:0,ref:0,kk:-Infinity,pend:[],by:'',signOn:0,id:0,C:null,Cid:0,B:0,still:0,sign:false,lastRun:-9999,top:0,falls:[],seen:[],sgAt:Infinity,sentAt:-9999,found:[],alien:null,lims:[],signAt:null,newC:0,stand:null,olds:[],endless:r()<.5,active:false,ever:false,sure:true,hold:null,holdTill:-1,offAt:null,applied:0}));
   // CHG 2: a counter of the platform (spent less K0) with an id, base, figures behind; "no limit" endless or nothing; campaigns that must be started; what holds a cap back
 const K=a=>a.spent-a.K0, Sat=(a,x)=>{let v=0;for(const [m,s] of a.hist)if(m<=x)v=s;return v};
 const M=()=>Math.max(0,received-A.reduce((s,a)=>s+spentOf(a),0));
 const runs=a=>a.active&&!stoppedOut&&(a.offAt===null||t<a.offAt); // campaigns of it run: a pause counts when it reached the platform
 const none=(a,as)=>a.endless&&(as||a.active&&!a.full)?Infinity:0;
 const leaves=a=>a.C===null||used(a)?0:a.limit===null?none(a):Math.max(0,a.limit-a.C);                     // CHG 3: less the counter of the reading, not the figures
 const num=(a,x)=>x===null?(a.endless?Infinity:-1):x; // a limit as a number: none there is everything, or nothing
 const higher=(a,x)=>{const v=y=>y===null||y===Infinity?none(a):y; return num(a,x)>num(a,a.limit)||v(x)>v(a.limit)}; // is an old limit higher than the one that stands? "No limit" is everything, but nothing while no campaign may be active
 const flying=a=>a.rows.find(x=>x.state==='sending'||x.state==='unknown');
 const would=(a,as,ready)=>used(a)?0:may0(a,as,ready), may0=(a,as,ready)=>{ if(a.C===null)return none(a,as); const l=x=>x===null||x===Infinity?none(a,as):x-a.C, xs=[l(a.limit)]; // CHG 4: every limit that can have been at work at any moment since the newest reading began
   if(!P('prev'))for(const x of a.lims)if(!P('worksnow')||t<x.till)xs.push(l(x.lim));
   const u=flying(a);if(u){if(P('higher'))return Math.max(0,u.lim-a.C);xs.push(l(u.lim));if(!P('wasindoubt'))xs.push(l(u.was))}
   if(ready&&!P('notwritten')&&(P('allwritten')?true:judged?.has(a))){const o=a.rows.find(x=>x.state==='ready');if(o&&(!P('allwritten')||o.more<=share(a)))xs.push(unit(a.C+o.more)-a.C)} // FIX 1: of the caps not sent only those of the accounts judged before this one in the same run count
   return Math.max(0,...xs)};
 globalThis.NOW=()=>`${Math.floor(t/1440)}d${Math.floor(t%1440/60)}:${t%60} x ${run2()} hidden ${hidden()} explained ${explained(t-BOUND)} cause ${cause} `+A.map(a=>`A${a.i}[lim ${a.limit} stand ${a.stand} ${a.by} C ${a.C} K ${K(a)} B ${a.B} ref ${a.ref} K0 ${a.K0} lets ${lets(a)} would ${would(a)} spentOf ${spentOf(a)} runs ${runs(a)} full ${a.full} sure ${a.sure} hold ${a.hold} alien ${a.alien} lims ${JSON.stringify(a.lims)} dues ${a.dues} read ${a.readAt}]`).join('\n      ');
 let judged=null;
 // FIX 2: every limit at work, in the counter's own terms, and its highest since the base was made
 const highest=a=>Math.max(P('topforgotten')?0:a.top,...[a.limit,...a.lims.map(x=>x.lim),flying(a)?.lim,flying(a)?.was].map(x=>x===undefined?0:x===null||x===Infinity?none(a):x));
 // FIX 3: paused for money, and something of it ran since the newest complete reading: all it may leave counts as spent
 const used=a=>!P('usedup')&&a.full&&a.active&&a.C!==null&&(runs(a)||a.lastRun>=a.readAt);
 const spentOf=a=>a.read+(used(a)?wf(may0(a,true),a.rate):0);
 // FIX 40: an account that cannot be read now (not confirmed, sign-in expired): what a limit of it that can work no more may have let out is kept from the shares of the OTHERS, else the caps do not fit and yet nobody leaves more than his share
 const gone=b=>b.C===null||b.sure&&b.hold!=='auth'||used(b)||b.lastRun<b.readAt||P('oldunread')?0:Math.max(0,...b.lims.filter(x=>x.till<=t&&higher(b,x.lim)).map(x=>(x.lim===null||x.lim===Infinity?none(b):x.lim)-b.C));
 const share=a=>most(Math.floor(Math.max(0,M()-A.reduce((s,b)=>b===a?s:s+gone(b),0))*a.w/A.reduce((s,b)=>s+b.w,0)),a.rate);
 const room=a=>most(M()-A.reduce((s,b)=>b===a?s:s+wf(would(b,false,true),b.rate),0),a.rate);
 const want=a=>Math.min(share(a),room(a));
 const D=()=>Math.floor(t/1440);
 const lets=a=>Math.max(0,Math.max(a.stand===null?(a.endless?Infinity:0):a.stand,still(a))-K(a)); // the truth: what the platform lets out
 const still=a=>Math.max(-1,...a.olds.filter(x=>x.till>t).map(x=>x.lim)), replace=(a,lim,person)=>{a.olds.push({lim:num(a,a.stand),till:t+W,twice:!!person&&a.by==='person'});a.stand=lim;a.by=person?'person':''}; /* FIX 26: who set each limit; twice: one a person set and another replaced before any reading or step saw it */ // FIX 24: every replaced limit works its 15 minutes, not only the last one
 const left=()=>Math.max(0,received-A.reduce((s,a)=>s+a.spent,0));
 const over=()=>A.reduce((s,a)=>s+(a.active?wf(lets(a),a.rate):0),0)-left(); const run2=()=>A.reduce((s,a)=>s+(runs(a)?wf(lets(a),a.rate):0),0)-left(); // CHG 5: measured on the truth, not on the reading
 const cnt=(a,low)=>a.rows.filter(x=>x.sentDay===D()&&(!low||x.low)).length;
 const stepToday=(a,low)=>a.rows.some(x=>x.step&&x.low===low&&x.sentDay===D());
 const possible=()=>A.reduce((s,a)=>s+wf(would(a),a.rate),0)-M(); const possibleAs=b=>A.reduce((s,a)=>s+wf(would(a,a===b),a.rate),0)-M();
 const unsettled=()=>A.some(a=>a.sign)&&!P('raiseanew');
 const quiet=a=>!runs(a)&&t-a.lastRun>=LAG, loss=a=>a.C===null?0:wf(Math.max(0,a.K0-a.B),a.rate), recent=a=>a.found.reduce((s,f)=>s+(t-f.at<=W+15?f.x:0),0); // CHG 19: nothing of it has run for the lag; what its counter lost and our base does not hold
 // FIX 4: what no reading showed. Its own look at the kept readings, apart from the rule's: a fall is unseen while no reading since the base shows a sign, or when there were more falls than signs
 const isSign=(a,i)=>{const x=a.seen[i],p=a.seen[i-1]; if(!p)return false; const n=!x.quiet&&(x.id!==p.id||(x.sure?x.C<=p.C-SMALL:x.C<p.C||x.L!==p.L&&!x.own)); return n||(x.sure?!x.quiet&&x.F-x.C-x.B0>=SMALL:x.F>x.B0+x.H)};
 const signs=a=>a.seen.filter((x,i)=>isSign(a,i)).length;
 const signAt=a=>a.sgAt;
 // FIX 27: the excuse is an amount, not a yes: no more than what no reading showed (falls less the largest at each sign, less what a lower number shows, less what the figures show; a person's limit nobody read), and no more than by what the truth of that account is above the books
 const grown=a=>{if(a.by!=='person'&&!a.olds.some(o=>o.till>t&&o.twice))a.kk=K(a)}; // the count as it grew under limits the books can know
 const fall=(a,x)=>{a.kk=-Infinity;a.falls.push({t,x});const known=Math.max(num(a,a.by==='person'?a.limit:a.stand),...a.olds.filter(o=>o.till>t&&!o.twice).map(o=>o.lim)); const y=a.by==='person'||a.olds.some(o=>o.till>t&&o.twice)?Math.min(x,Math.max(0,known)):x; a.pend.push(y); a.dark+=wf(x-y,a.rate)}; /* of a count that grew under a person's limit nobody had read, only the part below the limit we knew can be known */
 const refer=(a,sure,q,C0,F,C)=>{ const g=isSign(a,a.seen.length-1), r0=a.ref, shown=()=>{const x=wf(a.ref-r0,a.rate);if(C0!==null&&x>0){a.found.push({at:t,x});caused(x,g?'a sign':'the figures')}}; if(sure&&(q||C0===null)){a.ref=F-C;a.pend=[];a.dark=0;shown();return} if(g&&a.pend.length){const m=Math.max(...a.pend);a.pend.splice(a.pend.indexOf(m),1);a.ref+=m} if(sure)a.ref=Math.max(a.ref+(g?0:Math.max(0,C0-C)),F-C); a.ref=Math.min(a.ref,a.K0); shown(); if(!sure&&g&&a.alien!==null)caused(a.alien,`a person's limit, its amount not readable`); if(a.B<a.ref&&!P('anewmoney'))note('less counted than the readings show that it has spent',a.ref-a.B,tr) };
 const unknown=a=>wf(Math.max(0,a.K0-a.ref),a.rate)+(a.alien??0)+a.olds.reduce((m,x)=>x.twice&&x.till>t?Math.max(m,wf(x.lim,a.rate)):m,0);
 const beyond=(a,strict)=>{ if(a.C===null)return Infinity; const l=Math.max(num(a,a.by==='person'?a.limit:a.stand),...a.olds.filter(x=>x.till>t&&!x.twice).map(x=>x.lim)), b=used(a)?spentOf(a):a.B+a.C+(strict||runs(a)?wf(Math.max(0,l-a.C),a.rate):0), x=a.spent+(runs(a)?wf(lets(a),a.rate):0); return b===Infinity?0:Math.max(0,x-b)};
 const unseen=(a,strict)=>Math.min(unknown(a),beyond(a,strict)), hidden=strict=>A.reduce((s,a)=>s+unseen(a,strict),0); // strict, for a raise and a start: what a paused account may leave is kept for it
 const out=[], caused=(x,why)=>{out.push({at:t,x});cause=t;why0=why}, explained=from=>out.reduce((s,c)=>s+(c.at>=from?c.x:0),0); /* FIX 28: a cause explains its own amount and no more: of a fall what the readings newly show, never what the rule adds to be safe */
 const seenBy=a=>{if(a.alien!==null&&a.by==='person'){caused(a.alien,`a person's limit`);a.alien=null}a.by=''}; /* a step of ours reads the limit that stands there, a reading too: from then on it is known */
 // FIX 33: a step that finds another limit than the one we knew: that one stands from then on, whatever becomes of the step (refused, again, not there), and the one we knew counts as a replaced one
 const learn=a=>{ if(!a.sure)return; seenBy(a); if(a.limit===a.stand||P('foreignold')||P('stepforgets'))return; a.lims.push({lim:num(a,a.limit),till:t+W+1}); a.limit=a.stand };
 // FIX 5: a raise is measured when it leaves (nobody can call it back later); what it does when it lands is counted too, whole, and split by what happened in between
 const leave=(a,o,there)=>{ o.leftAt=a.sentAt=t; if(o.lim>unit(o.C+o.more))note('a limit above the counter of the reading it left with + the rest',o.lim-unit(o.C+o.more),tr); o.up=false; if(!(o.lim>there))return; // FIX 19: what section 12, 1 and 4 say of a step is asked of each step
   if(o.state==='unknown')note('a repeat raises',o.lim-there,tr); if(A.some(b=>b.sign))note('a raise beside a sign',0,tr); if(t-a.readAt>60)note('a raise on a reading older than 60 minutes',t-a.readAt,tr); if(o.state==='ready'&&possible()>0)note('a raise left while the caps do not fit',possible(),tr);
   if(a.id!==o.Cid||K(a)<o.C)note('a raise left beside a live counter that is not the one of the reading',0,tr); o.up=true; if(o.claimed)note('a cap claimed as a lowering one raises',o.lim-there,tr); const mine=runs(a)?wf(Math.max(0,o.lim-K(a)),a.rate)-wf(lets(a),a.rate):0, x=run2()+Math.max(0,mine), h=hidden(true); if(x>h+3)note('a raise: more than there is, when it left',x-h,tr); else if(x>3)note('info: a raise beside a counter that fell unseen',x,tr) };
 const landed=(a,o)=>{ if(!o.up)return; const x=run2(),h=hidden(true); if(x<=h+3)return; note('info: TOTAL raises that landed above the money',x-h,tr); note(cause>=o.leftAt&&x<=h+explained(o.leftAt)+3?`info: of these, ${why0} after it had left`:'a raise: landed above the money and nothing happened since it left',x-h,tr) };
 const sig=()=>[received,...A.map(b=>[b.w,b.readAt,b.C,b.B,b.sure,b.sign,b.limit,b.full,b.applied,b.rows.filter(x=>x.state==='sending'||x.state==='unknown').length])].join();
 // FIX 34: the accounts that are shut have room for the smallest budget only all together: the first one may not take the room of the second (its cap can be held for hours)
 const short=()=>{ const g=A.map(x=>wf(would(x),x.rate)); return A.filter((b,i)=>{ if(leaves(b)>=SMALL||share(b)<SMALL)return false; const w=Math.min(share(b),most(M()-g.reduce((s,x,j)=>j===i?s:s+x,0),b.rate)); if(w<SMALL)return true; if(!P('shutalone'))g[i]=Math.max(g[i],wf(w,b.rate)); return false }) };
 function judge(a){
  if(a.C===null)return a.sure?{read:true}:null; if(a.sign||used(a))return null;
  const l=leaves(a),m=would(a),s=share(a);
  if(s<m){ const must=possible()>0; const other=!P('other')&&short().some(b=>b!==a);
   if(must||other||!stepToday(a,true)){ if(!P('eager')&&s>=leaves(a)&&!flying(a))return null; if(cnt(a)>=8||cnt(a,true)>=4) return must?{pause:'no place'}:null; const lim=unit(a.C+s);
     if(lim<UNIT)return must&&!P('belowunit')?{pause:'below one unit'}:null; if(lim>=(a.limit??Infinity))return must&&!a.lims.some(x=>t<x.till)?{pause:'already there'}:null;   // CHG 6: the unit, and nothing written that is there already
     return {more:s,low:true,step:!must&&!other,must} } return null }
  const w=want(a);
  if(w>l&&w>=SMALL){ if(!a.sure||unsettled()||possible()>0&&!P('raiseunfit'))return null; /* FIX 21: no raise while the caps do not fit, its own old limit counted: the text says so, neither model did it */                                            // CHG 7: no raise while not confirmed, or while any base is not settled
   const last=flying(a)?.recv??a.capRecv;
   const need=(!P('shut')&&l<SMALL)||last!==received; if(need||(!stepToday(a,false)&&(w-l)*20>=Math.max(l,1))){ if(cnt(a)>=8)return null; if(t-a.readAt>60){return {read:true}} if(unit(a.C+w)<=(a.limit??-1))return null; return {more:w,low:false,step:!need}} }
  return null }
 const pause=(a,why)=>{ if(a.full||P('nopause'))return 0; if(!a.sign&&why!=='in doubt'&&why!=='refused'&&leaves(a)<=share(a))note('a pause of an account that leaves no more than its share',0,tr); a.full=true;a.offAt=a.hold==='auth'?Infinity:t+1+R(2);log(`A${a.i} paused cap_full: ${why}`);if(a.active)kinds[why]=(kinds[why]??0)+1; return 1 }; // CHG 8: a pause reaches the platform 1 to 2 minutes later, or not at all while the sign-in is dead
 // FIX 5: a start is measured at the moment it leaves, as a raise is
 const began=(a,how)=>{for(const b of a?[a]:A.filter(b=>b.active&&!b.full))if(!b.sure||t-b.readAt>60)note(`a start: ${how} not confirmed or on an old reading`,0,tr);if(A.some(b=>b.sign))note(`a start: ${how} beside a sign`,0,tr);const x=run2(),h=hidden(true);if(x>h+3&&(a===null||lets(a)>0))note(`a start: ${how} above the money`,x-h,tr)};
 function run(daily){ let wrote=0; judged=new Set; if(stopped)return 0;
  for(const a of A)if(a.sign&&a.active&&!a.full&&!P('nosignpause')){wrote+=pause(a,'its counter began anew');a.signAt=t;a.hinder=false}
  for(const a of A)if(a.full&&a.C!==null&&a.sure&&possible()<=0&&t-a.readAt>60&&a.figDue===null)a.figDue=t+1;
  let again; do { again=false; judged=new Set; // FIX 12: a pause changes what every account may get: the run judges all once more and writes only what the last pass says
  for(const a of A)if(a.full&&a.offAt<=t&&(a.hold===null||a.hold==='gap'||a.hold==='busy')&&a.sure&&!a.sign&&!used(a)&&!unsettled()&&t-a.readAt<=60&&a.C!==null&&possible()<=0&&possibleAs(a)<=0&&live(a)){a.full=false;a.offAt=null;wrote++;began(a,'went on');if(a.signAt!=null){const m=t-a.signAt;if(!a.hinder){plain.n++;plain.sum+=m;plain.max=Math.max(plain.max,m)}standing.n++;standing.sum+=m;standing.max=Math.max(standing.max,m);a.signAt=null}log(`A${a.i} goes on: the caps fit again`)} // CHG 9: going on is a start
  const kept=A.map(a=>a.rows.map(x=>({...x}))), said=tr.length, had=wrote, full0=A.filter(a=>a.full).length;
  const first=P('shutlast')?a=>share(a)<would(a)?2:0:a=>share(a)<would(a)?2:leaves(a)<SMALL?1:0, order=[...A].sort((x,y)=>first(y)-first(x)); // FIX 41: after those to be lowered the shut ones, so that no raise of another takes their room (it can be held for hours)
  const before=[]; for(const a of order){ for(const b of before)judged.add(b); before.push(a); const f=flying(a);
   if(!P('doubt')&&f&&(f.state==='unknown'||t-f.since>=HELD)&&!a.full&&possible()>0&&would(a)>share(a))wrote+=pause(a,'in doubt');
   if(f)continue; const open=a.rows.find(x=>x.state==='ready'); const j=judge(a);
   let since=t; const top=a.rows.at(-1); if(!P('sinceanew')&&top?.low&&(top.state==='ready'||(top.state==='cancelled'&&t-top.endAt<=HELD)))since=top.since; // CHG 10: a cap that replaces one that waited takes its beginning over
   if(open&&(open.wrote||!P('writtenas'))&&j&&(j.pause||j.must)){ /* FIX 23: the age of the row counts, whatever it was written as */ const known=!P('knownwaits')&&(j.pause||!a.sure||['breaker','auth','plan'].includes(a.hold)||(a.hold==='gap'&&a.holdTill>open.since+HELD)); // CHG 11: a lowering cap that waits counts, whatever holds it
     if(!a.full&&!P('waiting')&&(known||t-open.since>=HELD))wrote+=pause(a,known?(j.pause??(a.sure?a.hold:'not confirmed')):`waited ${a.hold??''}`) }
   if(open){ if(j&&j.more===open.more){open.low=j.low;continue}  open.state='cancelled';open.endAt=t; wrote++; log(`run${daily?' daily':''}: cap ${open.more} of A${a.i} cancelled (overtaken)`);
     if(open.step&&!j) note(open.sig===sig()?'daily cap cancelled though nothing changed':'info: daily cap not needed any more: money, split, reading, limit or unit changed',0,tr) }
   if(!j)continue;
   if(j.pause){ wrote+=pause(a,j.pause); continue }
   if(j.read){ if(a.figDue===null){a.figDue=t+1+R(5); } continue }
   if(j.low&&j.must&&!a.sure&&!P('waiting'))wrote+=pause(a,'not confirmed');
   const cause=`${P('samecause')?0:a.applied}:${a.limit}:${unit(a.C+j.more)}`; const rows=a.rows.filter(x=>x.day===D()); const last=rows[rows.length-1];  // CHG 12: the key's cause
   if(last&&last.cause===cause&&last.state!=='cancelled'&&!(last.state==='failed'&&t-last.at0>=60)){ if(!a.held){a.held=true;log(`A${a.i}: cap ${j.more} wanted, key of a ${last.state} row: nothing written`)} if(j.low&&j.must&&last.state==='failed'&&!P('refusedwaits'))wrote+=pause(a,'refused'); continue } // FIX 39: refused at most 60 minutes ago, and now the caps do not fit: no lowering cap gets through, so at once
   a.held=false; a.rows.push({day:D(),n:(last?.n??0)+1,cause,more:j.more,low:j.low,wrote:j.low,recv:received,state:'ready',at:t+1+R(3),since,daily,step:j.step,sig:sig()}); wrote++; log(`run${daily?' daily':''}: A${a.i} cap more=${j.more} ${j.low?'(lower)':''} written [recv ${received} left ${M()} may ${would(a)}]`);
   if(j.low&&j.must&&!P('waiting')&&!P('knownwaits')&&(['breaker','auth','plan'].includes(a.hold)||(a.hold==='gap'&&a.holdTill>since+HELD)||t-since>=HELD))wrote+=pause(a,t-since>=HELD?`waited ${a.hold??''}`:a.hold);
  }
  if(!P('onepass')&&A.filter(x=>x.full).length>full0){ again=true; const paused=A.filter(a=>a.full).length-full0; A.forEach((a,i)=>{a.rows=kept[i]}); wrote=had+paused; tr.splice(said,tr.length,...tr.slice(said).filter(x=>x.includes('paused'))) }
  } while(again); judged=null; return wrote }
 let cause=-9999,lastPerson=-9999,why0='',churnTill=-1,excessFrom=null,litFrom=null,stoppedOut=false,stopEnd=0,excessBy=0,fly=false,st=false,anew=-9999,afterAnew=false,why='',lastRefund=-9999;
 const EVERY=MODE.includes('slow')?180:60, steady=MODE.includes('steady'), pace=A.map(()=>steady?R(12):0); let unreach=-9999;
 const nr=MODE.includes('norefund'), cnt0=MODE.includes('noanew');
 const acts=['pay','pay','late','spend','spend','split','unknown','start','start','hold','hold','fact',...(nr?['split']:['refund','refund','stop']),...(cnt0?[]:['restart','newid','correct','nolimit']),...(nr?[]:['foreign']),...(MODE.includes('persons')?Array(8).fill('foreign'):[]),...(MODE.includes('facts')?[...Array(5).fill('fact'),'refund','refund','spend']:[]),...(MODE.includes('falls')?['restart','newid','restart','newid','correct','refund','split']:[])]; // CHG 13: the new events
 if(MODE.includes('unseen'))acts.push(...Array(8).fill('regrow'),'refund','spend','split'); else if(!cnt0)acts.push('regrow');
 if(MODE.includes('sunk'))acts.push(...Array(8).fill('sunk')); const lost=MODE.includes('lost'); if(lost)acts.push(...Array(8).fill('unknown'),...Array(8).fill('foreign'),'split','split','pay','refund');
 if(MODE.includes('busy')){for(const a of A)a.wants=true;acts.push(...Array(3).fill('refund'),'pay')} // all accounts run as soon as they may
 if(MODE.includes('held'))acts.push(...Array(8).fill('hold'),'split','split','pay','spend'); // changes that are held, all the time
 if(MODE.includes('many'))acts.push(...Array(8).fill('pay'),...Array(4).fill('split'),...Array(4).fill('spend')); // three times as many events: the places of a day are used up
 const small=MODE.includes('small'), burst=MODE.includes('burst'), late=MODE.includes('late'); let lateN=0;
 // FIX 38: the binding's own check before a start: a refusal asks for a reading at once, else the account waits for the ordinary one
 const live=a=>{ if(lets(a)<=would(a,true))return true; if(!P('livewaits'))a.figDue??=t+1; return false };
 const read=a=>{ if(runs(a))a.lastRun=t; const C=K(a),q=quiet(a);                                                // CHG 14: the reading: counter now, figures up to LAG minutes old
   const keep=(F,sure)=>{if(q&&sure||a.C===null){a.seen=[];a.falls=[]} a.seen.push({t,id:a.id,L:a.stand,own:a.sentAt>=(a.seen.at(-1)?.t??0),C,F,B0:a.B,H:Math.max(highest(a),a.C??0),quiet:q,sure}); if(q&&sure||a.seen.length<2)a.sgAt=Infinity; else if(a.sgAt===Infinity&&signs(a)>0)a.sgAt=t}; const C0=a.C;
   if(!a.sure&&!P('factread')){a.R=Math.max(a.R,Sat(a,t-R(LAG+1))); if(a.C!==null){keep(a.R,false);
       if(!q&&!P('anewunseen')&&(a.id!==a.lastId||(P('smallunsure')?C<=a.lastC-SMALL:C<a.lastC)||!P('limitunsure')&&a.stand!==a.seen.at(-2)?.L&&!a.seen.at(-1).own)    // FIX 6: not confirmed: a lower number is a sign, by however little, and so is a limit none of our caps set
         ||!P('unsurefigures')&&a.R>a.B+Math.max(highest(a),a.C))atSign(a); refer(a,false,q,C0,a.R,C)}                                                     // FIX 29 (was FIX 7): figures above all that base and limits allow: only a fall can do that, so it is a sign, also when it stands still
     a.lastId=a.id;a.lastC=C;log(`A${a.i} read, not confirmed: figures ${a.R}${a.sign?', sign':''}`);return}
   const was=a.read,first=a.C===null,F=Math.max(a.R,Sat(a,t-R(LAG+1))); keep(F,true);
   if(first||q||P('baselag')){a.B=F-C;a.sign=false;a.top=0}
   else { const B=Math.max(a.B,P('nosignfigures')?a.B:F-C,P('smallfall')?a.B:a.B+(a.C-C));                                 // FIX 8: what counted as spent never falls: a lower counter raises the base at once
     const sign=!P('nosignid')&&a.id!==a.lastId||!P('nosignlower')&&C<=a.lastC-SMALL||(P('nosignlower')?F-C:P('nosignfigures')?a.B+a.C-C:P('smallfall')?F-C:B)-a.B>=SMALL;
     const B0=a.B; if(sign)atSign(a); a.B=P('anewmoney')?0:Math.max(a.B,P('nosignfigures')&&!P('smallfall')?B0:B); }
   a.top=Math.max(highest(a),P('countforgotten')?0:C); /* FIX 42: and the highest counter read since the base was made */ a.R=F;a.C=C;a.kk=-Infinity;a.lastId=a.Cid=a.id;a.lastC=C;a.read=P('figures')?F:a.B+C;a.readAt=t;a.lims=a.lims.filter(x=>x.till>t); if(!first&&a.stand!==a.limit&&!P('foreignold')){a.lims.push({lim:a.limit,till:t+W+1})} /* FIX 18: somebody changed the limit: the one we knew may still be at work */ seenBy(a);if(a.alien!==null){caused(a.alien,`a person's limit`);a.alien=null} a.limit=a.stand; if(was!==a.read||a.sign)log(`A${a.i} read: spent ${a.read} (counter ${C}, figures ${F}, base ${a.B}${a.sign?', sign':''})`)
   if(!first&&!q&&a.read<was&&!P('anewmoney'))note('what counts as spent fell',was-a.read,tr);
   refer(a,true,q,C0,F,C); if(q&&a.read!==a.spent)note('spent is wrong after the lag',Math.abs(a.read-a.spent),tr);
   if(!first&&!q&&loss(a)>a.dark&&a.falls.length<=signs(a)&&!P('anewmoney'))note('a sign, and less counted than it may have spent',loss(a),tr) };
 // FIX 2: at a sign the account counts with the most it can have spent: the old count may have reached the highest limit since the base was made
 const atSign=a=>{ a.sign=true; a.signOn=t; if(P('signlow'))return; const h=Math.max(highest(a),P('countforgotten')?0:a.C,a.sure?(a.stand===null?none(a):a.stand):0); a.B+=h; a.read=a.B+a.C };
 let mode='ok',nextEv=1+R(20); received=pick([10000,20000,50000]); log(`start: received ${received}, `+A.map(a=>`A${a.i} fee ${a.rate/1e4}% w${a.w}${a.endless?' endless':''}`).join(', '));
 const end=1440*2+300;
 const spendIt=(a,x)=>{ if(runs(a)){x=Math.min(lets(a),x);if(x>0&&x!==Infinity){a.spent+=x;a.lastRun=t;a.hist.push([t,a.spent]);grown(a);log(`A${a.i} spends ${x}`)}}};
 for(t=1;t<end;t++){
  for(const a of A)if(a.hold&&t>=a.holdTill){log(`A${a.i} free of ${a.hold}`);if(a.hold==='auth'&&a.offAt===Infinity)a.offAt=t+1;if(a.hold==='auth')a.freeAt=t;a.hold=null;due=true}
  if(steady)for(const a of A)if(runs(a)&&pace[a.i]>0){const x=Math.min(lets(a),R(2*pace[a.i]+1));if(x>0){a.spent+=x;a.lastRun=t;a.hist.push([t,a.spent]);grown(a)}}
  if(burst)for(const a of A)if(runs(a)&&r()<(a.olds.some(x=>x.till===t+1)?.4:.01)&&lets(a)!==Infinity)spendIt(a,lets(a)); // FIX 32: it lets out all it may, most of all in the last minute of an old limit
  if(burst&&MODE.includes('facts'))for(const a of A)if(a.sure&&runs(a)&&a.olds.some(x=>x.till===t+1&&x.lim>num(a,a.stand))&&lets(a)!==Infinity&&r()<.3){spendIt(a,lets(a));a.sure=false;a.freeAt=t;due=true;log(`A${a.i} not confirmed any more`)} // FIX 32: spent up to the old limit, and then it cannot be read
  if(small)for(const a of A)if((a.full||a.wants)&&!runs(a)&&K(a)>0&&r()<.05){const x=Math.min(K(a),1+R(50));fall(a,x);a.K0+=x;anew=t;log(`A${a.i} counter corrected`)} // FIX 32: small corrections of an account that waits to start
  if(lost)for(const a of A){const f=flying(a);if(f?.state==='unknown'&&runs(a)&&a.stand===f.lim&&r()<.008){spendIt(a,lets(a));const x=Math.max(100,a.stand-100*(1+R(40)));lastPerson=t;a.alien??=0;replace(a,x,true);log(`A${a.i} a person sets the limit to ${x}`)}} // FIX 32: somebody lowers the limit of an account whose cap is in doubt, after it was spent
  if(MODE.includes('fee')&&t<1300&&r()<(A.some(b=>b.rows.some(x=>(x.state==='sending'||x.state==='unknown'||x.state==='ready')&&!x.low))?.03:.005)){const x=Math.min(left(),Math.floor(received*(.01+.04*r())));if(x>0){received-=x;due=true;lastRefund=t;caused(x,'a refund');fees.n++;if(A.some(b=>b.rows.some(y=>(y.state==='sending'||y.state==='unknown')&&!y.low)))fees.fly++;log(`country fee booked: received less ${x}`)}} // the only change against the frozen critic6.mjs: small falls of the money received
  if(t===nextEv&&t<(MODE.includes('many')?1439:1300)){ events++; nextEv=t+1+R(MODE.includes('many')?70:200); let e=pick(acts);const a=pick(A);
   if(e==='hold'&&a.offAt===Infinity)a.offAt=t+1; if(e==='hold'&&a.hold==='auth')a.freeAt=t;
   if(e==='hold'&&!nr&&r()<.6){a.hold=pick(['gap','busy','breaker','auth','lock','job','plan']);a.holdTill=t+5+R(240);log(`A${a.i} held: ${a.hold} until +${a.holdTill-t}`);e='refund';if(r()<.4)churnTill=t+45} // CHG 15: a refund beside each kind of hold
   else if(e==='hold'){a.hold=pick(['gap','busy','breaker','auth','lock','job','plan']);a.holdTill=t+5+R(240);log(`A${a.i} held: ${a.hold} until +${a.holdTill-t}`)}
   if(e==='foreign'&&a.C!==null&&a.stand!==null&&runs(a)){const x=r()<.2&&a.endless?null:Math.max(100,a.stand+(R(200)-(MODE.includes('persons')?100:60))*100);lastPerson=t;a.alien=(a.alien??0)+wf(x===null?Infinity:Math.max(0,x-a.stand),a.rate);replace(a,x,true);log(`A${a.i} a person sets the limit to ${x}`)} // FIX 9: not in any model before: a person changes the limit while ads run
   if(e==='pay'){const x=MODE.includes('many')?pick([600,900,2000]):pick([2000,5000,10000]);received+=x;due=true;log(`payment ${x}`)}
   if(e==='refund'){const x=Math.min(left(),pick([450,2000,5000,10000]));if(x>0){received-=x;due=true;lastRefund=t;caused(x,'a refund');log(`refund ${x}`);}}
   if(e==='split'){a.w=1+R(6);due=true;log(`split: A${a.i} now ${a.w}`)}
   if(e==='stop'&&!stopped){stopped=true;stoppedOut=true;for(const b of A)for(const x of b.rows)if(x.state==='ready'){x.state='cancelled';x.endAt=t}log('stop');stopEnd=t+1+R(90)}
   if(e==='unknown')mode='unknown';
   if(e==='fact'){a.sure=!a.sure;a.freeAt=t;due=true;if(a.sure&&!P('dueforgotten'))a.dues.push(t+1);log(`A${a.i} ${a.sure?'confirmed again':'not confirmed any more'}`)}
   if((e==='restart'||e==='newid')&&a.limit!==null){if(K(a)>0)fall(a,K(a));a.K0=a.spent;if(e==='newid')a.id++;anew=t;log(`A${a.i} counter begins anew${e==='newid'?', new id':''}`);if(r()<.5)a.figDue=t+1} // restartsAt known in half of them
   if(e==='regrow'&&a.stand!==null&&runs(a)&&K(a)>0){if(r()<.5)spendIt(a,lets(a));fall(a,K(a));a.K0=a.spent;anew=t;log(`A${a.i} counter begins anew`);const c=Math.max(0,a.lastC);spendIt(a,lets(a)<=c||r()<.2?R(6000):c+R(lets(a)-c+1))} // FIX 32: it falls and grows past its last value before any reading
   if(e==='sunk'&&a.stand!==null&&runs(a)&&lets(a)>0){spendIt(a,lets(a));fall(a,K(a));a.K0=a.spent;anew=t;log(`A${a.i} counter begins anew`);spendIt(a,Math.max(0,a.lastC)+R(200));if(r()<.7)a.figDue=t+1;const x=Math.floor(left()*(.3+.6*r()));if(x>0){received-=x;due=true;lastRefund=t;caused(x,'a refund');log(`refund ${x}`)}} // FIX 32: a high count is lost unseen, and the limit is lowered before the figures show it
   if(e==='correct'&&K(a)>0){const x=Math.min(K(a),1+R(50));fall(a,x);a.K0+=x;anew=t;log(`A${a.i} counter corrected`)}
   if(e==='nolimit'&&!a.active&&a.endless&&a.stand!==null){a.stand=null;log(`A${a.i} somebody takes the limit away`)}
   if(e==='start'&&!stopped&&!a.active&&a.C!==null){a.wants=true;if(t-a.readAt>60)a.figDue=t+1}
   if(e==='spend'||e==='late')spendIt(a,1+R(6000));
  }
  if(t<churnTill&&t%5===0){const b=pick(A);b.w=1+R(6);due=true;log(`split: A${b.i} now ${b.w}`)} // CHG 18: amounts that change every 5 minutes
  if(stopped&&t>=stopEnd){stopped=false;due=true;log('goes on')}
  if(stoppedOut&&!stopped&&possible()<=0&&!unsettled()&&!A.some(b=>b.active&&(!b.sure||possibleAs(b)>0||t-b.readAt>60||!b.full&&!live(b)))){stoppedOut=false;log('campaigns run again');began(null,'after a stop')} else if(stoppedOut&&!stopped)for(const b of A)if(b.active&&t-b.readAt>60)b.figDue??=t+1;
  for(const a of A){ // reading: hourly, or when due
   if(((t+a.i*7)%EVERY===0||a.figDue!==null&&a.figDue<=t||a.dues.some(x=>x<=t))&&a.hold!=='auth'){ if(r()<0.03){a.figDue=t+5}else{ if(a.figDue!==null&&a.figDue<=t)a.figDue=null; if(a.sure)a.dues=a.dues.filter(x=>x>t);else a.dues=a.dues.map(x=>x<=t?Infinity:x); read(a); /* FIX 16: a reading that is due later stays due, and one that could not be asked for is made up for */
     if(!P('oneonly'))due=true;
       } }
   if(a.wants&&a.sure&&!a.sign&&!used(a)&&a.hold===null&&!stopped&&!a.full&&!flying(a)&&!unsettled()&&t-a.readAt<=60&&(P('startfirst')||possibleAs(a)<=0&&a.limit!==null&&a.applied>0&&live(a))){a.wants=false; if(a.applied===0||a.stand===null)note('a start without a cap of ours',0,tr); a.active=true;a.ever=true;log(`A${a.i} starts`);began(a,'started')} }
  for(const a of A)if(a.full&&used(a)&&!runs(a)&&a.figDue===null&&a.sure&&!P('noreadafterpause'))a.figDue=t+1; // FIX 3: a reading is due as soon as the pause is read back
  for(const a of A)if(a.C!==null&&a.sure&&a.figDue===null&&!P('aswritten')&&!P('dueforgotten')&&a.lims.some(x=>x.till<t&&higher(a,x.lim)))a.figDue=t+1; // FIX 25: asked of the state each minute: a limit that still counts and is higher than the one that stands can work no more
  for(const a of A){if(runs(a))a.lastRun=t; if(a.sign&&a.sure&&quiet(a)&&a.figDue===null&&!P('signforever'))a.figDue=t+1; if(a.sign&&a.active&&!a.full&&!stopped)due=true}
  for(const a of A)if(a.signAt!=null&&(stopped||lastRefund>=a.signAt-60||A.some(b=>b.hold||!b.sure||flying(b)?.state==='unknown'||cnt(b)>=8||cnt(b,true)>=4)))a.hinder=true;
  if(t%1440===0&&!P('nonewday')&&A.some(a=>{const x=a.rows.filter(x=>x.sentDay===D()-1);return x.length>=8||x.filter(x=>x.low).length>=4}))due=true; // FIX 44: the places of the day are free again
  const daily=t%1440===120; if(!stopped&&!P('nowake')&&possible()>0)due=true; if(P('nowake')&&t%60===0)due=true; if(A.some(a=>a.rows.at(-1)?.state==='failed'&&t-a.rows.at(-1).at0===60))due=true; if(A.some(a=>a.full)&&possible()<=0)due=true;  // CHG 16: due every minute while the caps do not fit
  if((due||daily)&&!(late&&!daily&&lateN<2&&r()<.4&&++lateN)){due=false;lateN=0; run(daily); const again=run(daily); if(again>0)note('repeat writes',again,tr);
    if(A.some(a=>a.rows.some(x=>x.state==='ready'&&!x.low))){const all=A.reduce((s,a)=>{const o=a.rows.find(x=>x.state==='ready');return s+wf(Math.max(would(a),o&&!used(a)?unit(a.C+o.more)-a.C:0),a.rate)},0)-M();if(all>0)note('a run wrote raises that together are more than there is',all,tr)} } // FIX 20: the text's own minutes and sums, asked directly
  for(const a of A){ const f=flying(a);
   if(f&&t>=f.at&&a.hold!=='auth'){ if(f.state==='unknown'||f.next!=='unknown'){ if(f.next==='refused'){f.state='failed';log(`A${a.i} cap refused by the platform`);if(f.low&&possible()>0)pause(a,'refused')}
        else{ // the step: the live counter and the live limit
          const there=a.stand===null?(a.endless?Infinity:-1):a.stand;
          if(f.state==='unknown'&&f.lim!==there){ if(!a.sure&&!P('repeatunsure')||!(f.lim<there||P('repeatraise')&&a.id===f.Cid&&K(a)>=f.C&&!stopped)){ // FIX 10: nothing leaves while not confirmed, a lowering one asked again neither; a raising one is never asked again
            f.state='cancelled';f.endAt=t;due=true;learn(a);log(`A${a.i} not there, judged anew`); if(!P('goneforgotten')){a.lims.push({lim:f.lim,till:t+W+1},{lim:f.was,till:t+W+1});} continue} /* FIX 30: it may have been at work, and somebody else replaced it */ if(!a.sure)note('a cap left while not confirmed',0,tr); log(`A${a.i} not there, sent again: ${f.lim}`); if(!P('wasonce'))f.was=there; learn(a); leave(a,f,there) } // FIX 22: what it replaces is what stands there at that moment
          if(f.lim!==there){if(!P('wasonce')&&f.was<there)f.was=there;seenBy(a);replace(a,f.lim);a.sentAt=t}
          f.state='applied';a.applied++;if(f.lim<f.was)a.bad=null;a.lims.push({lim:f.was,till:t+W+1});if(a.limit!==f.was&&!P('foreignold'))a.lims.push({lim:a.limit,till:t+W+1});const old=a.limit;a.limit=f.lim;if(P('aswritten')?f.wrote:higher(a,f.was)||higher(a,old)){if(P('dueforgotten'))a.figDue??=t+W+2;else if(P('aswritten'))a.dues.push(t+W+2)}a.capRecv=f.recv;landed(a,f);log(`A${a.i} cap applied: limit ${f.lim}, leaves ${leaves(a)}`)} due=true }
      else {f.state='unknown';f.at=t+30+R(300);log(`A${a.i} cap unknown`);f.lost=r()<.5;if(!f.lost){const there=a.stand===null?(a.endless?Infinity:-1):a.stand;if(f.lim!==there){if(!P('wasonce')&&f.was<there)f.was=there;seenBy(a);replace(a,f.lim);a.sentAt=t}}} }
   const o=a.rows.find(x=>x.state==='ready');
   if(o&&!flying(a)&&t>=o.at&&(a.hold===null)){ const low=P('rowraises')?false:P('rowslow')?o.wrote:unit(a.C+o.more)-a.C<leaves(a); if(a.sure&&!stopped&&low!==(unit(a.C+o.more)-a.C<leaves(a)))note('claimed as what it is not: raise or lower',0,tr);                                        // CHG 17: what holds an account holds its cap; not confirmed: every cap waits
     if(stopped){o.state='cancelled';o.endAt=t;log(`A${a.i} cap ${o.more}: stopped at the claim`)}
     else if(!a.sure&&!P('factignored'))continue;
     else if((cnt(a)>=8||low&&cnt(a,true)>=4)&&!P('placesonce')){o.state='cancelled';o.endAt=t;due=true;log(`A${a.i} cap ${o.more}: no place at the claim`)} // FIX 45: written as a raise, it lowers now: the places are asked again
     else if(o.more>(low?share(a):want(a))){o.state='cancelled';o.endAt=t;due=true;log(`A${a.i} cap ${o.more} overtaken at claim`)}
     else if(!low&&(unsettled()||possible()>0&&!P('raiseunfit'))){o.state='cancelled';o.endAt=t;due=true}
     else if(!low&&t-a.readAt>60&&!P('oldreading')){a.figDue??=t+1;continue} // FIX 36: the claim asks the age of the reading again
     else { const there=a.stand===null?(a.endless?Infinity:-1):a.stand, lim=unit((P('livecounter')?K(a):a.C)+o.more); if(!a.sure)note('a cap left while not confirmed',0,tr);
       if(low&&lim>there&&!P('lowraises')){a.figDue=t+1;o.state='cancelled';o.endAt=t;due=true;log(`A${a.i} a lowering cap would raise what stands there now: read`);continue} // FIX 17: a person has lowered the limit below ours
       if(!P('raiseanyway')&&!(lim<there)&&(a.id!==a.Cid||K(a)<a.C)||P('blocked')&&(a.id!==a.Cid||K(a)<a.C)){ if(lim<there)note('a lowering step held back by the counter',0,tr); a.figDue=t+1;if(P('blocked')){o.at=t+60}else{o.state='cancelled';o.endAt=t}due=true;log(`A${a.i} counter anew before the cap`);continue}
       learn(a);o.low=low;o.lim=lim;o.was=there;o.claimed=low;o.C=a.C;o.Cid=a.Cid;leave(a,o,there);o.state='sending';o.at0=t;o.sentDay=D();if(cnt(a)>8||cnt(a,true)>4)note('more than 8 caps a day, or 4 lowering ones',cnt(a),tr);o.next=mode==='unknown'?'unknown':r()<(lost?.15:.01)?'refused':'ok';mode='ok';o.at=t+1+R(3)} } }
  if(stopped)for(const a of A)a.bad=null; else for(const a of A){ const o=a.rows.find(x=>x.state==='ready'||x.state==='sending'); if((o&&o.low||a.active)&&!a.full&&possible()>0&&leaves(a)>share(a)){a.bad??=t;if(t-a.bad>17)note('a lowering cap waited longer than 15 minutes and no pause',t-a.bad,tr)}else a.bad=null;
    if(a.sure&&a.hold!=='auth'&&used(a)&&a.offAt+20<t&&(a.freeAt??0)+20<t)note('a paused account not read for 20 minutes',t-a.offAt,tr);
    if(a.sure&&a.hold!=='auth'&&a.C!==null&&a.lims.some(x=>x.till<t&&higher(a,x.lim)))a.oldSince??=t;else a.oldSince=null;
    if(a.oldSince!==null&&t-a.oldSince>30)note('an old limit still counted 30 minutes after it was out of work',0,tr);
    if(a.sign&&a.sure&&a.hold!=='auth'&&!runs(a)&&t-Math.max(a.lastRun+LAG,a.signOn,a.freeAt??0)>20)note('a sign stands though the account has stood still',t-a.lastRun,tr) } // FIX 31
  for(const a of A)if(a.C!==null&&a.active){ const at=Math.max(a.kk,a.by==='person'?-1:num(a,a.stand),...a.olds.filter(x=>x.till>t&&!x.twice).map(x=>x.lim)), books=a.C+may0(a,true); if(at>books&&at>a.C)note('a limit is at work that the books do not know',at-books,tr) } // FIX 24, 26: (b) of the rule, asked each minute, and that the count is not above what the books allow; left out is only the limit a person set and nobody read yet
  const lit=over(); if(lit>0){litFrom??=t}else if(litFrom!==null){note('info: LITERAL: caps above the money, whoever is paused',t-litFrom,tr);litFrom=null}
  const x=run2(); if(x>0){ if(excessFrom===null){excessFrom=t;excessBy=x;holds=new Set;log(`>>> above by ${x}: `+A.map(a=>`A${a.i} lets ${lets(a)} runs ${runs(a)}`).join(', '));why='';excessAnew=false} excessBy=Math.max(excessBy,x);
     for(const a of A)if(runs(a)&&lets(a)>0&&a.hold==='auth')why='the pause cannot be sent'; const lagged=A.reduce((s,a)=>s+wf(Math.max(0,a.spent-Sat(a,a.readAt-LAG)),a.rate),0); if(A.some(a=>loss(a)+recent(a)>0))excessAnew=true;
     for(const a of A)if(runs(a)&&lets(a)>share(a)){holds.add(a.hold??(a.sure?(flying(a)?.state==='unknown'?'in doubt':still(a)>=0?'applied, works in a while':'on its way'):'not confirmed'))} }
  if(A.some(a=>a.full&&runs(a)&&a.hold==='auth'))unreach=t; // FIX 11: the bound of (2) is measured, minute by minute
  if(t-unreach<=0){const rest=left()-A.reduce((s,b)=>s+(b.full&&runs(b)?wf(lets(b),b.rate):0),0),o=A.reduce((s,b)=>s+(runs(b)&&!b.full?wf(lets(b),b.rate):0),0);if(o>Math.max(0,rest)+hidden()+explained(t-BOUND)+3)note('beside an account that cannot be paused, the others may spend what it may still spend',o-Math.max(0,rest)-hidden(),tr)}
  if(x>hidden()+3){ const un=A.reduce((s,b)=>s+(b.full&&runs(b)?wf(lets(b),b.rate):0),0); if(x>hidden()+un+explained(t-BOUND)+3)note('above the money longer than the bound',t-cause,tr); if(t-unreach>BOUND)note('info: minutes above since its cause',t-cause,tr) }
  if(x>3&&x<=hidden()+3)note('info: minutes above by no more than counters lost unseen or a person allowed',x,tr);
  if(lastRefund<0&&lastPerson<0&&x>A.reduce((s,a)=>s+loss(a)+recent(a)+(a.full&&runs(a)?wf(lets(a),a.rate):0),0)+3)note('MORE than the counters lost, no refund',0,tr); if(A.some(a=>runs(a)&&!a.full&&t-signAt(a)>2)&&!stopped)note('a sign and no pause',0,tr);
  if((x<=0||t===end-1)&&excessFrom!==null){ const k=`over the money, ${excessAnew?'after a counter anew':lastRefund>=excessFrom-10?'after a refund':lastPerson>=excessFrom-10?'after a person raised a limit':'WITHOUT EITHER'}${why?', '+why:''}`; note('info: '+k,t-excessFrom,tr); note('info: excess amount',excessBy,tr); if(!excessAnew){const hs=[...holds].filter(h=>h!=='on its way');const h=hs.length===0?'nothing held it':hs.length===1?hs[0]:'several'; const g=byHold[h]??={n:0,max:0};g.n++;g.max=Math.max(g.max,t-Math.max(excessFrom,lastRefund))} excessFrom=null }
  for(const a of A){ const shut=a.full||leaves(a)<SMALL; const lately=b=>b.rows.at(-1)?.state==='failed'&&t-b.rows.at(-1).at0<=61; /* refused */ const byTruth=()=>{const l=left(),W0=A.reduce((s,b)=>s+b.w,0);return !A.some(b=>b!==a&&used(b))&&Math.min(most(Math.floor(Math.max(0,l-A.reduce((s,b)=>b===a?s:s+gone(b),0))*a.w/W0),a.rate),most(l-A.reduce((s,b)=>b===a?s:s+wf(flying(b)||gone(b)?Math.max(lets(b),would(b)):lets(b),b.rate),0),a.rate))>=SMALL+2*UNIT}; const can=a.full?possibleAs(a)<=0&&share(a)>=SMALL:want(a)>=SMALL+UNIT||byTruth(); // FIX 37: room by the books, or by the truth
   const free=a.sure&&a.hold===null&&!unsettled()&&a.C!==null&&!flying(a)&&!lately(a)&&cnt(a)<8&&cnt(a,true)<4&&!A.some(b=>b!==a&&would(b)>share(b)&&(b.hold!==null||!b.sure||flying(b)||lately(b)||cnt(b)>=8||cnt(b,true)>=4)); /* in the way is only the account that would have to be lowered for it and cannot be */
   if(shut&&can&&!stopped&&free){ a.shutSince??=t; if(t-a.shutSince===SHUT){ const top=a.rows.at(-1); note(`shut with money, ${a.full?'cap_full pause':'cap used up'}, newest row ${top?.state}`,t-a.shutSince,tr) } if(t===end-1&&t-a.shutSince>SHUT)note(`...still shut at the end of day 3 (${a.full?'cap_full':'cap'})`,t-a.shutSince,tr) } else a.shutSince=null }
 }
 for(const a of A)if(a.sure&&!a.sign&&a.alien===null&&a.read>a.spent&&a.C!==null&&a.ever===false&&a.read!==0)note('spent of an account that never ran',a.read,tr);
}
const fees={n:0,fly:0}; let excessAnew=false,holds=new Set;
const T=Date.now(); let n=0; for(let s=+FROM;s<+FROM+ +SEEDS;s++){day(s);n++; if(Date.now()-T>+(process.env.MS??60000))break}
console.log(MODE,PLANT||'the rule',n,'runs of 3 days from seed',FROM,Date.now()-T,'ms',events,'events'); console.log(JSON.stringify(stats)); console.log(`accounts that stood still for a sign: ${standing.n}, minutes on average ${Math.round(standing.sum/Math.max(1,standing.n))}, at most ${standing.max}; with nothing else in the way ${plain.n}, on average ${Math.round(plain.sum/Math.max(1,plain.n))}, at most ${plain.max}`); if(process.env.K)console.log('info: minutes above, by what held a cap:',JSON.stringify(byHold),'\npauses:',JSON.stringify(kinds)); for(const k in ex){if(process.env.X)if(process.env.X==='marks'?!k.startsWith('info'):k.includes(process.env.X)){console.log('\n##',k);console.log(ex[k].slice(-60).join('\n'))}}

if(MODE.includes('fee'))console.log(`fees: ${fees.n}, while a raise was sent or in doubt: ${fees.fly}`);
