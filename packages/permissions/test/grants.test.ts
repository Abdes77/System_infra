// grantsOf: the seven keys, the implication of `customize`, role lists with duplicates
// (docs/contracts/permissions.md §1.2, §2.8).
import { describe, expect, it } from 'vitest';
import {
  CONFIG_EDIT_GRANT_KEYS,
  CONFIG_GRANT_KEYS,
  GRANT_KEYS,
  grantsOf,
  type RoleDef,
} from '../src/index.ts';

const R1 = '0190e000-0000-7000-8000-000000000001';
const R2 = '0190e000-0000-7000-8000-000000000002';
const role = (id: string, grants: RoleDef['grants']): RoleDef => ({ id, grants, rules: {} });

describe('the grant keys', () => {
  it('are the seven, in order', () => {
    expect([...GRANT_KEYS]).toEqual([
      'customize',
      'manageMembers',
      'config.edit.pages',
      'config.edit.data',
      'config.edit.workflows',
      'config.edit.roles',
      'config.publish',
    ]);
    expect([...CONFIG_EDIT_GRANT_KEYS]).toEqual(GRANT_KEYS.slice(2, 6));
    expect([...CONFIG_GRANT_KEYS]).toEqual(GRANT_KEYS.slice(2));
  });
});

describe('grantsOf', () => {
  it('returns every key, false for no role', () => {
    const grants = grantsOf([]);
    expect(Object.keys(grants)).toEqual([...GRANT_KEYS]);
    expect(Object.values(grants).every((v) => v === false)).toBe(true);
  });

  it('customize gives the five builder keys and not manageMembers', () => {
    const grants = grantsOf([role(R1, { customize: true })]);
    for (const key of CONFIG_GRANT_KEYS) expect(grants[key]).toBe(true);
    expect(grants.customize).toBe(true);
    expect(grants.manageMembers).toBe(false);
  });

  it('customize: false implies nothing', () => {
    const grants = grantsOf([role(R1, { customize: false })]);
    expect(Object.values(grants).every((v) => v === false)).toBe(true);
  });

  it.each(CONFIG_GRANT_KEYS)('%s alone implies nothing else, not customize', (key) => {
    const grants = grantsOf([role(R1, { [key]: true })]);
    for (const k of GRANT_KEYS) expect(grants[k]).toBe(k === key);
  });

  it('manageMembers implies nothing else', () => {
    const grants = grantsOf([role(R1, { manageMembers: true })]);
    for (const k of GRANT_KEYS) expect(grants[k]).toBe(k === 'manageMembers');
  });

  it('keys of several roles are united', () => {
    const grants = grantsOf([
      role(R1, { 'config.edit.pages': true }),
      role(R2, { 'config.publish': true, manageMembers: true }),
    ]);
    expect(grants).toEqual({
      customize: false,
      manageMembers: true,
      'config.edit.pages': true,
      'config.edit.data': false,
      'config.edit.workflows': false,
      'config.edit.roles': false,
      'config.publish': true,
    });
  });

  it('a role list with duplicates gives the same answer as one without', () => {
    const a = role(R1, { customize: true });
    const b = role(R2, { 'config.edit.roles': true });
    expect(grantsOf([a, b, a, b, a])).toEqual(grantsOf([a, b]));
  });

  it('a value that is not true grants nothing', () => {
    const odd = { id: R1, grants: { customize: 'true' }, rules: {} } as unknown as RoleDef;
    expect(grantsOf([odd]).customize).toBe(false);
    expect(grantsOf([odd])['config.publish']).toBe(false);
  });
});
