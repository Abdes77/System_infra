import json
R='/home/user/System_infra/'
f=R+'autobuild/steps/TUI19S14b.md';s=open(f).read()
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a); s=s.replace(a,b)
rep('Depends on: TUI19S14.','Depends on: TUI19S10c.')
rep('- packages/api-contract-admin/src/contract.ts: `alerts` and `alertSchema` AS THEY ARE in the tree;','- `autobuild/handoff/TUI19/alerts-resolve-contract.md`: the exact codes, params, limits and refusals of TUI08; packages/api-contract-admin/src/contract.ts: `alerts` and `alertSchema` AS THEY ARE in the tree;')
rep('The person and the note are shown only if the answer of `alerts.list` carries them.','The person and the note come with the answer of `alerts.list` as `closedBy?: { staffId, name: string | null, note }`, only for a caller with `audit.read` and only once TUI08 is in the tree: shown when present (`name` null: a staff member who no longer exists); absent on a closed alert: "closed by staff" when `params.resolvedBy` is `staff`, else that it ended by itself. While the field is not in the contract of the tree it is not read, and the report says so.')
rep('`already_resolved` and `not_allowed` in words, and the list is read again.','Every refusal of the contract file in words (422 on `note` at the field, 409 `already_resolved` and `not_allowed`, 404, 403); after a 409 the list is read again.')
rep('- with the contract in the tree: closing','- with the contract in the tree: `closedBy` present, absent and with `name` null; closing')
open(f,'w').write(s)
pf=R+'autobuild/plan.json';p=json.load(open(pf));st=p['steps']
n=next(x for x in st if x['id']=='TUI19S14b');st.remove(n)
n['depends_on']=['TUI19S10c'];i=next(k for k,x in enumerate(st) if x['id']=='TUI19S10c');n['milestone']=st[i]['milestone'];st.insert(i+1,n)
open(pf,'w').write(json.dumps(p,indent=2,ensure_ascii=False)+'\n')
print([x['id'] for x in st][12:])
