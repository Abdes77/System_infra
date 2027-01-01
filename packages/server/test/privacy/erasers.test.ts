// The register of erasers and the hash of an erased address (step TPREP1S10; docs/design/part-50.md 4;
// autobuild/SPEC.md Q50.124). That a restore erases again what stands in `preparation_erasures` is
// packages/server-admin/test/restore/preparation-erasures.test.ts.
import { createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { AUDIT_LOG_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Subject } from '../../src/checklists/index.ts';
import { erasuresSince } from '../../src/checklists/restore.ts';
import {
  eraseHash,
  eraseWithAll,
  matchesHash,
  type PersonEraser,
  personErasers,
  registerPersonEraser,
} from '../../src/privacy/erasers.ts';
import {
  auditAbout,
  erasuresOf,
  FULL,
  fullOne,
  leftOf,
  NOTHING,
  subjectsIn,
} from '../checklists/gone-support.ts';
import { type SaveOffice, saveOffice, trailText } from '../checklists/save-support.ts';
import { inChange, newDeal, stored } from '../checklists/support.ts';
import { useLocalStore } from '../files/support.ts';

const [keyA, keyB] = [randomBytes(32).toString('base64'), randomBytes(32).toString('base64')];
/** A name that stands nowhere else, so that it is found wherever it leaks. */
const ADDRESS = 'anna.berg@erased-person.test';

const keys = (ring: string) => vi.stubEnv('TENANT_SECRETS_KEYS', ring);
const undo: (() => void)[] = [];
beforeEach(() => {
  useLocalStore();
  keys(`a1:${keyA}`);
});
afterEach(() => {
  for (const remove of undo.splice(0)) remove();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeConnections();
});

describe('the hash of an address', () => {
  const tenant = newId();

  it('is made with a key of the tenant that seals no secret', () => {
    const made = (info: string) => {
      const master = Buffer.from(keyA, 'base64');
      const own = Buffer.from(hkdfSync('sha256', master, 'erp-tenant-secrets-v1', info, 32));
      return `a1:${createHmac('sha256', own).update(ADDRESS).digest('hex')}`;
    };
    const hash = eraseHash(tenant, ADDRESS);
    expect(hash).toEqual({ key: made(`erased-address:${tenant}`) });
    expect(hash?.key).toMatch(/^a1:[0-9a-f]{64}$/);
    // The `info` of the secret box is the tenant id alone.
    expect(hash?.key).not.toBe(made(tenant));
    expect(eraseHash(newId(), ADDRESS)).not.toEqual(hash);
  });

  it('is the same however the address is written', () => {
    const stored = eraseHash(tenant, ADDRESS)?.key as string;
    for (const written of [ADDRESS, ` ${ADDRESS}\n`, ADDRESS.toUpperCase()]) {
      expect(eraseHash(tenant, written)).toEqual({ key: stored });
      expect(matchesHash(tenant, written, stored)).toBe(true);
    }
    expect(matchesHash(tenant, `x${ADDRESS}`, stored)).toBe(false);
    expect(matchesHash(tenant, '', stored)).toBe(false);
    expect(matchesHash(newId(), ADDRESS, stored)).toBe(false);
    expect(matchesHash(tenant, ADDRESS, stored.slice(0, -1))).toBe(false);
  });

  it('made under an older key of the ring is known; one whose key is gone says so', () => {
    const old = eraseHash(tenant, ADDRESS)?.key as string;
    keys(`b2:${keyB},a1:${keyA}`);
    expect(eraseHash(tenant, ADDRESS)?.key).toMatch(/^b2:/);
    expect(matchesHash(tenant, ADDRESS, old)).toBe(true);
    expect(matchesHash(tenant, `x${ADDRESS}`, old)).toBe(false);
    keys(`b2:${keyB}`);
    expect(matchesHash(tenant, ADDRESS, old)).toBe('key_gone');
  });

  it('is not made without a usable key, and nothing throws', () => {
    const old = eraseHash(tenant, ADDRESS)?.key as string;
    for (const ring of ['', '  ', 'a1', `a1:${keyA},a1:${keyB}`]) {
      keys(ring);
      expect(eraseHash(tenant, ADDRESS)).toBeNull();
      expect(matchesHash(tenant, ADDRESS, old)).toBe('key_gone');
    }
  });

  it('is not made for no tenant or no address, which is an error of the code', () => {
    expect(() => eraseHash('', ADDRESS)).toThrow(TypeError);
    expect(() => eraseHash(tenant, ' ')).toThrow(TypeError);
  });
});

describe('the register', () => {
  const eraser = (key: string): PersonEraser => ({ key, erase: async () => ({ count: 0 }) });
  const order = () => personErasers().map(({ key }) => key);

  it('has the checklists, and keeps the order of registration', () => {
    expect(order()).toEqual(['checklists']);
    undo.push(registerPersonEraser(eraser('zz_first')));
    const remove = registerPersonEraser(eraser('aa_second'));
    undo.push(remove);
    expect(order()).toEqual(['checklists', 'zz_first', 'aa_second']);
    remove();
    expect(order()).toEqual(['checklists', 'zz_first']);
  });

  it('takes a key once, and only one of its form', () => {
    expect(() => registerPersonEraser(eraser('checklists'))).toThrow(/there already/);
    for (const key of ['', 'Two words', '1st']) {
      expect(() => registerPersonEraser(eraser(key))).toThrow(TypeError);
    }
    expect(order()).toEqual(['checklists']);
  });
});

describe('the erasure of a person', () => {
  let office: SaveOffice;
  beforeAll(async () => {
    office = await saveOffice();
  }, 60_000);

  const erase = (subject: Subject, emails: readonly string[]) =>
    inChange(office.callers.owner, (change) => eraseWithAll(change, { subject, emails }));
  const auditOf = async ({ id }: Subject) =>
    (
      await stored<{ detail: unknown }>(
        office.tenantId,
        `select detail from ${AUDIT_LOG_SOURCE} a
          where tenant_id = $1::uuid and action = 'person.erase' and object_kind = 'record'
            and object_id = $2::text order by id`,
        [id],
      )
    ).map(({ detail }) => detail);
  const hashOf = (address: string) => eraseHash(office.tenantId, address)?.key as string;

  it('runs every eraser with the person and adds up what went', async () => {
    const { tenantId, users } = office;
    const { id } = await fullOne(office, 'locked');
    const [subject] = (await subjectsIn(tenantId, id)) as [Subject];
    expect(await leftOf(tenantId, id)).toEqual(FULL);
    const seen: unknown[] = [];
    undo.push(
      registerPersonEraser({
        key: 'test_eraser',
        erase: async ({ tx, actor }, person) => {
          // The one before it is done.
          const rows = await tx.query(
            'select 1 from tenant.checklists where tenant_id = $1::uuid and id = $2::uuid',
            [tx.tenantId, id],
          );
          seen.push({ left: rows.length, by: actor.userId, person });
          return { count: 4 };
        },
      }),
    );
    expect(await erase(subject, [ADDRESS])).toEqual({ count: 5 });

    expect(seen).toEqual([{ left: 0, by: users.owner, person: { subject, emails: [ADDRESS] } }]);
    expect(await leftOf(tenantId, id)).toEqual(NOTHING);
    expect(await erasuresOf(tenantId, id)).toMatchObject([{ kind: 'checklist', by: users.owner }]);
    expect(await auditAbout(tenantId, id, 'checklist.remove')).toMatchObject([
      { why: 'erased', reason: 'person_erased' },
    ]);
    expect(await auditOf(subject)).toEqual([
      {
        ...{ typeId: subject.typeId, recordId: subject.id, addresses: 1 },
        erased: { checklists: 1, test_eraser: 4 },
      },
    ]);
  });

  it('keeps one row for each address, and one more when it is erased again', async () => {
    const { tenantId, users, callers } = office;
    const person = await newDeal(callers.owner);
    const other = 'anna.work@erased-person.test';
    const given = [ADDRESS, ` ${ADDRESS.toUpperCase()}`, '', ' ', other];
    const before = (await erasuresOf(tenantId, hashOf(ADDRESS))).length;
    expect(await erase(person, given)).toEqual({ count: 0 });
    expect(await erasuresOf(tenantId, hashOf(ADDRESS))).toHaveLength(before + 1);
    expect(await erasuresOf(tenantId, hashOf(other))).toMatchObject([
      { kind: 'address', by: users.owner },
    ]);
    await erase(person, [ADDRESS]);
    expect(await erasuresOf(tenantId, hashOf(ADDRESS))).toHaveLength(before + 2);
    await erase(person, []);
    const detail = { typeId: person.typeId, recordId: person.id, erased: { checklists: 0 } };
    expect(await auditOf(person)).toEqual([
      { ...detail, addresses: 2 },
      { ...detail, addresses: 1 },
      { ...detail, addresses: 0 },
    ]);
  });

  it.each([
    ['without a key', ''],
    // An erasure a person asked for does not fail because a variable was typed wrongly.
    ['with a malformed ring', `a1:${keyA},b2:too-short`],
  ])('%s erases all the same, keeps no address and says so', async (_, ring) => {
    const { tenantId } = office;
    const { id } = await fullOne(office, 'locked');
    const [person] = (await subjectsIn(tenantId, id)) as [Subject];
    const addresses = () =>
      stored(
        tenantId,
        `select key from tenant.preparation_erasures where tenant_id = $1::uuid and kind = 'address'`,
      );
    const before = await addresses();
    keys(ring);
    expect(await erase(person, [ADDRESS])).toEqual({ count: 1 });
    expect(await leftOf(tenantId, id)).toEqual(NOTHING);
    expect(await erasuresOf(tenantId, id)).toHaveLength(1);
    expect(await addresses()).toEqual(before);
    expect(await auditOf(person)).toEqual([
      {
        ...{ typeId: person.typeId, recordId: person.id, addresses: 'not_kept' },
        erased: { checklists: 1 },
      },
    ]);
  });

  it('leaves the address in no row, event, audit entry or log', async () => {
    const { tenantId, callers } = office;
    const lines: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void lines.push(...args));
    }
    await erase(await newDeal(callers.owner), [ADDRESS]);
    keys('');
    await erase(await newDeal(callers.owner), [ADDRESS]);
    const rows = await stored<{ row: string }>(
      tenantId,
      `select to_jsonb(e)::text as row from tenant.preparation_erasures e
        where e.tenant_id = $1::uuid`,
    );
    const texts = [await trailText(tenantId), ...rows.map(({ row }) => row), ...lines.map(String)];
    expect(rows.length).toBeGreaterThan(0);
    expect(texts.join('\n').toLowerCase()).not.toContain('erased-person.test');
  });

  it('erased on day 1 and on day 5: a restore to day 3 reads the row of day 5 alone', async () => {
    const { tenantId, db } = office;
    const key = hashOf('twice@erased-person.test');
    const rows: [string, string][] = [
      ['address', '2027-03-01T08:00:00.000001Z'],
      ['address', '2027-03-05T08:00:00.123456Z'],
      // Another kind of the same day.
      ['place', '2027-03-05T08:00:00Z'],
    ];
    for (const [kind, at] of rows) {
      await stored(
        tenantId,
        `insert into tenant.preparation_erasures (tenant_id, kind, key, at)
         values ($1::uuid, $2::text, $3::text, $4::timestamptz)`,
        [kind, key, at],
      );
    }
    const since = async (point: string) => {
      const found = await db.read((tx) => erasuresSince(tx, 'address', new Date(point)));
      return found.flatMap((row) => (row.key === key ? [row.at] : []));
    };
    const [[, first], [, second]] = rows as [[string, string], [string, string]];
    expect(await since('2027-03-03T00:00:00Z')).toEqual([second]);
    expect(await since('2027-02-28T00:00:00Z')).toEqual([first, second]);
    // One of the minute before the point may not have been finished at it.
    expect(await since('2027-03-05T08:01:00.123Z')).toEqual([second]);
    expect(await since('2027-03-05T08:01:00.124Z')).toEqual([]);
  });
});
