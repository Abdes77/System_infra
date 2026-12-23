#!/usr/bin/env python3
"""Resolves the conflicts of merge point 1 of T15I (T15K into T15I). Run in the root of the checkout while the
merge is open and after the `git checkout HEAD -- autobuild/...` lines of NEEDS.md. Reads the three versions from
git (base, ours = HEAD, theirs = MERGE_HEAD), so it does not depend on conflict markers. Every edit is asserted:
when a text is not there exactly once it stops and writes nothing for that file."""
import re, subprocess, sys

def show(rev, f):
    return subprocess.run(['git', 'show', f'{rev}:{f}'], check=True, capture_output=True, text=True).stdout
def write(f, s):
    assert not re.search(r'^(<<<<<<<|>>>>>>>)', s, re.M), f
    open(f, 'w').write(s)
    print('resolved', f)
def sub(s, old, new, f):
    assert s.count(old) == 1, f'{f}: {s.count(old)} times: {old[:80]!r}'
    return s.replace(old, new)
def union(f):
    """The merge with every conflicted hunk resolved as: theirs, then ours (T15K before T15I)."""
    s = open(f).read()
    out, n = re.subn(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n', lambda m: m[2] + m[1], s, flags=re.M | re.S)
    assert n, f'{f}: no conflict markers'
    return out, n

# 1. hunks where both sides only add at one place
for f in ['packages/api-contract/src/schemas/index.ts', 'packages/db/src/tenant-tables.ts', 'docs/ARCHITECTURE.md']:
    s, n = union(f)
    assert n == 1, f'{f}: {n} hunks, resolve by hand'
    write(f, s)

# 2. T15I's section stays the last one of DECISIONS.md, so that `cat >>` still lands in it
f = 'docs/DECISIONS.md'
s = open(f).read()
parts = re.split(r'^(?:<<<<<<< |=======$|>>>>>>> )[^\n]*\n', s, flags=re.M)
assert len(parts) == 4 and parts[3] == '', f'{f}: not one hunk at the end, resolve by hand'
write(f, parts[0] + parts[2].rstrip('\n') + '\n\n' + parts[1])

# 3. T15I's side carried into T15K's version of the hunk
f = 'packages/config/src/features.ts'
s = open(f).read()
m = re.search(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n', s, re.M | re.S)
write(f, s[:m.start()] + m[2] + '  },\n  {\n' + m[1] + s[m.end():])

f = 'packages/db/src/schema/tenant.ts'
ours, theirs = show('HEAD', f), show('MERGE_HEAD', f)
block = ours[ours.index('// Invoicing settings, one row per legal entity'):]
assert ours[:-len(block)] == show(subprocess.run(['git', 'merge-base', 'HEAD', 'MERGE_HEAD'], capture_output=True, text=True).stdout.strip(), f) + '\n', f
write(f, theirs.rstrip('\n') + '\n\n' + block)

f = 'packages/db/test/tenant-rows.ts'
s = open(f).read()
m = re.search(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n', s, re.M | re.S)
write(f, s[:m.start()] + m[2] + '  }),\n' + m[1] + s[m.end():])

f = 'packages/db/test/client-role.extras.json'
s = open(f).read()
m = re.search(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n', s, re.M | re.S)
write(f, s[:m.start()] + m[2].rstrip('\n') + ',\n' + m[1] + s[m.end():])

f = 'packages/db/test/tenant-tables.test.ts'
s = show('MERGE_HEAD', f)
s = sub(s, '  // T06AS01: the change log is evidence of what changed',
  '  // T15IS02a adds the invoicing settings of the legal entities, `invoicing_settings` (`restore`).\n'
  '  // T06AS01: the change log is evidence of what changed', f)
s = sub(s, "it('has 56 restore, 37 keep,", "it('has 57 restore, 37 keep,", f)
s = sub(s, "expect(of('restore')).toHaveLength(56);\n",
  "expect(of('restore')).toHaveLength(57);\n    expect(TENANT_TABLES.invoicing_settings?.restore).toBe('restore');\n", f)
write(f, s)

# 4. key lists with a comma at the end of the last entry
f = 'packages/api-contract/test/contract.test.ts'
s = show('MERGE_HEAD', f)
s = sub(s, 'then money.packs, then finance.tax, re-exported unchanged',
  'then money.packs, then finance.tax, then the invoicing key invoicing.core, re-exported unchanged', f)
s = sub(s, "      'finance.tax',\n    ]);", "      'finance.tax',\n      'invoicing.core',\n    ]);", f)
write(f, s)

for f, v in [('packages/server/src/testing.ts', 'key'), ('packages/server/test/billing/support.ts', 'k')]:
    s = open(f).read()
    s, n = re.subn(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n',
      lambda m: m[2].replace(f"{v} !== 'finance.tax',", f"{v} !== 'finance.tax' &&") + m[1], s, flags=re.M | re.S)
    assert n == 1 and f"{v} !== 'finance.tax' &&" in s, f
    write(f, s)

f = 'packages/server/test/billing-stage/matrix.test.ts'
s = open(f).read()
s, n = re.subn(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n',
  lambda m: m[2].replace('finance.vat.history`', 'finance.vat.history\n      invoicing.settings.get`'), s, flags=re.M | re.S)
assert n == 1 and s.count('invoicing.settings.get`') == 1, f
write(f, s)
