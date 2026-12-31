// `installRoleIssues` (docs/design/part-48.md D5): what a change of the layers puts into hands that hold
// a role already, asked of `roleDelegationIssues`.
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import type { ConfigStack, RawLayer } from '../../src/index.ts';
import { composeLayers, installRoleIssues } from '../../src/index.ts';
import { emptyBase } from './publish.ts';

const [CUSTOMER, NAME, SECRET, NEW_JSON, NEW_TABLE] = [newId(), newId(), newId(), newId(), newId()];
const [READER, OTHER, MANAGER, BROUGHT] = [newId(), newId(), newId(), newId()];
const allow = { allow: true };
const type = (id: string, key: string, storage: object = { storage: 'json' }) => ({
  ...{ id, kind: 'record_type', key, rev: 1 },
  body: { name: { en: key }, pluralName: { en: key }, ...storage },
});
const field = (id: string, key: string, body: object) => ({
  ...{ id, kind: 'field', key, rev: 1 },
  body: { typeId: CUSTOMER, type: 'text', name: { en: key }, order: 10, ...body },
});
const role = (id: string, key: string, rules: object, grants: object = {}) => ({
  ...{ id, kind: 'role', key, rev: 1 },
  body: { name: { en: key }, grants, rules },
});
const own = emptyBase();
const stackOf = (...objects: object[]): ConfigStack => {
  const raw = { ...own, doc: { schemaVersion: 2, objects } } as unknown as RawLayer;
  return { layers: composeLayers([raw]), doc: { schemaVersion: 2, objects: [] } };
};
const types = [type(CUSTOMER, 'customer'), field(NAME, 'customer_name', {})];
const manager = role(MANAGER, 'manager', { [CUSTOMER]: { read: allow } });
const before = stackOf(
  ...types,
  manager,
  role(READER, 'reader', {}),
  role(OTHER, 'other', { [CUSTOMER]: { read: allow, tags: { private: 'hidden' } } }),
);
const otherAsBefore = role(OTHER, 'other', {
  [CUSTOMER]: { read: allow, tags: { private: 'hidden' } },
});
/** The version after, in which the role READER has these rules. */
const after = (rules: object, ...more: object[]) =>
  stackOf(...types, manager, otherAsBefore, role(READER, 'reader', rules), ...more);
const refused = (...ids: string[]) =>
  ids.map((id) => ({ path: `objects.${id}`, code: 'exceeds_own_rights' }));
const readsCustomers = after({ [CUSTOMER]: { read: allow } });

describe('installRoleIssues', () => {
  it('names a held role that gets more than the acting person holds', () => {
    const assignedRoleIds = [READER];
    const ask = (heldRoleIds: string[] | null) =>
      installRoleIssues(before, readsCustomers, { heldRoleIds, assignedRoleIds });
    expect(ask([])).toEqual(refused(READER));
    expect(ask([MANAGER])).toEqual([]);
    // Without an acting person every changed role is named.
    expect(ask(null)).toEqual(refused(READER));
  });

  it('leaves out a role that nobody holds, also when the new schema reads it in another way', () => {
    expect(
      installRoleIssues(before, readsCustomers, { heldRoleIds: [], assignedRoleIds: [OTHER] }),
    ).toEqual([]);
    // The role OTHER keeps its body; a tag on a new field of customers changes what it gives.
    const tagged = after({}, field(SECRET, 'customer_secret', { tags: ['private'] }));
    const ask = (assignedRoleIds: string[]) =>
      installRoleIssues(before, tagged, { heldRoleIds: null, assignedRoleIds });
    expect(ask([OTHER])).toEqual(refused(OTHER));
    expect(ask([])).toEqual([]);
  });

  it('leaves out rules for a type the change brings, on a typed table too, and no other rule', () => {
    const brings = [
      type(NEW_JSON, 'new_json'),
      type(NEW_TABLE, 'new_table', { storage: 'table', table: 'rt_sample' }),
    ];
    const fresh = { [NEW_JSON]: { read: allow }, [NEW_TABLE]: { read: allow, delete: allow } };
    const asked = { heldRoleIds: [], assignedRoleIds: [READER] };
    expect(installRoleIssues(before, after(fresh, ...brings), asked)).toEqual([]);
    const both = after({ ...fresh, [CUSTOMER]: { read: allow } }, ...brings);
    expect(installRoleIssues(before, both, asked)).toEqual(refused(READER));
  });

  it('leaves out a role that was not live before, though something names it', () => {
    const brings = after({}, role(BROUGHT, 'brought', { [CUSTOMER]: { read: allow } }));
    const asked = { heldRoleIds: [], assignedRoleIds: [BROUGHT] };
    expect(installRoleIssues(before, brings, asked)).toEqual([]);
  });

  it('judges the grants of a held role, and one that goes', () => {
    const granted = stackOf(
      ...types,
      ...[manager, otherAsBefore],
      role(READER, 'reader', {}, { customize: true }),
    );
    const asked = { heldRoleIds: [MANAGER], assignedRoleIds: [READER, OTHER] };
    expect(installRoleIssues(before, granted, asked)).toEqual(refused(READER));
    const gone = stackOf(...types, manager, role(READER, 'reader', {}));
    expect(installRoleIssues(before, gone, { ...asked, heldRoleIds: [] })).toEqual(refused(OTHER));
    expect(installRoleIssues(before, gone, { heldRoleIds: [], assignedRoleIds: [] })).toEqual([]);
  });

  it('changes neither of its two stacks', () => {
    const copies = structuredClone([before, readsCustomers]);
    installRoleIssues(before, readsCustomers, { heldRoleIds: [], assignedRoleIds: [READER] });
    expect([before, readsCustomers]).toEqual(copies);
  });
});
