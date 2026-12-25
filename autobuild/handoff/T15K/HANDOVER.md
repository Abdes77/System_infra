# T15K (tax setup from the country pack): hand-over

Branch `claude/final-build-t15k`, pull request 208, chain C. The track is finished; only the lane is left. Head on GitHub when this was written: 7305d53f0, holding main fccd63fb6 (25 December 2026, 02:30 UTC); main f4948a84c is merged since. Each merge has an independent review: `autobuild/archive/T15K/reports/T15Kmerge5.review.md` to `T15Kmerge7.review.md`.

## Merging main at its turn

1. `pg_ctlcluster 16 main start`, `git fetch origin main` (with `--unshallow` in a shallow clone), `git merge --no-commit origin/main`.
2. Run the script below from the root of the repository. It settles the eight known files; `no conflict` is a normal answer. Any other conflict is new: settle it by meaning.
3. Read `git diff origin/main -- <file>` for every file both sides changed. The removed lines may only be those of the list below.
4. `pnpm install --frozen-lockfile`, `pnpm contract:record`. Only when main changed `docs/contracts/tenancy.md` does it print a line: keep the exception for `tenant.tax_vat_checks` in §1.4 (`SELECT, INSERT` only) beside main's text, then append the line to `docs/DECISIONS.md`. If the check says that a hash "is already a parent of the merge line", make the OLDER T15K line a change record (docs/HOWTO.md, "How to change a frozen contract").
5. A line `- T15K merge: main <commit> ...` at the end of `docs/DECISIONS.md`; commit; typecheck, lint, `pnpm check`, `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, the suites of the last closing line in `docs/DECISIONS.md`, and `pnpm kpi:k1 --gate` on a rebuilt `erp_test`; an independent review; one push.

| File | Rule |
|---|---|
| `packages/config/src/features.ts` | both sides; main's keys first, `finance.tax` last (now: `advertising.text`, then `finance.tax`) |
| `packages/api-contract/test/contract.test.ts` | the same order in the list; the title is main's with ", then the tax key finance.tax" before ", re-exported unchanged" |
| `autobuild/FINDINGS.md`, `docs/KPI_LOG.md` | main's lines, then this track's |
| `autobuild/FABLE_OWED.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` | main's sections, an empty line, then this track's |

Files that conflicted before and may again: `packages/db/src/schema/tenant.ts` (whole blocks: main's, then the three tax tables; git mixes them, so take main's file and insert the block after `countryPackEntities`), `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-tables.test.ts` (count again: main's restore + 2, keep + 1), `packages/db/test/client-role.extras.json` (commas), `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` (the filter must leave out `finance.tax`), `autobuild/kpi.json` and `docs/acceptance/suites.json` (main's), `tools/contract-frozen.json` (main's, then `pnpm contract:record`). `packages/server/test/isolation/world.ts` merges without a conflict, but the insert into `tenant.tax_registrations` must use the helper main's own inserts use.

Lines of main this track removes on purpose: the starter tax set in `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md` 9.16 and `packages/tax` (`starter.ts`, its test and exports), and the sentences of `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md` and `docs/BUILD_REPORT.md` about part 15 that this track made untrue.

```python
import re,sys
R=re.compile(r'<<<<<<< HEAD\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',re.S)
def fix(f,fn):
    s=open(f).read()
    if '<<<<<<<' not in s: print('no conflict',f); return
    k=[0]
    def g(m): k[0]+=1; return fn(m[1],m[2],k[0])
    s=R.sub(g,s); assert '<<<<<<<' not in s and '>>>>>>>' not in s; open(f,'w').write(s); print(f,k[0])
fix('packages/config/src/features.ts',lambda o,m,k:m+"  },\n  {\n"+o)
def ct(o,m,k):
    if k>1: return m+o
    a=', re-exported unchanged'; assert m.count(a)==1; return m.replace(a,', then the tax key finance.tax'+a)
fix('packages/api-contract/test/contract.test.ts',ct)
for f in ['autobuild/FINDINGS.md','docs/KPI_LOG.md']: fix(f,lambda o,m,k:m+o)
for f in ['autobuild/FABLE_OWED.md','docs/ARCHITECTURE.md','docs/BUILD_REPORT.md','docs/DECISIONS.md']: fix(f,lambda o,m,k:m.rstrip('\n')+'\n\n'+o.strip('\n')+'\n')
```

## Figures to expect

K1: 0 leaks in 3,882 cases, 354 s of 240 on this container; K2: 23,854 of 23,854, 124 s of 100 (on main 3ba862cac). Main b069e2035 alone took 357 s and 128 s, so the time is not this track's. No limit is raised. `node tools/accept/run.mjs --floor` was red on main itself at b069e2035 (190 browser tests recorded, 191 required).

## For the successors that read an invoice line (T15I, T15U, T15N, T15R)

Order 637, from chain F's design of part 53: whoever reads the ordinary tax of a sold line takes what is LEFT of it after its posted credit lines (`soldLineLeft`, planned in `packages/server/src/invoicing/margin/index.ts` by TFIN5), not the line's first amount. Nothing in this track or in main has to change for it today: there is no invoice table yet, no code outside tests calls `determineSaleTax`, `calculateDocument` or `nexusStatus`, and `soldLineLeft` exists only in the design. The amounts enter `packages/tax` in two places: `CalcLine` of `calculateDocument` (`packages/tax/src/calculate.ts`) and `NexusTotal` of `nexusStatus` (`packages/tax/src/nexus.ts`). Both take what the caller hands them, so the caller must hand over the amount after credits. T15N (sales per US state) and T15R (sales tax due) sum lines, so they meet this first. To be settled by them: whether a credit counts in the period of the sale or of the credit note.

## Open, small

T15K-F1 to T15K-F8 in `autobuild/FINDINGS.md`. T15K-F8 (a): no test pins which feature keys a test plan lacks; `finance.tax` put into one stays green. Not verified: a live VIES call, a hosted deployment.

Deploy: tenant migrations `1500`, `1501`, `1502`, additive; no variable, no start-up check, no online step; `VIES_SOURCE` unset asks VIES only on a call; `finance.tax` is off and in no plan.
