import json
S='autobuild/handoff/TIMPU1/'
def sub(t,a,b,n=1):
    assert t.count(a)==n,(a,t.count(a)); return t.replace(a,b)
t16=open('autobuild/steps/TIMPU1S16.md').read()
tail=t16[t16.index('## The made-up documents'):].replace('TIMPU1S16','TIMPU1S17')
V="changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it"
tail=sub(tail,'`tools/checks/**` stays as it is.','`tools/checks/**` stays as it is, but for the reason named under "Owns".')
open('autobuild/steps/TIMPU1S17.md','w').write(open(S+'s17.md').read()+tail)
c='autobuild/steps/timpu1-checks.mjs'; s=open(c).read()
s=sub(s,"  TIMPU1S16: {","  TIMPU1S17: { report: ['Attacks listed before any report:', 'Got around:', 'The caller decodes:', 'Clock:', \"For the owner's question:\", 'Checks changed:', 'Open: 0 high, 0 medium, not counting design gaps', 'Design gaps:', 'Rule 14:'], dec: 2 },\n  TIMPU1S16: {")
s=sub(s,"(id === 'TIMPU1S15' && f ===","((id === 'TIMPU1S15' || id === 'TIMPU1S17') && f ===")
open(c,'w').write(s)
raw=open('autobuild/plan.json').read(); p=json.loads(raw); st=p['steps']
i=next(n for n,x in enumerate(st) if x['id']=='TIMPU1S16'); s15=next(x for x in st if x['id']=='TIMPU1S15')
m=json.loads(json.dumps(st[i])); m['id']='TIMPU1S17'; m['title']='Attack on the doors S15 closed, and the clock and pictures of the caller'
m['depends_on']=['TIMPU1S15']; m['covers']=s15['covers']; m['protect']=[x for x in s15['protect'] if x not in ('docs/THREAT_MODEL.md',)]
m['why']='Security: doors closed in JavaScript only are attacked by one who did not build them; asked for by the chain session on 24 December 2026.'
for k in m['checks']: k['cmd']=k['cmd'].replace('TIMPU1S16','TIMPU1S17')
st[i]['depends_on']=['TIMPU1S17']; st.insert(i,m)
open('autobuild/plan.json','w').write(json.dumps(p,indent=2,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
f='autobuild/steps/TIMPU1S13.md'; t=open(f).read()
t=sub(t,"it corrects D12's text;","it says at least what row D12 of docs/OPEN_QUESTIONS.md on `origin/claude/chain-d-records-3` (or on main, once merged) says, never less, with the reports of TIMPU1S15 and TIMPU1S17; `The caller decodes:` from TIMPU1S17;")
t=sub(t,"and the renewed yes of 12.TIMP-11","and the renewed yes to D12, asked anew on 24 December 2026")
open(f,'w').write(t)
open('autobuild/PLAN_REVIEW.md','a').write("\nTIMPU1S17 (same day): the doors TIMPU1S15 closed in JavaScript are attacked by an agent that did not build them, the clock and the picture decoding of the caller are tightened and named. It may change only the reason in `egress-allow.json`. The owner's question D12 is asked anew by the chain session, so no step of this track writes it.\n")
