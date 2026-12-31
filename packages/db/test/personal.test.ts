// Whose rows (docs/design/part-47.md section 4, attacks 2, 14 and 16): the one builder of the
// condition and of the insert's owner on a personal table, and the brand it asks for.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { newId } from '../src/id.ts';
import {
  ownColumns,
  ownRows,
  type PersonalTable,
  type PersonalUser,
  personalUser,
} from '../src/index.ts';

const OWNER: [PersonalTable, string][] = [
  ['personal_users', 'user_id'],
  ['personal_layouts', 'user_id'],
  ['personal_fields', 'user_id'],
  ['personal_values', 'user_id'],
  ['personal_pages', 'user_id'],
  ['personal_page_shares', 'owner_id'],
];

/** What `run` throws; fails when it throws nothing. */
function thrown(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
}

/** Values that look like a `PersonalUser` and were not made by `personalUser`. */
function lookalikes(who: PersonalUser): [string, unknown][] {
  return [
    ['a literal', { tenantId: who.tenantId, userId: who.userId }],
    ['a frozen literal', Object.freeze({ tenantId: who.tenantId, userId: who.userId })],
    ['a copy', { ...who }],
    ['a copy with another user', { ...who, userId: newId() }],
    ['a clone', structuredClone(who)],
    ['an heir', Object.create(who)],
    ['a proxy', new Proxy(who, {})],
    ['an id', who.userId],
    ['null', null],
    ['undefined', undefined],
  ];
}

describe('ownRows', () => {
  it.each(OWNER)('own rows of %s: the tenant and %s, the first two parameters', (table, column) => {
    const [tenantId, userId] = [newId(), newId()];
    expect(ownRows(table, personalUser(tenantId, userId))).toEqual({
      text: `tenant_id = $1::uuid and ${column} = $2::uuid`,
      params: [tenantId, userId],
    });
  });

  it('own rows with an alias: before both columns, in every table', () => {
    const who = personalUser(newId(), newId());
    for (const [table, column] of OWNER) {
      expect(ownRows(table, who, 'p_2')).toEqual({
        text: `p_2.tenant_id = $1::uuid and p_2.${column} = $2::uuid`,
        params: [who.tenantId, who.userId],
      });
    }
  });

  it('own rows with a bad alias: refused', () => {
    const who = personalUser(newId(), newId());
    const bad: unknown[] = [
      '',
      'P',
      '2p',
      '_p',
      'p.q',
      'p q',
      'p-',
      '"p"',
      'p\n',
      'true or p',
      'é',
    ];
    for (const alias of [...bad, null, 1, ['p']]) {
      expect(() => ownRows('personal_fields', who, alias as string), String(alias)).toThrow(
        new TypeError('ownRows: the alias must be a plain lower-case name'),
      );
    }
  });

  it('own rows of an unknown table: refused, also a name every object has', () => {
    const who = personalUser(newId(), newId());
    for (const table of ['records', 'tenant.personal_users', 'constructor', '__proto__', '']) {
      expect(() => ownRows(table as PersonalTable, who), table).toThrow(
        new TypeError('ownRows: the table is not a personal table'),
      );
    }
  });

  it('own rows of a user personalUser did not make: a TypeError that names no id', () => {
    const who = personalUser(newId(), newId());
    for (const [what, value] of lookalikes(who)) {
      const error = thrown(() => ownRows('personal_values', value as PersonalUser));
      expect(error, what).toBeInstanceOf(TypeError);
      expect(error.message, what).toBe(
        'ownRows: the user must be a PersonalUser made by personalUser',
      );
    }
    // The type refuses a literal too: `src/personal.type-cases.ts` holds it to `pnpm typecheck`.
    // @ts-expect-error a PersonalUser comes from personalUser only
    expect(() => ownRows('personal_users', { tenantId: newId(), userId: newId() })).toThrow(
      TypeError,
    );
  });

  it('own rows of upper-case ids: kept in lower case', () => {
    const [tenantId, userId] = [newId(), newId()];
    const who = personalUser(tenantId.toUpperCase(), userId.toUpperCase());
    expect([who.tenantId, who.userId]).toEqual([tenantId, userId]);
    expect(ownRows('personal_pages', who).params).toEqual([tenantId, userId]);
  });

  it('own rows cannot be turned to another user: the user and the parameters are frozen', () => {
    const who = personalUser(newId(), newId());
    const { userId } = who;
    expect(Object.isFrozen(who)).toBe(true);
    expect(() => Object.assign(who, { userId: newId() })).toThrow(TypeError);
    const own = ownRows('personal_layouts', who);
    expect(() => Object.assign(own.params, { 1: newId() })).toThrow(TypeError);
    expect(ownRows('personal_layouts', who).params[1]).toBe(userId);
  });

  it('own rows need two UUIDs: another value is refused by name, without the value', () => {
    const good = newId();
    const bad: unknown[] = ['', 'secret-id', `${good} `, `${good}\n`, `{${good}}`, [good], null, 7];
    for (const value of [...bad, undefined]) {
      expect(thrown(() => personalUser(value as string, good))).toEqual(
        new TypeError('personalUser: the tenant id must be a UUID'),
      );
      expect(thrown(() => personalUser(good, value as string))).toEqual(
        new TypeError('personalUser: the user id must be a UUID'),
      );
    }
  });

  it('own rows have their type cases in src, where typecheck reads them', () => {
    const path = fileURLToPath(new URL('../src/personal.type-cases.ts', import.meta.url));
    const file = readFileSync(path, 'utf8');
    const refused = file.split('\n').filter((l) => l.trim().startsWith('// @ts-expect-error'));
    expect(refused).toHaveLength(3);
    expect(file).toContain('return ownRows(table, { tenantId, userId });');
    expect(file).toContain('return ownColumns(table, { tenantId, userId });');
  });
});

describe('ownColumns', () => {
  it.each(OWNER)('own columns of %s: the tenant and %s with their values', (table, column) => {
    const [tenantId, userId] = [newId(), newId()];
    const own = ownColumns(table, personalUser(tenantId, userId));
    expect(own).toEqual({
      columns: `tenant_id, ${column}`,
      values: '$1::uuid, $2::uuid',
      params: [tenantId, userId],
    });
    expect(Object.isFrozen(own.params)).toBe(true);
  });

  it('own columns of an unknown table: refused', () => {
    const who = personalUser(newId(), newId());
    for (const table of ['records', 'toString', '']) {
      expect(() => ownColumns(table as PersonalTable, who), table).toThrow(
        new TypeError('ownColumns: the table is not a personal table'),
      );
    }
  });

  it('own columns of a user personalUser did not make: a TypeError that names no id', () => {
    const who = personalUser(newId(), newId());
    for (const [what, value] of lookalikes(who)) {
      expect(
        thrown(() => ownColumns('personal_fields', value as PersonalUser)),
        what,
      ).toEqual(new TypeError('ownColumns: the user must be a PersonalUser made by personalUser'));
    }
  });
});
