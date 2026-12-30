def add(step, lines):
    f=f'autobuild/steps/{step}.md'; t=open(f).read().rstrip('\n')
    if '## From steps that were built before' not in t: t+='\n\n## From steps that were built before\n'
    t+='\n'+'\n'.join('- '+l for l in lines if l not in t)+'\n'
    open(f,'w').write(t)
add('TADMS19b',[
 "TADMS25b (review): ask `managedSpendingRefusal()` (`managed/spending-gate.ts`, also from `@erp/server`) under the locks at each claim and keep no answer; null: the money may go. The code `no_invoice_comparison` is in `REFUSALS`.",
 "TADMS25b (review): in a test `registerInvoiceComparison('stand-in')`, then `resetInvoiceComparisonForTests()` from the module's path. Such a helper lives only under `packages/*/test/**`; anywhere under `src` the test `production code registers no comparison` is red, rightly.",
])
add('TADMS26',[
 "TADMS26c (review): `accountRowOf` needs the row of `tenant.ads_account_requests` or of `ads_closed_accounts()`: `accounts.list` reads it per customer, not from slots and tasks alone. `AccountFacts.currency` is the account's own currency, not today's budget; for a request without an account it is the budget's.",
 "TADMS26c (review): a closed account without a customer goes in with `tenant: null`, unless the request has the same `externalId`. Give the open tasks of this very account only: they decide who is waited for in every state but `waiting`.",
 "TADMS26c (review): of two stops an unknown one hides `funds`: name each cause that is known. `accounts.request` on a waiting request still does something (`wanted_by` becomes `asked`), while the view says `done`: open the action there if staff shall use it.",
 "TADMS26c: `AccountDetailFacts.money.freeMinor` is null when a figure is unknown; `freeMinor()` answers 0 then, and that 0 is not passed on. `changed` of a task is added here, in `views.ts` too.",
])
add('TADMS27',[
 "TADMS26c (review): each `DepositRowFact` needs `currency`; `AccountMoneyFacts.currency` is the one `readAccount` answers, the account's own where there is no deposit. For `writeOffSpent` ask `writeOffReading` first for its day, as `writeOff` does.",
 "TADMS26c (review): `mayTake` and `no_entry` are added here, in `money-views.ts` too. `settle.mayFrom` is the first instant for any word; \"failed\" may be possible only later. `mayMoney` for `writeOff`, `settle` and `back` is `advertising.money` alone.",
 "TADMS26c (review): a deposit in doubt is shown as waiting for staff from its first moment, while the server looks for a day and no word is taken for five; the text of `twin_open` names another movement also where there is none: write the new text here.",
])
f='autobuild/specs/TADM2/SPEC.md'; t=open(f).read()
o="offered only on a line that holds `tax_unusual` (an accepted\n  line without tax would set a rate of 0)."
n="offered only on a line that holds `tax_unusual` (an accepted\n  line without tax would set a rate of 0), and the procedure itself answers `refused` for a line without it: `acceptTax` takes any line with a rate.\n  The view gets `expected` as the comparison had it, and a name for `setBy` and `acceptedBy` also of staff who are gone: without one the whole list throws."
assert o in t; open(f,'w').write(t.replace(o,n))
f='autobuild/specs/TADM2/SPEC.md'; t=open(f).read()
o="**Q41.1295 TADY's alarms.**"
n=o+" (Main since 30 December 2026: TADY tells staff itself, `funds/tell-staff.ts` with the alerts `ads_funds_alarm` and\n`ads_funds_stranger`, counted in `platform.ads_alarms` under the platform `stripe`; `setFundsAlarm` has one listener. So this step first decides whether tasks are\nstill needed; if so the listener does both, and TADY's code `invoice_mismatch` gets another name than our task of that name.)"
assert o in t; open(f,'w').write(t.replace(o,n,1))

import json
M='packages/server/src/advertising/managed/'
def own(step, line):
    f=f'autobuild/steps/{step}.md'; t=open(f).read()
    i=t.index('\n## Owns\n'); j=t.index('\n## ',i+8)
    if line in t[i:j]: return
    open(f,'w').write(t[:j].rstrip('\n')+'\n- '+line+'\n'+t[j:])
own('TADMS23a', f'`{M}request.ts` (one function each that notes, under the lock of the request, that step (4) began and when a closing was first sent; within one leaving neither is moved once it stands, a cancelled leaving clears `close_tried_since`)')
own('TADMS23a', f'`{M}deposit-store.ts` (one function that notes `closed_at` of the balance row; closing a TikTok account calls it)')
own('TADMS26', f'`{M}deposit-store.ts` (one function that notes `closed_by_hand_at`), `{M}request.ts` (one function that notes `extra_ready_at`)')
own('TADMS27', f'`{M}deposit-store.ts` (one read of the rows as the views want them, under the order of `readAccount`; one function that notes `back_asked_at` and `back_asked_minor`, unless TADMS21 built it), `packages/server-admin/src/advertising/{{money-views,views}}.ts` (`mayTake`, the texts of `twin_open` and `no_entry`)')
add('TADMS23a',[
 "TADMS06c (review): this step closes the first account: it writes `closed_at` of the balance row. Without it `blindSince` counts no word of staff and no failed look, and what TikTok keeps is never written off.",
 "TADMS06c (review): `money.depositEnded` is the last `endedAt` of the rows whose cause is not `loss`, as `leftAtMostOf` has it; else a write-off would ask for one more reading. After `end` the job of leaving sends nothing: LinkedIn's `do: 'close'` on day 35 is sent by TADMS24b alone.",
])
add('TADMS23b',["TADMS06c (review): use the function of TADMS23a for `closed_at` of the balance row in `force`, in the closing transaction and for a tenant that billing closed.",
 "TADM merge of TADY (review): a deletion now settles prepaid advertising money after it asked for money at the platforms, and every deposit not refused for certain counts as such money until this step: check that the two fit, else no deletion pays back the prepaid money of a tenant that ever deposited."])
add('TADMS26',["TADMS06c (review): `spendingRefused` of each account's facts is what `managedSpendingRefusal()` answered for the top of the same answer."])
add('TADMS27',["TADMS06c (review): a row of the views wants `tenantId`, `currency`, `balanceBeforeMinor`, `createdAt`, `nextLookAt`, `note` and `error`, which `readAccount` does not give. `spendingRefused` of each account's facts is what `managedSpendingRefusal()` answered for the top of the same answer. In `deposits.list` ask `writeOffReading` (by `staff`) first, then the spending through its day; the free amount is null while one figure is unknown, not the 0 of `freeMinor`."])
add('TADMS20c',["TADMS06c (review): one read in `deposit-store.ts` gives the doubt of an open row, `balance_minor` included, and one write notes a look (`reads`, `last_complete_at`, `looked_at`, `paused_seconds`); no other file names these columns."])
add('TADMS19b',["TADMS06c (review): `claimRow` does not ask `managedSpendingRefusal()`; the claim of a deposit in has to, under the locks."])
r=open('autobuild/reports/TADMS06c.md').read() if __import__('os').path.exists('autobuild/reports/TADMS06c.md') else open('autobuild/handoff/TADM/06c/TADMS06c.md').read()
i=r.index('For TADMS01:'); part=r[i:].split('\n\n')[0]
add('TADMS01',['TADMS06c: '+l[2:] for l in part.split('\n') if l.startswith('- ')])
p=json.load(open('autobuild/plan.json')); s=next(x for x in p['steps'] if x['id']=='TADMS06c')
for c in s['checks']:
    if c['cmd'].endswith('verified TADMS06c'): c['cmd']=c['cmd'].replace('TADMS06c','TADMS25b')
raw=open('autobuild/plan.json').read(); ind=next(n for n in (1,2,4) if raw.startswith('{\n'+' '*n+'"'))
open('autobuild/plan.json','w').write(json.dumps(p,indent=ind,ensure_ascii=False)+('\n' if raw.endswith('\n') else ''))
