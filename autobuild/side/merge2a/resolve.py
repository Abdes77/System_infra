#!/usr/bin/env python3
"""Resolves the conflicts of merge point 2a of T15I (T15D into T15I). Run in the root of the checkout while the
merge is open and after the `git checkout HEAD -- autobuild/...` lines of NEEDS.md. Every edit is asserted: when a
text is not there exactly once, or a file has another number of hunks, it stops and writes nothing at all.
Order everywhere: T14K, T15K, T15D, T15I."""
import hashlib, json, re, subprocess

HUNK = re.compile(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n', re.M | re.S)
out = {}

def git(*a):
    return subprocess.run(['git', *a], check=True, capture_output=True, text=True).stdout
def show(rev, f):
    return git('show', f'{rev}:{f}')
BASE = git('merge-base', 'HEAD', 'MERGE_HEAD').strip()
def put(f, s):
    assert not re.search(r'^(<<<<<<<|=======$|>>>>>>>)', s, re.M), f
    out[f] = s
def sub(s, old, new, f):
    assert s.count(old) == 1, f'{f}: {s.count(old)} times: {old[:80]!r}'
    return s.replace(old, new)
def one(f):
    """The text before the only conflicted hunk, ours, theirs, the text after it."""
    s = open(f).read()
    found = list(HUNK.finditer(s))
    assert len(found) == 1, f'{f}: {len(found)} hunks, resolve by hand'
    m = found[0]
    return s[:m.start()], m[1], m[2], s[m.end():]
def cut(s, mark, f):
    """s split before `mark`, which is there once."""
    assert s.count(mark) == 1, f'{f}: {s.count(mark)} times: {mark!r}'
    i = s.index(mark)
    return s[:i], s[i:]

# 1. readings: both sides in full
f = 'docs/KPI_LOG.md'
a, ours, theirs, z = one(f)
put(f, a + ours + theirs + z)

# 2. T15I's section stays the last one of DECISIONS.md, so that `cat >>` still lands in it
f = 'docs/DECISIONS.md'
a, ours, theirs, z = one(f)
assert z == '', f'{f}: the hunk is not at the end'
before, own = cut(ours, '## Final build, track T15I\n', f)
assert theirs.startswith('## Final build, track T15D\n') and '\n## ' not in own and '\n## ' not in theirs, f
put(f, a + before + theirs.rstrip('\n') + '\n\n' + own)

# 3. tables: git mixes the shared lines of two tables into the hunks, so the blocks are joined whole
f = 'packages/db/src/schema/tenant.ts'
base, ours, theirs = show(BASE, f), show('HEAD', f), show('MERGE_HEAD', f)
assert ours.startswith(base) and theirs.startswith(base), f'{f}: a side changed more than its end'
packs, own = cut(ours[len(base):], '// Invoicing settings, one row per legal entity', f)
put(f, base + packs.rstrip('\n') + '\n\n' + theirs[len(base):].strip('\n') + '\n\n' + own)

# 4. lists where each side adds its entries at one place
f = 'packages/db/src/tenant-tables.ts'
a, ours, theirs, z = one(f)
put(f, a + ours + theirs + z)

f = 'packages/db/test/tenant-rows.ts'
a, ours, theirs, z = one(f)
packs, own = cut(ours, '  invoicing_settings: (tenantId) => ({\n', f)
put(f, a + packs + theirs + own + z)

f = 'packages/db/test/client-role.extras.json'
a, ours, theirs, z = one(f)
own = '  "SELECT, INSERT, UPDATE, DELETE on tenant.invoicing_settings"\n'
assert ours.endswith(own), f'{f}: the last line of ours'
s = a + ours[:-len(own)] + theirs.rstrip('\n') + ',\n' + own + z
assert len(json.loads(s)) == len(set(json.loads(s))), f
assert set(json.loads(s)) == set(json.loads(show('HEAD', f))) | set(json.loads(show('MERGE_HEAD', f))), f
put(f, s)

# 5. counts: base 38 keep, 53 restore, 1 guard; T15K + T15I add 1 keep, 4 restore; T15D adds 1 keep, 4 guard
f = 'packages/db/test/tenant-tables.test.ts'
s = show('MERGE_HEAD', f)
ours = show('HEAD', f)
lines = re.search(r'^  // T15KS02 adds the three tax tables:.*?\n(?=  // T15IS02a adds)', ours, re.M | re.S)
own = re.search(r'^  // T15IS02a adds the invoicing settings[^\n]*\n(?=  // T06AS01)', ours, re.M)
assert lines and own, f
assert "it('has 57 restore, 37 keep, two counters, two transient and one guard'" in ours, f
s = sub(s, '  // T15D adds `period_locks` as `keep`', lines[0] + '  // T15D adds `period_locks` as `keep`', f)
s = sub(s, '  // T06AS01: the change log is evidence', own[0] + '  // T06AS01: the change log is evidence', f)
s = sub(s, '39 keep in all (T06A, T11A, T19A, T20A, T05, T15D)', '40 keep in all (T06A, T11A, T19A, T20A, T05, T15K, T15D)', f)
s = sub(s, "expect(of('keep')).toHaveLength(39);", "expect(of('keep')).toHaveLength(40);", f)
s = sub(s, "it('has 53 restore, 37 keep, two counters, two transient and five guard'",
  "it('has 57 restore, 38 keep, two counters, two transient and five guard'", f)
s = sub(s, "    expect(of('restore')).toHaveLength(53);\n",
  "    expect(of('restore')).toHaveLength(57);\n    expect(TENANT_TABLES.invoicing_settings?.restore).toBe('restore');\n", f)
s = sub(s, "!FEED_KEEP.includes(t))).toHaveLength(37);", "!FEED_KEEP.includes(t))).toHaveLength(38);", f)
put(f, s)

# 6. the frozen contract: one sentence of §1.4 with the tables of both sides
f = 'docs/contracts/tenancy.md'
ours, theirs = show('HEAD', f), show('MERGE_HEAD', f)
entity = 'has `SELECT, INSERT, UPDATE` only (no `DELETE`: an entity is archived, never deleted)'
packs = ', `tenant.country_pack_entities`, which has `SELECT, INSERT, UPDATE` only (no `DELETE`: an applied pack is never taken back)'
vat = ', and `tenant.tax_vat_checks`, which has `SELECT, INSERT` only (a VAT check is evidence, never changed or removed);'
documents = ', `tenant.period_locks`, `tenant.rt_invoice`, `tenant.rt_invoice_line` and `tenant.rt_invoice_tax`, which have `SELECT, INSERT, UPDATE` only'
renders = ', and `tenant.document_renders`, which has `SELECT, INSERT` only;'
old = show(BASE, f)
assert sub(old, entity + ';', entity + packs + vat, f) == ours, f'{f}: ours changed more than §1.4'
assert sub(old, entity + ';', entity + documents + renders, f) == theirs, f'{f}: theirs changed more than §1.4'
put(f, sub(old, entity + ';', entity + packs + vat.replace(', and ', ', ', 1)[:-1] + documents + renders, f))

# 7. the manifest: `pnpm contract:record` would write the same
f = 'tools/contract-frozen.json'
a, ours, theirs, z = one(f)
assert ours.count('\n') == theirs.count('\n') == 1 and '"docs/contracts/tenancy.md"' in ours, f
sha = hashlib.sha256(out['docs/contracts/tenancy.md'].encode()).hexdigest()
s = a + f'    "docs/contracts/tenancy.md": "{sha}",\n' + z
json.loads(s)
put(f, s)

left = set(git('diff', '--name-only', '--diff-filter=U').split())
for f, s in out.items():
    open(f, 'w').write(s)
    print('resolved', f)
print('not known here, resolve by NEEDS.md:', ' '.join(sorted(left - set(out))) or 'none')
