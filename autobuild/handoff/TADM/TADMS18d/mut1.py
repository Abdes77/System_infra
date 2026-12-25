# planted faults: each must turn a test of the step red; the source is put back
import subprocess,re
S='packages/server/src/advertising/managed/deposit-store.ts'
T='packages/server/test/advertising/managed/deposit-store.test.ts'
src=open(S).read()
M=[
('an older reading is stored',"askedAt < balance.balanceReadAt) return false","false) return false"),
('claims since the reading are forgotten',"big(seenAtReading({ spentMinor, balanceMinor })),","0n * big(1) + big(seenAtReading({ spentMinor, balanceMinor })) - rows.reduce((s, r) => s + sinceReading(r, { askedAt, dated }), 0n),"),
('a claim adds nothing to seen',"if (claimed !== null) await followSeen","if (claimed === undefined) await followSeen"),
('money back is taken off although the balance may lack it',"row.state === 'done' && dated ?","row.state === 'done' ?"),
('money back is taken off by its end',"if (askedAt === null || !isOwn(row) || row.sentAt === null || row.sentAt < askedAt) return 0n;","if (askedAt === null || !isOwn(row) || row.sentAt === null) return 0n;\n  if (row.deltaMinor < 0 && row.state === 'done' && (row.endedAt ?? '') >= askedAt) return -sizeOf(row);\n  if (row.sentAt < askedAt) return 0n;"),
('a reading that overlaps money back is dated',"const dated = !overlapsBack(rows, askedAt)","const dated = overlapsBack(rows, askedAt) || true"),
('out counts what ended since',"rows: rowsAt(rows, askedAt) }","rows }"),
('money back of an overlap counts as there in out',"rows: rowsAt(rows, askedAt) }","rows: rowsAt(rows, askedAt).filter((r) => !(r.deltaMinor < 0 && r.sentAt !== null && r.sentAt >= askedAt)) }"),
('no look at the losses',"known, lies, blindSince(balance, timeZone)?.at) > 0","known, lies, blindSince(balance, timeZone)?.at) > 1e15"),
('losses without blindSince',"known, lies, blindSince(balance, timeZone)?.at)","known, lies)"),
('losses with the bare balance',"lossToReverse(known, lies,","lossToReverse(known, balanceMinor,"),
('the last suspension stays',"if (mark === null || askedAt < mark.at)","if (mark === null || askedAt > mark.at)"),
('an earlier balance ends the suspension',"goesOn(mark?.at) ? mark : null","null"),
('seen counts while suspended',"(balance?.suspendedSince !== null || ","(false || "),
('the base follows the new number',"baseMinor: base.baseMinor,","baseMinor: base.outMinor,"),
('since of a ready row',"if (!isOpen(row) && !endedSince(row, askedAt)) continue;","if (row.state === 'done' && !endedSince(row, askedAt)) continue;"),
('the claim keeps the doubt',"    balanceSinceMinor: null,\n    reads: 0,","    reads: 0,"),
('done to done moves ended_at',"row.state === 'done' && to === 'done' ? {}","row.state === 'ready' ? {}"),
('no lock on the balance',"    `insert into tenant.ads_balances (tenant_id, account_id) values","    `insert into tenant.ads_balances (tenant_id, account_id) select * from (values"),
('entry of another sign is believed',"const hasSign = (amount: number) => Math.sign(amount) === sign;","const hasSign = (amount: number) => amount !== 0 || sign === 9;"),
('unclear entry becomes a transfer',"...(input.isTransfer && row.cause","...(row.cause"),
('the outside row keeps its entry',"    state: 'failed',\n    failedHow: 'staff',\n    endedAt: now,","    state: 'done',\n    failedHow: null,\n    endedAt: now,"),
('lowerBase takes the base of later money',"const inBase = moved === null ||","const inBase = moved !== null || moved === null ||"),
]
M=[x for x in M if x[0]=='seen counts while suspended']
try:
  for name,a,b in M:
    if a not in src: print('NOT FOUND',name,flush=True); continue
    if name=='no lock on the balance':
      m=src.replace("`select 1 from tenant.ads_balances ${mine} for update`","`select 1 from tenant.ads_balances ${mine}`").replace("order by id for update`","order by id`").replace("     on conflict (tenant_id, account_id) do nothing`,\n    key,","     on conflict (tenant_id, account_id) do nothing`,\n    key,")
    else: m=src.replace(a,b,1)
    open(S,'w').write(m)
    r=subprocess.run(['pnpm','exec','vitest','run',T],capture_output=True,text=True)
    out=re.sub(r'\x1b\[[0-9;]*m','',r.stdout+r.stderr)
    f=sorted(set(re.findall(r'FAIL .*?test\.ts > (.*)',out)))
    print(('caught ' if r.returncode else 'SURVIVED '),name,'|',len(f),'|',f[:3],flush=True)
finally: open(S,'w').write(src)
