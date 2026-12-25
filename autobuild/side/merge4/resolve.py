#!/usr/bin/env python3
"""Resolves the conflicts of merge point 4 of T15I (T15D up to T15DS12, a36d9255c, with main 2e056ed73 in it).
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
if 'docs/DECISIONS.md' in CONFLICTED:
    document('docs/DECISIONS.md', last='## Final build, track T15I')      # `cat >>` still lands in T15I's section
# A hash may be the parent of one merge line only (docs/HOWTO.md, frozen contract, 3). T15D's merge of main names the
# tenancy.md that merge 3 named too: as at merge 3 (b14bc011), this track's own line becomes a change record.
f = 'docs/DECISIONS.md'
MERGE = re.compile(r'^- CONTRACT (\S+) \| file: `([^`]+)` \| sha256: ([0-9a-f]{64}) \| merge of: ([0-9a-f]{64}), ([0-9a-f]{64})$', re.M)
text = out[f] if f in out else open(f).read()      # not conflicted: git's merge of the two
before, own = cut(text, '## Final build, track T15I\n', f)
used = {(m[2], h): m[3] for m in MERGE.finditer(before) for h in (m[4], m[5])}
turned = []
def turn(m):
    clash = [h for h in (m[4], m[5]) if (m[2], h) in used]
    if not clash:
        return m[0]
    assert m[2] == 'docs/contracts/tenancy.md' and len(clash) == 1 and m[3].startswith('6e2ae8d7'), f'{f}: {m[0]}'
    turned.append(m[0])
    return (f"- CONTRACT {m[1]} | file: `{m[2]}` | sha256: {m[3]} | clause: tenancy.md §1.4 | reason: merge 3 of T15I: this track's exceptions "
            f"joined unchanged with T15D's file; written first as a merge line of {m[4]} and {m[5]}, made a change record at "
            f"merge 4 because T15D's merge line {used[(m[2], clash[0])]} also names {clash[0]} as a parent and a hash can be a merge parent once "
            f"| review: autobuild/reports/T15Imerge4.review.md")
own = MERGE.sub(turn, own)
assert len(turned) == 1, (f, turned)
print('  merge line made a change record:', turned[0][:60], '...', turned[0][-140:-130])
out[f], gone[f] = before + own, (*gone.get(f, ()), *turned)
for f in ('docs/THREAT_MODEL.md', 'docs/OPEN_QUESTIONS.md', 'autobuild/FINDINGS.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md',
          'docs/RUNBOOK.md', 'autobuild/FABLE_OWED.md', 'autobuild/UI_DEFERRED.md', 'docs/KPI_LOG.md'):
    document(f)

f = 'docs/ARCHITECTURE.md'                         # one sentence both sides changed: ours removed starter.ts (T15K), theirs added two types
a, (ours, theirs), z = hunks(f, 1)
o = ('`NexusPeriodKind`, `NexusRange` and `NexusTotal`. That makes eighteen values in all. The package\n'
     'holds no tax rates: the country packs are their one source (`packages/country-packs`, track T15K).\n'
     '`determine.ts` and `calculate.ts` are unchanged. The callers will be T15I\n')
t = ('`NexusPeriodKind`, `NexusRange` and `NexusTotal`. That makes twenty values in all while `starter.ts`\n'
     'exists (T15K removes it). The repair of 24 December 2026 adds the types `ServicePlace` and `TaxWarning`.\n'
     'In track T15J `determine.ts` and `calculate.ts` were unchanged. The callers will be T15I\n')
assert (ours, theirs) == (o, t), f
put(f, a + '`NexusPeriodKind`, `NexusRange` and `NexusTotal`. That makes eighteen values in all. The package\n'
    'holds no tax rates: the country packs are their one source (`packages/country-packs`, track T15K).\n'
    'The repair of 24 December 2026 adds the types `ServicePlace` and `TaxWarning`.\n'
    'In track T15J `determine.ts` and `calculate.ts` were unchanged. The callers will be T15I\n' + z, ours, theirs)

# clause 1.4 (one long line): theirs is git's word merge of it, main's sentence on migration 3200; ours the two exceptions
f = 'docs/contracts/tenancy.md'
a, (ours, theirs), z = hunks(f, 1)
assert ours.count('\n') == theirs.count('\n') == 1, f
vat = '`tenant.tax_vat_checks`, which has `SELECT, INSERT` only (a VAT check is evidence, never changed or removed), '
pay = 'only, and `tenant.invoicing_payments`, which has `SELECT, INSERT, UPDATE` only (a payment is voided, never deleted);'
s = sub(theirs, 'an applied pack is never taken back), `tenant.period_locks`', f'an applied pack is never taken back), {vat}`tenant.period_locks`', f)
s = sub(s, '`SELECT, INSERT, UPDATE` only, and `tenant.document_renders`, which has `SELECT, INSERT` only;',
        '`SELECT, INSERT, UPDATE` only, `tenant.document_renders`, which has `SELECT, INSERT` ' + pay, f)
m3200 = ' From migration `3200` on: `EXECUTE` on `tenant.totals_key`, `tenant.totals_add`, `tenant.totals_add_1` and `tenant.totals_sum` (§2.1).'
assert sub(s, m3200, '', f) == ours, f'{f}: more differs than these three sentences'
put(f, a + s + z, ours, theirs)

# ---- readings: theirs (CHAIN.md rule 5: main's readings, then measure again) ----------------------------------------
f = 'autobuild/kpi.json'
if f in CONFLICTED:
    o, t = map(json.loads, sides(f))
    assert set(o) <= set(t), f'{f}: ours has entries theirs lacks: {set(o) - set(t)}'
    put(f, show('MERGE_HEAD', f), show('HEAD', f))

# ---- features: main's new keys, then finance.tax, finance.periods, invoicing.core last ------------------------------
f = 'packages/config/src/features.ts'
a, (ours, theirs), z = hunks(f, 1)
sep = '  },\n  {\n'
assert ours.startswith("    key: 'finance.tax',\n") and ours.count('key:') == 1 and z.startswith(sep + "    key: 'finance.periods',"), f
assert "key: 'invoicing.core'" in z, f
put(f, a + theirs + sep + ours + z)

f = 'packages/api-contract/test/contract.test.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
assert o1.count('\n') == t1.count('\n') == 1 and o2 == "      'finance.tax',\n", f
own = 'then finance.tax, then the period lock key finance.periods, then the invoicing key invoicing.core, '
assert own in o1, f                                # the title only: T15D's merge of main dropped its own words from it
title = sub(t1, 're-exported unchanged from @erp/config', own + 're-exported unchanged from @erp/config', f)
assert z.startswith("      'finance.periods',\n      'invoicing.core',\n"), f
put(f, a + title + b + t2 + o2 + z, o1, t1)

# permissions.md §6 (from T15IS08 on): 6.1 and 6.2 with the entry of recalc.ts are ours, main added 6.3 below them
f = 'docs/contracts/permissions.md'
if f in CONFLICTED:
    a, (o, t), b = hunks(f, 1)
    o, t, old = lines(o)[:-1], lines(t)[:-1], lines(show(BASES[0], f))
    assert len(o) == 2 and len(t) == 3 and t[0] in old and t[1] in old and t[2].startswith('- **6.3**'), f'{f}: look at it'
    assert '`packages/server/src/invoicing/recalc.ts`' in o[0] and 'exactly these ten entries' in o[1], f'{f}: look at it'
    put(f, a + '\n'.join(o + t[2:]) + '\n' + b, '\n'.join(t[:2]))
# the two measured inbox tests (from T15IS08 on): each side gave their workspaces one more feature key; both stay
f = 'packages/server/test/inbox/kpi.test.ts'
if f in CONFLICTED:
    a, (o1, t1), m, (o2, t2), b = hunks(f, 2)
    assert o1 == "  await grantFeatures(t.tenantId, [\n" and o2 == "    'invoicing.core',\n  ]);\n", f'{f}: look at it'
    put(f, a + t1 + m + sub(t2, "    'totals.rollups',\n", "    'totals.rollups',\n    'invoicing.core',\n", f) + b, o1, '  ]);\n')
f = 'packages/server/test/inbox/meta/kpi.test.ts'
if f in CONFLICTED:
    a, (o, t), b = hunks(f, 1)
    call = "  await grantFeatures(t.tenantId, ['inbox.ai.reply', 'webhooks.core', "
    note = [l for l in lines(t) if '`totals.rollups` too' in l]
    assert len(note) == 1 and o.count(call + "'invoicing.core']);\n") == 1 and t.count(call + "'totals.rollups']);\n") == 1, f'{f}: look at it'
    grant = """  await grantFeatures(t.tenantId, [
    'inbox.ai.reply',
    'webhooks.core',
    'totals.rollups',
    'invoicing.core',
  ]);
"""
    put(f, a + sub(o, call + "'invoicing.core']);\n", note[0] + '\n' + grant, f) + b, o, t)
def left_out(var, ours, theirs):
    strip = lambda s: [l.rstrip().removesuffix(',').removesuffix(' &&') for l in lines(s)[:-1]]
    o, t = strip(ours), strip(theirs)
    assert all(re.fullmatch(rf"\s+(?:{var} !== '[a-z.0-9_]+'|!{var}\.startsWith\('[a-z]+\.'\))", l) for l in o + t), (ours, theirs)
    o = [l for l in o if l not in t]
    assert 'finance.tax' in o[0] and 'invoicing.core' in o[-1] and len(o) == 2 and 'finance.periods' in t[-1], (o, t)
    return ' &&\n'.join(t[:-1] + o[:-1] + t[-1:] + o[-1:]) + ',\n'
f = 'packages/server/src/testing.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
assert '; `finance.tax` of part 15).\n' in o1 and o1.count('\n') == 2 and t1.count('\n') == 3 and z.count("'invoicing.core'") == 0, f
c = sub(t1, 'the `advertising.*` keys of part 41, which a test grants by override).\n', 'the `advertising.*` keys of part 41, which a test grants by override; `finance.tax` of part 15).\n', f)
put(f, a + c + b + left_out('key', o2, t2) + z, o1, t1, o2, t2)

f = 'packages/server/test/billing/support.ts'
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
assert '`webhooks.core` of part 9 and `finance.tax` are granted by override' in o1 and o1.count('\n') == 2 and t1.count('\n') == 3, f
c = sub(t1, '`money.numbering` and `webhooks.core` of part 9 are granted by override', '`money.numbering`, `webhooks.core` of part 9 and `finance.tax` are granted by override', f)
put(f, a + c + b + left_out('k', o2, t2) + z, o1, t1, o2, t2)

# ---- packages --------------------------------------------------------------------------------------------------------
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
assert 'tax_vat_checks' in ours and ours.count('restore:') == 1 and theirs.count('restore:') == 1, f
put(f, a + theirs + ours + z)

f = 'packages/db/test/client-role.extras.json'
a, (ours, theirs), z = hunks(f, 1)
put(f, a + theirs + ours + z)
rows, (o, t), b = json.loads(out[f]), (set(json.loads(x)) for x in sides(f)), set(json.loads(show(BASES[0], f)))
assert len(rows) == len(set(rows)) and set(rows) == t | (o - b), f'{f}: {set(rows) ^ (t | (o - b))}'

# counts follow from the merged manifest, and must be theirs plus what this branch adds
f = 'packages/db/test/tenant-tables.test.ts'
_, theirs = sides(f)
a, (o1, t1), b, (o2, t2), z = hunks(f, 2)
manifest = lambda s: re.findall(r"^  (\w+): \{ restore: '(\w+)'", s, re.M)
g = 'packages/db/src/tenant-tables.ts'
kinds = [k for _, k in manifest(out[g])]
n = {k: kinds.count(k) for k in set(kinds)}
mine = dict(manifest(show('HEAD', g)))
new = {x: k for x, k in mine.items() if x not in dict(manifest(show('MERGE_HEAD', g)))}
assert new == {'tax_entity_settings': 'restore', 'tax_registrations': 'restore', 'tax_vat_checks': 'keep',
               'invoicing_settings': 'restore', 'invoicing_payments': 'guard'}, (g, new)
WORD = {2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten'}
k, r = (int(re.search(x, t2)[1]) for x in (r"expect\(of\('keep'\)\)\.toHaveLength\((\d+)\);", r"expect\(of\('restore'\)\)\.toHaveLength\((\d+)\);"))
assert (n['keep'], n['restore']) == (k + 1, r + 3), (f, n, k, r)
s = sub(sub(t2, f'{k} keep in all', f"{n['keep']} keep in all", f), ', T15D)', ', T15K, T15D)', f)
s = sub(s, f"expect(of('keep')).toHaveLength({k});", f"expect(of('keep')).toHaveLength({n['keep']});", f)
title = re.search(r"it\('has \d+ restore, \d+ keep, \w+ counters, \w+ transient and (\w+) guard'", s)
assert title and WORD[n['guard'] - 1] == title[1], (f, n)
s = sub(s, title[0], f"it('has {n['restore']} restore, {n['keep'] - 2} keep, {WORD[n['counter']]} counters, {WORD[n['transient']]} transient and {WORD[n['guard']]} guard'", f)
s = sub(s, f"    expect(of('restore')).toHaveLength({r});\n", f"    expect(of('restore')).toHaveLength({n['restore']});\n    expect(TENANT_TABLES.invoicing_settings?.restore).toBe('restore');\n", f)
s = sub(s, f'!FEED_KEEP.includes(t))).toHaveLength({k - 2});', f"!FEED_KEEP.includes(t))).toHaveLength({n['keep'] - 2});", f)
OWN_COUNTS = r"toHaveLength\(\d+\)|it\('has \d+ restore|keep in all"
print('  counts of tenant tables:', n)
put(f, a + t1 + o1 + b + s + z, *[l for x in (o2, t2) for l in lines(x) if re.search(OWN_COUNTS, l)])

# ---- the seed's head: theirs, with this branch's words on document tables
f = 'tools/seed/index.mjs'
a, (ours, theirs), z = hunks(f, 1)
assert theirs.count('\n') == 5 and ours.count('\n') == 3 and ours.startswith('//                 of that name, ten records per record type (none of a document table); acme\n'), f
keep = theirs[theirs.index('//   basic '):]
put(f, a + ours + keep + z, theirs[:theirs.index('//   basic ')])

# ---- isolation: the fingerprint is theirs, but for this branch's own entries (after.py)
f = 'packages/server/test/isolation/world.ts'
def fn(s, name):
    m = re.search(rf'^export (?:async )?function {name}\b.*?^\}}\n|^export const {name}\b.*?^\S[^\n]*;\n', s, re.M | re.S)
    return m and m[0]
assert fn(open(f).read(), 'fingerprint') == fn(show('MERGE_HEAD', f), 'fingerprint'), f"{f}: fingerprint is not main's"

# ---- the frozen documents: the hashes are written by the repository's own tool (repeat.sh)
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
for f, s in out.items():
    open(f, 'w').write(s)
    print('resolved', f)
