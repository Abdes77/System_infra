#!/usr/bin/env python3
"""Resolves the conflicts of merge point 2b of T15I (T15D with T14N, T14F and T12D into T15I). Run by repeat.sh in the
root of the checkout while the merge is open. Every edit is asserted by text; at the end every line that one side added
must stand in the result (or be named in `gone`): else it stops and writes nothing at all.
Order of new entries: T14K, T15K, T15D, T15I."""
import hashlib, json, os, re, subprocess, sys, tempfile

HUNK = re.compile(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n', re.M | re.S)
out, gone = {}, {}

def git(*a):
    return subprocess.run(['git', *a], check=True, capture_output=True, text=True).stdout
def show(rev, f):
    r = subprocess.run(['git', 'show', f'{rev}:{f}'], capture_output=True, text=True)
    return r.stdout if r.returncode == 0 else ''
BASES = git('merge-base', '--all', 'HEAD', 'MERGE_HEAD').split()
CONFLICTED = set(git('diff', '--name-only', '--diff-filter=U').split('\n')) - {''}
def sides(f):
    return show('HEAD', f), show('MERGE_HEAD', f)
def put(f, s, *replaced):
    assert not re.search(r'^(<<<<<<<|=======$|>>>>>>>)', s, re.M), f'{f}: markers'
    out[f] = s
    gone[f] = replaced            # texts whose lines are replaced on purpose
def sub(s, old, new, f):
    assert s.count(old) == 1, f'{f}: {s.count(old)} times: {old[:90]!r}'
    return s.replace(old, new)
def cut(s, mark, f):
    assert s.count(mark) == 1, f'{f}: {s.count(mark)} times: {mark!r}'
    i = s.index(mark)
    return s[:i], s[i:]
def hunks(f, n):
    """[text, (ours, theirs), text, (ours, theirs), ..., text] of the file with its n conflicted hunks."""
    s, parts, at = open(f).read(), [], 0
    for m in HUNK.finditer(s):
        parts += [s[at:m.start()], (m[1], m[2])]
        at = m.end()
    parts.append(s[at:])
    assert len(parts) == 2 * n + 1, f'{f}: {len(parts) // 2} hunks, not {n}: resolve by hand'
    return parts
def lines(s):
    return s.split('\n')
def union(ours, theirs):
    """theirs, before it the lines only ours has."""
    have = set(lines(theirs))
    return ''.join(l + '\n' for l in lines(ours)[:-1] if l not in have) + theirs

# ---- documents, joined by their `## ` sections -------------------------------------------------------------------
SPACE = {}
def sections(s):
    parts, cur, fence, seen = [], ['', 0, []], False, {}
    for l in lines(s):
        if l.startswith('```'):
            fence = not fence
        if l.startswith('## ') and not fence:
            parts.append(cur)
            seen[l] = seen.get(l, 0) + 1
            cur = [l, seen[l], []]
        cur[2].append(l)
    parts.append(cur)
    raw = {(h, n): '\n'.join(b) for h, n, b in parts}
    for k, b in raw.items():
        SPACE.setdefault(b.strip('\n'), b[len(b.rstrip('\n')):] + '\n')     # keep the blank lines a side has there
    return [(k, b.strip('\n')) for k, b in raw.items()]
HUNK3 = re.compile(r'^<<<<<<< [^\n]*\n(.*?)^\|{7} [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n', re.M | re.S)
def three(f, key, ours, theirs):
    """One section both sides changed, against each base in turn: git's three-way merge. A hunk is joined by one of two
    rules: neither side changed an old line (both sides in full), or both keep the number of lines and no line is
    changed by both (line by line)."""
    for b in BASES:
        base = dict(sections(show(b, f))).get(key)
        if base is None:
            continue
        with tempfile.TemporaryDirectory() as d:
            for n, s in (('o', ours), ('b', base), ('t', theirs)):
                open(f'{d}/{n}', 'w').write(s + '\n')
            r = subprocess.run(['git', 'merge-file', '-p', '-q', '--diff3', f'{d}/o', f'{d}/b', f'{d}/t'], capture_output=True, text=True)
        notes = []
        def join(m):
            o, b, t = (lines(x)[:-1] for x in m.groups())
            if not b:
                notes.append('both sides in full')
                return ''.join(l + '\n' for l in o + [l for l in t if l not in o or not l])
            if len(o) == len(b) == len(t) and all(x == y or z == y for x, y, z in zip(o, b, t)):
                notes.append('line by line')
                return ''.join((z if x == y else x) + '\n' for x, y, z in zip(o, b, t))
            notes.append(None)
            return ''
        s = HUNK3.sub(join, r.stdout)
        if None not in notes:
            for n in notes:
                print(f'  {n}:', f, key[0])
            return s.strip('\n')
    sys.exit(f'{f}: {key[0]}: both sides changed the same lines, resolve by hand')
def document(f, last=None):
    if f not in CONFLICTED:
        return
    ours, theirs = sides(f)
    o, t = dict(sections(ours)), dict(sections(theirs))
    olds = [dict(sections(show(b, f))) for b in BASES]
    result = []
    for key, text in t.items():
        mine = o.get(key)
        if mine is None:                                # new there, or dropped here
            assert not any(key in b for b in olds), f'{f}: {key[0]}: dropped by ours'
        elif mine != text and any(b.get(key) == text for b in olds):
            text = mine                                 # only ours changed it
        elif mine != text and not any(b.get(key) == mine for b in olds):
            text = three(f, key, mine, text)
        result.append((key, text))
    there = set(lines(theirs))
    for key, text in o.items():
        if key in t:
            continue
        assert not any(key in b for b in olds), f'{f}: {key[0]}: dropped by theirs'
        body = [l for l in lines(text)[1:] if l.strip() and not l.startswith(('| Track |', '| ---'))]
        if all(l in there for l in body):
            print('  its lines stand in another section:', f, key[0])
            gone_head.setdefault(f, []).append(text)
            continue
        result.append((key, text))
    if last:
        result = [r for r in result if r[0][0] != last] + [r for r in result if r[0][0] == last]
        assert result[-1][0][0] == last, f
    texts = [x for _, x in result if x]
    put(f, ''.join(x + SPACE.get(x, '\n\n') for x in texts[:-1]) + texts[-1] + '\n', *gone_head.get(f, []))
gone_head = {}
document('docs/DECISIONS.md', last='## Final build, track T15I')      # `cat >>` still lands in T15I's section
# A hash may be the parent of one merge line only (docs/HOWTO.md, frozen contract, 3). T15D's merge of T14N names the
# tenancy.md that merge 2a named too: as T10B, T11A, T20A and TS10A did, this track's own line becomes a change record.
f = 'docs/DECISIONS.md'
MERGE = re.compile(r'^- CONTRACT (\S+) \| file: `([^`]+)` \| sha256: ([0-9a-f]{64}) \| merge of: ([0-9a-f]{64}), ([0-9a-f]{64})$', re.M)
before, own = cut(out[f], '## Final build, track T15I\n', f)
used = {(m[2], h): m[3] for m in MERGE.finditer(before) for h in (m[4], m[5])}
turned = []
def turn(m):
    twice = [h for h in (m[4], m[5]) if (m[2], h) in used]
    if not twice:
        return m[0]
    assert m[2] == 'docs/contracts/tenancy.md' and len(twice) == 1, f'{f}: {m[0]}'
    turned.append(m[0])
    print('  merge line made a change record; its review must name the file:', m[3][:8], 'autobuild/reports/T15Imerge2a.review.md')
    return (f"- CONTRACT {m[1]} | file: `{m[2]}` | sha256: {m[3]} | clause: tenancy.md §1.4 | reason: merge 2a of T15I: the exceptions of T15K "
            f"and T15D joined in one sentence, their text unchanged; written first as a merge line of {m[4]} and {m[5]}, made a change record at "
            f"merge 2b because T15D's merge line {used[(m[2], twice[0])]} also names {twice[0]} as a parent and a hash can be a merge parent once "
            f"| review: autobuild/reports/T15Imerge2a.review.md")
own = MERGE.sub(turn, own)
put(f, before + own, *turned)
for f in ('docs/ARCHITECTURE.md', 'docs/THREAT_MODEL.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md', 'docs/KPI_LOG.md',
          'docs/RUNBOOK.md', 'autobuild/FABLE_OWED.md', 'autobuild/FINDINGS.md', 'autobuild/UI_DEFERRED.md'):
    document(f)

# ---- readings: theirs, only when they conflict (NEEDS.md) ---------------------------------------------------------
for f in ('autobuild/kpi.json', 'docs/acceptance/suites.json'):
    if f in CONFLICTED:
        o, t = map(json.loads, sides(f))
        ids = (lambda x: {e['id'] for e in x} if isinstance(x, list) else set(x))
        assert ids(o) <= ids(t), f'{f}: ours has entries theirs lacks: {ids(o) - ids(t)}'
        put(f, show('MERGE_HEAD', f), show('HEAD', f))

# ---- finance: T15K's `tax` and `vat` beside T15D's `periods` ------------------------------------------------------
def imports(s, frm, f):
    m = re.search(r'^import (type )?\{([^}]*)\} from ' + re.escape(f"'{frm}'") + r';\n', s, re.M)
    assert m, f'{f}: import of {frm}'
    return m
def names(m):
    return [n.strip() for n in m[2].split(',') if n.strip()]
def fold(s):
    return re.sub(r'\s+', ' ', s)

f = 'packages/api-contract/src/schemas/finance.ts'
ours, theirs = sides(f)
z = "import { z } from 'zod';\n"
head, body = cut(theirs, z, f)
put(f, ours.rstrip('\n') + '\n\n// ---------- period locks ----------\n\n' + head + '\n' + body[len(z):].strip('\n') + '\n')
clash = set(re.findall(r'^(?:export )?(?:const|type) (\w+)', ours, re.M)) & set(re.findall(r'^(?:export )?(?:const|type) (\w+)', theirs, re.M))
assert not clash, f'{f}: {clash}'

f = 'packages/api-contract/src/contract/finance.ts'
ours, theirs = sides(f)
io, it = imports(ours, '../schemas/finance.ts', f), imports(theirs, '../schemas/finance.ts', f)
mark = 'export const finance = {\n'
(o1, o2), (t1, t2) = cut(ours[io.end():], mark, f), cut(theirs[it.end():], mark, f)
proc = "import { procedure } from '../meta.ts';\n"
assert o2.endswith('\n};\n') and t2.endswith('\n};\n'), f
put(f, ours[:ours.index(proc)].rstrip('\n') + '\n//\n' + theirs[:theirs.index(proc)].rstrip('\n') + '\n\n' + proc
    + 'import {\n' + ''.join(f'  {n},\n' for n in sorted(names(io) + names(it), key=lambda n: (n.lower(), n))) + "} from '../schemas/finance.ts';\n"
    + o1.rstrip('\n') + '\n' + t1.lstrip('\n') + mark + t2[len(mark):-len('};\n')] + o2[len(mark):])

f = 'packages/server/src/procedures/finance.ts'
ours, theirs = sides(f)
o, t = cut(ours, "import type { schemas } from '@erp/api-contract';\n", f), cut(theirs, "import type { schemas } from '@erp/api-contract';\n", f)
own = '''function callContext(context: RequestContext): PeriodCallContext {
  const t = tenantContext(context);
  return { db: t.db, actor: t.actor };
}

'''
assert own in theirs, f'{f}: callContext of T15D is another one'       # T15K's of money.ts gives the same db and actor
period = imports(theirs, '../finance/periods.ts', f)
s = o[0].rstrip('\n') + '\n//\n' + t[0].rstrip('\n') + '\n' + o[1]
s = sub(s, "import {\n  createRegistration,", 'import {\n' + ''.join(f'  {n},\n' for n in names(period) if n != 'type PeriodCallContext')
        + "} from '../finance/periods.ts';\nimport {\n  createRegistration,", f)
lock = re.search(r'^/\*\*[^\n]*\*/\nconst lockJson = [^\n]*\n', theirs, re.M)
assert lock, f
s = sub(s, '/** Runs a handler and raises the contract error for what the finance functions refused. */', lock[0] + '\n/** Runs a handler and raises the contract error for what the finance functions refused. */', f)
a = '    if (error instanceof MoneyEntityNotFound || error instanceof FinanceNotFound) {\n      throw raise.NOT_FOUND?.();\n    }\n    if (error instanceof FinanceConflict) {\n'
b = '    if (error instanceof PeriodNotFound) throw raise.NOT_FOUND?.();\n    if (error instanceof PeriodConflict) {\n'
assert b in theirs, f
s = sub(s, a, '    if (error instanceof MoneyEntityNotFound || error instanceof FinanceNotFound) {\n      throw raise.NOT_FOUND?.();\n    }\n'
        '    if (error instanceof PeriodNotFound) throw raise.NOT_FOUND?.();\n    if (error instanceof FinanceConflict || error instanceof PeriodConflict) {\n', f)
_, members = cut(theirs, mark, f)
s = sub(s, mark, mark + members[len(mark):-len('};\n')], f)
put(f, s, own, a, b, "import type { RequestContext } from '../middleware/context.ts';", "import { tenantContext } from '../middleware/context.ts';",
    '  type PeriodCallContext,', '/** Runs a handler and raises the contract error for what the period functions refused. */')

f = 'packages/server/test/isolation-inputs/finance.ts'
ours, theirs = sides(f)
imp = "import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';\n"
mark = 'export const procedures: ProcedureInputs = {\n'
(oh, ob), (th, tb) = cut(ours, imp, f), cut(theirs, imp, f)
(o1, o2), (t1, t2) = cut(ob[len(imp):], mark, f), cut(tb[len(imp):], mark, f)
put(f, oh + '//\n' + th + imp + o1.rstrip('\n') + '\n' + t1 + mark + t2[len(mark):-len('};\n')] + o2[len(mark):])

# git takes a line both sides added at two places twice without a conflict
for f in ('packages/api-contract/src/contract/index.ts', 'packages/server/src/procedures/index.ts'):
    if f in CONFLICTED:
        continue                                        # refused at the end as not known
    s, seen, kept = open(f).read(), set(), []
    a, b = cut(s, re.search(r'^export const (?:contract|procedures|router\w*)\b[^\n]*\{\n', s, re.M)[0], f)
    imported = lines(a)
    for l in lines(b):
        if re.fullmatch(r'  \w+,', l):
            if l in seen:
                print('  second entry removed:', f, l.strip())
                continue
            seen.add(l)
        kept.append(l)
    assert len(imported) - len(set(imported) - {''}) == imported.count(''), f'{f}: an import stands twice'
    put(f, a + '\n'.join(kept))

# ---- lists ------------------------------------------------------------------------------------------------------
f = 'packages/api-contract/src/schemas/index.ts'
a, (ours, theirs), z = hunks(f, 1)
both = set(lines(a + ours + theirs + z)) - {''}
top = [l for l in lines(a) if l.startswith('//')]
put(f, '\n'.join(top) + '\n' + '\n'.join(sorted(both - set(top))) + '\n')

def keys_between(ours, theirs, own):
    """T15K's, then T15D's, then this track's own lines; a line of both sides once, where theirs has it."""
    mine = [l for l in lines(ours)[:-1] if l not in lines(theirs)]
    assert mine and own in mine[-1], (own, mine)
    return mine[:-1], mine[-1]

f = 'packages/api-contract/test/contract.test.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
assert o1.count('\n') == t1.count('\n') == 1, f
assert o1.endswith("then money.packs, then finance.tax, then the invoicing key invoicing.core, re-exported unchanged from @erp/config', () => {\n"), f
period = 'then the period lock key finance.periods,'
title = sub(t1, period, f'then finance.tax, {period} then the invoicing key invoicing.core,', f)
k, own = keys_between(o2, t2, 'invoicing.core')
put(f, a + title + b + ''.join(l + '\n' for l in k) + t2 + own + '\n' + z, o1, t1)

f = 'packages/config/src/features.ts'
a, (ours, theirs), z = hunks(f, 1)
sep = '  },\n  {\n'
o, t = ours.split(sep), theirs.split(sep)
assert "'finance.periods'" in theirs and "'invoicing.core'" in o[-1] and "'finance.tax'" in ''.join(o[:-1]) and 'invoicing' not in theirs, f
put(f, a + sep.join(o[:-1] + t + o[-1:]) + z)

def left_out(var):
    def join(ours, theirs):
        strip = lambda s: [l.rstrip().removesuffix(',').removesuffix(' &&') for l in lines(s)[:-1]]
        o, t = strip(ours), strip(theirs)
        assert all(re.fullmatch(rf"\s+{var} !== '[a-z.0-9_]+'", l) for l in o + t), (ours, theirs)
        o = [l for l in o if l not in t]
        assert 'invoicing.core' in o[-1] and 'finance.periods' in t[-1], (o, t)
        return ' &&\n'.join(t[:-1] + o[:-1] + t[-1:] + o[-1:]) + ',\n'
    return join
OLD = re.compile(r" (?:&&|,)$", re.M)
f = 'packages/server/src/testing.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
own = '// `invoicing.core` of part 15 is in no plan: a test grants it by override.\n'
assert o1.endswith(own) and '; `finance.tax` of part 15).\n' in o1, f
c = sub(t1, '`datasources.core` and `imports.scheduled` of part 9, which a test grants by override).\n',
        '`datasources.core` and `imports.scheduled` of part 9, which a test grants by override; `finance.tax` of part 15).\n', f)
put(f, a + c + own + b + left_out('key')(o2, t2) + z, o1, t1, o2, t2)

# Only where T15IS01a's repair of this test is in the tree: its key `records.formulas` beside T09F's `datasources.core`.
f = 'packages/server/test/permissions/builder-grants.test.ts'
if f in git('diff', '--name-only', '--diff-filter=U').split():
    a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
    key = "      'records.formulas': true,\n"
    assert key in o2 and 'needs `records.formulas` (part 7, 4.6; step T15IS01a)' in o1, f
    c = sub(t1, """data source objects `datasources.core` (part 9, 4.6); with all four on, only the grants decide
  // here. Their refusals are tested in test/branding, test/workflows/permissions.test.ts and
  // test/procedures/builder-views.test.ts and builder-data-sources.test.ts.
""", """data source objects `datasources.core` (part 9, 4.6); and the CRM `company` type, which is
  // removed and restored here, holds a validation rule, so showing it again needs
  // `records.formulas` (part 7, 4.6; step T15IS01a); with all five on, only the grants decide
  // here. Their refusals are tested in test/branding, test/workflows/permissions.test.ts and
  // test/procedures/builder-views.test.ts, builder-data-sources.test.ts and builder-formulas.test.ts.
""", f)
    put(f, a + c + b + sub(t2, "      'datasources.core': true,\n", "      'datasources.core': true,\n" + key, f) + z, o1, t1, o2, t2)

f = 'packages/server/test/billing/support.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
own = '    // `invoicing.core` (invoices, part 15) is granted by override.\n'
assert o1.endswith(own) and '`money.packs` and `finance.tax` are granted by override' in o1, f
c = sub(t1, '`money.packs` and `money.numbering` are granted by override', '`money.packs`, `money.numbering` and `finance.tax` are granted by override', f)
put(f, a + c + own + b + left_out('k')(o2, t2) + z, o1, t1, o2, t2)

f = 'packages/server/test/billing-stage/matrix.test.ts'
a, (ours, theirs), z = hunks(f, 1)
end = '`.split(/\\s+/);\n'
assert ours.endswith(end) and theirs.endswith(end), f
o, t = ours[:-len(end)].split(), theirs[:-len(end)].split()
more = [w for w in o if w not in t]
rows = ['']
for w in more:
    if len(rows[-1]) + len(w) > 90:
        rows.append('')
    rows[-1] = (rows[-1] + ' ' + w).strip()
put(f, a + theirs[:-len(end)] + '\n' + '\n'.join('      ' + r for r in rows) + end + z, ours, theirs)

f = 'packages/config/test/format/field-options.test.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
ban, _, rest = o2.partition('      }\n')
assert 'const UNIQUES' in o1 and 'const NEWER_TYPES' in t1 and "['multiReference', 'attachment']).not" in ban and 'const uniques' in rest, f
blanket = "        expect(f).not.toHaveProperty('unique');\n      }\n"
assert t2.startswith(blanket) and 'const newer' in t2, f
loop = '      for (const f of fields) {\n'
assert a and b.endswith(loop), f                       # both blanket lines go, and with them the loop
put(f, a + o1 + '  };\n\n' + t1 + b[:-len(loop)] + rest + t2[len(blanket):] + z, ban, blanket, loop)

f = 'packages/server/package.json'
a, (ours, theirs), z = hunks(f, 1)
rows = sorted(set(lines(ours + theirs)) - {''})
assert all(re.fullmatch(r'    "@erp/[a-z-]+": "workspace:\*",', r) for r in rows), f
put(f, a + '\n'.join(rows) + '\n' + z)
json.loads(out[f])

f = 'pnpm-lock.yaml'
if f in CONFLICTED:
    a, (ours, theirs), z = hunks(f, 1)
    entry = re.compile(r"      '(@erp/[a-z-]+)':\n        specifier: workspace:\*\n        version: link:[^\n]+\n")
    assert entry.sub('', ours + theirs) == '', f'{f}: more than workspace entries'
    put(f, a + ''.join(m[0] for m in sorted(entry.finditer(ours + theirs), key=lambda m: m[1])) + z)

# ---- tables -------------------------------------------------------------------------------------------------------
f = 'packages/db/src/schema/tenant.ts'             # never line by line: git mixes the shared lines of two tables
ours, theirs = sides(f)
def blocks(s):
    """Each `export const <name>` with the comment above it."""
    found = [m.start() for m in re.finditer(r'^(?://[^\n]*\n)*export const \w+ = ', s, re.M)] + [len(s)]
    return {re.search(r'^export const (\w+)', s[i:j], re.M)[1]: s[i:j].strip('\n') for i, j in zip(found, found[1:])}
o, t = blocks(ours), blocks(theirs)
more = [n for n in o if n not in t]
assert set(more) == {'taxEntitySettings', 'taxRegistrations', 'taxVatChecks', 'invoicingSettings', 'invoicingPayments'}, f'{f}: {more}'
tax = '\n\n'.join(o[n] for n in more if n.startswith('tax'))
mark = '// The closed periods of each legal entity (part 15, migration 1511_period_locks)'
put(f, sub(theirs, mark, tax + '\n\n' + mark, f).rstrip('\n') + '\n\n' + '\n\n'.join(o[n] for n in more if not n.startswith('tax')) + '\n')
used = set(re.findall(r'\b(\w+)\(', '\n'.join(o[n] for n in more)))
top = imports(out[f], 'drizzle-orm/pg-core', f)
missing = {n for n in names(imports(ours, 'drizzle-orm/pg-core', f)) if n in used} - set(names(top))
if missing:
    print('  import from drizzle-orm/pg-core added:', *missing)
    s = out[f]
    out[f] = s[:top.start()] + 'import {\n' + ''.join(f'  {n},\n' for n in sorted(names(top) + list(missing))) + "} from 'drizzle-orm/pg-core';\n" + s[top.end():]

f = 'packages/db/test/client-role.extras.json'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
s = a + o1 + t1 + b + t2.rstrip('\n') + ',\n' + ''.join(l + '\n' for l in lines(o2)[:-1] if l.rstrip(',') not in t2) + z
o, t = (set(json.loads(x)) for x in sides(f))
old = set().union(*(json.loads(show(b, f)) for b in BASES))
assert len(json.loads(s)) == len(set(json.loads(s))) and set(json.loads(s)) == t | (o - old), f'{f}: {set(json.loads(s)) ^ (t | (o - old))}'
put(f, s)
gone[f] = (t2,)

f = 'packages/db/test/tenant-rows.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
tail = '  };\n}\n\n'
assert b.startswith(tail) and t2 == '' and 'function legalEntityRow' in o1 and 'function ' in t1, f
put(f, a + o1 + tail + t1 + b + o2 + z)

# counts follow from the merged manifest
f = 'packages/db/test/tenant-tables.test.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
manifest = open('packages/db/src/tenant-tables.ts').read()
assert 'packages/db/src/tenant-tables.ts' not in CONFLICTED, 'tenant-tables.ts conflicts: resolve it first'
kinds = re.findall(r"^  \w+: \{ restore: '(\w+)'", manifest, re.M)
n = {k: kinds.count(k) for k in set(kinds)}
ow, tw = re.search(r'\(([^)]*T15K[^)]*)\)', o2), re.search(r'(\d+) keep in all \(([^)]*)\)', t2)
assert ow and tw and tw[2].endswith(', T15D'), f
WORD = {1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten'}
s = sub(t2, tw[0], f"{n['keep']} keep in all ({tw[2][:-len(', T15D')]}, T15K, T15D)", f)
s, c = re.subn(r"expect\(of\('keep'\)\)\.toHaveLength\(\d+\);", f"expect(of('keep')).toHaveLength({n['keep']});", s)
assert c == 1, f
s, c = re.subn(r"it\('has \d+ restore, \d+ keep, \w+ counters, \w+ transient and \w+ guard'",
               f"it('has {n['restore']} restore, {n['keep'] - 2} keep, {WORD[n['counter']]} counters, {WORD[n['transient']]} transient and {WORD[n['guard']]} guard'", s)
assert c == 1, f
s, c = re.subn(r"expect\(of\('restore'\)\)\.toHaveLength\(\d+\);\n",
               f"expect(of('restore')).toHaveLength({n['restore']});\n    expect(TENANT_TABLES.invoicing_settings?.restore).toBe('restore');\n", s)
assert c == 1, f
s, c = re.subn(r"!FEED_KEEP\.includes\(t\)\)\)\.toHaveLength\(\d+\);", f"!FEED_KEEP.includes(t))).toHaveLength({n['keep'] - 2});", s)
assert c == 1, f
print('  counts of tenant tables:', n)
put(f, a + t1 + o1 + b + s + z, o2, t2)

# ---- the frozen documents -----------------------------------------------------------------------------------------
f = 'docs/contracts/tenancy.md'
ours, theirs = sides(f)
back = '(no `DELETE`: an applied pack is never taken back), '
vat = '`tenant.tax_vat_checks`, which has `SELECT, INSERT` only (a VAT check is evidence, never changed or removed), '
renders = '`tenant.document_renders`, which has `SELECT, INSERT` only'
pay = ', and `tenant.invoicing_payments`, which has `SELECT, INSERT, UPDATE` only (a payment is voided, never deleted)'
was = None
for b in BASES:                                        # ours changed this file by these two tables alone
    x = show(b, f)
    if 'tenant.document_renders' in x and 'tenant.country_pack_entities' in x:
        was = x
assert vat in ours and pay in ours, f
minus = ours.replace(vat, '').replace(', ' + renders + pay, ', and ' + renders)
assert minus.count('tax_vat_checks') == minus.count('invoicing_payments') == 0, f
o = [l for l in lines(minus) if l not in lines(theirs)]
assert all(any(l in lines(show(b, f)) for b in BASES) or l.startswith('- **1.4**') for l in o), f'{f}: ours changed more than §1.4'
s = sub(theirs, back, back + vat, f)
s = sub(s, ', and ' + renders + ';', ', ' + renders + pay + ';', f)
put(f, s, *[l for l in lines(ours) + lines(theirs) if l.startswith('- **1.4**')])

f = 'tools/contract-frozen.json'
a, (ours, theirs), z = hunks(f, 1)
s = a
for row in lines(theirs)[:-1]:
    m = re.fullmatch(r'    "([^"]+)": "[0-9a-f]{64}",', row)
    assert m, f
    text = out.get(m[1]) or open(m[1]).read()
    assert m[1] in out or m[1] not in CONFLICTED, m[1]
    s += f'    "{m[1]}": "{hashlib.sha256(text.encode()).hexdigest()}",\n'
assert [r.split('"')[1] for r in lines(ours)[:-1]] == [r.split('"')[1] for r in lines(theirs)[:-1]], f
json.loads(s + z)
put(f, s + z, ours, theirs)

# ---- nothing is lost, then write ----------------------------------------------------------------------------------
bad = []
for f, s in out.items():
    have, old = set(l.strip() for l in lines(s)), set()
    for b in BASES:
        old |= set(l.strip() for l in lines(show(b, f)))
    named = set(l.strip() for x in gone[f] for l in lines(x))
    for side, text in zip(('ours', 'theirs'), sides(f)):
        bad += [f'{f}: a line of {side} is lost: {l[:140]}' for l in map(str.strip, lines(text)) if l and l not in have | old | named]
if bad:
    sys.exit('\n'.join(bad[:60]) + f'\n{len(bad)} lines lost, nothing written')
left = CONFLICTED - set(out)
left = {f for f in left if git('ls-files', '-u', '--', f)}
if left:
    sys.exit('not known here, nothing written; add a rule by NEEDS.md: ' + ' '.join(sorted(left)))
for f, s in out.items():
    open(f, 'w').write(s)
    print('resolved', f)
