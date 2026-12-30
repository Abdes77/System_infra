// own model of contract section 12, from its text alone
const [,, SEEDS='20000', MODE='literal'] = process.argv;
const opt = { stopRefuses: !MODE.includes('nostop'), underReplace: MODE.includes('replace'), live: MODE.includes('live'), fix: MODE.includes('fix') };
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const RATES=[0,50000,107000], SMALL=500;
const most=(x,r)=>x<=0?0:Number(BigInt(x)*1000000n/BigInt(1000000+r));
const wf=(x,r)=>x+Number((BigInt(x)*BigInt(r)+999999n)/1000000n);
const stats={}; const ex={}; const note=(k,v,tr)=>{const s=stats[k]??={n:0,max:0};s.n++;if(v>=s.max){s.max=v} if(!ex[k]||(k.startsWith("over")||k.startsWith("...")?v>=s.max:tr.length<ex[k].length))ex[k]=[...tr]};
function day(seed){
 const r=rng(seed), R=n=>Math.floor(r()*n), pick=a=>a[R(a.length)];
 const N=2+R(2); let received=0,stopped=false,due=true,t=0; const tr=[]; const log=(m)=>tr.push(`${String(Math.floor(t/1440))}d${String(Math.floor(t%1440/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')} ${m}`);
 const A=Array.from({length:N},(_,i)=>({i,rate:pick(RATES),w:1+R(3),spent:0,read:0,readAt:0,limit:null,capRecv:null,full:false,rows:[],figDue:null,shutSince:null,sent:{}}));
 const M=()=>Math.max(0,received-A.reduce((s,a)=>s+a.read,0));
 const leaves=a=>a.limit===null?0:Math.max(0,a.limit-a.read);
 const flying=a=>a.rows.find(x=>x.state==='sending'||x.state==='unknown');
 const would=a=>{const u=flying(a);const l=Math.max(leaves(a),a.prev?Math.max(0,a.prev-a.read):0);if(!u)return l;const n=Math.max(0,u.spent+u.more-a.read);return opt.underReplace?n:Math.max(l,n)};
 const share=a=>most(Math.floor(M()*a.w/A.reduce((s,b)=>s+b.w,0)),a.rate);
 const room=a=>most(M()-A.reduce((s,b)=>b===a?s:s+wf(would(b),b.rate),0),a.rate);
 const want=a=>Math.min(share(a),room(a));
 const D=()=>Math.floor(t/1440);
 const over=()=>A.reduce((s,a)=>s+wf(leaves(a),a.rate),0)-M(); const run2=()=>A.reduce((s,a)=>s+(a.full?0:wf(leaves(a),a.rate)),0)-M();
 const cnt=(a,low)=>a.rows.filter(x=>x.sentDay===D()&&(!low||x.low)).length;
 function judge(a,daily){ // what rule 2/3 say, no open rows
  const l=leaves(a),s=share(a);
  if(s<l){ const A1=over()>0; const B=A.some(b=>b!==a&&leaves(b)<SMALL&&want(b)<SMALL&&share(b)>=SMALL);
   if(A1||B||daily){ if(cnt(a)>=8||cnt(a,true)>=4){ if(A1) return {pause:true}; return null} return {more:s,low:true} } return null }
  const w=want(a);
  if(w>l&&w>=SMALL){ const last=flying(a)?.recv??a.capRecv;
   if(l<SMALL||last!==received||(daily&&(w-l)*20>=Math.max(l,1))){ if(cnt(a)>=8)return null; if(t-a.readAt>60){return {read:true}} return {more:w,low:false} } }
  return null }
 function run(daily,first=true){ let wrote=0; if(stopped&&!opt.stopRefuses)return 0;
  const order=[...A].sort((x,y)=>(share(y)<leaves(y))-(share(x)<leaves(x)));
  for(const a of order){ if(flying(a))continue; const open=a.rows.find(x=>x.state==='ready'); const j=judge(a,daily);
   if(open){ if(j&&j.more===open.more)continue; if(!j&&opt.fix&&open.daily)continue; open.state='cancelled'; wrote++; log(`run${daily?' daily':''}: cap ${open.more} of A${a.i} cancelled (overtaken)`);
     if(open.daily&&!j) note('daily cap cancelled by an ordinary run',0,tr) }
   if(!j)continue;
   if(j.pause){ if(!a.full){a.full=true;wrote++;log(`A${a.i} paused cap_full`)} continue }
   if(j.read){ if(a.figDue===null){a.figDue=t+1+R(5); if(daily&&leaves(a)>=SMALL)a.lostDaily=true} continue }
   const cause=`${received}:${a.read}:${j.more}`; const rows=a.rows.filter(x=>x.day===D()); const top=rows[rows.length-1];
   if(top&&top.cause===cause&&top.state!=='cancelled'){ if(!a.held){a.held=true;log(`A${a.i}: cap ${j.more} wanted, key of a ${top.state} row: nothing written`)} continue }
   a.held=false; a.rows.push({day:D(),n:(top?.n??0)+1,cause,more:j.more,low:j.low,spent:a.read,recv:received,state:'ready',at:t+1+R(3),daily}); wrote++; log(`run${daily?' daily':''}: A${a.i} cap more=${j.more} ${j.low?'(lower)':''} written [recv ${received} left ${M()} leaves ${leaves(a)}]`);
  } return wrote }
 const refundAt=[]; let excessFrom=null,excessWhy='';
 const acts=['pay','pay','late','spend','spend','split','split','split','unknown'];
 let mode='ok',nextEv=1+R(20); received=pick([10000,20000,50000]); log(`start: received ${received}, `+A.map(a=>`A${a.i} fee ${a.rate/1e4}% w${a.w}`).join(', '));
 const end=1440*2+300;
 for(t=1;t<end;t++){
  if(t===nextEv&&t<1300){ nextEv=t+1+R(200); const e=pick(acts),a=pick(A);
   if(e==='pay'){const x=pick([2000,5000,10000]);received+=x;due=true;log(`payment ${x}`)}
   if(e==='refund'){const x=Math.min(received-A.reduce((s,b)=>s+b.spent,0),pick([450,2000,5000,10000]));if(x>0){received-=x;due=true;log(`refund ${x}`);}}
   if(e==='split'){a.w=1+R(6);due=true;log(`split: A${a.i} now ${a.w}`)}
   if(e==='stop'&&!stopped){stopped=true;for(const b of A)for(const x of b.rows)if(x.state==='ready')x.state='cancelled';log('stop');a.goAt=t+1+R(90); stopEnd=a.goAt}
   if(e==='unknown')mode='unknown';
   if(e==='spend'||e==='late'){ if(!stopped&&!a.full&&a.limit!==null){const x=Math.min(a.limit-a.spent,1+R(6000));if(x>0){a.spent+=x;log(`A${a.i} spends ${x}`)}}}
  }
  if(stopped&&t>=stopEnd){stopped=false;due=true;log('goes on')}
  for(const a of A){ // reading: hourly, or when due
   if((t+a.i*7)%60===0||a.figDue===t){ if(r()<0.03){a.figDue=t+5}else{ const was=a.read; a.read=a.spent;a.readAt=t;a.prev=null;a.figDue=null; if(was!==a.read)log(`A${a.i} read: spent ${a.read}`);
     // 22b: nextCaps daily:false; would it write?
     if(!flying(a)){const j=judge(a,false);const o=a.rows.find(x=>x.state==='ready'); if((j&&!(o&&o.more===j.more))||(o&&!j))due=true;
       if(a.lostDaily){a.lostDaily=false;const jd=judge(a,true); if(!j&&jd&&jd.more)note('daily 5% raise lost: reading asked with daily:false',jd.more-leaves(a),tr)} } } } }
  const daily=t%1440===120;
  if(due||daily){due=false; const kill=r()<0.1; run(daily); const again=run(daily); if(again>0)note('repeat writes',again,tr) }
  for(const a of A){ const f=flying(a);
   if(f&&t>=f.at){ if(f.state==='unknown'||f.next!=='unknown'){ if(f.next==='refused'){f.state='failed';log(`A${a.i} cap refused by the platform`);if(f.low&&!a.full){a.full=true;log(`A${a.i} paused cap_full`)}}
        else{ f.state='applied';if(a.limit!==null&&f.spent+f.more<a.limit)a.prev=Math.max(a.prev??0,a.limit);a.limit=f.spent+f.more;a.capRecv=f.recv;a.full=false;log(`A${a.i} cap applied: leaves ${leaves(a)}`)} due=true }
      else {f.state='unknown';f.at=t+30+R(300);log(`A${a.i} cap unknown`)} }
   const o=a.rows.find(x=>x.state==='ready');
   if(o&&!flying(a)&&t>=o.at){ const low=o.more<leaves(a);
     if(stopped){o.state='refused';log(`A${a.i} cap ${o.more}: claim refuses, stopped`)}
     else if(o.more>(low?share(a):want(a))){o.state='cancelled';due=true;log(`A${a.i} cap ${o.more} overtaken at claim`)}
     else {o.state='sending';o.sentDay=D();o.next=mode==='unknown'?'unknown':r()<0.01?'refused':'ok';mode='ok';o.at=t+1+R(3)} } }
  const x=stopped?0:run2(); if((stopped?0:run2())>0){ if(excessFrom===null){excessFrom=t;excessBy=x;fly=false;st=false} excessBy=Math.max(excessBy,x); fly||=A.some(a=>flying(a)?.state==='unknown'); st||=stopped; pausedAll=A.every(a=>a.full||leaves(a)===0) }
  if(((stopped?0:run2())<=0||t===end-1)&&excessFrom!==null){ note(`over the money, ${st?'under a stop':fly?'a cap unknown':'plain'}${pausedAll?' (ends paused)':''}`,t-excessFrom,tr); const k='excess amount'; note(k,excessBy,tr); excessFrom=null }
  for(const a of A){ const shut=a.full||leaves(a)<SMALL; const can=a.full?share(a)>=SMALL&&over()<=0:want(a)>=SMALL;
   const free=!A.some(b=>flying(b)||b.rows.some(z=>z.state==='ready'))&&cnt(a)<8&&cnt(a,true)<4;
   if(shut&&can&&!stopped&&free){ a.shutSince??=t; if(t-a.shutSince===75){ const top=a.rows.at(-1); note(`shut with money, ${a.full?'cap_full pause':'cap used up'}, newest row ${top?.state}`,t-a.shutSince,tr) } if(t===end-1&&t-a.shutSince>75)note(`...still shut at the end of day 3 (${a.full?'cap_full':'cap'})`,t-a.shutSince,tr) } else a.shutSince=null }
 }
}
let stopEnd=0,excessBy=0,fly=false,st=false,pausedAll=false;
const T=Date.now(); let n=0; for(let s=1;s<=+SEEDS;s++){day(s);n++; if(Date.now()-T>60000)break}
console.log(MODE,n,'runs',Date.now()-T,'ms'); console.table(stats); for(const k in ex){console.log('\n##',k);console.log(ex[k].slice(-26).join('\n'))}
