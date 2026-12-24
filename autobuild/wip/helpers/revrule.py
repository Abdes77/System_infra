import json,re,sys
R="""**How this review is done** (rule of 24 December 2026; it stands above any "no rerun" line of the gate note, which is about the full `pnpm verify` only):
- **Run** the step's own tests yourself, and **try to break them**: plant at least one fault in the code that a test must catch, see it fail, take the fault out again (`git diff` shows nothing of it at the end).
- Follow each new or changed procedure, function, table and template entry to **all** its callers and readers in the repository, not only those the report names.
- End the report with two lists: **what you ran** (commands and results, the planted faults among them) and **what you read** (files).
"""
root=sys.argv[1] if len(sys.argv)>1 else '/home/user/System_infra'
st=json.load(open(root+'/autobuild/state.json'))['steps']
for s in json.load(open(root+'/autobuild/plan.json'))['steps']:
    if st.get(s['id'],{}).get('status')=='done': continue
    f=f"{root}/autobuild/steps/{s['id']}.md"; t=open(f).read()
    if 'How this review is done' in t: continue
    n=t.count('## For the reviewer\n')
    if n!=1: print(s['id'],'reviewer headings',n, 'review' in s); 
    if n==1: open(f,'w').write(t.replace('## For the reviewer\n','## For the reviewer\n\n'+R,1))
    elif s.get('review'): open(f,'w').write(t.rstrip('\n')+'\n\n## For the reviewer\n\n'+R)
