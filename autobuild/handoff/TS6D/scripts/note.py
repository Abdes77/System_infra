import sys,re
name,step,start,end,extra=sys.argv[1:6]
o=open(f'/tmp/claude-0/s/170312667654/scratchpad/{name}/parts.txt').read().splitlines()
rows='\n'.join('- '+' '.join(l.split()) for l in o[1:] if 'ALL-ENDED' not in l)
last={}
for l in o[1:]:
    m=re.match(r'(again-)?(\w+) exit (\d+) (\d+) s',l)
    if m: last[m[2]]=(int(m[3]),0)
assert len(last)==11 and all(v[0]==0 for v in last.values()), last
secs=sum(int(re.search(r'ALL-ENDED (\d+)',l)[1]) for l in o if 'ALL-ENDED' in l)+sum(int(re.search(r'exit \d+ (\d+) s',l)[1]) for l in o if l.startswith('again'))
t=f'''

## The full verify, run by the coordinator

Verify: exit 0

Verify time: {secs} s

In parts, once on the reviewed code (the review of this step ran first, `docs/DECISIONS.md`, line "TS6D, 30 December 2026"), commit
{o[0][:10]}, {start} to {end} UTC:

{rows}
{extra}'''
for f in (f'autobuild/reports/{step}.md',f'autobuild/reports/{step}.review.md'):
    s=open(f).read().rstrip('\n'); assert 'run by the coordinator\n\nVerify' not in s
    open(f,'w').write(s+t)
