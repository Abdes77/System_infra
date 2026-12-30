// The second writer of the business profile, `changePublicValues` (TWS11S07; the first,
// `saveProfile`, is ./profile.test.ts): it can write no origin but `public`, it stands or falls with
// the change it is a step of, nothing written beside it is lost, and the locks of the two writers
// come in one order (the head of ../../src/knowledge/profile.ts), so they never wait for each other.
import { commitChange, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveFinds } from '../../src/knowledge/brand.ts';
import {
  changePublicValues,
  type PublicValues,
  readProfile,
  saveProfile,
} from '../../src/knowledge/profile.ts';
import { removePublicPage } from '../../src/knowledge/public-pages.ts';
import { lockSources, removeSource } from '../../src/knowledge/sources.ts';
import { asMigrator, inChange, type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const AT = '2026-12-01T08:00:00.000Z';
const at = (path: string) => `https://places.example.org${path}`;
const PHONE = '+46 8 465 00 41';
const EMAIL = 'hej@exempeltak.example.com';
const field = (value: unknown, from = 'public', url: string | null = at('/a')) => ({
  value,
  from,
  url,
  at: AT,
});

let t: KnowledgeTenant;
beforeEach(async () => {
  t = await knowledgeTenant('kpv');
});

const seed = (fields: Record<string, unknown>) =>
  inChange(t.db, (tx) =>
    tx.query(
      'insert into tenant.knowledge_profile (tenant_id, fields) values ($1::uuid, $2::jsonb)',
      [tx.tenantId, JSON.stringify(fields)],
    ),
  );
const stored = async () => {
  const [row] = await rows<{ fields: Record<string, { from: string }>; version: number }>(
    t,
    'select fields, version from tenant.knowledge_profile where tenant_id = $1::uuid',
  );
  return row;
};
const audits = () =>
  asMigrator<{ action: string; detail: unknown }>(
    t,
    `select action, detail from tenant.audit_log
      where tenant_id = $1::uuid and action in ('knowledge.profile.update', 'knowledge.test.take_back')
      order by at, id`,
  );
const events = () =>
  asMigrator<{ topic: string; payload: unknown }>(
    t,
    `select topic, payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'knowledge.profile.changed'
      order by (payload ->> 'version')::int`,
  );
const traces = async () => [await stored(), await audits(), await events()];

/** A change that takes values back as its one step; `then` is what the caller does after it. */
const change = (
  decide: PublicValues,
  then: (tx: TenantWriteTx) => Promise<void> = async () => {},
  audit: () => null = () => null,
) =>
  commitChange(t.db, {
    actor: t.actor(),
    action: 'knowledge.test.take_back',
    object: { kind: 'test', id: t.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const out = await changePublicValues(tx, t.actor(), () => decide);
      await then(tx);
      return out;
    },
    audit,
    events: (out) => [...out, { topic: 'knowledge.test.taken_back', payload: {} }],
  });

/** A door that a change waits at, with its locks held, until the test opens it. */
function door() {
  const opened = Promise.withResolvers<void>();
  const arrived = Promise.withResolvers<number>();
  return {
    open: () => opened.resolve(),
    arrived: arrived.promise,
    async wait(tx: TenantWriteTx) {
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      arrived.resolve(Number(own?.pid));
      await opened.promise;
    },
    /** Resolves once another connection waits for a lock of the one at the door. */
    async isWaitedFor(): Promise<void> {
      const pid = await arrived.promise;
      for (let tries = 0; tries < 200; tries += 1) {
        const waiting = await asMigrator<{ pid: number }>(
          t,
          `select pid from pg_locks
            where $1::uuid is not null and not granted and $2::int = any(pg_blocking_pids(pid))`,
          [pid],
        );
        if (waiting.length > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error('nothing waited');
    },
  };
}

describe('the origin', () => {
  it('is public whatever the caller answers, a cast included', async () => {
    await seed({ phone: field(PHONE), email: field(EMAIL), legalName: field('Exempel Tak AB') });
    const sly = (value: unknown, from: string) =>
      ({ value, url: at('/b'), from, at: '2020-01-01T00:00:00.000Z' }) as never;
    await change({
      phone: sly('+46 8 465 00 42', 'website'),
      email: sly(EMAIL, 'person'),
      legalName: sly('Exempel Tak i Exempelstad AB', 'answer'),
    });
    const row = await stored();
    expect(Object.values(row?.fields ?? {}).map(({ from }) => from)).toEqual(
      Array(3).fill('public'),
    );
    expect(Object.keys(row?.fields.phone ?? {}).sort()).toEqual(['at', 'from', 'url', 'value']);
    expect(row?.fields.phone).toMatchObject({ value: '+46 8 465 00 42', url: at('/b') });
    expect(JSON.stringify(row)).not.toContain('2020-01-01');
    expect((await audits())[0]?.detail).toMatchObject({
      from: { phone: 'public', email: 'public', legalName: 'public' },
    });
  });

  it('stays what it was when the caller writes into the fields it was shown', async () => {
    await seed({ phone: field(PHONE), email: field(EMAIL), legalName: field('X AB', 'person') });
    await commitChange(t.db, {
      actor: t.actor(),
      action: 'knowledge.test.take_back',
      object: { kind: 'test', id: t.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        changePublicValues(tx, t.actor(), (shown) => {
          Object.assign(shown.phone as object, { from: 'person', value: '+46 8 465 00 42' });
          Object.assign(shown.legalName as object, { from: 'public' });
          return { email: null, legalName: null };
        }),
      audit: () => null,
      events: (out) => out,
    });
    expect(await stored()).toEqual({
      fields: { phone: field(PHONE), legalName: field('X AB', 'person') },
      version: 2,
    });
  });

  it('of a stored field that is not public keeps the field from any change', async () => {
    const fields = {
      phone: field(PHONE, 'website'),
      email: field(EMAIL, 'answer'),
      legalName: field('Exempel Tak AB', 'person'),
      vatNumber: field(null, 'person', null),
      other: field('x'),
      names: 'no field at all',
    };
    await seed(fields);
    const before = await traces();
    const names = [...Object.keys(fields), 'address', '__proto__'];
    for (const answer of [null, { value: '+46 8 465 00 42', url: at('/b') }]) {
      const decide = Object.fromEntries(names.map((name) => [name, answer]));
      expect(await change(decide)).toEqual([]);
    }
    const [row, audit, given] = await traces();
    expect(row).toEqual(before[0]);
    expect(given).toEqual([]);
    expect(audit).toMatchObject(Array(2).fill({ action: 'knowledge.test.take_back' }));
  });

  it('goes with a value or an address the profile does not take', async () => {
    await seed({ phone: field(PHONE), email: field(EMAIL), legalName: field('Exempel Tak AB') });
    await change({
      phone: { value: { no: 'phone' }, url: at('/b') },
      email: { value: EMAIL, url: 'javascript:alert(1)' },
      legalName: { value: 'Exempel Tak AB', url: null as never },
    });
    expect(await stored()).toEqual({ fields: {}, version: 2 });
  });
});

describe('one change', () => {
  it('writes the values, one audit row without a value and one event', async () => {
    await seed({ phone: field(PHONE), email: field(EMAIL) });
    await change({ phone: null, email: { value: EMAIL, url: at('/b') } });
    expect(await stored()).toMatchObject({
      fields: { email: { value: EMAIL, from: 'public', url: at('/b') } },
      version: 2,
    });
    expect(await audits()).toEqual([
      {
        action: 'knowledge.profile.update',
        detail: {
          changed: ['email', 'phone'],
          kept: [],
          from: { email: 'public' },
          cleared: ['phone'],
        },
      },
      { action: 'knowledge.test.take_back', detail: null },
    ]);
    expect(await events()).toEqual([
      { topic: 'knowledge.profile.changed', payload: { version: 2 } },
    ]);
  });

  it('leaves nothing when the caller fails after it, in its step or at its audit row', async () => {
    await seed({ phone: field(PHONE), email: field(EMAIL) });
    const before = await traces();
    const fail = () => {
      throw new Error('the caller fails');
    };
    const written = vi.fn();
    const seen = async (tx: TenantWriteTx) => {
      const [row] = await tx.query<{ version: number }>(
        'select version from tenant.knowledge_profile where tenant_id = $1::uuid',
        [tx.tenantId],
      );
      written(Number(row?.version));
    };
    const after = async (tx: TenantWriteTx) => {
      await seen(tx);
      fail();
    };
    await expect(change({ phone: null }, after)).rejects.toThrow('the caller fails');
    await expect(change({ phone: null }, seen, fail)).rejects.toThrow('the caller fails');
    // Both had written the profile when they failed.
    expect(written.mock.calls).toEqual([[2], [2]]);
    expect(await traces()).toEqual(before);
  });
});

describe('two changes at once', () => {
  it('a person’s save waits for it, and neither is lost', async () => {
    await seed({ phone: field(PHONE) });
    const held = door();
    const taking = change({ phone: null }, held.wait);
    await held.arrived;
    const save = saveProfile(t.db, t.actor(), { email: { value: EMAIL, from: 'person' } });
    await held.isWaitedFor();
    held.open();
    await Promise.all([taking, save]);
    const row = await stored();
    expect([Object.keys(row?.fields ?? {}), Number(row?.version)]).toEqual([['email'], 3]);
    expect((await events()).map(({ payload }) => payload)).toEqual([
      { version: 2 },
      { version: 3 },
    ]);
  });

  it('it waits for a person’s save and reads the version and the origin after it', async () => {
    await seed({ phone: field(PHONE), legalName: field('Exempel Tak AB') });
    const held = door();
    // What a person's save does, held open once its row is written.
    const save = inChange(t.db, async (tx) => {
      await tx.query(
        `update tenant.knowledge_profile
            set fields = fields || $2::jsonb, version = version + 1 where tenant_id = $1::uuid`,
        [tx.tenantId, JSON.stringify({ phone: field(PHONE, 'person', null) })],
      );
      await held.wait(tx);
    });
    await held.arrived;
    const taking = change({ phone: null, legalName: null });
    await held.isWaitedFor();
    held.open();
    await Promise.all([save, taking]);
    // The telephone became a person's meanwhile: it stays.
    expect(await stored()).toEqual({
      fields: { phone: field(PHONE, 'person', null) },
      version: 3,
    });
    expect((await events()).map(({ payload }) => payload)).toEqual([{ version: 3 }]);
  });
});

// ---------- with the changes that use the two writers ----------

/** A confirmed public page that was read, with what it gave for the profile. */
async function page(path: string, given: Record<string, unknown>): Promise<string> {
  const id = newId();
  const fields = Object.fromEntries(
    Object.entries(given).map(([name, value]) => [name, [{ value, url: at(path), sure: 3 }]]),
  );
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status, found_by, confirmed_at)
       values ($1::uuid, $2::uuid, 'public_page', $3, 'places.example.org', 'ready', 'tenant', now())`,
      [tx.tenantId, id, at(path)],
    );
    await tx.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state, found)
       values ($1::uuid, $2::uuid, repeat('a', 64), $3, 'read', $4::jsonb)`,
      [tx.tenantId, id, at(path), JSON.stringify({ url: at(path), from: 'public', fields })],
    );
  });
  return id;
}
const remove = (id: string) => removePublicPage(t.db, t.actor(), { id, expectedVersion: 1 });
const drop = (id: string) =>
  removeSource(t.db, t.actor(), { id, expectedVersion: 1, kind: 'public_page' });

describe('removals', () => {
  it.each([
    ['removed', remove],
    ['dropped', drop],
  ] as const)(
    'two pages %s at once take the values of both, also one both gave',
    async (_n, go) => {
      const a = await page('/a', { phone: PHONE, legalName: 'Exempel Tak AB' });
      const b = await page('/b', { email: EMAIL, legalName: 'Exempel Tak AB' });
      await saveFinds(t.db, t.actor());
      expect(Object.keys((await readProfile(t.db)).profile)).toHaveLength(3);
      const person = { vatNumber: { value: 'SE556000475501', from: 'person' as const } };
      await Promise.all([go(a), saveProfile(t.db, t.actor(), person), go(b)]);
      const { version, profile } = await readProfile(t.db);
      expect(Object.keys(profile)).toEqual(['vatNumber']);
      expect(version).toBe(4);
      expect((await events()).map(({ payload }) => payload)).toEqual(
        [1, 2, 3, 4].map((n) => ({ version: n })),
      );
    },
  );
});

describe('the order of the locks', () => {
  it('a removal holds the sources, the pages and the knowledge lock before it waits for the profile', async () => {
    const a = await page('/a', { phone: PHONE });
    await saveFinds(t.db, t.actor());
    const held = door();
    const holder = inChange(t.db, async (tx) => {
      await tx.query(
        'select 1 as held from tenant.knowledge_profile where tenant_id = $1::uuid for update',
        [tx.tenantId],
      );
      await held.wait(tx);
    });
    await held.arrived;
    const removal = remove(a);
    await held.isWaitedFor();
    const [free] = await inChange(t.db, (tx) =>
      tx.query<{ sources: boolean; items: boolean; source: number; pages: number }>(
        `select pg_try_advisory_xact_lock(hashtext($1::uuid::text || ':knowledge_sources')) as sources,
                pg_try_advisory_xact_lock(hashtext($1::uuid::text || ':knowledge_items')) as items,
                (select count(*)::int from (select 1 from tenant.knowledge_sources
                  where tenant_id = $1::uuid for update skip locked) s) as source,
                (select count(*)::int from (select 1 from tenant.knowledge_crawl_pages
                  where tenant_id = $1::uuid for update skip locked) p) as pages`,
        [tx.tenantId],
      ),
    );
    expect(free).toEqual({ sources: false, items: false, source: 0, pages: 0 });
    held.open();
    await Promise.all([holder, removal]);
    expect((await readProfile(t.db)).profile).toEqual({});
  });

  it('`first` runs in the same change, before the profile is locked', async () => {
    await seed({ phone: field(PHONE) });
    const before = await traces();
    const held = door();
    const save = saveProfile(
      t.db,
      t.actor(),
      { email: { value: EMAIL, from: 'person' } },
      {
        first: async (tx) => {
          await lockSources(tx);
          await held.wait(tx);
          throw new Error('not now');
        },
      },
    );
    const failed = expect(save).rejects.toThrow('not now');
    await held.arrived;
    // The profile is free while it runs, the source lock is not.
    const [free] = await inChange(t.db, (tx) =>
      tx.query<{ profile: number; sources: boolean }>(
        `select (select count(*)::int from (select 1 from tenant.knowledge_profile
                  where tenant_id = $1::uuid for update skip locked) p) as profile,
                pg_try_advisory_xact_lock(hashtext($1::uuid::text || ':knowledge_sources')) as sources`,
        [tx.tenantId],
      ),
    );
    expect(free).toEqual({ profile: 1, sources: false });
    held.open();
    await failed;
    expect(await traces()).toEqual(before);
  });

  it('a joining that holds the pages and a removal that wants them come one after the other', async () => {
    const a = await page('/a', { phone: PHONE });
    await seed({ email: field(EMAIL, 'answer', null) });
    const held = door();
    // As `saveFinds` does: the pages first, then the profile.
    const joining = saveProfile(
      t.db,
      t.actor(),
      { phone: { value: PHONE, from: 'public', url: at('/a') } },
      {
        first: async (tx) => {
          await tx.query(
            'select id from tenant.knowledge_sources where tenant_id = $1::uuid for share',
            [tx.tenantId],
          );
          await held.wait(tx);
        },
      },
    );
    await held.arrived;
    const removal = remove(a);
    await held.isWaitedFor();
    held.open();
    await Promise.all([joining, removal]);
    // The joining wrote first, so the removal found its value and took it.
    expect(Object.keys((await stored())?.fields ?? {})).toEqual(['email']);
    expect(Number((await stored())?.version)).toBe(3);
  });

  it('joinings, a person’s saves and removals in many rounds: none ends in a deadlock, nothing comes back', async () => {
    const names = Array.from({ length: 8 }, (_, n) => `/p${n}`);
    const ids = await Promise.all(names.map((path) => page(path, { phone: PHONE, email: EMAIL })));
    await saveFinds(t.db, t.actor());
    const results = await Promise.allSettled(
      ids.flatMap((id, n) => [
        saveFinds(t.db, t.actor()),
        n % 2 === 0 ? remove(id) : drop(id),
        saveProfile(t.db, t.actor(), {
          legalName: { value: `Exempel Tak ${n} AB`, from: 'person' },
        }),
        saveFinds(t.db, t.actor()),
      ]),
    );
    // A joining gives up after three conflicts; nothing else may fail, and no lock may.
    const errors = results.flatMap((one) =>
      one.status === 'rejected' ? [(one.reason as Error).name] : [],
    );
    expect(errors.filter((name) => name !== 'KnowledgeConflictError')).toEqual([]);
    expect(results.filter((_, n) => n % 4 === 1 || n % 4 === 2).map((one) => one.status)).toEqual(
      Array(16).fill('fulfilled'),
    );
    expect(Object.keys((await readProfile(t.db)).profile)).toEqual(['legalName']);
  });
});
