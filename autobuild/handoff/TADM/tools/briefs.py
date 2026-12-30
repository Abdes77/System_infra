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
