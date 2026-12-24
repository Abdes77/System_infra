#!/usr/bin/env python3
"""Resolves the conflicts of merge point 3 of T15I (T15D's reviewed head 6694df5e0, with main f1fd90d20 in it).
Run by repeat.sh in the root of the checkout while the merge is open. Every edit is asserted by text; at the end every
line that one side added must stand in the result (or be named in `gone`): else it stops and writes nothing at all.
Order of new entries: main, T15K, T15D, T15I."""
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

# ---- documents: both sides, no line twice, none lost ----------------------------------------------------------------
document('docs/DECISIONS.md', last='## Final build, track T15I')      # `cat >>` still lands in T15I's section
f = 'docs/DECISIONS.md'                            # main's repair of pull request 174 was taken over early: its lines stand once, in main's place
before, own = cut(out[f], '## Final build, track T15I\n', f)
there = {l for l in lines(before) if len(l) > 40}
kept, twice = [], []
for l in lines(own):
    (twice if l in there else kept).append(l)
assert all('sql-isolation.test.ts' in l for l in twice) and len(twice) == 2, (f, [l[:120] for l in twice])
print('  a second copy taken out of the T15I section:', *(l[:90] for l in twice), sep='\n    ')
out[f] = before + '\n'.join(kept)
# A hash may be the parent of one merge line only (docs/HOWTO.md, frozen contract, 3). T15D's merge of main names the
# tenancy.md that merge 2b named too: as at merge 2b (and T10B, T11A, T20A, TS10A), this track's own line becomes a change record.
MERGE = re.compile(r'^- CONTRACT (\S+) \| file: `([^`]+)` \| sha256: ([0-9a-f]{64}) \| merge of: ([0-9a-f]{64}), ([0-9a-f]{64})$', re.M)
before, own = cut(out[f], '## Final build, track T15I\n', f)
used = {(m[2], h): m[3] for m in MERGE.finditer(before) for h in (m[4], m[5])}
turned = []
def turn(m):
    clash = [h for h in (m[4], m[5]) if (m[2], h) in used]
    if not clash:
        return m[0]
    assert m[2] == 'docs/contracts/tenancy.md' and len(clash) == 1 and m[3].startswith('b14bc011'), f'{f}: {m[0]}'
    turned.append(m[0])
    return (f"- CONTRACT {m[1]} | file: `{m[2]}` | sha256: {m[3]} | clause: tenancy.md §1.4 | reason: merge 2b of T15I: the exceptions of this track "
            f"and T15D joined in one sentence, their text unchanged; written first as a merge line of {m[4]} and {m[5]}, made a change record at "
            f"merge 3 because T15D's merge line {used[(m[2], clash[0])]} also names {clash[0]} as a parent and a hash can be a merge parent once "
            f"| review: autobuild/reports/T15Imerge2b.review.md")
own = MERGE.sub(turn, own)
assert len(turned) == 1, (f, turned)
print('  merge line made a change record:', turned[0][:60], '...')
out[f], gone[f] = before + own, (*gone[f], *turned)
for f in ('docs/THREAT_MODEL.md', 'docs/OPEN_QUESTIONS.md', 'autobuild/FINDINGS.md', 'docs/ARCHITECTURE.md', 'docs/BUILD_REPORT.md',
          'docs/HUMAN_TODO.md', 'docs/RUNBOOK.md', 'autobuild/FABLE_OWED.md', 'autobuild/UI_DEFERRED.md'):
    document(f)

f = 'docs/KPI_LOG.md'                              # one table: theirs, with the rows only ours has at the place ours has them
if f in CONFLICTED:
    ours, theirs = map(lines, sides(f))
    have, result, at = set(theirs), list(theirs), None
    for n, l in enumerate(ours):
        if l in have or not l:
            continue
        assert l.startswith('| 20'), f'{f}: {l[:80]}'
        before = next(p for p in reversed(ours[:n]) if p in have)      # a row is put after the row above it
        result.insert(max(i for i, x in enumerate(result) if x == before) + 1, l)
        have.add(l)
    put(f, '\n'.join(result))

# ---- readings: theirs (CHAIN.md rule 5: main's readings, then measure again) ----------------------------------------
f = 'autobuild/kpi.json'
if f in CONFLICTED:
    o, t = map(json.loads, sides(f))
    assert set(o) <= set(t), f'{f}: ours has entries theirs lacks: {set(o) - set(t)}'
    put(f, show('MERGE_HEAD', f), show('HEAD', f))

# ---- features: main's five, then finance.tax, then finance.periods, invoicing.core last ----------------------------
f = 'packages/config/src/features.ts'
a, (ours, theirs), z = hunks(f, 1)
sep = '  },\n  {\n'
assert ours.startswith("    key: 'finance.tax',\n") and ours.count('key:') == 1 and z.startswith(sep + "    key: 'finance.periods',"), f
assert "key: 'invoicing.core'" in z, f
put(f, a + theirs + sep + ours + z)

f = 'packages/api-contract/test/contract.test.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
assert o1.count('\n') == t1.count('\n') == 1 and o2 == "      'finance.tax',\n", f
period = 'then the period lock key finance.periods,'
title = sub(t1, period, f'then finance.tax, {period} then the invoicing key invoicing.core,', f)
assert z.startswith("      'finance.periods',\n      'invoicing.core',\n"), f
put(f, a + title + b + t2 + o2 + z, o1, t1)

f = 'packages/server/src/testing.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
own = '// `invoicing.core` of part 15 is in no plan: a test grants it by override.\n'
assert o1.endswith(own) and '; `finance.tax` of part 15).\n' in o1, f
c = sub(t1, '`webhooks.core` of part 9, which a test grants by override).\n', '`webhooks.core` of part 9, which a test grants by override; `finance.tax` of part 15).\n', f)
def left_out(var, ours, theirs):
    strip = lambda s: [l.rstrip().removesuffix(',').removesuffix(' &&') for l in lines(s)[:-1]]
    o, t = strip(ours), strip(theirs)
    assert all(re.fullmatch(rf"\s+{var} !== '[a-z.0-9_]+'", l) for l in o + t), (ours, theirs)
    o = [l for l in o if l not in t]
    assert 'finance.tax' in o[0] and 'invoicing.core' in o[-1] and len(o) == 2 and 'finance.periods' in t[-1], (o, t)
    return ' &&\n'.join(t[:-1] + o[:-1] + t[-1:] + o[-1:]) + ',\n'
put(f, a + c + own + b + left_out('key', o2, t2) + z, o1, t1, o2, t2)

f = 'packages/server/test/billing/support.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
own = '    // `invoicing.core` (invoices, part 15) is granted by override.\n'
assert o1.endswith(own) and '`money.numbering` and `finance.tax` are granted by override' in o1, f
c = sub(t1, '`money.numbering` and `webhooks.core` of part 9 are granted by override', '`money.numbering`, `webhooks.core` of part 9 and `finance.tax` are granted by override', f)
put(f, a + c + own + b + left_out('k', o2, t2) + z, o1, t1, o2, t2)

f = 'packages/server/test/billing-stage/matrix.test.ts'
a, (ours, theirs), z = hunks(f, 1)
end = '`.split(/\\s+/);\n'
assert ours.endswith(end) and theirs.endswith(end), f
o, t = ours[:-len(end)].split(), theirs[:-len(end)].split()
more = [w for w in o if w not in t]
assert more == ('finance.tax.codes.list finance.tax.settings.get finance.tax.registrations.list '
                'finance.vat.history invoicing.settings.get').split(), (f, more)
rows = ['']
for w in more:
    if len(rows[-1]) + len(w) > 90:
        rows.append('')
    rows[-1] = (rows[-1] + ' ' + w).strip()
put(f, a + theirs[:-len(end)] + '\n' + '\n'.join('      ' + r for r in rows) + end + z, ours, theirs)

# ---- packages --------------------------------------------------------------------------------------------------------
f = 'packages/server/package.json'
a, (ours, theirs), z = hunks(f, 1)
assert ours + theirs == '    "@erp/ledger": "workspace:*",\n    "@hono/node-server": "catalog:",\n', f
put(f, a + ours + theirs + z)
json.loads(out[f])
f = 'pnpm-lock.yaml'                               # one side whole; `pnpm install` (repeat.sh) brings it in order
put(f, show('MERGE_HEAD', f), show('HEAD', f))

# ---- tables ----------------------------------------------------------------------------------------------------------
f = 'packages/db/src/schema/tenant.ts'             # never line by line: git mixes the shared lines of two tables
ours, theirs = sides(f)
def blocks(s):
    """Each `export const <name>` with the comment above it."""
    found = [m.start() for m in re.finditer(r'^(?://[^\n]*\n)*export const \w+ = ', s, re.M)] + [len(s)]
    return {re.search(r'^export const (\w+)', s[i:j], re.M)[1]: s[i:j].strip('\n') for i, j in zip(found, found[1:])}
def imported(s):
    m = re.search(r"^import \{([^}]*)\} from 'drizzle-orm/pg-core';\n", s, re.M)
    assert m, f
    return m, [n.strip() for n in m[1].split(',') if n.strip()]
o, t, was = blocks(ours), blocks(theirs), blocks(show(BASES[0], f))
more = [n for n in o if n not in t]
assert more == ['taxEntitySettings', 'taxRegistrations', 'taxVatChecks', 'invoicingSettings', 'invoicingPayments'], f'{f}: {more}'
changed = [n for n in o if n in was and o[n] != was[n]]
assert not changed, f'{f}: ours changed a table of another: {changed}'
tax = '\n\n'.join(o[n] for n in more if n.startswith('tax'))
mark = '// The closed periods of each legal entity (part 15, migration 1511_period_locks)'
s = sub(theirs, mark, tax + '\n\n' + mark, f).rstrip('\n') + '\n\n' + '\n\n'.join(o[n] for n in more if not n.startswith('tax')) + '\n'
used = set(re.findall(r'\b(\w+)\(', '\n'.join(o[n] for n in more)))
(m, top), (_, mine) = imported(s), imported(ours)
missing = {n for n in mine if n in used} - set(top)
if missing:
    print('  import from drizzle-orm/pg-core added:', *missing)
    s = s[:m.start()] + 'import {\n' + ''.join(f'  {n},\n' for n in sorted(top + list(missing))) + "} from 'drizzle-orm/pg-core';\n" + s[m.end():]
put(f, s)

f = 'packages/db/src/tenant-tables.ts'
a, (ours, theirs), z = hunks(f, 1)
assert 'tax_vat_checks' in ours and ours.count('restore:') == 1, f
put(f, a + theirs + ours + z)

f = 'packages/db/test/client-role.extras.json'
a, (ours, theirs), z = hunks(f, 1)
put(f, a + theirs + ours + z)
rows, (o, t), b = json.loads(out[f]), (set(json.loads(x)) for x in sides(f)), set(json.loads(show(BASES[0], f)))
assert len(rows) == len(set(rows)) and set(rows) == t | (o - b), f'{f}: {set(rows) ^ (t | (o - b))}'

# counts follow from the merged manifest, and must be main's plus what this branch adds
f = 'packages/db/test/tenant-tables.test.ts'
ours, theirs = sides(f)
manifest = lambda s: re.findall(r"^  (\w+): \{ restore: '(\w+)'", s, re.M)
g = 'packages/db/src/tenant-tables.ts'
kinds = [k for _, k in manifest(out[g])]
n = {k: kinds.count(k) for k in set(kinds)}
mine = dict(manifest(show('HEAD', g)))
new = {x: k for x, k in mine.items() if x not in dict(manifest(show('MERGE_HEAD', g)))}
assert new == {'tax_entity_settings': 'restore', 'tax_registrations': 'restore', 'tax_vat_checks': 'keep',
               'invoicing_settings': 'restore', 'invoicing_payments': 'guard'}, (g, new)
WORD = {2: 'two', 3: 'three', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten'}
s = theirs
s = sub(s, '  // T15D adds `period_locks` as `keep`', ''.join(l + '\n' for l in lines(ours) if 'T15KS02 adds' in l or '(they describe the legal entities' in l)
        + '  // T15D adds `period_locks` as `keep`', f)
s = sub(s, '  // T15DS02 adds the three invoice tables and `document_renders` as `guard`.\n', '  // T15DS02 adds the three invoice tables and `document_renders` as `guard`.\n'
        + ''.join(l + '\n' for l in lines(ours) if l.startswith('  // T15IS02')), f)
k, r = (int(re.search(x, theirs)[1]) for x in (r"expect\(of\('keep'\)\)\.toHaveLength\((\d+)\);", r"expect\(of\('restore'\)\)\.toHaveLength\((\d+)\);"))
assert (n['keep'], n['restore']) == (k + 1, r + 3), (f, n, k, r)
assert f'{k} keep in all' in s and ', T09E, T15D)' in s, f
s = sub(sub(s, f'{k} keep in all', f"{n['keep']} keep in all", f), ', T09E, T15D)', ', T09E, T15K, T15D)', f)
s = sub(s, f"expect(of('keep')).toHaveLength({k});", f"expect(of('keep')).toHaveLength({n['keep']});", f)
title = re.search(r"it\('has \d+ restore, \d+ keep, two counters, three transient and seven guard'", s)
assert title and n['counter'] == 2 and n['transient'] == 3 and n['guard'] == 8, (f, n)
s = sub(s, title[0], f"it('has {n['restore']} restore, {n['keep'] - 2} keep, {WORD[n['counter']]} counters, {WORD[n['transient']]} transient and {WORD[n['guard']]} guard'", f)
s = sub(s, f"    expect(of('restore')).toHaveLength({r});\n", f"    expect(of('restore')).toHaveLength({n['restore']});\n    expect(TENANT_TABLES.invoicing_settings?.restore).toBe('restore');\n", f)
s = sub(s, f'!FEED_KEEP.includes(t))).toHaveLength({k - 2});', f"!FEED_KEEP.includes(t))).toHaveLength({n['keep'] - 2});", f)
s = sub(s, "      'document_renders',\n    ]);\n", "      'document_renders',\n      'invoicing_payments',\n    ]);\n", f)
OWN_COUNTS = r"toHaveLength\(\d+\)|it\('has \d+ restore|keep in all"
print('  counts of tenant tables:', n)
put(f, s, *[l for x in (ours, theirs) for l in lines(x) if re.search(OWN_COUNTS, l)])

# ---- the two tests of part 15 both sides wrote under one name: T15D's keeps the name, T15K's gets one beside it, as
# ---- part 14 has part-14-numbering.test.ts; not a line of either changes
moved = {}
for f, to in (('packages/permissions/test/matrix/part-15.test.ts', 'packages/permissions/test/matrix/part-15-tax.test.ts'),
              ('packages/server/test/isolation/part-15.test.ts', 'packages/server/test/isolation/part-15-tax.test.ts')):
    ours, theirs = sides(f)
    assert 'T15K' in ours and 'finance.tax' in ours or 'tax_vat_checks' in ours, f
    assert not os.path.exists(to), to
    moved[to] = ours
    put(f, theirs, ours)

f = 'packages/server/test/isolation/world.ts'
a, (ours, theirs), z = hunks(f, 1)
put(f, a + sub(theirs, '// its own (T14ES05, T14ES06).\n', '// its own (T14ES05, T14ES06), and that entity a Swedish tax registration (T15KS06).\n', f) + z, theirs)
def fn(s, name):
    m = re.search(rf'^export (?:async )?function {name}\b.*?^\}}\n|^export const {name}\b.*?^\S[^\n]*;\n', s, re.M | re.S)
    assert m, f'{f}: {name}'
    return m[0]
assert fn(out[f], 'fingerprint') == fn(show('MERGE_HEAD', f), 'fingerprint'), f"{f}: fingerprint is not main's"

# ---- the frozen documents: their merged text is git's; the hashes are written by the repository's own tool (repeat.sh)
f = 'tools/contract-frozen.json'
a, (ours, theirs), z = hunks(f, 1)
name = lambda s: [r.split('"')[1] for r in lines(s)[:-1]]
assert name(ours) == name(theirs), f
json.loads(a + theirs + z)
put(f, a + theirs + z, ours)

# ---- nothing is lost, then write ------------------------------------------------------------------------------------
bad = []
from collections import Counter
for f, s in out.items():
    have, old = Counter(l.strip() for l in lines(s)), set()
    for b in BASES:
        old |= set(l.strip() for l in lines(show(b, f)))
    named = set(l.strip() for x in gone[f] for l in lines(x))
    for side, text in zip(('ours', 'theirs'), sides(f)):
        bad += [f'{f}: a line of {side} is lost: {l[:140]}' for l in map(str.strip, lines(text)) if l and l not in have and l not in old | named]
    if f.endswith('.md'):                          # no line twice that no side has twice
        o, t = (Counter(l.strip() for l in lines(x)) for x in sides(f))
        bad += [f'{f}: {c} times (ours {o[l]}, theirs {t[l]}): {l[:140]}' for l, c in have.items() if len(l) > 40 and not l.startswith('| Row |') and c > max(o[l], t[l], 1)]
if bad:
    sys.exit('\n'.join(bad[:60]) + f'\n{len(bad)} lines, nothing written')
left = {f for f in CONFLICTED - set(out) if git('ls-files', '-u', '--', f)}
if left:
    sys.exit('not known here, nothing written; add a rule: ' + ' '.join(sorted(left)))
for f, s in {**out, **moved}.items():
    open(f, 'w').write(s)
    print('resolved', f)
