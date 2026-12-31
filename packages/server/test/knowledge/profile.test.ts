// The store of the business profile (TWS5S03, Q45.502): the first write and later ones, the order
// of origins for every pair, a field a person cleared, versions, two first writes at one moment,
// invalid input, stored fields that no longer parse, the audit rows and events without a value,
// and the pictures as readers get them.
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { ProfileFrom } from '@erp/knowledge';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeConflictError } from '../../src/knowledge/errors.ts';
import {
  type ProfileInput,
  readImages,
  readProfile,
  saveProfile,
} from '../../src/knowledge/profile.ts';
import { asMigrator, inChange, type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const ORIGINS = ['website', 'public', 'answer', 'person'] as const;
const AT = '2026-12-01T08:00:00.000Z';
const URL_A = 'https://example.test/contact';

const auditRows = (t: KnowledgeTenant) =>
  asMigrator<{ action: string; actor_user_id: string; object_id: string; detail: unknown }>(
    t,
    `select action, actor_user_id::text, object_id, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'knowledge_profile' order by at, id`,
  );
const eventRows = (t: KnowledgeTenant) =>
  asMigrator<{ payload: { version: number } }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'knowledge.profile.changed' order by created_at, id`,
  );
/** The stored row as it is, or undefined. */
const storedRow = async (t: KnowledgeTenant) =>
  (
    await rows<{
      fields: Record<string, unknown>;
      version: number;
      updated_by: string;
      at: string;
    }>(
      t,
      `select fields, version, updated_by::text, updated_at::text as at
         from tenant.knowledge_profile where tenant_id = $1::uuid`,
    )
  )[0];
/** Puts `fields` in the tenant's row as they are (plain SQL), at version 1. */
const seedRow = (t: KnowledgeTenant, fields: Record<string, unknown>) =>
  inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_profile (tenant_id, fields) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set fields = excluded.fields, version = 1`,
      [tx.tenantId, JSON.stringify(fields)],
    ),
  );
/** What a save leaves behind: the row, and how many audit rows and events there are. */
const traces = async (t: KnowledgeTenant) => ({
  row: await storedRow(t),
  audit: (await auditRows(t)).length,
  events: (await eventRows(t)).length,
});
/**
 * `text` as a leak is looked for in it: lower case, without the ids and times (a random one can hold
 * a short run like a part of a phone number), and without the signs between the digits of a number.
 */
const searchable = (text: string) =>
  text
    .toLowerCase()
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '|')
    .replace(/\d{4}-\d\d-\d\dt[\d:.]+(z|[+-]\d\d:\d\d)/g, '|')
    .replace(/(?<=\d)[\s().+/-]+(?=\d)/g, '');
/**
 * What would give one of the saved values or their addresses away: each word of a name, the host of
 * a web or e-mail address, each group of three digits or more of a number.
 */
const partsOf = (saved: ProfileInput[]) =>
  saved
    .flatMap((input) => Object.values(input).flatMap((field) => [field.value, field.url].flat()))
    .filter((value): value is string => typeof value === 'string')
    .flatMap((value) => {
      if (value.includes('://')) return [new URL(value).host];
      if (value.includes('@')) return value.split('@').slice(1);
      if (/\d/.test(value)) return value.split(/\D+/).filter((digits) => digits.length >= 3);
      return value.trim().split(/\s+/);
    });
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  );

let t: KnowledgeTenant;
let other: KnowledgeTenant;

beforeAll(async () => {
  t = await knowledgeTenant('knpr');
  other = await knowledgeTenant('knpo');
}, 60_000);

/** Every case starts without a profile; the audit rows and events of earlier cases stay. */
beforeEach(async () => {
  await inChange(t.db, (tx) =>
    tx.query('delete from tenant.knowledge_profile where tenant_id = $1::uuid', [tx.tenantId]),
  );
});

describe('saveProfile', () => {
  it('writes the first profile, then merges into it: tidied values, their origin, one audit row and one event each', async () => {
    const [auditBefore, eventsBefore] = [await auditRows(t), await eventRows(t)];
    expect(await readProfile(t.db)).toEqual({ version: null, profile: {} });

    const planted: ProfileInput = {
      names: { value: ['  Acme\n Plumbing '], from: 'website', url: URL_A, at: AT },
      phone: { value: '+1 555 010 0100', from: 'answer' },
    };
    const plantedLater: ProfileInput = {
      phone: { value: '+1 555 010 0199', from: 'website', url: URL_A },
      email: { value: 'Info@example.test', from: 'person', at: '2026-12-01T10:00:00+02:00' },
    };

    const start = Date.now();
    const first = await saveProfile(t.db, t.actor(), planted);
    expect(first).toEqual({
      version: 1,
      profile: {
        names: { value: ['Acme Plumbing'], from: 'website', url: URL_A, at: AT },
        phone: { value: '+1 555 010 0100', from: 'answer', url: null, at: expect.any(String) },
      },
      kept: [],
    });
    const now = first.profile.phone?.at as string;
    expect(new Date(now).toISOString()).toBe(now);
    expect(Date.parse(now)).toBeGreaterThanOrEqual(start);
    expect(await readProfile(t.db)).toEqual({ version: 1, profile: first.profile });

    const second = await saveProfile(t.db, t.actor(), plantedLater, { expectedVersion: 1 });
    expect(second).toEqual({
      version: 2,
      profile: {
        ...first.profile,
        email: { value: 'Info@example.test', from: 'person', url: null, at: AT },
      },
      kept: ['phone'],
    });
    expect(await readProfile(t.db)).toEqual({ version: 2, profile: second.profile });
    expect(await storedRow(t)).toMatchObject({ version: 2, updated_by: t.userId });

    const audit = (await auditRows(t)).slice(auditBefore.length);
    expect(audit).toEqual([
      {
        action: 'knowledge.profile.update',
        actor_user_id: t.userId,
        object_id: t.tenantId,
        detail: {
          changed: ['names', 'phone'],
          kept: [],
          from: { names: 'website', phone: 'answer' },
        },
      },
      {
        action: 'knowledge.profile.update',
        actor_user_id: t.userId,
        object_id: t.tenantId,
        detail: {
          changed: ['email'],
          kept: ['phone'],
          from: { email: 'person', phone: 'website' },
        },
      },
    ]);
    const events = (await eventRows(t)).slice(eventsBefore.length);
    expect(events).toEqual([{ payload: { version: 1 } }, { payload: { version: 2 } }]);
    // No value in either, under whatever name.
    const parts = partsOf([planted, plantedLater]);
    expect(parts).toEqual(expect.arrayContaining(['Acme', '555', '0199', 'example.test']));
    const written = searchable(JSON.stringify([audit, events]));
    expect(parts.filter((part) => written.includes(part.toLowerCase()))).toEqual([]);
  });

  it('takes the largest value of every field at once', async () => {
    const text = (n: number) => '𝒜'.repeat(n);
    const link = `https://example.test/${'a'.repeat(279)}`;
    const day = Array(3).fill({ open: '09:00', close: '17:00' });
    const field = <T>(value: T) => ({ value, from: 'public' as const, url: link });
    const input: ProfileInput = {
      names: field(Array(5).fill(text(200))),
      legalName: field(text(200)),
      registerNumber: field(text(60)),
      vatNumber: field(text(60)),
      address: field({
        lines: Array(3).fill(text(200)),
        postalCode: text(60),
        city: text(200),
        region: text(200),
        country: 'NL',
      }),
      phone: field(text(40)),
      email: field(`${'a'.repeat(241)}@example.test`),
      hours: field({
        monday: day,
        tuesday: day,
        wednesday: day,
        thursday: day,
        friday: day,
        saturday: day,
        sunday: day,
      }),
      languages: field(
        Array.from({ length: 20 }, (_, i) => `en-x-${'abcdefg-'.repeat(3)}abcd${i + 10}`),
      ),
      colors: field(Array(8).fill('#a0b1c2')),
      logoId: field(newId()),
      social: field(Array(20).fill(link)),
    };
    const saved = await saveProfile(t.db, t.actor(), input);
    expect(Object.keys(saved.profile).sort()).toEqual(Object.keys(input).sort());
    for (const [name, { value }] of Object.entries(input)) {
      expect(saved.profile[name as keyof ProfileInput]?.value, name).toEqual(value);
    }
    expect((await readProfile(t.db)).profile).toEqual(saved.profile);
  });

  /** The order of origins: what a value of the key's origin may replace. */
  const REPLACES: Record<ProfileFrom, readonly ProfileFrom[]> = {
    website: ['website', 'public'],
    public: ['website', 'public'],
    answer: ['website', 'public', 'answer'],
    person: ['website', 'public', 'answer', 'person'],
  };
  const pairs = ORIGINS.flatMap((stored) => ORIGINS.map((by) => [by, stored] as const));

  it.each(pairs)(
    'a value from %s over one from %s follows the order of origins',
    async (by, stored) => {
      await saveProfile(t.db, t.actor(), { phone: { value: '111', from: stored, at: AT } });
      const before = await traces(t);
      const saved = await saveProfile(t.db, t.actor(), {
        phone: { value: '222', from: by, url: URL_A, at: AT },
      });
      if (REPLACES[by].includes(stored)) {
        const phone = { value: '222', from: by, url: URL_A, at: AT };
        expect(saved).toEqual({ version: 2, profile: { phone }, kept: [] });
        expect(await readProfile(t.db)).toEqual({ version: 2, profile: { phone } });
      } else {
        const phone = { value: '111', from: stored, url: null, at: AT };
        expect(saved).toEqual({ version: 1, profile: { phone }, kept: ['phone'] });
        expect(await traces(t)).toEqual(before);
      }
    },
  );

  it.each(pairs)('null from %s over a value from %s', async (by, stored) => {
    await saveProfile(t.db, t.actor(), { phone: { value: '111', from: stored, at: AT } });
    const before = await traces(t);
    const saved = await saveProfile(t.db, t.actor(), { phone: { value: null, from: by, at: AT } });
    if (by === 'person') {
      expect(saved).toEqual({ version: 2, profile: {}, kept: [] });
      expect(await readProfile(t.db)).toEqual({ version: 2, profile: {} });
      expect((await storedRow(t))?.fields).toEqual({
        phone: { value: null, from: 'person', url: null, at: AT },
      });
    } else {
      const phone = { value: '111', from: stored, url: null, at: AT };
      expect(saved).toEqual({ version: 1, profile: { phone }, kept: [] });
      expect(await traces(t)).toEqual(before);
    }
  });

  it.each(ORIGINS)(
    'a field a person cleared before anything filled it, then a value from %s',
    async (by) => {
      const cleared = await saveProfile(t.db, t.actor(), {
        phone: { value: null, from: 'person' },
      });
      expect(cleared).toEqual({ version: 1, profile: {}, kept: [] });
      const saved = await saveProfile(t.db, t.actor(), {
        phone: { value: '222', from: by, at: AT },
      });
      expect(saved).toEqual(
        by === 'person'
          ? {
              version: 2,
              profile: { phone: { value: '222', from: by, url: null, at: AT } },
              kept: [],
            }
          : { version: 1, profile: {}, kept: ['phone'] },
      );
    },
  );

  it('writes nothing when nothing changes', async () => {
    const none = await traces(t);
    expect(await saveProfile(t.db, t.actor(), {})).toEqual({
      version: null,
      profile: {},
      kept: [],
    });
    expect(
      await saveProfile(t.db, t.actor(), {
        phone: { value: null, from: 'website' },
        email: undefined,
      }),
    ).toEqual({ version: null, profile: {}, kept: [] });
    expect(await traces(t)).toEqual(none);

    const hours = {
      monday: [{ open: '09:00', close: '17:00' }],
      tuesday: [],
      wednesday: [],
      thursday: [],
      friday: [],
      saturday: [],
      sunday: [],
    };
    const first = await saveProfile(t.db, t.actor(), {
      hours: { value: hours, from: 'website', url: URL_A, at: AT },
      phone: { value: null, from: 'person', at: AT },
    });
    const before = await traces(t);
    // The same again, read later: the time alone is no change.
    const again = await saveProfile(
      t.db,
      t.actor(),
      {
        hours: { value: hours, from: 'website', url: URL_A, at: '2026-12-09T08:00:00Z' },
        phone: { value: null, from: 'person' },
      },
      { expectedVersion: 1 },
    );
    expect(again).toEqual(first);
    expect(await traces(t)).toEqual(before);

    // The same value from a person is a change: from now on it is theirs.
    const confirmed = await saveProfile(t.db, t.actor(), {
      hours: { value: hours, from: 'person' },
    });
    expect(confirmed.version).toBe(2);
    expect(confirmed.profile.hours).toMatchObject({ value: hours, from: 'person', url: null });
  });

  it('refuses a stale version, also when nothing would change', async () => {
    const phone = { value: '111', from: 'person' } as const;
    const save = (expectedVersion: number | null, value = '222') =>
      failure(saveProfile(t.db, t.actor(), { phone: { ...phone, value } }, { expectedVersion }));

    const none = await traces(t);
    expect(await save(1)).toBeInstanceOf(KnowledgeConflictError);
    expect(await traces(t)).toEqual(none);

    expect(await save(null, '111')).toBeNull();
    const before = await traces(t);
    for (const stale of [null, 0, 2, 1.5, Number.NaN, 3_000_000_000]) {
      expect(await save(stale), String(stale)).toBeInstanceOf(KnowledgeConflictError);
      expect(await save(stale, '111'), String(stale)).toBeInstanceOf(KnowledgeConflictError);
    }
    expect(await traces(t)).toEqual(before);
    expect(await save(1)).toBeNull();
    expect((await readProfile(t.db)).version).toBe(2);
  });

  it('merges two first writes at one moment into one row', async () => {
    for (let round = 0; round < 5; round += 1) {
      await inChange(t.db, (tx) =>
        tx.query('delete from tenant.knowledge_profile where tenant_id = $1::uuid', [tx.tenantId]),
      );
      const saved = await Promise.all([
        saveProfile(t.db, t.actor(), { phone: { value: '111', from: 'website' } }),
        saveProfile(t.db, t.actor(), { email: { value: 'a@example.test', from: 'answer' } }),
      ]);
      expect(saved.map((s) => s.version).sort()).toEqual([1, 2]);
      const { version, profile } = await readProfile(t.db);
      expect(version).toBe(2);
      expect(profile).toMatchObject({
        phone: { value: '111' },
        email: { value: 'a@example.test' },
      });
    }
  });

  it('lets one of two first writes at one moment pass when both expect no profile', async () => {
    const results = await Promise.all(
      ['111', '222'].map((value) =>
        failure(
          saveProfile(
            t.db,
            t.actor(),
            { phone: { value, from: 'person' } },
            { expectedVersion: null },
          ),
        ),
      ),
    );
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(results.filter((r) => r instanceof KnowledgeConflictError)).toHaveLength(1);
    expect((await readProfile(t.db)).version).toBe(1);
  });

  it('meets a row that was inserted after it looked, and keeps to the order of origins there', async () => {
    let waiting: ReturnType<typeof saveProfile> | undefined;
    const field = { value: '111', from: 'person', url: null, at: AT };
    // The row is written but not committed while the save runs: the save finds no row, and its
    // insert waits for this one.
    await inChange(t.db, async (tx) => {
      await tx.query(
        `insert into tenant.knowledge_profile (tenant_id, fields) values ($1::uuid, $2::jsonb)`,
        [tx.tenantId, JSON.stringify({ phone: field })],
      );
      waiting = saveProfile(t.db, t.actor(), {
        phone: { value: '222', from: 'website' },
        email: { value: 'a@example.test', from: 'website', at: AT },
      });
      waiting.catch(() => {});
      await tx.query('select pg_sleep(0.5)');
    });
    expect(await waiting).toEqual({
      version: 2,
      profile: {
        phone: field,
        email: { value: 'a@example.test', from: 'website', url: null, at: AT },
      },
      kept: ['phone'],
    });
  });

  const ok = { value: '111', from: 'person' };
  const invalid: [string, Record<string, unknown>, string[]][] = [
    ['an unknown field', { phone: ok, slogan: ok }, ['slogan']],
    ['an unknown field without a value', { slogan: undefined }, ['slogan']],
    ['a field name of the language', { constructor: ok }, ['constructor']],
    ['two invalid values', { phone: ok, email: ok, names: ok }, ['email', 'names']],
    ['a value of half a character pair', { phone: { ...ok, value: '1 \ud83d' } }, ['phone']],
    [
      'a text that is no address among the social addresses',
      { phone: ok, social: { ...ok, value: ['example.test/acme'] } },
      ['social'],
    ],
    ['a missing value', { phone: { from: 'person' } }, ['phone']],
    ['no origin', { phone: { value: '111' } }, ['phone']],
    ['an unknown origin', { phone: { ...ok, from: 'import' } }, ['phone']],
    ['null from an unknown origin', { phone: { value: null, from: 'staff' } }, ['phone']],
    ['a field that is no object', { phone: '111' }, ['phone']],
    ['a field that is null', { phone: null }, ['phone']],
    ['a script as address', { phone: { ...ok, url: 'javascript:alert(1)' } }, ['phone']],
    [
      'an address over 300',
      { phone: { ...ok, url: `https://a.test/${'a'.repeat(300)}` } },
      ['phone'],
    ],
    ['a time that is none', { phone: { ...ok, at: 'yesterday' } }, ['phone']],
    [
      'a time whose UTC year has five digits',
      { phone: { ...ok, at: '9999-12-31T23:00:00-05:00' } },
      ['phone'],
    ],
    ['a day that does not exist', { phone: { ...ok, at: '2026-02-30T08:00:00Z' } }, ['phone']],
  ];
  it.each(invalid)('refuses %s and writes nothing', async (_what, input, paths) => {
    const before = await traces(t);
    const error = await failure(saveProfile(t.db, t.actor(), input as ProfileInput));
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).issues).toEqual(
      paths.map((path) => ({ path, code: 'knowledge_profile_invalid' })),
    );
    expect(await traces(t)).toEqual(before);
  });

  it('never reads or writes the row of another tenant', async () => {
    const phone = { value: '999', from: 'website', at: AT } as const;
    await saveProfile(other.db, other.actor(), { phone });
    const before = await traces(other);

    expect(await readProfile(t.db)).toEqual({ version: null, profile: {} });
    await saveProfile(t.db, t.actor(), { phone: { value: '111', from: 'person', at: AT } });
    await saveProfile(t.db, t.actor(), { phone: { value: null, from: 'person' } });

    expect(await traces(other)).toEqual(before);
    expect(await readProfile(other.db)).toEqual({
      version: 1,
      profile: { phone: { ...phone, url: null } },
    });
  });
});

describe('a stored field that no longer parses', () => {
  const good = { value: '111', from: 'website', url: null, at: AT };
  const stored = {
    phone: good,
    names: { value: 'Acme', from: 'person', url: null, at: AT },
    email: { ...good, value: 'nobody' },
    legalName: { ...good, value: 'Acme', at: 'once' },
    vatNumber: { ...good, from: 'guess' },
    colors: 'red',
    social: { ...good, value: ['example.test/acme'] },
    slogan: { ...good, value: 'We fix it' },
  };

  it('is left out when read', async () => {
    await seedRow(t, stored);
    expect(await readProfile(t.db)).toEqual({ version: 1, profile: { phone: good } });
  });

  it('stays as it is when other fields are written, and keeps its origin', async () => {
    await seedRow(t, stored);
    const email = { value: 'a@example.test', from: 'website', url: null, at: AT } as const;
    const saved = await saveProfile(t.db, t.actor(), {
      email,
      names: { value: ['Acme'], from: 'answer' },
      vatNumber: { value: 'NL1', from: 'website', at: AT },
    });
    const vatNumber = { value: 'NL1', from: 'website', url: null, at: AT };
    expect(saved).toEqual({
      version: 2,
      profile: { phone: good, email, vatNumber },
      kept: ['names'],
    });
    expect((await storedRow(t))?.fields).toEqual({ ...stored, email, vatNumber });
  });
});

describe('readImages', () => {
  it('gives the pictures of the tenant that are not hidden, the logo first', async () => {
    const seed = async (of: KnowledgeTenant, over: { hidden?: boolean; role?: string }) => {
      const id = newId();
      await inChange(of.db, (tx) =>
        tx.query(
          `insert into tenant.knowledge_images (tenant_id, id, source, page_url, object_key, sha256,
             width, height, role, hidden)
           values ($1::uuid, $2::uuid, 'website', $3, $4, $5, 400, 120, $6, $7)`,
          [
            tx.tenantId,
            id,
            URL_A,
            `knowledge/${id}`,
            id.replaceAll('-', '').repeat(2),
            over.role ?? 'logo',
            over.hidden ?? false,
          ],
        ),
      );
      return id;
    };
    const image = (id: string, role: string) => ({
      id,
      source: 'website',
      pageUrl: URL_A,
      objectKey: `knowledge/${id}`,
      sha256: id.replaceAll('-', '').repeat(2),
      width: 400,
      height: 120,
      role,
      alt: null,
    });
    const photo = await seed(t, { role: 'photo' });
    await seed(t, { hidden: true });
    await seed(other, {});
    const logo = await seed(t, {});
    expect(await t.db.read(readImages)).toEqual([image(logo, 'logo'), image(photo, 'photo')]);
  });
});
