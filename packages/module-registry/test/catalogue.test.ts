// The names an app may call: the procedures of the entries that are not retired.
import { describe, expect, it } from 'vitest';
import { type CatalogueEntry, catalogueProcedures } from '../src/catalogue.ts';

const seats: CatalogueEntry = {
  name: 'members.seats',
  kind: 'one',
  procedure: 'views.members.seats',
  labelKey: 'members:views.seats',
  feature: 'core',
  effect: 'read',
  scope: 'tenant',
  columns: { used: { type: 'number', labelKey: 'members:columns.used' } },
  title: 'used',
};
const remove: CatalogueEntry = {
  name: 'members.remove',
  kind: 'operation',
  procedure: 'members.remove',
  labelKey: 'members:operations.remove',
  feature: 'core',
  effect: 'change',
  scope: 'tenant',
  grant: 'members.manage',
  args: {},
  refresh: ['members.seats'],
  doneKey: 'members:done.removed',
};

describe('catalogueProcedures', () => {
  it('names the procedure of each view and operation once', () => {
    const again: CatalogueEntry = { ...remove, name: 'members.leave' };
    expect([...catalogueProcedures([seats, remove, again])]).toEqual([
      'views.members.seats',
      'members.remove',
    ]);
    expect(catalogueProcedures([]).size).toBe(0);
  });

  it('leaves out a retired entry, but not a procedure that another one still names', () => {
    const retired: CatalogueEntry = { ...remove, retired: true };
    expect([...catalogueProcedures([seats, retired])]).toEqual(['views.members.seats']);
    const heir: CatalogueEntry = { ...remove, name: 'members.leave' };
    expect(catalogueProcedures([retired, heir]).has('members.remove')).toBe(true);
  });
});
