// The critic's own model of contract section 12 (nr3.mjs), adapted for round six. `// CHG n` marks each changed line; the rest is the critic's.
const [,, SEEDS='20000', MODE='literal', FROM='1', PLANT=''] = process.argv; const P=k=>PLANT===k;
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const RATES=[0,50000,107000], SMALL=500, LAG=60, W=15, UNIT=100, HELD=12; // CHG 1: lag of the figures, minutes a replaced limit still works, the unit, minutes a lowering cap may wait
const most=(x,r)=>x<=0?0:Number(BigInt(x)*1000000n/BigInt(1000000+r));
const wf=(x,r)=>x===Infinity?Infinity:x<=0?0:x+Number((BigInt(x)*BigInt(r)+999999n)/1000000n);
const unit=x=>Math.floor(x/UNIT)*UNIT;
const stats={}; const ex={}; const note=(k,v,tr)=>{const s=stats[k]??={n:0,max:0};s.n++;if(v>=s.max){s.max=v} if(!ex[k]||(k.startsWith("over")||k.startsWith("...")?v>=s.max:tr.length<ex[k].length))ex[k]=[...tr]};
let events=0; const standing={n:0,sum:0,max:0},plain={n:0,sum:0,max:0}; const byHold={}; const kinds={};
function day(seed){
 const r=rng(seed), R=n=>Math.floor(r()*n), pick=a=>a[R(a.length)];
 const N=2+R(2); let received=0,stopped=false,due=true,t=0; const tr=[]; const log=(m)=>tr.push(`${String(Math.floor(t/1440))}d${String(Math.floor(t%1440/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')} ${m}`);
 const A=Array.from({length:N},(_,i)=>({i,rate:pick(RATES),w:1+R(3),spent:0,hist:[[0,0]],read:0,R:0,readAt:-999,limit:null,capRecv:null,full:false,rows:[],figDue:null,shutSince:null,
   K0:r()<.3?-R(4000):0,id:0,C:null,Cid:0,B:0,still:0,sign:false,shown:false,lastRun:-9999,lims:[],signAt:null,newC:0,stand:null,old:null,oldTill:-1,endless:r()<.5,active:false,ever:false,sure:true,hold:null,holdTill:-1,offAt:null,applied:0}));
   // CHG 2: a counter of the platform (spent less K0) with an id, base, figures behind; "no limit" endless or nothing; campaigns that must be started; what holds a cap back
 const K=a=>a.spent-a.K0, Sat=(a,x)=>{let v=0;for(const [m,s] of a.hist)if(m<=x)v=s;return v};
 const M=()=>Math.max(0,received-A.reduce((s,a)=>s+a.read,0));
 const runs=a=>a.active&&!stoppedOut&&(a.offAt===null||t<a.offAt); // campaigns of it run: a pause counts when it reached the platform
 const none=(a,as)=>a.endless&&(as||a.active&&!a.full)?Infinity:0;
 const leaves=a=>a.C===null||a.limit===null?0:Math.max(0,a.limit-a.C);                     // CHG 3: less the counter of the reading, not the figures
 const flying=a=>a.rows.find(x=>x.state==='sending'||x.state==='unknown');
 const would=(a,as,ready)=>{ if(a.C===null)return none(a,as); const l=x=>x===null||x===Infinity?none(a,as):x-a.C, xs=[l(a.limit)]; // CHG 4: every limit that can have been at work at any moment since the newest reading began
   if(!P('readlimit')&&a.rlimit!==undefined)xs.push(l(a.rlimit)); if(!P('prev'))for(const x of a.lims)if(!P('worksnow')||t<x.till)xs.push(l(x.lim));
   const u=flying(a);if(u){if(P('higher'))return Math.max(0,u.lim-a.C);xs.push(l(u.lim));if(!P('wasindoubt'))xs.push(l(u.was))}
   if(ready&&!P('notwritten')){const o=a.rows.find(x=>x.state==='ready');if(o&&o.more<=share(a))xs.push(unit(a.C+o.more)-a.C)}
   return Math.max(0,...xs)};
 const share=a=>most(Math.floor(M()*a.w/A.reduce((s,b)=>s+b.w,0)),a.rate);
 const room=a=>most(M()-A.reduce((s,b)=>b===a?s:s+wf(would(b,false,true),b.rate),0),a.rate);
 const want=a=>Math.min(share(a),room(a));
 const D=()=>Math.floor(t/1440);
 const lets=a=>Math.max(0,Math.max(a.stand===null?(a.endless?Infinity:0):a.stand,t<a.oldTill?a.old:-1)-K(a)); // the truth: what the platform lets out
 const left=()=>Math.max(0,received-A.reduce((s,a)=>s+a.spent,0));
 const over=()=>A.reduce((s,a)=>s+(a.active?wf(lets(a),a.rate):0),0)-left(); const run2=()=>A.reduce((s,a)=>s+(runs(a)?wf(lets(a),a.rate):0),0)-left(); // CHG 5: measured on the truth, not on the reading
 const cnt=(a,low)=>a.rows.filter(x=>x.sentDay===D()&&(!low||x.low)).length;
 const stepToday=(a,low)=>a.rows.some(x=>x.step&&x.low===low&&x.sentDay===D());
 const possible=()=>A.reduce((s,a)=>s+wf(would(a),a.rate),0)-M(); const possibleAs=b=>A.reduce((s,a)=>s+wf(would(a,a===b),a.rate),0)-M();
 const unsettled=()=>A.some(a=>a.sign)&&!P('raiseanew');
 const quiet=a=>!runs(a)&&t-a.lastRun>=LAG, loss=a=>a.C===null?0:wf(Math.max(0,a.K0-a.B),a.rate), recent=a=>a.found&&t-a.found.at<=W+8?a.found.x:0; // CHG 19: nothing of it has run for the lag; what its counter lost and our base does not hold
 const sig=()=>[received,...A.map(b=>[b.w,b.readAt,b.sure,b.sign,b.limit,b.full,b.applied,b.rows.filter(x=>x.state==='sending'||x.state==='unknown').length])].join();
 function judge(a){
  if(a.C===null)return a.sure?{read:true}:null; if(a.sign)return null;
  const l=leaves(a),m=would(a),s=share(a);
  if(s<m){ const must=possible()>0; const other=!P('other')&&A.some(b=>b!==a&&leaves(b)<SMALL&&want(b)<SMALL&&share(b)>=SMALL);
   if(must||other||!stepToday(a,true)){ if(!P('eager')&&s>=leaves(a)&&a.limit!==null&&!flying(a))return null; if(cnt(a)>=8||cnt(a,true)>=4) return must?{pause:'no place'}:null; const lim=unit(a.C+s);
     if(lim<UNIT)return must?{pause:'below one unit'}:null; if(lim>=(a.limit??Infinity))return must&&!a.lims.some(x=>t<x.till)?{pause:'already there'}:null;   // CHG 6: the unit, and nothing written that is there already
     return {more:s,low:true,step:!must&&!other,must} } return null }
  const w=want(a);
  if(w>l&&w>=SMALL){ if(!a.sure||unsettled())return null;                                            // CHG 7: no raise while not confirmed, or while any base is not settled
   const last=flying(a)?.recv??a.capRecv;
   const need=(!P('shut')&&l<SMALL)||last!==received; if(need||(!stepToday(a,false)&&(w-l)*20>=Math.max(l,1))){ if(cnt(a)>=8)return null; if(t-a.readAt>60){return {read:true}} if(unit(a.C+w)<=(a.limit??-1))return null; return {more:w,low:false,step:!need}} }
  return null }
 const pause=(a,why)=>{ if(a.full||P('nopause'))return 0; a.full=true;a.offAt=a.hold==='auth'?Infinity:t+1+R(2);log(`A${a.i} paused cap_full: ${why}`);if(a.active)kinds[why]=(kinds[why]??0)+1; return 1 }; // CHG 8: a pause reaches the platform 1 to 2 minutes later, or not at all while the sign-in is dead
 function run(daily){ let wrote=0; if(stopped)return 0;
  for(const a of A)if(a.full&&a.offAt<=t&&(a.hold===null||a.hold==='gap'||a.hold==='busy')&&a.sure&&!a.sign&&!unsettled()&&t-a.readAt<=60&&a.C!==null&&possible()<=0&&possibleAs(a)<=0&&lets(a)<=would(a,true)){a.full=false;a.offAt=null;wrote++;if(a.signAt!=null){const m=t-a.signAt;if(!a.hinder){plain.n++;plain.sum+=m;plain.max=Math.max(plain.max,m)}standing.n++;standing.sum+=m;standing.max=Math.max(standing.max,m);a.signAt=null}log(`A${a.i} goes on: the caps fit again`)} // CHG 9: going on is a start
  for(const a of A)if(a.sign&&a.active&&!a.full&&!P('nosignpause')){wrote+=pause(a,'its counter began anew');a.signAt=t;a.hinder=false}
  for(const a of A)if(a.full&&a.C!==null&&a.sure&&possible()<=0&&t-a.readAt>60&&a.figDue===null)a.figDue=t+1;
  const order=[...A].sort((x,y)=>(share(y)<would(y))-(share(x)<would(x)));
  for(const a of order){ const f=flying(a);
   if(!P('doubt')&&f&&(f.state==='unknown'||t-f.at0>=HELD)&&!a.full&&possible()>0&&would(a)>share(a))wrote+=pause(a,'in doubt');
   if(f)continue; const open=a.rows.find(x=>x.state==='ready'); const j=judge(a);
   let since=t; const top=a.rows.at(-1); if(!P('sinceanew')&&top?.low&&(top.state==='ready'||(top.state==='cancelled'&&t-top.endAt<=HELD)))since=top.since; // CHG 10: a cap that replaces one that waited takes its beginning over
   if(open&&open.low&&j&&(j.pause||j.must)){ const known=!P('knownwaits')&&(j.pause||!a.sure||['breaker','auth','plan'].includes(a.hold)||(a.hold==='gap'&&a.holdTill>open.since+HELD)); // CHG 11: a lowering cap that waits counts, whatever holds it
     if(!a.full&&!P('waiting')&&(known||t-open.since>=HELD))wrote+=pause(a,known?(j.pause??(a.sure?a.hold:'not confirmed')):`waited ${a.hold??''}`) }
   if(open){ if(j&&j.more===open.more)continue;  open.state='cancelled';open.endAt=t; wrote++; log(`run${daily?' daily':''}: cap ${open.more} of A${a.i} cancelled (overtaken)`);
     if(open.step&&!j) note(open.sig===sig()?'daily cap cancelled though nothing changed':'daily cap not needed any more: money, split, reading, limit or unit changed',0,tr) }
   if(!j)continue;
   if(j.pause){ wrote+=pause(a,j.pause); continue }
   if(j.read){ if(a.figDue===null){a.figDue=t+1+R(5); } continue }
   if(j.low&&j.must&&!a.sure&&!P('waiting'))wrote+=pause(a,'not confirmed');
   const cause=`${P('samecause')?0:a.applied}:${a.limit}:${unit(a.C+j.more)}`; const rows=a.rows.filter(x=>x.day===D()); const last=rows[rows.length-1];  // CHG 12: the key's cause
   if(last&&last.cause===cause&&last.state!=='cancelled'&&!(last.state==='failed'&&t-last.at0>=60)){ if(!a.held){a.held=true;log(`A${a.i}: cap ${j.more} wanted, key of a ${last.state} row: nothing written`)} continue }
   a.held=false; a.rows.push({day:D(),n:(last?.n??0)+1,cause,more:j.more,low:j.low,recv:received,state:'ready',at:t+1+R(3),since,daily,step:j.step,sig:sig()}); wrote++; log(`run${daily?' daily':''}: A${a.i} cap more=${j.more} ${j.low?'(lower)':''} written [recv ${received} left ${M()} may ${would(a)}]`);
   if(j.low&&j.must&&!P('waiting')&&!P('knownwaits')&&(['breaker','auth','plan'].includes(a.hold)||(a.hold==='gap'&&a.holdTill>since+HELD)||t-since>=HELD))wrote+=pause(a,t-since>=HELD?`waited ${a.hold??''}`:a.hold);
  } return wrote }
 let churnTill=-1,excessFrom=null,litFrom=null,stoppedOut=false,stopEnd=0,excessBy=0,fly=false,st=false,anew=-9999,afterAnew=false,why='',lastRefund=-9999;
 const nr=MODE.includes('norefund'), cnt0=MODE.includes('noanew');
 const acts=['pay','pay','late','spend','spend','split','unknown','start','start','hold','hold','fact',...(nr?['split']:['refund','refund','stop']),...(cnt0?[]:['restart','newid','correct','nolimit'])]; // CHG 13: the new events
 const read=a=>{ if(runs(a))a.lastRun=t; const C=K(a),q=quiet(a);                                                // CHG 14: the reading: counter now, figures up to LAG minutes old
   if(!a.sure&&!P('factread')){a.R=Math.max(a.R,Sat(a,t-R(LAG+1))); if(a.C!==null&&!q&&!P('anewunseen')&&(a.id!==a.lastId||C<=a.lastC-SMALL)){a.sign=a.shown=true} a.lastId=a.id;a.lastC=C;log(`A${a.i} read, not confirmed: figures ${a.R}${a.sign?', sign':''}`);return}
   const was=a.read,first=a.C===null,F=Math.max(a.R,Sat(a,t-R(LAG+1)));
   const shows=!first&&(a.id!==a.lastId||C<=a.lastC-SMALL||F-C-a.B>=SMALL); if(first||q)a.shown=false;else if(shows)a.shown=true;
   if(first||q||P('baselag')){if(!first&&F-C>a.B)a.found={at:t,x:wf(F-C-a.B,a.rate)};a.B=F-C;a.sign=false} else { if(!P('nosignid')&&a.id!==a.lastId||!P('nosignlower')&&C<=a.lastC-SMALL||!P('nosignfigures')&&F-C-a.B>=SMALL)a.sign=true; const B=P('anewmoney')?0:Math.max(a.B,F-C);if(B>a.B)a.found={at:t,x:wf(B-a.B,a.rate)};a.B=B }
   a.R=F;a.C=C;a.lastId=a.Cid=a.id;a.lastC=C;a.read=P('figures')?F:a.B+C;a.readAt=t;a.lims=a.lims.filter(x=>x.till>t);a.limit=a.rlimit=a.stand; if(was!==a.read||a.sign)log(`A${a.i} read: spent ${a.read} (counter ${C}, figures ${F}, base ${a.B}${a.sign?', sign':''})`) };
 let mode='ok',nextEv=1+R(20); received=pick([10000,20000,50000]); log(`start: received ${received}, `+A.map(a=>`A${a.i} fee ${a.rate/1e4}% w${a.w}${a.endless?' endless':''}`).join(', '));
 const end=1440*2+300;
 const spendIt=(a,x)=>{ if(runs(a)){x=Math.min(lets(a),x);if(x>0&&x!==Infinity){a.spent+=x;a.hist.push([t,a.spent]);log(`A${a.i} spends ${x}`)}}};
 for(t=1;t<end;t++){
  for(const a of A)if(a.hold&&t>=a.holdTill){log(`A${a.i} free of ${a.hold}`);if(a.hold==='auth'&&a.offAt===Infinity)a.offAt=t+1;a.hold=null;due=true}
  if(t===nextEv&&t<1300){ events++; nextEv=t+1+R(200); let e=pick(acts);const a=pick(A);
   if(e==='hold'&&a.offAt===Infinity)a.offAt=t+1;
   if(e==='hold'&&!nr&&r()<.6){a.hold=pick(['gap','busy','breaker','auth','lock','job','plan']);a.holdTill=t+5+R(240);log(`A${a.i} held: ${a.hold} until +${a.holdTill-t}`);e='refund';if(r()<.4)churnTill=t+45} // CHG 15: a refund beside each kind of hold
   else if(e==='hold'){a.hold=pick(['gap','busy','breaker','auth','lock','job','plan']);a.holdTill=t+5+R(240);log(`A${a.i} held: ${a.hold} until +${a.holdTill-t}`)}
   if(e==='pay'){const x=pick([2000,5000,10000]);received+=x;due=true;log(`payment ${x}`)}
   if(e==='refund'){const x=Math.min(left(),pick([450,2000,5000,10000]));if(x>0){received-=x;due=true;lastRefund=t;log(`refund ${x}`);}}
   if(e==='split'){a.w=1+R(6);due=true;log(`split: A${a.i} now ${a.w}`)}
   if(e==='stop'&&!stopped){stopped=true;stoppedOut=true;for(const b of A)for(const x of b.rows)if(x.state==='ready'){x.state='cancelled';x.endAt=t}log('stop');stopEnd=t+1+R(90)}
   if(e==='unknown')mode='unknown';
   if(e==='fact'){a.sure=!a.sure;due=true;log(`A${a.i} ${a.sure?'confirmed again':'not confirmed any more'}`)}
   if((e==='restart'||e==='newid')&&a.limit!==null){a.K0=a.spent;if(e==='newid')a.id++;anew=t;log(`A${a.i} counter begins anew${e==='newid'?', new id':''}`);if(r()<.5)a.figDue=t+1} // restartsAt known in half of them
   if(e==='correct'&&K(a)>0){a.K0+=Math.min(K(a),1+R(50));anew=t;log(`A${a.i} counter corrected`)}
   if(e==='nolimit'&&!a.active&&a.endless&&a.stand!==null){a.stand=null;log(`A${a.i} somebody takes the limit away`)}
   if(e==='start'&&!stopped&&!a.active&&a.C!==null){a.wants=true;if(t-a.readAt>60)a.figDue=t+1}
   if(e==='spend'||e==='late')spendIt(a,1+R(6000));
  }
  if(t<churnTill&&t%5===0){const b=pick(A);b.w=1+R(6);due=true;log(`split: A${b.i} now ${b.w}`)} // CHG 18: amounts that change every 5 minutes
  if(stopped&&t>=stopEnd){stopped=false;due=true;log('goes on')}
  if(stoppedOut&&!stopped&&possible()<=0&&!unsettled()&&!A.some(b=>b.active&&(!b.sure||possibleAs(b)>0||t-b.readAt>60))){stoppedOut=false;log('campaigns run again')} else if(stoppedOut&&!stopped)for(const b of A)if(b.active&&t-b.readAt>60)b.figDue??=t+1;
  for(const a of A){ // reading: hourly, or when due
   if(((t+a.i*7)%60===0||a.figDue===t)&&a.hold!=='auth'){ if(r()<0.03){a.figDue=t+5}else{ a.figDue=null; read(a);
     for(const b of P('oneonly')?[a]:A)if(!flying(b)){const j=judge(b);const o=b.rows.find(x=>x.state==='ready'); if((j&&!(o&&o.more===j.more))||(o&&!j))due=true;
       } } }
   if(a.wants&&a.sure&&!a.sign&&a.hold===null&&!stopped&&!a.full&&!flying(a)&&!unsettled()&&t-a.readAt<=60&&(P('startfirst')||possibleAs(a)<=0&&lets(a)<=would(a,true))){a.wants=false;a.active=true;a.ever=true;log(`A${a.i} starts`)} }
  for(const a of A){if(runs(a))a.lastRun=t; if(a.sign&&a.sure&&quiet(a)&&a.figDue===null)a.figDue=t+1; if(a.sign&&a.active&&!a.full&&!stopped)due=true}
  for(const a of A)if(a.signAt!=null&&(stopped||lastRefund>=a.signAt-60||A.some(b=>b.hold||!b.sure||flying(b)?.state==='unknown'||cnt(b)>=8||cnt(b,true)>=4)))a.hinder=true;
  const daily=t%1440===120; if(!stopped&&!P('nowake')&&possible()>0)due=true; if(P('nowake')&&t%60===0)due=true; if(A.some(a=>a.rows.at(-1)?.state==='failed'&&t-a.rows.at(-1).at0===60))due=true; if(A.some(a=>a.full)&&possible()<=0)due=true;  // CHG 16: due every minute while the caps do not fit
  if(due||daily){due=false; run(daily); const again=run(daily); if(again>0)note('repeat writes',again,tr) }
  for(const a of A){ const f=flying(a);
   if(f&&t>=f.at&&a.hold!=='auth'){ if(f.state==='unknown'||f.next!=='unknown'){ if(f.next==='refused'){f.state='failed';log(`A${a.i} cap refused by the platform`);if(f.low&&possible()>0)pause(a,'refused')}
        else{ // the step: the live counter and the live limit
          const there=a.stand===null?(a.endless?Infinity:-1):a.stand;
          if(f.state==='unknown'&&f.lost){ if(!(f.lim<there||(a.id===f.Cid&&K(a)>=f.C&&a.sure&&!stopped))){f.state='cancelled';f.endAt=t;due=true;log(`A${a.i} not there, judged anew`);continue} }
          if(f.lim!==there){a.old=there;a.oldTill=t+W;a.stand=f.lim}
          f.state='applied';a.applied++;a.lims.push({lim:f.was,till:t+W+1});if(f.low)a.figDue??=t+W+2;a.limit=f.lim;a.capRecv=f.recv;{const h=A.reduce((s,b)=>s+(b.shown?0:loss(b)),0);if(f.lim>there&&run2()>h+3)note('a raise: more than there is',run2()-h,tr)}log(`A${a.i} cap applied: limit ${f.lim}, leaves ${leaves(a)}`)} due=true }
      else {f.state='unknown';f.at=t+30+R(300);log(`A${a.i} cap unknown`);f.lost=r()<.5;if(!f.lost){const there=a.stand===null?(a.endless?Infinity:-1):a.stand;if(f.lim!==there){a.old=there;a.oldTill=t+W;a.stand=f.lim}}} }
   const o=a.rows.find(x=>x.state==='ready');
   if(o&&!flying(a)&&t>=o.at&&(a.hold===null)){ const low=P('rowslow')?o.low:unit(a.C+o.more)<(a.limit??Infinity)&&would(a)>0;                                        // CHG 17: what holds an account holds its cap; not confirmed: every cap waits
     if(stopped){o.state='cancelled';o.endAt=t;log(`A${a.i} cap ${o.more}: stopped at the claim`)}
     else if(!a.sure&&!P('factignored'))continue;
     else if(o.more>(low?share(a):want(a))){o.state='cancelled';o.endAt=t;due=true;log(`A${a.i} cap ${o.more} overtaken at claim`)}
     else if(!low&&unsettled()){o.state='cancelled';o.endAt=t;due=true}
     else { const there=a.stand===null?(a.endless?Infinity:-1):a.stand, lim=unit((P('livecounter')?K(a):a.C)+o.more); if(!a.sure)note('a cap left while not confirmed',0,tr);
       if(!(lim<there)&&(a.id!==a.Cid||K(a)<a.C)||P('blocked')&&(a.id!==a.Cid||K(a)<a.C)){a.figDue=t+1;if(P('blocked')){o.at=t+60}else{o.state='cancelled';o.endAt=t}due=true;log(`A${a.i} counter anew before the cap`);continue}
       o.lim=lim;o.was=there;o.C=a.C;o.Cid=a.Cid;o.leftAt=t;o.state='sending';o.at0=t;o.sentDay=D();o.next=mode==='unknown'?'unknown':r()<0.01?'refused':'ok';mode='ok';o.at=t+1+R(3)} } }
  const lit=over(); if(lit>0){litFrom??=t}else if(litFrom!==null){note('LITERAL: caps above the money, whoever is paused',t-litFrom,tr);litFrom=null}
  const x=run2(); if(x>0){ if(excessFrom===null){excessFrom=t;excessBy=x;holds=new Set;log(`>>> above by ${x}: `+A.map(a=>`A${a.i} lets ${lets(a)} runs ${runs(a)}`).join(', '));why='';excessAnew=false} excessBy=Math.max(excessBy,x);
     for(const a of A)if(runs(a)&&lets(a)>0&&a.hold==='auth')why='the pause cannot be sent'; const lagged=A.reduce((s,a)=>s+wf(Math.max(0,a.spent-Sat(a,a.readAt-LAG)),a.rate),0); if(A.some(a=>loss(a)+recent(a)>0))excessAnew=true;
     for(const a of A)if(runs(a)&&lets(a)>share(a)){holds.add(a.hold??(a.sure?(flying(a)?.state==='unknown'?'in doubt':t<a.oldTill?'applied, works in a while':'on its way'):'not confirmed'))} }
  if(lastRefund<0&&x>A.reduce((s,a)=>s+loss(a)+recent(a),0)+3)note('MORE than the counters lost, no refund',0,tr); if(A.some(a=>a.shown&&runs(a)&&!a.full&&t-a.readAt>2)&&!stopped)note('a sign and no pause',0,tr);
  if((x<=0||t===end-1)&&excessFrom!==null){ const k=`over the money, ${excessAnew?'after a counter anew':lastRefund>=excessFrom-1?'after a refund':'WITHOUT EITHER'}${why?', '+why:''}`; note(k,t-excessFrom,tr); note('excess amount',excessBy,tr); if(!excessAnew){const hs=[...holds].filter(h=>h!=='on its way');const h=hs.length===0?'nothing held it':hs.length===1?hs[0]:'several'; const g=byHold[h]??={n:0,max:0};g.n++;g.max=Math.max(g.max,t-Math.max(excessFrom,lastRefund))} excessFrom=null }
  for(const a of A){ const shut=a.full||leaves(a)<SMALL; const can=a.full?possibleAs(a)<=0&&share(a)>=SMALL:want(a)>=SMALL+UNIT;
   const free=a.sure&&a.hold===null&&!unsettled()&&a.C!==null&&!A.some(b=>flying(b)||b.hold||!b.sure||b.rows.some(z=>z.state==='ready'))&&cnt(a)<8&&cnt(a,true)<4;
   if(shut&&can&&!stopped&&free){ a.shutSince??=t; if(t-a.shutSince===75){ const top=a.rows.at(-1); note(`shut with money, ${a.full?'cap_full pause':'cap used up'}, newest row ${top?.state}`,t-a.shutSince,tr) } if(t===end-1&&t-a.shutSince>75)note(`...still shut at the end of day 3 (${a.full?'cap_full':'cap'})`,t-a.shutSince,tr) } else a.shutSince=null }
 }
 for(const a of A)if(a.sure&&!a.sign&&a.read>a.spent&&a.C!==null&&a.ever===false&&a.read!==0)note('spent of an account that never ran',a.read,tr);
}
let excessAnew=false,holds=new Set;
const T=Date.now(); let n=0; for(let s=+FROM;s<+FROM+ +SEEDS;s++){day(s);n++; if(Date.now()-T>60000)break}
console.log(MODE,PLANT||'the rule',n,'runs of 3 days from seed',FROM,Date.now()-T,'ms',events,'events'); console.log(JSON.stringify(stats)); console.log(`accounts that stood still for a sign: ${standing.n}, minutes on average ${Math.round(standing.sum/Math.max(1,standing.n))}, at most ${standing.max}; with nothing else in the way ${plain.n}, on average ${Math.round(plain.sum/Math.max(1,plain.n))}, at most ${plain.max}`); if(process.env.K)console.log('minutes above, by what held a cap:',JSON.stringify(byHold),'\npauses:',JSON.stringify(kinds)); for(const k in ex){if(process.env.X)if(k.includes(process.env.X)){console.log('\n##',k);console.log(ex[k].slice(-60).join('\n'))}}
