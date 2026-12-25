# Resolves merge 5 (main d4c2ca2bc) in the current directory, after `git merge --no-ff --no-commit`
# with rename detection off. Asserts every place, so a moved main stops it.
import re,subprocess
def rd(p): return open(p,encoding='utf8').read()
def wr(p,s): open(p,'w',encoding='utf8').write(s)
def show(r,p): return subprocess.run(['git','show',f'{r}:{p}'],capture_output=True,text=True,check=True).stdout
H=re.compile(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',re.S)
def res(p,fn):
    s=rd(p); i=[0]
    assert '<<<<<<<' in s,('no conflict',p)
    def r(m): i[0]+=1; return fn(i[0],m[1],m[2])
    s=H.sub(r,s); assert '<<<<<<<' not in s and '>>>>>>>' not in s,p; wr(p,s); print(p,i[0])
def rep(s,prs,p=''):
    for a,b in prs:
        assert s.count(a)==1,(p,a[:80],s.count(a)); s=s.replace(a,b)
    return s
def sub(p,prs): wr(p,rep(rd(p),prs,p))
both=lambda i,o,t:t+o
for p in ['autobuild/kpi.json','tools/contract-frozen.json']: res(p,lambda i,o,t:t)
for p in ['docs/KPI_LOG.md','packages/db/src/tenant-tables.ts']: res(p,both)
sect=lambda i,o,t:t.rstrip('\n')+'\n\n'+named(o) if o.startswith('## ') else t+named(o)

res('packages/db/test/tenant-rows.ts',lambda i,o,t:t+'    },\n  }),\n'+o)
OLD=['packages/server/test/isolation/part-15.test.ts','packages/permissions/test/matrix/part-15.test.ts']
NEW=[p.replace('part-15.','part-15-documents.') for p in OLD]
# Both sides made a file of the same name: main's keeps it, this track's gets one of its own.
for a,b in zip(OLD,NEW):
    wr(b,show('HEAD',a)); wr(a,show('MERGE_HEAD',a))
def named(o):
    for a,b in zip(OLD,NEW): o=o.replace(a,b)
    return o
for p in ['docs/ARCHITECTURE.md','docs/BUILD_REPORT.md','docs/RUNBOOK.md']: res(p,sect)
def dec(i,o,t):
    h='## Final build, track T15D\n'; assert o.count(h)==2; k=o.rindex(h)
    return sect(i,o[:k].rstrip('\n')+'\n'+o[k+len(h):].lstrip('\n'),t)
res('docs/DECISIONS.md',dec)
res('docs/design/part-15.md',lambda i,o,t:rep(t,[('autobuild/specs/T15D/SPEC.md','autobuild/archive/T15D/SPEC.md')]))
res('docs/THREAT_MODEL.md',lambda i,o,t:t.rstrip('\n')+'\n\n'+named(o))
res('docs/contracts/tenancy.md',lambda i,o,t:rep(o,[
  (' and `tenant.document_renders`, which has `SELECT, INSERT` only;',' `tenant.document_renders`, which has `SELECT, INSERT` only, and `tenant.tax_vat_checks`, which has `SELECT, INSERT` only (a VAT check is evidence, never changed or removed);')]))
res('packages/api-contract/test/contract.test.ts',both)
sub('packages/api-contract/test/contract.test.ts',[(' then the tax key finance.tax, re-exported',' then the tax key finance.tax, then the period lock key finance.periods, re-exported')]) if 'then the period lock key' not in rd('packages/api-contract/test/contract.test.ts') else print('title: look')
res('packages/config/src/features.ts',lambda i,o,t:t+'  },\n  {\n'+o)
res('packages/db/test/client-role.extras.json',lambda i,o,t:t.rstrip('\n')+',\n'+o)
def tt(i,o,t):
    if i==1: return t+o
    return rep(t,[('65 keep in all','66 keep in all'),('T13B, T15K)','T13B, T15K, T15D)')]) if i==2 else rep(t,[('63 keep','64 keep'),('three guard','seven guard')])
res('packages/db/test/tenant-tables.test.ts',tt)
for p in ['packages/server/src/testing.ts','packages/server/test/billing/support.ts']: res(p,lambda i,o,t:t.replace(',',' &&')+o)
res('packages/server/test/billing-stage/matrix.test.ts',lambda i,o,t:rep(t,[('finance.vat.history`','finance.vat.history finance.periods.list`')]))
res('packages/server/src/procedures/audit.ts',lambda i,o,t:''' * (`aboutOf`). The row of a stored document file is `{}` for a reader who cannot read the document.
 * The name of a file is never shown, nor the size and the hash of a document's file. A reader
 * without `customize` sees the rows of money and tax settings cut to `MONEY_SHOWN` and those of
 * `CUSTOMIZE_KINDS` without their values. The row
''')
# ---- the namespace `finance` of both tracks
p='packages/api-contract/src/contract/finance.ts'; o,t=show('HEAD',p),show('MERGE_HEAD',p)
c=t.index("import { procedure }")
head="""// `finance`, each part under its feature (else NOT_FOUND); `grant` on a procedure is `customize`
// (else FORBIDDEN).
//
// `tax` and `vat` (feature `finance.tax`): the tax setup of a legal entity from its country pack and
// VAT number checks (docs/design/part-15.md R1 and 4.5). Every member reads the codes and the
// settings and checks a VAT number, as whoever makes an invoice does; changing the settings, the
// registrations and the stored checks need the grant. An unknown, malformed or other tenant's id is
// `NOT_FOUND`; an entity without an applied pack is `VALIDATION`.
//
// `periods` (feature `finance.periods`): the period locks of the legal entities (D9 and 4.4). Every
// member reads which months are closed; locking and reopening need the grant.
"""
adm=o[o.index('const periodsAdmin'):o.index('export const finance')]
per=o[o.index('  periods: {'):o.rindex('};')]
s=head+t[c:]
s=rep(s,[("import {\n  taxCodesListInputSchema","import {\n  periodLockInputSchema,\n  periodLockSchema,\n  periodReopenInputSchema,\n  periodsListInputSchema,\n  periodsListSchema,\n  taxCodesListInputSchema"),('export const finance = {\n',adm+'export const finance = {\n'+per)])
wr(p,s)
p='packages/api-contract/src/schemas/finance.ts'; o,t=show('HEAD',p),show('MERGE_HEAD',p)
wr(p,t.rstrip('\n')+'\n\n// ---------- period locks (4.4) ----------\n// Days, areas and reasons are plain strings; `packages/server/src/finance/periods.ts` refuses a\n// wrong one with `VALIDATION`.\n\n'+o[o.index('/** One lock:'):])
p='packages/server/src/procedures/finance.ts'; o,t=show('HEAD',p),show('MERGE_HEAD',p)
per=o[o.index('  periods: {'):o.rindex('};')]
s=rep(t,[
 ("// `finance` (docs/design/part-15.md R1 and 4.5): the tax codes, tax settings and tax registrations\n// of a legal entity, and VAT number checks. The request path has already checked the feature\n// `finance.tax` (else NOT_FOUND)","// `finance` (docs/design/part-15.md R1, 4.4 and 4.5): the period locks of the legal entities, their\n// tax codes, tax settings and tax registrations, and VAT number checks. The request path has already\n// checked the feature, `finance.periods` or `finance.tax` (else NOT_FOUND),"),
 ("import {\n  createRegistration,","import {\n  areasOf,\n  lockPeriod,\n  PeriodConflict,\n  type PeriodLock,\n  PeriodNotFound,\n  periodLocks,\n  reopenPeriod,\n} from '../finance/periods.ts';\nimport {\n  createRegistration,"),
 ("/** Typed, so `tsc` proves that the answers of `../finance/` fit the contract's schemas. */\n","/** Typed, so `tsc` proves that the answers of `../finance/` fit the contract's schemas. */\nconst lockJson = (lock: PeriodLock): schemas.PeriodLockJson => lock;\n"),
 ("    if (error instanceof MoneyEntityNotFound || error instanceof FinanceNotFound) {","    if (\n      error instanceof MoneyEntityNotFound ||\n      error instanceof FinanceNotFound ||\n      error instanceof PeriodNotFound\n    ) {"),
 ("    if (error instanceof FinanceConflict) {","    if (error instanceof FinanceConflict || error instanceof PeriodConflict) {"),
 ("export const finance = {\n","export const finance = {\n"+per)])
wr(p,s)
p='packages/server/test/isolation-inputs/finance.ts'; o,t=show('HEAD',p),show('MERGE_HEAD',p)
s=rep(t,[("export const procedures: ProcedureInputs = {\n",o[o.index("const EARLIER"):o.index('async function must')]+o[o.index('async function lockOf'):o.index('export const procedures')].replace('await must(','await answered(')+"export const procedures: ProcedureInputs = {\n"+o[o.index("  'finance.periods.list'"):o.rindex('};')].replace('await must(','await answered(')),
 ("isolation/part-15.test.ts.","isolation/part-15.test.ts\n// and isolation/part-15-documents.test.ts."),
 ("import type { PrepareCall","//\n// `finance.periods.*` (4.4): each change works on an area of its own and `prepare` puts that area in\n// the state its valid call needs, so the call holds on every run and in any order.\nimport type { PrepareCall")])
wr(p,s)
# git keeps both registrations of the namespace, in two places
for p in ['packages/api-contract/src/contract/index.ts','packages/server/src/procedures/index.ts']:
    s=rd(p); assert s.count('\n  finance,\n')==2,p
    k=s.index('\n  finance,\n'); wr(p,s[:k]+s[k+len('\n  finance,'):])
# main's own test of its nine procedures reads the whole namespace
p='packages/server/test/finance/procedures.test.ts'
sub(p,[("    if (path[0] !== 'finance') return;\n","    // `finance.periods.*` is T15D's (finance/periods.test.ts).\n    if (path[0] !== 'finance' || path[1] === 'periods') return;\n")])
sub('packages/server/src/procedures/finance.ts',[("// checked the feature, `finance.periods` or `finance.tax` (else NOT_FOUND), and, for the admin procedures, the grant `customize` (else\n","// checked the feature, `finance.periods` or `finance.tax` (else NOT_FOUND), and, for the admin\n// procedures, the grant `customize` (else\n")])
sub('packages/db/test/tenant-tables.test.ts',[('toHaveLength(65)','toHaveLength(66)'),('toHaveLength(63)','toHaveLength(64)')])
left=subprocess.run(['git','grep','-lE','^(<<<<<<<|>>>>>>>)','--','.',':!autobuild/archive'],capture_output=True,text=True).stdout
print('left:',left or 'none')
