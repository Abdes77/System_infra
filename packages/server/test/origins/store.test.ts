// Writing an origin (Q41.1605, Q41.1606): once per arrival, one first row per record, what a consent
// keeps, and what is kept of an address. The tenant has no advertising at all.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { landingText, referrerHost } from '../../src/origins/address.ts';
import { type OriginRowInput, setOriginConsent, writeOrigin } from '../../src/origins/store.ts';
import { leadAttack } from '../advertising/leads/attacks/cases.ts';
import {
  arrival,
  asMigrator,
  consentEvents,
  everythingOf,
  inChange,
  plainTenant,
  rowsOf,
  write,
} from './support.ts';

let db: TenantDb;
beforeAll(async () => {
  db = await plainTenant();
}, 60_000);
afterEach(() => vi.restoreAllMocks());

const attack = (given: ReturnType<typeof leadAttack>, run: () => void | Promise<void>) =>
  it(`${given.id}: ${given.title}`, run);
const setConsent = (row: OriginRowInput, consent: OriginRowInput['consent']) =>
  inChange(db, (tx) =>
    setOriginConsent(tx, { typeId: row.typeId, recordId: row.recordId, consent }),
  );
const eventsOf = async (row: OriginRowInput) =>
  ((await consentEvents(db)) as { recordId: string }[]).filter((e) => e.recordId === row.recordId);

describe('writeOrigin', () => {
  it('stores every column as it was given', async () => {
    const row = arrival({
      platform: 'google',
      accountId: newId(),
      campaignId: newId(),
      adGroupId: newId(),
      adId: newId(),
      externalIds: { accountId: '310001' },
      platformLeadId: '777',
    });
    const written = await write(db, row);
    expect(written).toEqual({ id: expect.any(String), first: true, repeated: false });
    const { timeZone: _, ...columns } = row;
    expect(await rowsOf(db, row)).toEqual([
      { ...columns, id: written.id, isFirst: true, countedDay: '2026-03-10' },
    ]);
  });

  it('writes one row for 20 calls at once with one key', async () => {
    const row = arrival();
    const done = await Promise.all(Array.from({ length: 20 }, () => write(db, row)));
    expect(done.filter((d) => !d.repeated)).toHaveLength(1);
    expect(done.every((d) => d.first)).toBe(true);
    expect(new Set(done.map((d) => d.id)).size).toBe(1);
    expect(await rowsOf(db, row)).toHaveLength(1);
  }, 30_000);

  it('writes 20 rows with exactly one first for 20 calls at once with 20 keys', async () => {
    const row = arrival();
    const done = await Promise.all(
      Array.from({ length: 20 }, (_, i) => write(db, { ...row, sourceKey: `key-${i}` })),
    );
    expect(done.filter((d) => d.first)).toHaveLength(1);
    expect(done.some((d) => d.repeated)).toBe(false);
    const rows = await rowsOf(db, row);
    expect(rows).toHaveLength(20);
    expect(rows.filter((r) => r.isFirst).map((r) => r.id)).toEqual(
      done.filter((d) => d.first).map((d) => d.id),
    );
  }, 30_000);

  it('answers a repeat with the first writing and changes nothing', async () => {
    const row = arrival();
    const { id } = await write(db, row);
    const before = await rowsOf(db, row);
    const again = { ...row, typeId: row.typeId.toUpperCase(), landing: null, consent: 'denied' };
    expect(await write(db, again as OriginRowInput)).toEqual({ id, first: true, repeated: true });
    expect(await rowsOf(db, row)).toEqual(before);
  });

  it('takes the same source key again for another record', async () => {
    const row = arrival();
    await write(db, row);
    expect(await write(db, { ...row, recordId: newId() })).toMatchObject({
      first: true,
      repeated: false,
    });
  });

  it('needs no advertising: the tenant has no page, form or receipt of an advertisement', async () => {
    const tables = ['ads_lead_scopes', 'ads_lead_forms', 'ads_lead_receipts'];
    for (const table of tables) {
      expect(await asMigrator(db.tenantId, `select 1 from tenant.${table}`)).toEqual([]);
    }
    const row = arrival({
      clickIds: {},
      utm: {},
      landing: null,
      referrerHost: null,
      country: null,
    });
    expect(await write(db, { ...row, landedAt: null })).toMatchObject({ first: true });
  });

  it('counts a key as the database does: 200 characters outside the first plane are taken', async () => {
    expect(await write(db, arrival({ sourceKey: '\u{1F600}'.repeat(200) }))).toMatchObject({
      repeated: false,
    });
  });

  const uuid = newId();
  it.each<[string, Record<string, unknown>]>([
    ['typeId', { typeId: 'x' }],
    ['recordId', { recordId: "x' or 1=1" }],
    ['source', { source: 'nobody' }],
    ['source', { source: 'constructor' }],
    ['sourceKey', { sourceKey: 'k'.repeat(201) }],
    ['sourceKey', { sourceKey: '' }],
    ['sourceKey', { sourceKey: 'a\0b' }],
    ['sourceKey', { sourceKey: 'half \ud83d' }],
    ['at', { at: '2026-03-10 09:00' }],
    ['at', { at: '2026-03-10T09:00:00+01:00' }],
    ['at', { at: '2026-02-31T09:00:00Z' }],
    ['at', { at: '0000-01-01T00:00:00Z' }],
    ['at', { at: '9999-12-31T23:30:00Z', platform: 'meta', timeZone: 'Asia/Tokyo' }],
    ['landedAt', { landedAt: 'yesterday' }],
    ['landedAt', { landedAt: '0000-01-01T00:00:00Z' }],
    ['platform', { platform: 'nobody' }],
    ['accountId', { accountId: '310001' }],
    ['adId', { adId: `${uuid}0` }],
    ['platformLeadId', { platformLeadId: '7'.repeat(201) }],
    ['externalIds', { externalIds: { campaignId: 7 } }],
    ['clickIds', { clickIds: { gclid: 'a\0b' } }],
    ['clickIds', { clickIds: { gclid: 'g'.repeat(65_536) } }],
    ['utm', { utm: { source: ['a'] } }],
    ['landing', { landing: 'www.example.com/offer?email=a' }],
    ['landing', { landing: `www.example.com/${'a'.repeat(500)}` }],
    ['referrerHost', { referrerHost: 'anna@example.com' }],
    ['country', { country: 'se' }],
    ['consent', { consent: 'yes' }],
    ['timeZone', { timeZone: 'Mars/Olympus' }],
  ])('refuses a malformed %s before it writes: %j', async (member, over) => {
    const row = arrival(over as Partial<OriginRowInput>);
    const error = await write(db, row).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(new RegExp(`^${member} `));
    if (member !== 'typeId' && member !== 'recordId') expect(await rowsOf(db, row)).toEqual([]);
  });

  it('takes objects up to the limit of their column', async () => {
    const texts = Object.fromEntries(
      Array.from({ length: 900 }, (_, i) => [`k${1000 + i}`, 'ü"\n'.repeat(9)]),
    );
    // The database writes a blank after each `:` and `,`; 12 more are the name of the last text.
    const room = 65_536 - (Buffer.byteLength(JSON.stringify(texts)) + 2 * 900) - 12;
    const row = arrival({ clickIds: { ...texts, last: 'x'.repeat(room) } });
    const over = { ...row, clickIds: { ...texts, last: 'x'.repeat(room + 1) } };
    await expect(write(db, over)).rejects.toThrow('clickIds is too large');
    await write(db, row);
    const [length] = await asMigrator(
      db.tenantId,
      `select octet_length(click_ids::text) as n from tenant.record_origins
        where tenant_id = $1::uuid and record_id = $2::uuid`,
      [db.tenantId, row.recordId],
    );
    expect(length).toEqual({ n: 65_535 });
  });
});

describe('consent', () => {
  it.each(['granted', 'unknown'] as const)('%s: everything is stored', async (consent) => {
    const row = arrival({ consent });
    await write(db, row);
    const { clickIds, landing, referrerHost, utm } = row;
    expect(await rowsOf(db, row)).toMatchObject([
      { consent, clickIds, landing, referrerHost, utm },
    ]);
    expect(await eventsOf(row)).toEqual([]);
  });

  it('denied at the writing sends the event with the two ids, once', async () => {
    const row = arrival({ consent: 'denied' });
    await write(db, row);
    const { typeId, recordId } = row;
    expect(await eventsOf(row)).toEqual([{ typeId, recordId }]);
    await write(db, row);
    expect(await eventsOf(row)).toHaveLength(1);
    // A later arrival with a denied consent is a new row and says so again.
    await write(db, { ...row, sourceKey: 'second' });
    expect(await eventsOf(row)).toHaveLength(2);
  });

  it('setOriginConsent changes all rows of this record alone, and sends each time', async () => {
    const row = arrival();
    const other = arrival({ typeId: row.typeId });
    await write(db, row);
    await write(db, { ...row, sourceKey: 'second', utm: {} });
    await write(db, other);
    const event = { typeId: row.typeId, recordId: row.recordId };
    for (const [n, consent] of (['denied', 'granted', 'unknown'] as const).entries()) {
      expect(await setConsent(row, consent)).toBe(2);
      expect(await eventsOf(row)).toEqual(Array(n + 1).fill(event));
      expect((await rowsOf(db, row)).map((r) => r.consent)).toEqual([consent, consent]);
    }
    expect((await rowsOf(db, row)).map((r) => r.utm)).toEqual([
      { source: 'search', medium: 'cpc', campaign: 'spring' },
      {},
    ]);
    expect(await rowsOf(db, other)).toMatchObject([
      { consent: 'granted', clickIds: other.clickIds },
    ]);
    expect(await eventsOf(other)).toEqual([]);
  });

  it('a record without an origin has no rows to change, and the event is still sent', async () => {
    const row = arrival();
    expect(await setConsent(row, 'denied')).toBe(0);
    expect(await eventsOf(row)).toHaveLength(1);
  });

  it('refuses a malformed consent or id without repeating it', async () => {
    const row = arrival();
    await expect(setConsent(row, 'no' as 'denied')).rejects.toThrow(/^consent is not/);
    await expect(setConsent({ ...row, recordId: 'x' }, 'denied')).rejects.toThrow(
      'recordId is no id',
    );
    expect(await eventsOf(row)).toEqual([]);
  });

  it('a transaction that is rolled back leaves neither row nor event', async () => {
    const written = arrival();
    await write(db, written);
    const row = arrival({ consent: 'denied' });
    const fails = (apply: Parameters<typeof inChange>[1]) =>
      expect(
        inChange(db, async (tx) => {
          await apply(tx);
          throw new Error('stop');
        }),
      ).rejects.toThrow('stop');
    await fails((tx) => writeOrigin(tx, row));
    await fails((tx) => setOriginConsent(tx, { ...written, consent: 'denied' }));
    expect(await rowsOf(db, row)).toEqual([]);
    expect(await rowsOf(db, written)).toMatchObject([{ consent: 'granted' }]);
    expect([...(await eventsOf(row)), ...(await eventsOf(written))]).toEqual([]);
  });
});

describe('attack cases', () => {
  attack(leadAttack('landing-1'), async () => {
    const own = await plainTenant();
    const row = arrival({
      landing: landingText(
        'https://www.example.com/offer?email=anna%40example.com&name=Anna#tel=+46701234567',
      ),
      referrerHost: referrerHost('https://search.example.org/find?q=anna@example.com'),
    });
    await write(own, row);
    await write(own, { ...row, sourceKey: 'second', consent: 'denied' });
    expect((await rowsOf(own, row))[0]).toMatchObject({
      landing: 'www.example.com/offer',
      referrerHost: 'search.example.org',
    });
    const all = await everythingOf(own);
    expect(all).toContain('www.example.com/offer');
    expect(all).toContain('origin.consent.changed');
    expect(all).toContain('inboxtest.write');
    expect(all).not.toMatch(/anna|46701234567/i);
  });

  attack(leadAttack('landing-2'), () => {
    const long = landingText(`https://www.example.com/${'a'.repeat(9000)}`);
    expect(long).toHaveLength(500);
    expect(long).toMatch(/^www\.example\.com\/a+$/);
    expect(landingText(`https://www.example.com/short?q=${'b'.repeat(9000)}`)).toBe(
      'www.example.com/short',
    );
  });

  attack(leadAttack('landing-3'), () => {
    const url = 'https://anna:secret@www.example.com:8443/offer';
    expect(landingText(url)).toBe('www.example.com/offer');
    expect(referrerHost(url)).toBe('www.example.com');
  });

  attack(leadAttack('landing-4'), () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m),
    );
    const none = [
      'javascript:alert(1)',
      'data:text/html,x',
      'file:///etc/passwd',
      'not an address',
    ];
    for (const text of [...none, '', 'x'.repeat(1_000_000), null]) {
      expect(landingText(text)).toBeNull();
      expect(referrerHost(text)).toBeNull();
    }
    expect(referrerHost(`https://${'a.'.repeat(200)}example.com/`)).toBeNull();
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  attack(leadAttack('landing-5'), async () => {
    const kept = { source: 'search', medium: 'cpc', campaign: 'spring' };
    const emptied = { clickIds: {}, landing: null, referrerHost: null };
    const row = arrival({ consent: 'denied' });
    await write(db, row);
    const [stored] = await rowsOf(db, row);
    expect(stored).toMatchObject({ ...emptied, consent: 'denied' });
    expect(stored?.utm).toEqual(kept);

    const second = arrival({ consent: 'granted' });
    await write(db, second);
    expect(await rowsOf(db, second)).toMatchObject([{ clickIds: { gclid: 'g-111' } }]);
    for (const consent of ['denied', 'granted'] as const) {
      expect(await setConsent(second, consent)).toBe(1);
      const [now] = await rowsOf(db, second);
      expect(now).toMatchObject({ ...emptied, consent });
      expect(now?.utm).toEqual(kept);
    }
  });
});
