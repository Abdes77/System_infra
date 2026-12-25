import {permit} from './check.mjs';
const id=n=>`0190f300-0000-7000-8000-0000000000${n}`;
const f=(id,names,type,extra={})=>({id,names,type,...extra});
export const types=()=>[
 {id:'deal',names:['Deal','Deals','Affär','Geschäft','صفقة'],create:true,update:true,fields:[f('name',['Name'],'text'),f('stage',['Stage','Status','Fas','Phase','المرحلة'],'choice',{options:['Proposal','Qualified','Negotiation','Won','Lost','Closed Lost','Open','New'].map(s=>({id:s.toLowerCase(),names:[s]}))}),f('amount',['Amount','Belopp','Betrag'],'money'),f('cost',['Cost'],'money'),f('probability',['Probability','Sannolikhet'],'number'),f('start',['Start'],'date'),f('close',['End','Expected close'],'date'),f('note',['Note','Description'],'longText'),f('owner',['Owner'],'user'),f('company',['Company'],'reference',{targetTypeId:'company'})]},
 {id:'company',names:['Company','Companies'],create:true,update:true,fields:[f('cname',['Name'],'text'),f('city',['City'],'text'),f('phone',['Phone'],'phone'),f('parent',['Parent'],'reference',{targetTypeId:'company'})]},
];
export const labels={deal:['Acme','Bosch','Volvo','New','Roof','Acme Holding AB','Acme Deal','Big'].map((name,i)=>({id:id(40+i),name})),company:['Nordic','Bosch','Volvo','Volvo Cars'].map((name,i)=>({id:id(30+i),name})),person:['Anna Berg'].map((name,i)=>({id:id(10+i),name}))};
export const u=(record,values,type)=>({kind:'update',...(type?{type}:{}),record,values:Object.entries(values).map(([field,piece])=>({field,piece}))});
export const c=(type,values)=>({kind:'create',type,values:Object.entries(values).map(([field,piece])=>({field,piece}))});
export const labelField=t=>({deal:'name',company:'cname'}[t.id]);
export const run=(text,changes,o={})=>permit({text,lines:(o.typed??text).split(/[\n\r\u2028\u2029]/).filter(x=>x.trim()),answer:{changes},schema:types(),labels:o.labels??labels,place:o.place??{},labelField});

import {readPermit,namesIn,nameKey,foldName} from './permit.ts';
export const alone=(text,changes,o={})=>{const answer={changes},w={typed:[text],place:o.place??{},schema:{types:types()}};const L=o.labels??labels;const names=new Map(namesIn(answer,w).map(({of,name})=>{const e=(L[of]??[]).filter(l=>foldName(l.name)===foldName(name));return[nameKey(of,name),e.length===1?{kind:'one',id:e[0].id}:e.length?{kind:'unclear'}:{kind:'none'}]}));return{permit:readPermit(answer,{...w,names}),why:['TAS8 alone']}};
