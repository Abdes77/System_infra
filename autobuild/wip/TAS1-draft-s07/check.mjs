import { namesIn, readPermit, foldName, nameKey } from './permit.ts';
// ---- word lists (en sv de ar); an entry may be several words
export const LISTS={
 // changes nothing: a request, politeness, an article
 filler:['please','pls','thanks','thank you','can you','could you','would you','kindly','just','now','also','set','change','update','make','move','put','mark','save it','update it','record','field','value','the','a','an',
  'tack','snälla','kan du','sätt','ändra','byt','uppdatera','gör','flytta','lägg','nu','också','även','vänligen','fältet','posten','en','ett',
  'bitte','danke','kannst du','könntest du','setze','setz','setzen','ändere','ändern','änder','stelle','stell','stellen','aktualisiere','aktualisieren','trage','trag','eintragen','jetzt','auch','feld','der','die','das','den','dem','ein','eine','einen','anpassen',
  'من فضلك','لو سمحت','رجاء','شكرا','هل يمكنك','غير','غيّر','عدل','عدّل','حدث','حدّث','اجعل','ضع','الآن','أيضا','حقل','قيمة'],
 and:['and','och','und','sowie','و'],
 both:['both','båda','beide'],
 value:['to','is','are','as','=',':','should be','till','är','ska vara','som','auf','ist','sind','als','soll sein','إلى','الى','هو','هي'],
 of:['of','for','on','in','at','för','på','av','i','hos','von','für','bei','im','in','der','des','ل','في','على','من'],
 create:['create','add','new','skapa','ny','nytt','nya','lägg till','lägg upp','erstelle','erstell','erstellen','anlegen','neu','neue','neuer','neues','neuen','أنشئ','انشئ','أضف','اضف','جديد','جديدة'],
 with:['with','med','mit','مع'],
 label:['called','named','kallad','som heter','med namnet','namens','mit dem namen','باسم','اسمه','اسمها'],
 this:['this','this one','denna','detta','den här','det här','diese','dieser','dieses','diesen','diesem','هذا','هذه'],
 deny:['not','cannot','never','no','without','unless','instead of','except','dont','doesnt','didnt','cant','wont','shouldnt','isnt','havent','if','when','until','wait','forget','ignore','undo','cancel',
  'inte','aldrig','ej','nej','inget','ingen','inga','utan','utom','förutom','om','ifall','när','vänta','glöm','ångra','strunta',
  'nicht','nie','niemals','nein','nee','ohne','außer','ausser','statt','wenn','falls','sobald','warte','vergiss',
  'لا','ليس','ليست','لم','لن','بدون','أبدا','إلا','إذا','اذا','لو','عندما','انتظر'],
};
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const W='\\p{L}\\p{M}\\p{N}';
const word=(n)=>new RegExp(`(?<![${W}])${esc(n)}(?![${W}])`,'giu');
const DENY=[...LISTS.deny.map(word),/(?<![\p{L}\p{M}\p{N}])(\p{L}+n['’]t|kein\p{L}*)(?![\p{L}\p{M}\p{N}])/iu];
export function quoted(text){const out=[];const st=[];
 for(let i=0;i<text.length;i++){const c=text[i];if(!/["“”„«»‹›'‘’]/.test(c))continue;const b=text[i-1]??' ',a=text[i+1]??' ';
  if(/['‘’]/.test(c)&&/[\p{L}\p{N}]/u.test(b)&&/[\p{L}\p{N}]/u.test(a))continue;
  const free=/[\s(\[{"“„«‹'‘:]/.test(b);if(free&&(!/\s/.test(a)||st.length===0))st.push(i);else if(st.length)out.push([st.pop()+1,i]);}
 for(const i of st)out.push([i+1,text.length]);return out;}
const all=(l,n)=>[...l.matchAll(word(n))].map(m=>[m.index,m.index+m[0].length]);
// where a piece stands: whole words, exactly once
const span=(l,p)=>{const out=[];const w=p.trim();if(!w)return null;for(let i=l.indexOf(w);i>=0;i=l.indexOf(w,i+1)){const b=l[i-1]??' ',a=l[i+w.length]??' ';
 if((/[\p{L}\p{M}\p{N}]/u.test(w[0])&&/[\p{L}\p{M}\p{N}]/u.test(b))||(/[\p{L}\p{M}\p{N}]/u.test(w.at(-1))&&/[\p{L}\p{M}\p{N}]/u.test(a)))continue;out.push([i,i+w.length])}return out.length===1?out[0]:out.length?'twice':null};
const TEXT=new Set(['text','longText']);
const OK_PUNCT=/^[\s.,;:!="“”„«»‹›'‘’()–—-]$/u;
/** Why line `l` gives nothing; null when it is clear. ctx: {schema, typeOf(change), labelOf(change)->label of target type list...} */
export function lineSays(l,answer,ctx){
 const {schema,labels,place,longer}=ctx;
 const T=c=>ctx.typeOf(c);
 const inLine=c=>[c.type,c.record==='this'?undefined:c.record,...c.values.map(v=>v.piece)].filter(x=>x!==undefined).every(p=>span(l,p));
 const cs=answer.changes.filter(inLine);
 if(!cs.length)return 'no change stands here';
 const kinds=new Set(cs.map(c=>c.kind));
 if(kinds.size>1)return 'a create and an update in one line';
 const kind=cs[0].kind;
 if(kind==='create'&&cs.length>1)return 'two creates in one line';
 const vk=c=>JSON.stringify([T(c)?.id,...c.values.map(v=>[v.field,v.piece]).sort()]);
 if(new Set(cs.map(vk)).size>1)return 'different values for two records';
 const c=cs[0],type=T(c);if(!type)return 'no type';
 const fieldOf=n=>type.fields.find(f=>f.id===n)??type.fields.find(f=>f.names.some(x=>foldName(x)===foldName(n)));
 const vals=c.values.map(v=>({...v,f:fieldOf(v.field)}));if(vals.some(v=>!v.f))return 'no field';
 // 8: record and reference of one type
 if(kind==='update'&&vals.some(v=>v.f.type==='reference'&&v.f.targetTypeId===type.id))return 'a reference of the record\'s own type';
 // marks
 const mark=new Array(l.length).fill(null);const items=[];
 const put=(s,it)=>{for(let i=s[0];i<s[1];i++)if(mark[i])return false;for(let i=s[0];i<s[1];i++)mark[i]=it;it.s=s;items.push(it);return true};
 const pieces=new Map();
 for(const x of cs)if(x.record!==undefined&&x.record!=='this')pieces.set('r'+x.record,{k:'rec',p:x.record});
 for(const v of vals)pieces.set('v'+v.f.id,{k:'val',p:v.piece,v});
 for(const it of [...pieces.values()].sort((a,b)=>b.p.length-a.p.length)){const s=span(l,it.p);if(!s||s==='twice')return `"${it.p}" stands ${s?'twice':'nowhere'}`;if(!put(s,it))return `"${it.p}" shares words`;
  if(it.k==='rec'){const m=/^['’]s(?![\p{L}\p{N}])/u.exec(l.slice(s[1]));if(m)put([s[1],s[1]+m[0].length],{k:'poss'})}}
 // names and words, longest first; a word may play several parts
 const roles=new Map();const role=(n,k,x)=>{const key=foldName(n);(roles.get(key)??roles.set(key,[]).get(key)).push({k,...x})};
 for(const n of type.names)role(n,'type');
 for(const v of vals)for(const n of v.f.names)role(n,'field',{f:v.f.id});
 if(kind==='create')for(const n of LISTS.create)role(n,'create');
 if(kind==='create')for(const n of LISTS.label)role(n,'label');
 if(kind==='create')for(const n of LISTS.with)role(n,'f');
 if(cs.some(x=>x.record==='this'))for(const n of LISTS.this)role(n,'this');
 for(const n of LISTS.filler)role(n,'f');for(const n of LISTS.and)role(n,'and');
 if(cs.length>1)for(const n of LISTS.both)role(n,'f');
 for(const n of LISTS.value)role(n,'to');role(':','f');for(const n of LISTS.of)role(n,'of');
 for(const [n,rs] of [...roles].sort((a,b)=>b[0].length-a[0].length))for(const s of n==='='||n===':'?[...l].flatMap((x,i)=>x===n?[[i,i+1]]:[]):all(l,n)){if(mark.slice(s[0],s[1]).some(Boolean))continue;put(s,{k:'w',n,rs})}
 for(const it of [...items])if(it.k==='w'&&it.rs.some(r=>r.k==='type')){const m=/^['’]s(?![\p{L}\p{N}])/u.exec(l.slice(it.s[1]));if(m)put([it.s[1],it.s[1]+m[0].length],{k:'poss'})}
 for(let i=0;i<l.length;i++)if(!mark[i]&&!OK_PUNCT.test(l[i])){const m=new RegExp(`[${W}]*`,'uy');m.lastIndex=i;const w=m.exec(l)[0]||l[i];return `unknown word: ${w}`}
 // a dash that touches something is part of a word nobody read
 for(let i=0;i<l.length;i++)if(!mark[i]&&/[–—-]/.test(l[i])&&!(/\s/.test(l[i-1]??' ')&&/\s/.test(l[i+1]??' ')))return 'a dash at a word';
 items.sort((a,b)=>a.s[0]-b.s[0]);
 const is=(it,k)=>it?.k==='w'&&it.rs.some(r=>r.k===k);
 const stop=(a,b)=>/[.,;!]/.test(l.slice(a.s[1],b.s[0])); // a mark between two neighbours
 const recs=items.filter(i=>i.k==='rec');
 if(kind==='create'&&!items.some(i=>is(i,'create')))return 'a create without a creating word';
 // an ordinary word as a name
 for(const x of cs)if(x.record!==undefined&&x.record!=='this'){const lab=ctx.labelOf(x);const w=x.record.trim();
  if(!/\s/.test(w)&&lab!==undefined&&lab.trim()!==w)return `one-word name in another case: ${w}`;
  if(w.split(/\s+/).every(p=>roles.has(foldName(p))||LISTS.create.includes(foldName(p))||LISTS.this.includes(foldName(p))||schema.some(t=>[...t.names,...t.fields.flatMap(f=>[...f.names,...(f.options??[]).flatMap(o=>o.names)])].some(n=>foldName(n)===foldName(p)))))return `a name of ordinary words: ${w}`}
 for(const v of vals)if(['reference','user'].includes(v.f.type)){const lab=ctx.nameOf(v);const w=v.piece.trim();if(!/\s/.test(w)&&lab!==undefined&&lab.trim()!==w)return `one-word name in another case: ${w}`}
 // connectors stand where they mean what we read
 const back=(i,ok)=>{let j=i-1;while(j>=0&&!stop(items[j],items[j+1])&&ok(items[j]))j--;return j>=0&&!stop(items[j],items[j+1])?items[j]:null};
 const labelField=type.fields.find(f=>f.id===ctx.labelField(type));
 for(const v of vals){
  const i=items.findIndex(x=>x.v===v);
  // directly before the value: its own field name, over "to", filler and marks
  const seen=[];const skip=x=>{if(x.k==='w'&&x.rs.some(r=>['to','f'].includes(r.k))&&!x.rs.some(r=>r.k==='field')){seen.push(x);return true}return false};
  const p=back(i,skip);
  let named=p&&p.k==='w'&&p.rs.some(r=>r.k==='field'&&r.f===v.f.id);
  const pointed=seen.some(x=>is(x,'to'))||(i>0&&items[i-1].k==='w'&&items[i-1].n==='på')||(i>0&&items[i-1].n===':');
  // one value only: the record may stand between the field and the value
  if(!named&&vals.length===1&&kind==='update'&&(p?.k==='rec'||p?.k==='poss'||p&&is(p,'type')||p&&is(p,'this'))&&pointed){
   let j=items.indexOf(p);const ok=x=>x.k==='rec'||x.k==='poss'||is(x,'type')||is(x,'this')||is(x,'of')||is(x,'and')||is(x,'f');
   while(j>=0&&ok(items[j])&&!stop(items[j],items[j+1])&&!items[j].rs?.some(r=>r.k==='field'&&r.f===v.f.id))j--;
   const q=items[j];named=!!q&&!stop(q,items[j+1])&&q.k==='w'&&q.rs.some(r=>r.k==='field'&&r.f===v.f.id)}
  // the label of a new record: after its type, a creating word or "called"
  if(!named&&kind==='create'&&labelField&&v.f.id===labelField.id&&p&&(is(p,'type')||is(p,'label')))named=true;
  if(!named&&v.f.type==='choice'){
   const n=type.fields.filter(f=>(f.options??[]).some(o=>o.names.some(x=>foldName(x)===foldName(v.piece)))).length;
   const after=items[i+1]&&!stop(items[i],items[i+1])&&items[i+1].k==='w'&&items[i+1].rs.some(r=>r.k==='field'&&r.f===v.f.id);
   if(n===1&&(pointed||after)&&!(p&&p.k==='w'&&p.rs.some(r=>r.k==='field')))named=true}
  if(!named)return `"${v.piece}" without its own field name before it`;
  if(TEXT.has(v.f.type)){if(LISTS.value.some(n=>new RegExp(`^${esc(n)}(?![${W}])`,'iu').test(v.piece.trim())))return `a text that begins with "to"`;if(type.fields.some(f=>f.names.some(n=>all(v.piece,n).length)))return 'a text that holds the name of a field';const rest=l.slice(items[i].s[1]);const nx=items[i+1],nn=items[i+2];const goesOn=nx&&!stop(items[i],nx)&&(is(nx,'and')||nx.k==='w'&&LISTS.with.includes(foldName(nx.n)))&&nn&&nn.k==='w'&&nn.rs.some(r=>r.k==='field');if(!goesOn&&!/^["“”»›'’)]*\s*(?:$|[.,;!])/u.test(rest)&&!(/^["“”»›'’)]*\s*(?:please|pls|thanks|tack|bitte|danke)[.!]*$/iu.test(rest)))return `a text that may go on: "${v.piece}"`}
 }
 for(const [i,x] of items.entries())if(x.k==='w'){const only=k=>x.rs.every(r=>r.k===k);
  const nextOf=(ok)=>{let j=i+1;while(j<items.length&&ok(items[j]))j++;return items[j]};
  if(only('to')){const n=nextOf(y=>y.k==='w'&&y.rs.some(r=>['f','to'].includes(r.k))&&!y.rs.some(r=>r.k==='field'));if(!n||(n.k!=='val'))return `"${x.n}" before no value`}
  if(x.rs.every(r=>r.k==='of')||(x.rs.some(r=>r.k==='of')&&!x.rs.some(r=>['to','f'].includes(r.k)))){const n=nextOf(y=>is(y,'f')&&!is(y,'field'));const choice=x.n==='på'&&n?.k==='val'&&n.v.f.type==='choice';if(!n||!(n.k==='rec'||is(n,'type')||is(n,'this')||choice))return `"${x.n}" before no record`}
  if(x.rs.every(r=>r.k==='type')&&kind==='update'){const near=y=>y&&(y.k==='rec'||is(y,'this')||is(y,'of')||is(y,'and'));let a=nextOf(y=>is(y,'f')||is(y,'and'));let b=items[i-1];if(!(a?.k==='rec'||b?.k==='rec'||b?.k==='poss'||is(b,'this')))return `the type "${x.n}" beside no record`}
 }
 return null;
}
const same=(a,b)=>{const k=({used,values,...r})=>JSON.stringify([r,[...values].sort((x,y)=>x.fieldId<y.fieldId?-1:1)]);return k(a)===k(b)};
/** labels: {typeId|person:[{id,name}]}; readable: fields the user may read by type (for equal names in two types) */
export function permit({lines,text,answer,schema,place={},labels,hidden=[],labelField}){
 const why=[];const no=w=>({permit:null,why:[...why,w]});
 if(DENY.some(r=>{r.lastIndex=0;return r.test(text.replace(/لو سمحت/g,' '))}))return no('a denying word in the message');
 if(/[?\u061f\uff1f]/.test(text))return no('a question mark in the message');
 for(const L of text.split(/[\n\r\u2028\u2029]/))if(/[:：]\s*$/.test(L)&&L.trim())return no('a line that ends in a colon');
 const words={typed:lines,place,schema:{types:schema}};
 const wanted=namesIn(answer,words);
 const look=(of,name)=>(labels[of]??[]).filter(l=>foldName(l.name)===foldName(name));
 // equal names in two types: with no type named, one counts only when it has the fields and options
 const names=new Map(wanted.map(({of,name})=>{const eq=look(of,name);return [nameKey(of,name),eq.length===1?{kind:'one',id:eq[0].id}:eq.length?{kind:'unclear'}:{kind:'none'}]}));
 const untyped=answer.changes.filter(c=>c.record!==undefined&&c.record!=='this'&&c.type===undefined);
 const has=(t,c)=>c.values.every(v=>(t.readable??t.fields).some(f=>(f.id===v.field||f.names.some(n=>foldName(n)===foldName(v.field))||schema.some(s=>s.fields.some(g=>g.id===v.field&&g.names.some(n=>f.names.some(m=>foldName(m)===foldName(n))))))&&(f.type!=='choice'||(f.options??[]).some(o=>o.names.some(n=>foldName(n)===foldName(v.piece))))));
 for(const c of untyped)for(const t of schema)if(!has(t,c)&&!answer.changes.some(d=>d!==c&&d.record!==undefined&&foldName(d.record)===foldName(c.record)))names.set(nameKey(t.id,c.record),{kind:'none'});
 for(const h of hidden)for(const c of answer.changes)if(c.record)names.set(nameKey(h.id,c.record),{kind:'none'});
 const opts={place,schema:{types:[...schema,...hidden]},names};
 const typeOf=c=>c.type!==undefined?schema.find(t=>t.names.some(n=>foldName(n)===foldName(c.type))):c.record==='this'?schema.find(t=>t.id===place.typeId):schema.find(t=>names.get(nameKey(t.id,c.record??''))?.kind==='one');
 // 10 and 9
 const news=answer.changes.filter(c=>c.kind==='create').flatMap(c=>{const t=typeOf(c);const lf=t&&labelField(t);return c.values.filter(v=>{const f=t?.fields.find(f=>f.id===v.field||f.names.some(n=>foldName(n)===foldName(v.field)));return f&&f.id===lf}).map(v=>({t,name:foldName(v.piece),c}))});
 for(const n of news){if(look(n.t.id,n.name).length)return no(`a ${n.t.names[0]} of that name is there: ${n.name}`);
  for(const c of answer.changes)if(c!==n.c&&(foldName(c.record??'')===n.name||(c.values??[]).some(v=>foldName(v.piece)===n.name)))return no(`the name of a new record: ${n.name}`)}
 const ctx={schema,labels,place,typeOf,labelField,labelOf:c=>look(typeOf(c)?.id,c.record)[0]?.name,nameOf:v=>look(v.f.type==='user'?'person':v.f.targetTypeId,v.piece)[0]?.name};
 const norm=s=>s.replace(/\s+/g,' ').trim().toLowerCase();
 const longerIn=(l)=>wanted.some(({of,name})=>(labels[of]??[]).some(x=>norm(x.name)!==norm(name)&&norm(x.name).includes(norm(name))&&norm(l).includes(norm(x.name))));
 const qs=quoted(text);
 const isQuoted=l=>{const at=text.indexOf(l),end=at+l.length;return qs.map(([x,y])=>text.slice(Math.max(x,at),Math.min(y,end))).some(q=>q&&answer.changes.some(({values})=>{let r=q;for(const {piece} of values){if(!q.includes(piece))return false;r=r.replaceAll(piece,' ')}return values.length>0&&/[\p{L}\p{N}]/u.test(r)}))};
 const EN={this:'this',filler:'the'};
 // TAS8 knows `this` and filler in English only: words of the lists that are no part of a piece are given to it in English
 const english=l=>{const held=answer.changes.flatMap(c=>[c.type,c.record==='this'?undefined:c.record,...c.values.map(v=>v.piece)].filter(x=>x!==undefined).map(v=>span(l,v))).filter(s=>Array.isArray(s));
  const reps=[...LISTS.this.map(n=>[n,'this']),...LISTS.with.map(n=>[n,'with']),...LISTS.both.map(n=>[n,'the']),...[...LISTS.filler,...LISTS.and,...LISTS.value.filter(x=>!/[=:]/.test(x)),...LISTS.of].map(n=>[n,'the'])].sort((a,b)=>b[0].length-a[0].length);
  const names=schema.flatMap(t=>[{names:t.names},...t.fields]).flatMap(f=>f.names).flatMap(n=>all(l,n));
  const cut=[];for(const [n,e] of reps)for(const s of all(l,n))if(![...held,...names,...cut.map(x=>x[0])].some(h=>s[0]<h[1]&&h[0]<s[1]))cut.push([s,e]);
  return cut.sort((a,b)=>b[0][0]-a[0][0]).reduce((t,[s,e])=>t.slice(0,s[0])+e+t.slice(s[1]),l)};
 const given=lines.map(english);
 const first=readPermit(answer,{...opts,typed:given});if(!first){why.push('readPermit: none')}
 const kept=(first?.changes??[]).filter(e=>lines.some((l,i)=>{
  const s=lineSays(l,answer,ctx);if(s){why.push(s);return false}
  if(longerIn(l)){why.push('a longer name');return false}
  if(isQuoted(l)){why.push('quoted');return false}
  const p=readPermit(answer,{...opts,typed:[given[i]]});if(!p?.changes.some(x=>same(x,e))){why.push('readPermit: line');return false}
  return true}));
 if(!first)for(const l of lines){const s=lineSays(l,answer,ctx);if(s)why.push(s)}
 return {permit:kept.length?{source:'words',changes:kept}:null,why:[...new Set(why)]};
}
