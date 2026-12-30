// The planner's model of contract section 12, fourth round. Truth S; the platform's counter K (live, may begin anew or be corrected); figures R up to L minutes behind.
// Corrected by the fresh reader of 29 December 2026: `// FIX n`, reasons in README.md. node mine6.mjs <days> <first seed> [plant]; X=1 prints the shortest trace of each kind, SEEDS=1 the seed of each mark, MS the time bound.
const [,,DAYS='20000',FROM='1',PLANT='']=process.argv; const P=k=>PLANT===k;
const M6=1000000,FLOOR=300,L=60,W=15,UNIT=100,RATES=[0,50000,107000];
const most=(l,r)=>l<=0?0:Math.floor(l*M6/(M6+r)), wf=(x,r)=>x<=0?0:x===Infinity?Infinity:x+Math.ceil(x*r/M6);
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
let SEED=0; const bad={},ex={}; const viol=(k,v,tr)=>{if(process.env.SEEDS)console.log('SEED',SEED,k,v);const b=bad[k]??={n:0,max:0};b.n++;b.max=Math.max(b.max,v===Infinity?1e9:v);if(!ex[k]||tr.length<ex[k].length)ex[k]=[...tr]};
const silent={n:0,max:0};
function day(seed){ SEED=seed;
  const r=rng(seed),ri=(a,b)=>a+Math.floor(r()*(b-a+1)),tr=[]; let rest=false,calm=false,t=0,received=0,stopped=false,refunded=false,anew=false,foreign=-999,lastAnew=-999; const out=[], explained=from=>out.reduce((s,c)=>s+(c.at>=from?c.x:0),0), num=(a,x)=>x===null||x===undefined?(a.endless?Infinity:-1):x, found=(a,x)=>{(a.found??=[]).push({at:t,x});out.push({at:t,x})}; const log=m=>tr.push(`${t}m ${m}`);
  const A=Array.from({length:ri(1,3)},(_,i)=>({i,r:RATES[ri(0,2)],w:ri(1,4),S:0,lastRun:-999,hist:[[0,0]],K0:r()<.3?-ri(1,4000):0,ever:false,id:0,endless:r()<.5,plat:true,fac:1,stand:null,olds:[],ref:0,pend:[],active:r()<.5&&false,rd:null,rows:[],top:0,falls:[],seen:[],why:'',recAt:null,full:false,want:true}));
  const K=a=>a.S-a.K0, Sat=(a,x)=>{let v=0;for(const [m,s] of a.hist)if(m<=x)v=s;return v};
  const still=a=>Math.max(-1,...a.olds.filter(x=>x.till>t).map(x=>x.lim)); // FIX 24: every replaced limit works its 15 minutes, not only the last one
  const spend=(a,x)=>{ // the platform lets out what its limit allows, the replaced one for W minutes more
    if(!a.active||a.full||stopped||rest)return; const lim=Math.max(a.stand===null?(a.endless?Infinity:-1):a.stand,still(a)); const y=Math.min(x,Math.max(0,lim-K(a))); if(y>0){a.S+=y;a.hist.push([t,a.S]);log(`A${a.i} spends ${y}, truth ${a.S}`)}};
  const ok=a=>a.plat||P('factignored');
  const runs=a=>a.active&&!a.full&&!stopped&&!rest;                       // its campaigns run
  const quiet=a=>!runs(a)&&t-a.lastRun>=L;                                 // nothing of it has run for the lag, or ever
  const abs=(a,x)=>x===null||x===undefined?none(a):x, highest=a=>Math.max(P('topforgotten')?0:a.top,...limits(a).map(x=>abs(a,x)));
  // FIX 2: at a sign the account counts with the most it can have spent: the old count may have reached the highest limit since the base was made
  const sign=(a,why,top)=>{ const d=a.rd; d.sign=true; if(!P('signlow')){const h=top??Math.max(highest(a),d.C);d.B+=h;d.X=d.B+d.C} log(`A${a.i} sign of a counter that began anew: ${why}, counts as spent ${d.B+d.C}`)};
  const reading=a=>{ readings++; if(runs(a))a.lastRun=t; const C=Math.floor(K(a)/a.fac), q=quiet(a);
    // FIX 4: every reading is kept for the measures, which look at it apart from the rule
    const keep=(F,sure)=>{if(!a.rd||q&&sure){a.seen=[];a.falls=[]} a.seen.push({t,id:a.id,C,F,B0:a.rd?.B??0,H:a.rd?Math.max(highest(a),a.rd.C):0,quiet:q,sure})};
    if(!ok(a)&&!P('factread')){ const d=a.rd; if(d){ d.R=Math.max(d.R,Sat(a,t-ri(0,L))); keep(d.R,false); // not confirmed: the figures, and of the counter the two signs
        const why=P('anewunseen')||q?'':d.lastId!==a.id?'id':(P('smallunsure')?C<=d.lastC-FLOOR:C<d.lastC)?'lower':'';   // FIX 6: a lower number is a sign, by however little
        if(why||!P('unsurefigures')&&d.R>d.B+Math.max(highest(a),d.C))sign(a,why||'figures above all that base and limits allow'); refer(a,false,q,d.C,d.R,C); // FIX 29 (was FIX 7): only a fall can do that, so it is a sign, also when it stands still
        d.lastId=a.id;d.lastC=C;log(`A${a.i} read, not confirmed: figures alone ${d.R}`)} return}
    const b=a.rd,R=Math.max(b?b.R:0,Sat(a,t-ri(0,L))),still=P('basewhilerunning')?!!b&&b.C===C&&t-b.at>=L:P('baselag')?true:q; keep(R,true);
    const n={id:a.id,C,at:t,limit:a.stand===null?null:Math.floor(a.stand/a.fac),R,lastId:a.id,lastC:C,sign:b?.sign??false,B:b?.B??0}, h0=b?Math.max(highest(a),abs(a,n.limit)):0, h=b?Math.max(h0,P('countforgotten')?0:b.C):0;
    a.rd=n; if(still||!b){n.B=P('nobase')?0:R-C;n.sign=false;a.top=0}
    else{ const low=P('smallfall')?b.B:b.B+b.C-C, fig=P('nosignfigures')?b.B:R-C; n.B=Math.max(b.B,low,fig);                       // FIX 8: what counted as spent never falls
      const why=b.lastId!==a.id&&!P('nosignid')?'id':C<=b.lastC-FLOOR&&!P('nosignlower')?'lower':(P('nosignlower')||P('nosignfigures')?-1:n.B-b.B)>=FLOOR||fig-b.B>=FLOOR?'figures':null, B1=n.B;
      if(why){n.B=b.B;sign(a,why,h);n.B=Math.max(n.B,B1)} if(P('anewmoney'))n.B=0; if(P('nofigures'))n.B=Math.max(b.B,low) }
    a.top=Math.max(still||!b?0:h0,highest(a),P('countforgotten')?0:C); /* FIX 42: and the highest counter read since the base was made */ a.alien=false; // FIX 35: the highest since the base was made, also of limits that were out of work before this reading
    n.X=P('figures')?R:n.B+C; log(`A${a.i} read: counter ${C} limit ${a.stand} figures ${R} base ${n.B} -> spent ${n.X}`);
    if(b&&!q&&n.X<b.X&&!P('anewmoney')&&!P('figures'))viol('what counts as spent fell',b.X-n.X,tr); refer(a,true,q||!b,b?.C??null,R,C);
    if(b&&!q&&loss(a)>0&&a.falls.length<=signs(a)&&!P('anewmoney'))viol('a sign, and less counted than it may have spent',loss(a),tr)};
  let readings=0;
  const isSign=(a,i)=>{const x=a.seen[i],p=a.seen[i-1]; if(!p)return false; const l=a.seen.slice(0,i).filter(y=>y.sure).at(-1); return !x.quiet&&(x.id!==p.id||(x.sure?x.C<=p.C-FLOOR||l&&x.C<=l.C-FLOOR:x.C<p.C))||(x.sure?!x.quiet&&x.F-x.C-x.B0>=FLOOR:x.F>x.B0+x.H)};
  const signs=a=>a.seen.filter((x,i)=>isSign(a,i)).length;
  // FIX 27: the excuse is an amount: no more than what no reading showed (falls less the largest at each sign, less what a lower number shows, less what the figures show), and no more than by what the truth of that account is above the books
  const refer=(a,sure,q,C0,F,C)=>{ const g=isSign(a,a.seen.length-1), r0=a.ref, shown=()=>{const x=wf(a.ref-r0,a.r);if(C0!==null&&x>0)found(a,x)}; if(sure&&q){a.ref=F-C;a.pend=[];shown();return} if(g&&a.pend.length){const m=Math.max(...a.pend);a.pend.splice(a.pend.indexOf(m),1);a.ref+=m} if(sure)a.ref=Math.max(a.ref+(g?0:Math.max(0,C0-C)),F-C); a.ref=Math.min(a.ref,a.K0); shown(); if(a.rd.B<a.ref&&!P('anewmoney'))viol('less counted than the readings show that it has spent',a.ref-a.rd.B,tr) };
  const beyond=(a,strict)=>{ if(!a.rd)return Infinity; const l=Math.max(num(a,a.stand),still(a)), b=used(a)?spentOf(a):a.rd.X+(strict||a.active&&!a.full?wf(Math.max(0,l-a.rd.C),a.r):0), x=a.S+(a.full||!a.active?0:wf(Math.max(0,Math.max(num(a,a.stand),still(a))-K(a)),a.r)); return b===Infinity?0:Math.max(0,x-b)};
  const unseen=(a,strict)=>Math.min(wf(Math.max(0,a.K0-a.ref),a.r),beyond(a,strict));
  const recent=a=>(a.found??[]).reduce((s,f)=>s+(t-f.at<=W+8?f.x:0),0);
  const loss=a=>a.rd?wf(Math.max(0,a.K0-a.rd.B),a.r)+wf(Math.max(0,FLOOR*0),a.r):0;  // what a counter lost and our base does not hold
  const hidden=strict=>A.reduce((s,a)=>s+unseen(a,strict),0), anySign=()=>!P('raiseanew')&&A.some(a=>a.rd?.sign);
  // FIX 3: paused for money, and something of it ran since the newest complete reading: counts as if its limit were used up
  const used=a=>!P('usedup')&&a.full&&a.active&&a.why!=='stop'&&!!a.rd&&a.lastRun>=a.rd.at, spentOf=a=>!a.rd?0:used(a)?a.rd.B+a.rd.C+wf(Math.max(0,highest(a)-a.rd.C),a.r):a.rd.X;
  const left=()=>Math.max(0,received-A.reduce((s,a)=>s+spentOf(a),0));
  const fly=a=>a.rows.find(x=>x.state==='sending'||x.state==='unknown');
  const none=(a,asActive)=>a.endless&&!P('nullzero')?((a.active&&!a.full)||asActive?Infinity:0):0;
  const leaves=a=>{if(!a.rd||used(a))return 0;const l=stands(a);return l===null?none(a):Math.max(0,l-a.rd.C)};
  // every limit that can have been at work at any moment since the newest reading began
  const limits=a=>{ if(!a.rd)return []; const xs=[stands(a)];
    for(const x of a.rows)if(x.limit!==undefined){ if(x.state==='sending'||x.state==='unknown'){xs.push(x.limit);if(!P('wasindoubt'))xs.push(x.was,x.knew)}
        else if(x.state==='applied'){ const end=(x.endAt??x.at)+W; if(x.at>=a.rd.at||(x.endAt??x.at)>=a.rd.at)xs.push(x.limit); if(!P('replaced')&&(P('worksnow')?t<end:end>a.rd.at))xs.push(x.was,x.knew) }
        else if(x.gone!==undefined&&!P('goneforgotten')&&x.gone+W>a.rd.at)xs.push(x.limit,x.was,x.knew) } // FIX 30: in doubt and not there: it may have been at work

    return xs};
  let judged=null;
  const may=(a,asActive=false,ready=false)=>{ if(!a.rd)return none(a,asActive); if(used(a))return 0; const c=a.rd.C, xs=limits(a).map(x=>x===null?none(a,asActive):x-c);
    if(P('higher')){const f=fly(a);if(f)return Math.max(0,f.limit-c)}
    const o=ready&&!P('notwritten')&&(P('allwritten')||judged?.has(a))?a.rows.find(x=>x.state==='ready'):null; if(o&&(!P('allwritten')||o.more<=share(a)))xs.push(inUnit(c+o.more)-c); // FIX 1: of the caps not sent only those of the accounts judged before this one in the same run count
    return Math.max(0,...xs)};
  // the check before every start, going on too, reads limit and counter anew: not more than was judged
  const live=a=>P('nolivestart')||(a.stand===null?(a.endless?Infinity:0):a.stand-K(a))<=may(a,true);
  // FIX 40: an account that cannot be read now: what a limit of it that can work no more may have let out is kept from the shares of the OTHERS, else the caps do not fit and yet nobody leaves more than his share
  const gone=b=>!b.rd||ok(b)||used(b)||b.lastRun<b.rd.at&&!runs(b)||P('oldunread')?0:Math.max(0,...b.rows.flatMap(x=>{if(x.limit===undefined||x.state!=='applied'&&x.gone===undefined)return[];const e=(x.gone??x.endAt??x.at)+W;return e<=t&&e>b.rd.at?[x.was,x.knew,...(x.gone===undefined?[]:[x.limit])].map(y=>abs(b,y)===Infinity?none(b):abs(b,y)).filter(y=>y>abs(b,stands(b))).map(y=>y-b.rd.C):[]}));
  const share=a=>most(Math.floor(Math.max(0,left()-A.reduce((s,b)=>b===a?s:s+gone(b),0))*a.w/A.reduce((s,x)=>s+x.w,0)),a.r);
  const others=a=>A.reduce((s,x)=>x===a?s:s+(P('nofee')?may(x,false,true):wf(may(x,false,true),x.r)),0), room=a=>most(left()-others(a),a.r), want=a=>P('room')?share(a):Math.min(share(a),room(a));
  const fits=a=>A.reduce((s,x)=>s+wf(may(x,x===a),x.r),0)<=left();
  const sentRows=a=>a.rows.filter(x=>x.sent), low4=a=>sentRows(a).filter(x=>x.low).length>=4, all8=a=>sentRows(a).length>=8, step=(a,low)=>sentRows(a).some(x=>x.step&&x.low===low);
  const stands=a=>{const x=a.rows.filter(x=>x.limit!==undefined&&x.state==='applied'&&x.at>=a.rd.at).at(-1);return x?x.limit:a.rd.limit};
  const inUnit=x=>Math.floor(x/UNIT)*UNIT;
  // FIX 34: the accounts that are shut have room for the smallest budget only all together
  const short=()=>{ const g=A.map(x=>wf(may(x),x.r)); return A.filter((b,i)=>{ if(!b.rd||leaves(b)>=FLOOR||share(b)<FLOOR)return false; const w=Math.min(share(b),most(left()-g.reduce((s,x,j)=>j===i?s:s+x,0),b.r)); if(w<FLOOR)return true; if(!P('shutalone'))g[i]=Math.max(g[i],wf(w,b.r)); return false }) };
  const judge=a=>{ if(!a.rd)return ok(a)?{read:1}:null; if(ok(a)&&a.rd.sign&&quiet(a)&&!P('signforever'))return{read:1}; if(a.rd.sign||used(a))return null; if(ok(a)&&a.rows.some(x=>{if(x.limit===undefined||x.state!=='applied'&&x.gone===undefined)return false;const e=(x.gone??x.endAt??x.at)+W;return e<=t&&e>a.rd.at&&(P('aswritten')?x.low:[x.was,x.knew,...(x.gone===undefined?[]:[x.limit])].some(y=>num(a,y)>num(a,stands(a))||(abs(a,y)===Infinity?none(a):abs(a,y))>abs(a,stands(a))))}))return{read:1}; // FIX 25: due when a limit above the one that stands can work no more: by what the cap did, not by what it was written as
    const m=may(a),l=leaves(a),s=share(a);
    if(s<m){const must=!fits(),other=!P('other')&&short().some(b=>b!==a); if(P('lower5')&&(m-s)*20<m)return null; if(!(must||other||!step(a,true)))return null;
      if(s>=l)return null; if(all8(a)||low4(a))return must?{pause:'no place'}:null; const lim=inUnit(a.rd.C+s); if(lim<UNIT)return must?{pause:'below one unit'}:null;
      if(lim>=(stands(a)??Infinity))return must&&may(a)>s&&!a.rows.some(x=>x.state==='applied'&&t<x.at+W)?{pause:'nothing to change'}:null;
      if(!ok(a)&&!P('unsure')&&must&&!a.full)return{pause:'not confirmed',more:s,low:true}; if(!ok(a)&&a.full)return null; return{more:s,low:true,step:!must&&!other}}
    if(!ok(a)&&!P('factraise'))return null; const w=want(a),need=(l<FLOOR&&!P('shut'))||received!==a.recAt; if(w>l&&w>=FLOOR&&!fits()&&!P('raiseunfit'))return null; if(w>l&&w>=FLOOR&&(need||(!step(a,false)&&w*100>=l*105))){ if(all8(a))return null; if(P('ownnew')?a.rd.sign:anySign())return{wait:1}; if(t-a.rd.at>60)return{read:1}; if(inUnit(a.rd.C+w)<=(stands(a)??-1))return null; return{more:w,low:false,step:!need}} return null};
  const pause=(a,why)=>{if(runs(a))a.lastRun=t;a.full=true;a.fullAt=t;a.why='funds';log(`A${a.i} paused: ${why}`);return 1};
  const run=()=>{let n=0;judged=new Set;if(stopped)return 0; if(!P('noreadafterpause'))for(const a of A)if(used(a)&&t>a.lastRun&&ok(a)){reading(a);n++} for(const a of A)if(a.rd?.sign&&runs(a)&&!P('nosignpause'))n+=pause(a,'its counter began anew');
    let again; do { again=false; judged=new Set;
    if(fits())for(const a of A)if(a.full&&a.rd&&fits(a)&&(!P('full')||a.rows.some(x=>x.state==='applied'&&x.at>=a.fullAt))&&ok(a)){ if(t-a.rd.at>60)reading(a); if(!live(a)&&!P('livewaits'))reading(a); if(a.rd.sign||used(a)||!fits(a)||!live(a)||anySign())continue;a.full=false;a.why='';n++;log(`A${a.i} goes on`);if(truth()>hidden(true)+3)viol('went on above the money',truth()-hidden(true),tr)}
    const kept=A.map(a=>a.rows.map(x=>({...x}))), said=tr.length, had=n, full0=A.filter(a=>a.full).length, before=[]; // FIX 12: a pause changes what every account may get: all are judged once more
    const first=P('shutlast')?a=>share(a)<may(a)?2:0:a=>share(a)<may(a)?2:leaves(a)<FLOOR?1:0;
    for(const a of [...A].sort((x,y)=>first(y)-first(x))){ // FIX 41: after those to be lowered the shut ones
      for(const b of before)judged.add(b); before.push(a); const f=fly(a);
      if(f){if(f.state==='unknown'&&!P('doubt')&&!a.full&&!fits()&&may(a)>share(a))n+=pause(a,'in doubt');continue}
      const j=judge(a),o=a.rows.find(x=>x.state==='ready'); if(o){if(j&&j.more===o.more&&!(j.pause&&!a.full))continue; if(j&&j.pause&&j.more===o.more){n+=pause(a,j.pause);continue}o.state='cancelled';n++}
      if(!j||j.wait)continue; if(j.pause){if(!a.full&&may(a)>share(a)&&!P('nopause'))n+=pause(a,j.pause);continue} if(j.read){reading(a);n++;continue}
      const cause=P('oldcause')?`${received}:${a.rd.id}:${a.rd.C+j.more}`:`${P('samecause')?a.rd.id:a.rows.filter(x=>x.state==='applied').length}:${stands(a)}:${a.rd.C+j.more}`,top=a.rows.at(-1); if(top&&top.cause===cause&&(top.state!=='cancelled'||P('cancelled')))continue;
      a.rows.push({cause,more:j.more,low:j.low,step:j.step,rec:received,state:'ready'});n++;log(`A${a.i} ${j.low?'lower':'raise'} ${j.more} (left ${left()}, may ${may(a)}, leaves ${leaves(a)})`)}
    const now=A.filter(a=>a.full).length-full0; if(now>0&&!P('onepass')){again=true;A.forEach((a,i)=>{a.rows=kept[i]});n=had+now;tr.splice(said,tr.length,...tr.slice(said).filter(x=>!/ (lower|raise) /.test(x)))}
    } while(again); judged=null; return n};
  const truth=()=>A.reduce((s,a)=>{if(a.full||!a.active)return s;const lim=Math.max(a.stand===null?(a.endless?Infinity:-1):a.stand,still(a));return s+wf(Math.max(0,lim-K(a)),a.r)},0)-Math.max(0,received-A.reduce((s,a)=>s+a.S,0));
  const send=(doubt,restartAfter)=>{let n=0;for(const a of A){const o=a.rows.find(x=>x.state==='ready');if(!o||fly(a))continue; if(stopped){o.state=P('refused')?'refused':'cancelled';n++;continue}
      const isLow=inUnit(a.rd.C+o.more)-a.rd.C<leaves(a), lowNow=P('rowraises')?false:P('rowslow')?o.low:isLow; if(ok(a)&&lowNow!==isLow)viol('claimed as what it is not: raise or lower',0,tr); if(!lowNow&&(anySign()||!fits()&&!P('raiseunfit'))||o.more>(lowNow?share(a):want(a))){o.state='cancelled';n++;continue}
      if((all8(a)||lowNow&&low4(a))&&!P('placesonce')){o.state='cancelled';n++;continue} // FIX 45: the places are asked again at the claim
      if(!lowNow&&ok(a)&&t-a.rd.at>60&&!P('oldreading')){reading(a);n++;continue} // FIX 36: the claim asks the age of the reading again
      if(!ok(a)){if(!o.held){o.held=true;log(`A${a.i} cap ${o.more} held: not confirmed`)}continue} // the claim
      if(r()<.3)spend(a,ri(0,3000)); if(!calm&&r()<.08){flip(a);n++}
      if(!ok(a)&&!P('factclaimonly')){log(`A${a.i} cap ${o.more} back to waiting: not confirmed any more`);continue} // before each changing step
      const lim=inUnit((P('livecounter')?K(a):a.rd.C)+o.more), there=a.stand===null?(a.endless?Infinity:-1):Math.floor(a.stand/a.fac), lower=lim<there;
      if(lim===there){o.was=o.knew=stands(a);o.state='applied';o.limit=lim;o.at=t;n++;log(`A${a.i} nothing to do`);continue}
      if(!lower&&!P('raiseanyway')&&(a.rd.id!==a.id||K(a)<a.rd.C)){o.state='cancelled';log(`A${a.i} counter anew before the cap: read`);reading(a);n++;continue}
      if(P('blocked')&&(a.rd.id!==a.id||K(a)<a.rd.C)){if(lower)viol('a lowering step held back by the counter',0,tr);o.state='cancelled';n++;continue}
      if(!lower&&A.some(b=>b.rd?.sign))viol('a raise beside a sign',0,tr); if(!lower&&t-a.rd.at>60)viol('a raise on a reading older than 60 minutes',t-a.rd.at,tr); if(!lower&&!fits())viol('a raise left while the caps do not fit',0,tr);
      if(!lower&&(a.rd.id!==a.id||K(a)<a.rd.C))viol('a raise left beside a live counter that is not the one of the reading',0,tr); if(lim>inUnit(a.rd.C+o.more))viol('a limit above the counter of the reading it left with + the rest',lim-inUnit(a.rd.C+o.more),tr); // FIX 19
      const fitted=!refunded&&!anew&&A.every(x=>x.id===(x.rd?.id??x.id)&&K(x)>=(x.rd?.C??0)), before=a.stand===null?(a.endless?Infinity:-1):a.stand;
      const knew=stands(a);o.was=P('waslast')?knew:a.stand;o.knew=knew;o.limit=lim;o.at=t;o.sent=true;o.low=lowNow;if(sentRows(a).length>8||sentRows(a).filter(x=>x.low).length>4)viol('more than 8 caps a day, or 4 lowering ones',0,tr);o.state=doubt&&r()<.5?'unknown':'applied'; o.base=a.rd;o.lost=o.state==='unknown'&&r()<.5; if(!o.lost){a.olds.push({lim:before,till:t+W});a.stand=Math.floor(lim*a.fac)}n++;log(`A${a.i} ${o.state} limit ${lim}${a.fac===1?'':` which means ${a.stand}`}`);
      if(!a.plat)viol('a cap left while not confirmed',a.stand,tr); if(lower&&a.stand>before)viol('called lower and lets out more',a.stand-before,tr);
      if(o.state==='applied'){a.recAt=o.rec; if(restartAfter&&r()<.5){fell(a,K(a));a.K0=a.S;log(`A${a.i} the counter begins anew after the cap`);anew=true;lastAnew=t;a.unseen=true; if(!calm&&r()<.2)flip(a);
          const second=inUnit(K(a)+o.more); if(second<a.stand&&second>=UNIT&&!P('blocked')){ if(ok(a)){a.olds.push({lim:a.stand,till:t+W});o.was=o.was===null?null:Math.max(o.was,o.limit);a.stand=second;o.limit=second;log(`A${a.i} second step ${second}`)}else{o.state='unknown';log(`A${a.i} second step held: the change is half done`)} }}
        if(!lower&&truth()>hidden(true)+3)viol('a raise: more than there is, though the data showed it',truth()-hidden(true),tr); if(!lower&&truth()>3){const v=A.reduce((s,a)=>s+loss(a),0);if(truth()>v+3)viol('a raise: more than there is and more than the counters lost',truth()-v,tr);else{silent.n++;silent.max=Math.max(silent.max,truth())}}}} return n};
  const fell=(a,x)=>{if(x>0){a.falls.push({t,x});a.pend.push(x)}};
  const flip=a=>{a.plat=!a.plat;a.fac=a.plat?1:[1,10,.1][ri(0,2)]; log(`A${a.i} ${a.plat?'confirmed again':`not confirmed any more (one of ours is ${a.fac} there)`}`)};
  const resolve=b=>{const o=fly(b);if(!o)return; // FIX 15: a row in doubt is read back and ended, whatever happens next (it was ended in the event `doubt` alone)
        const cap=P('doubtnewest')?b.rd:o.base, lim=P('doubtnewest')?inUnit(cap.C+o.more):o.limit, there=b.stand===null?(b.endless?Infinity:-1):b.stand; // asked again: the facts it left with
        if(there===lim){o.state='applied';o.endAt=t;b.recAt=o.rec;log(`A${b.i} read back: ${lim} stands`)}
        else if(lim<there||P('repeatraise')&&(b.id===cap.id&&K(b)>=cap.C&&ok(b)&&b.plat)&&!stopped){ // FIX 10: a raising one is never asked again
          if(!ok(b)){o.state='cancelled';o.gone=t;log(`A${b.i} not there, not confirmed: ended`);return} const before=there; if(!o.low&&lim-K(b)>o.more&&lim>there)viol('a repeat lets out more than it was judged for',lim-K(b)-o.more,tr); if(lim>there)viol('a repeat raises',lim-there,tr); if(lim>o.limit)viol('a repeat is higher than what left',lim-o.limit,tr);
          b.olds.push({lim:before,till:t+W});b.stand=lim;o.limit=lim;o.at=t;o.endAt=t;o.was=there===Infinity||there<0?null:there;o.state='applied';b.recAt=o.rec;log(`A${b.i} sent again: ${lim}`);if(lim>before&&truth()>hidden(true)+3)viol('a raise asked again: more than there is',truth()-hidden(true),tr)}
        else{o.state='cancelled';o.gone=t;log(`A${b.i} not there and not to be repeated: judged anew`)}};
  const settle=()=>{for(let i=0;i<60;i++){const r0=readings,n=run();if(readings===r0){const m=run();if(m)viol('a run right after a run writes',m,tr)} if(!send(false)&&!n)break;t+=1}}; // FIX 13: measured after every run, not only when all is quiet
  for(let e=ri(5,12);e>0;e--){ const to=t+ri(3,90); // FIX 43: the minute at which an old limit can work no more is not jumped over: the reading is due then
   for(let g=0;g<20;g++){const d=A.filter(a=>a.rd).flatMap(a=>a.rows.filter(x=>x.limit!==undefined&&(x.state==='applied'||x.gone!==undefined)).map(x=>(x.gone??x.endAt??x.at)+W)).filter(x=>x>t&&x<to);if(!d.length)break;t=Math.min(...d);settle()} t=Math.max(t,to);
   for(const b of A)if(fly(b)&&r()<.5)resolve(b);const a=A[ri(0,A.length-1)],k=['fact','fact','fact','pay','pay','spend','spend','late','refund','split','stop','go','doubt','start','start','restart','newid','correct','restartafter','nolimit','regrow','regrow'][ri(0,21)];log(k);
    if(k==='pay')received+=ri(1,20)*500; if(k==='refund'){const x=ri(0,Math.max(0,received-A.reduce((s,b)=>s+b.S,0)));received-=x;if(x){refunded=true;out.push({at:t,x})}}
    if(k==='spend'||k==='late'){spend(a,ri(1,6000));if(k==='spend')reading(a)}
    if(k==='split')a.w=ri(1,6); if(k==='stop'){run();for(const b of A)if(runs(b)){b.lastRun=t;if(!P('gounjudged')){b.full=true;b.fullAt=t;b.why='stop'}}stopped=true;/* FIX 14: going on after a stop is a start: number 3 lets it, account by account */for(const b of A)for(const o of b.rows)if(o.state==='ready')o.state=P('refused')?'refused':'cancelled'} if(k==='go'){if(stopped){stopped=false;if(A.some(b=>runs(b))&&(!fits()||anySign()||A.some(b=>runs(b)&&!ok(b))))viol('went on after a stop without being judged',0,tr)}}
    if(k==='start'&&!stopped&&!a.active){ if(a.rd&&t-a.rd.at>60)reading(a); if(a.rd&&fits(a)&&!anySign()&&!a.full&&ok(a)&&live(a)&&stands(a)!==null&&a.rows.some(x=>x.state==='applied')&&t-a.rd.at<=60||P('startfirst')){a.active=true;if(a.stand===null||!a.rows.some(x=>x.state==='applied'))viol('a start without a cap of ours',0,tr);a.ever=true;log(`A${a.i} starts`);if(truth()>hidden(true)+3)viol('started above the money',truth()-hidden(true),tr)} }
    if((k==='restart'||k==='newid')&&a.stand!==null){fell(a,K(a));a.K0=a.S;if(k==='newid')a.id++;anew=true;lastAnew=t;a.unseen=true;log(`A${a.i} counter 0`)}
    if(k==='regrow'&&runs(a)&&a.stand!==null&&K(a)>0){ if(r()<.5)spend(a,1e9); fell(a,K(a));a.K0=a.S;anew=true;lastAnew=t;log(`A${a.i} counter 0`);const c=Math.max(0,a.rd.lastC*a.fac),l=Math.max(a.stand,still(a)); spend(a,l<=c||r()<.2?ri(1,6000):ri(Math.ceil(c),l)); if(r()<.5)reading(a) } // FIX 32: it falls and grows past its last value before any reading
    if(k==='correct'&&K(a)>0){const x=Math.min(K(a),ri(1,50));fell(a,x);a.K0+=x;a.unseen=true;anew=true;lastAnew=t;log(`A${a.i} counter corrected by ${x}`)}
    if(k==='fact')flip(a); if(k==='nolimit'&&!a.active&&a.stand!==null&&a.endless){/* a person takes the limit away while nothing runs */ a.stand=null;foreign=t;a.alien=true;log(`A${a.i} somebody takes the limit away`)}
    if(k==='doubt'){const z=r();if(z<.3)received+=ri(1,20)*500;else if(z<.6){const x=ri(0,Math.max(0,received-A.reduce((s,b)=>s+b.S,0)));received-=x;if(x){refunded=true;out.push({at:t,x})};log(`refund ${x}`)}else a.w=ri(1,6); run();send(true);run();if(!stopped&&!fits()&&A.some(b=>fly(b)?.state==='unknown'&&!b.full&&b.active&&may(b)>share(b)))viol('in doubt, above the money and not paused',truth(),tr);for(const b of A){const o=fly(b);if(!o)continue; if(r()<.6){t+=ri(1,70);spend(b,ri(1,4000));reading(b);if(r()<.2&&b.stand!==null){fell(b,K(b));b.K0=b.S;b.id+=ri(0,1);b.unseen=true;anew=true;lastAnew=t;log(`A${b.i} counter 0 while in doubt`)} run()}
resolve(b)}}
    if(k==='restartafter'){run();send(false,true)}
    settle(); if(!refunded&&!stopped&&truth()>A.reduce((s,a)=>s+loss(a)+recent(a),0)+3)viol('above the money by more than the counters lost, no refund',truth(),tr);
    for(const b of A)if(b.rd&&b.active){const at=Math.max(b.stand===null?(b.endless?Infinity:0):b.stand,still(b),K(b)),l=limits(b).map(x=>x===null?none(b,true):x),books=Math.max(b.rd.C,...l);if(at>books)viol('a limit is at work that the books do not know',at-books,tr)} // (b) of the rule
    if(!stopped&&truth()>hidden()+explained(t-50)+3)viol('above the money and nothing explains it',truth()-hidden(),tr);
    if(!stopped&&A.some(b=>b.rd?.sign&&ok(b)&&quiet(b)))viol('a sign stands though the account has stood still',0,tr);
    if(!stopped&&A.some(b=>signs(b)>0&&runs(b)))viol('a sign and no pause',0,tr);
    if(!refunded&&!anew&&!stopped&&A.every(b=>b.rd===null||(b.rd.id===b.id&&K(b)>=b.rd.C))&&truth()>0)viol('above the money without a refund or a new counter',truth(),tr);
    if(!stopped&&!fits()&&A.some(b=>!b.plat&&b.active&&!b.full&&leaves(b)>share(b)))viol('not confirmed, above the money and not paused',truth(),tr);
    if(!stopped){const m=run();if(m)viol('a repeat writes',m,tr)}
  }
  // everything is seen: read, an hour without spending, read twice more
  stopped=false; calm=true; for(const b of A)if(!b.plat)flip(b); for(const b of A)resolve(b); for(const b of A)reading(b); settle(); t+=16; settle(); for(const b of A)reading(b); settle(); t+=16; settle(); if(truth()>hidden()+explained(t-17)+3)viol('above the money 16 minutes after a reading',truth(),tr); for(const b of A)if(runs(b))b.lastRun=t; rest=true; for(let i=0;i<6;i++){t+=61;for(const b of A)reading(b);settle()}
  if(truth()>0)viol('above the money at the end',truth(),tr);
  for(const b of A)if(b.rd.sign||used(b))viol('a sign, or money held for a paused account, that never ends',0,tr);
  for(const b of A){const free=!all8(b)&&!low4(b)&&!A.some(x=>x!==b&&(all8(x)||low4(x))&&may(x)>share(x)); if(b.rd.X!==b.S)viol('spent is wrong after an hour of rest',Math.abs(b.rd.X-b.S),tr);
    if(free&&leaves(b)<FLOOR&&share(b)>=FLOOR+UNIT&&!(want(b)<FLOOR+UNIT&&(want(b)>=FLOOR||A.some(x=>x!==b&&share(x)<UNIT&&may(x)>0)))&&!b.full)viol('shut with money',share(b),tr); if(b.full&&fits(b))viol('paused although it fits',share(b),tr)}
}
const T0=Date.now();let n=0;for(let i=0;i<+DAYS;i++){day(+FROM+i);n++;if(Date.now()-T0>+(process.env.MS??60000))break}
console.log((PLANT||'the rule').padEnd(10),n,'days from',FROM,Date.now()-T0,'ms',JSON.stringify(bad),PLANT?'':`raises beside a counter that fell unseen: ${silent.n}, at most ${silent.max}`); if(process.env.X)for(const k in ex)console.log('\n##',k,'\n  '+ex[k].join('\n  '));
