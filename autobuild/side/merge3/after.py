#!/usr/bin/env python3
"""What git does not show at merge point 3, each with its reason. Run by repeat.sh after resolve.py. Every edit is asserted by text."""
def edit(f, old, new):
    s = open(f).read()
    assert s.count(old) == 1, f'{f}: {s.count(old)} times: {old[:80]!r}'
    open(f, 'w').write(s.replace(old, new))
    print('repaired', f)

# T15DS08b added the column service_place to rt_invoice_line and marks it `optional` in the registry: a template of an
# earlier version need not map it. The CRM template (T15IS01b) does not yet; T15IS16b adds the field on the product and
# the line. T15IS01b's test asked for a field per registered column. It still does, for every column but this one, which
# is named: the test pins that it is optional and not mapped, so T15IS16b has to take it off the list.
f = 'packages/server/test/crm-template.test.ts'
edit(f, """    const columns = Object.entries(table?.columns ?? {});
    expect(columns.length).toBeGreaterThan(0);
""", """    const all = Object.entries(table?.columns ?? {});
    // Columns of T15DS08b no field maps yet (T15IS16b maps `service_place`), each optional.
    const unmapped = key === 'invoice_line' ? ['service_place'] : [];
    for (const column of unmapped) {
      expect(table?.columns[column]?.optional, column).toBe(true);
      expect(fieldOfColumn(type, column), column).toBeNull();
    }
    const columns = all.filter(([column]) => !unmapped.includes(column));
    expect(columns).toHaveLength(all.length - unmapped.length);
    expect(columns.length).toBeGreaterThan(0);
""")
