// @vitest-environment node
// Q41.1108 and Q41.1519, 1: every id a request names needs one source that is equal to it, a row of this
// tenant and account or what this same change got back.
import { linkedinAds } from '@erp/ads-wire-linkedin';
import { platformApi, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ObjectId, ObjectIdKind } from '../../src/advertising/binding.ts';
import { unlistedId } from '../../src/advertising/core/named-ids.ts';
import {
  type AssetKind,
  assetKey,
  type IdNames,
  isComposed,
  makeOwned,
  noteAsset,
  noteConversion,
  sourcesOf,
} from '../../src/advertising/core/owned.ts';
import { lockSettings } from '../../src/advertising/core/settings.ts';
import { checkAccount } from '../../src/advertising/transport/accounts.ts';
import { attackCase } from './attacks/cases.ts';
import { PLATFORMS } from './binding-setup.ts';
import { claim, externalId, inTx, purgeAll, putAccount, refusal, tenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The routes that were asked for: `platformApi()` makes a new object at each call. */
const asked = vi.hoisted((): string[] => []);
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const platformApi: typeof real.platformApi = (...args) => {
    const api = real.platformApi(...args);
    return {
      ...api,
      ads_route_find: (platform, kind, id, now) => {
        asked.push(`${kind} ${id}`);
        return api.ads_route_find(platform, kind, id, now);
      },
    };
  };
  return { ...real, platformApi };
});

afterAll(purgeAll);

/** Every kind, each as the compiler knows it. */
const KINDS = Object.keys({
  campaign: 0,
  ad_group: 0,
  ad: 0,
  keyword: 0,
  lead_form: 0,
  conversion: 0,
  identity: 0,
  place: 0,
  target: 0,
  image: 0,
  video: 0,
  dataset: 0,
  lead: 0,
  report: 0,
  task: 0,
  billing_setup: 0,
  account_budget: 0,
  extension: 0,
  call_to_action: 0,
} satisfies Record<ObjectIdKind, 0>) as ObjectIdKind[];

const NOW = '2027-02-10T12:00:00.000Z';
const LATER = '2027-02-11T12:00:00.000Z';

/** T1 with a1 and a3, T2 with b1: the world of the attack cases, all at Google. */
let t1: TenantDb;
let t2: TenantDb;
let a1: string;
let a3: string;
let b1: string;

beforeAll(async () => {
  [t1, t2] = await Promise.all([tenant(), tenant()]);
  a1 = (await putAccount(t1, { origin: 'managed', identityId: 'page-a1', routes: false })).id;
  a3 = (await putAccount(t1, { identityId: 'page-a3', routes: false })).id;
  b1 = (await putAccount(t2, { origin: 'managed', identityId: 'page-b1', routes: false })).id;
});

/** Writes rows of our mirror past the code that reads the structure. */
const putObjects = (db: TenantDb, accountId: string, ids: string[], more = {}) => {
  const { kind = 'campaign', status = 'paused' } = more as { kind?: string; status?: string };
  return inTx(db, async (tx) => {
    for (const id of ids) {
      await tx.query(
        `insert into tenant.ads_objects (tenant_id, id, account_id, kind, external_id, ours, status,
                                         first_seen_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, true, $6, now())`,
        [tx.tenantId, newId(), accountId, kind, id, status],
      );
    }
  });
};

const putReport = (db: TenantDb, accountId: string, reportId: string) =>
  inTx(db, (tx) =>
    tx.query(
      `insert into tenant.ads_reads (tenant_id, account_id, kind, report_id)
       values ($1::uuid, $2::uuid, 'daily', $3)`,
      [tx.tenantId, accountId, reportId],
    ),
  );

type Asset = Parameters<typeof noteAsset>[1];
const putAsset = (db: TenantDb, accountId: string, over: Partial<Asset> = {}) =>
  inTx(db, (tx) =>
    noteAsset(tx, {
      accountId,
      kind: 'video',
      key: `test:${newId()}`,
      platformId: '1',
      label: '',
      state: 'ready',
      now: NOW,
      ...over,
    }),
  );

const inParts: IdNames = (id) => id.split('~');
/** An id of a campaign unless said. */
const as = (id: string, kind: ObjectIdKind = 'campaign'): ObjectId => ({ kind, id });
const all = (ids: readonly (string | ObjectId)[]): ObjectId[] =>
  ids.map((id) =>
    Object(id) === id && 'kind' in Object(id) ? (id as ObjectId) : as(id as string),
  );
type Ids = readonly (string | ObjectId)[];
type Asked = { recorded?: Ids; namedAs?: IdNames };

/** The whole way of a request: the sources, then the question of the door for what it would name. */
async function owned(db: TenantDb, accountId: string, ids: Ids, how: Asked = {}) {
  const { recorded = [], namedAs = (id: string) => [id] } = how;
  const asked = all(ids);
  const found = await sourcesOf(db, { accountId, ids: asked, recorded: all(recorded), namedAs });
  const texts = asked.flatMap(({ id }) => namedAs(id));
  return found.ok && makeOwned(found.names)(db, accountId, texts);
}

describe('the source of an id', () => {
  const page = externalId();
  const form = externalId();
  const other = externalId();
  beforeAll(async () => {
    for (const kind of ['campaign', 'ad_group', 'ad', 'keyword', 'lead_form', 'conversion']) {
      await putObjects(t1, a1, [`src-${kind}`], { kind });
    }
    await putObjects(t1, a1, ['src-removed'], { status: 'removed' });
    await putAsset(t1, a1, { platformId: 'src-ready' });
    await putAsset(t1, a1, { platformId: 'src-running', state: 'running' });
    await putReport(t1, a1, 'src-report');
    await claim(t1, { platform: 'google', kind: 'page', externalId: page }, a1);
    await claim(t1, { platform: 'google', kind: 'form', externalId: form }, a1);
    await claim(t1, { platform: 'google', kind: 'target', externalId: other }, a1);
    await claim(t1, { platform: 'meta', kind: 'page', externalId: other }, a1);
  });

  it.each([
    ['a campaign', as('src-campaign')],
    ['an ad group', as('src-ad_group', 'ad_group')],
    ['an ad', as('src-ad', 'ad')],
    ['a keyword', as('src-keyword', 'keyword')],
    ['a lead form', as('src-lead_form', 'lead_form')],
    ['a conversion', as('src-conversion', 'conversion')],
    ['a removed object', as('src-removed')],
    ['the identity of the account', as('page-a1', 'identity')],
    ['an asset', as('src-ready', 'video')],
    ['an asset still being processed', as('src-running', 'video')],
    ['a report under way', as('src-report', 'report')],
    ['a route of a Page', as(page, 'identity')],
    ['a route of a lead form', as(form, 'lead_form')],
  ])(
    '%s: yes here; no at another account, at another tenant and as one of ten',
    async (_what, id) => {
      expect(await sourcesOf(t1, { accountId: a1, ids: [id], recorded: [] })).toEqual({
        ok: true,
        names: [id.id],
      });
      const nine = Array.from({ length: 9 }, (_, n) => `n${n}`);
      for (const [db, account] of [
        [t1, a3],
        [t2, b1],
        [t2, a1],
        [t1, b1],
      ] as const) {
        expect(await owned(db, account, [id])).toBe(false);
        // The other nine are known.
        const mixed = { accountId: account, ids: all([...nine, id]), recorded: all(nine) };
        expect((await sourcesOf(db, mixed)).ok).toBe(false);
      }
      expect(await owned(t1, a1, [...nine, id], { recorded: nine })).toBe(true);
    },
  );

  it('no route of another kind or platform, and none that was given back', async () => {
    for (const kind of KINDS) expect(await owned(t1, a1, [as(other, kind)]), kind).toBe(false);
    const gone = externalId();
    const key = { platform: 'google', kind: 'page', externalId: gone } as const;
    const claimId = newId();
    await claim(t1, key, a1, claimId);
    expect(await owned(t1, a1, [as(gone, 'identity')])).toBe(true);
    expect(await owned(t1, a1, [as(gone, 'lead_form')])).toBe(false);
    const at = new Date().toISOString();
    await platformApi().ads_route_remove('google', 'page', gone, t1.tenantId, claimId, at);
    expect(await owned(t1, a1, [as(gone, 'identity')])).toBe(false);
  });

  it('an asset that was forgotten vouches no more', async () => {
    const key = 'test:forgotten';
    await putAsset(t1, a1, { key, platformId: 'v-forgotten', state: 'running' });
    expect(await owned(t1, a1, [as('v-forgotten', 'video')])).toBe(true);
    await putAsset(t1, a1, { key, platformId: null, state: 'none' });
    expect(await owned(t1, a1, [as('v-forgotten', 'video')])).toBe(false);
    // A row that is `none` can hold no id at all.
    await expect(
      putAsset(t1, a1, { key, platformId: 'v-forgotten', state: 'none' }),
    ).rejects.toThrow();
  });

  it('what is recorded counts only as a whole, and only for an account of the tenant', async () => {
    const recorded = ['new~7'];
    expect(await owned(t1, a1, ['new~7'], { recorded })).toBe(true);
    for (const id of ['new', '7', 'new~', 'NEW~7', ' new~7']) {
      const ask = { accountId: a1, ids: [as(id)], recorded: all(recorded) };
      expect(await sourcesOf(t1, ask)).toEqual({ ok: false, id: as(id) });
    }
    for (const account of [b1, newId(), '', 'x', "' or true --"]) {
      expect(await owned(t1, account, ['new~7'], { recorded })).toBe(false);
    }
  });

  it('refuses too many, an empty and a long text, and says yes to an empty list', async () => {
    const ids = Array.from({ length: 201 }, (_, n) => `m${n}`);
    const ask = (list: string[]) => owned(t1, a1, list, { recorded: [...list] });
    expect(await ask(ids.slice(1))).toBe(true);
    expect(await ask(ids)).toBe(false);
    expect(await ask(Array<string>(201).fill('m1'))).toBe(false);
    for (const [text, yes] of [
      ['x'.repeat(500), true],
      ['x'.repeat(501), false],
      ['', false],
      ['a\0', false],
    ] as const) {
      expect(await ask([text])).toBe(yes);
    }
    // The door may ask for more than the sources were asked for: every name of 150 ids of two parts.
    const pairs = Array.from({ length: 150 }, (_, n) => `${n}~x${n}`);
    const found = await sourcesOf(t1, {
      accountId: a1,
      ids: all(pairs),
      recorded: all(pairs),
      namedAs: inParts,
    });
    const names = found.ok ? found.names : [];
    expect(names).toHaveLength(300);
    const door = makeOwned(names);
    expect(await door(t1, a1, names.slice(0, 200))).toBe(true);
    expect(await door(t1, a1, names.slice(0, 201))).toBe(false);
    expect(await door(t1, a1, ['0', ''])).toBe(false);
    expect(await door(t1, a1, [])).toBe(true);
    expect(await sourcesOf(t1, { accountId: a1, ids: [], recorded: [] })).toEqual({
      ok: true,
      names: [],
    });
  });

  it('takes no other spelling and no other type for a stored id', async () => {
    await putObjects(t1, a1, ['act_987', 'Caf\u00e9-1', '987654']);
    for (const id of [
      '987',
      'ACT_987',
      'act_987 ',
      ' act_987',
      'act_0987',
      'act_987\n',
      'Cafe\u0301-1',
      '0987654',
      '987654.0',
      '+987654',
      '\u0669\u0668\u0667\u0666\u0665\u0664',
      '\uff19\uff18\uff17\uff16\uff15\uff14',
      '98765%',
      '98765_',
      987654,
      null,
      ['987654'],
    ] as string[]) {
      expect(await sourcesOf(t1, { accountId: a1, ids: [as(id)], recorded: [] })).toEqual({
        ok: false,
        id: as(id),
      });
    }
    expect(await owned(t1, a1, ['act_987', 'Caf\u00e9-1', '987654'])).toBe(true);
  });

  it('never looks a broken text up as the one PostgreSQL would make of it', async () => {
    const tail = externalId();
    await claim(t1, { platform: 'google', kind: 'form', externalId: `\ufffd${tail}` }, a1);
    expect(await owned(t1, a1, [as(`\ufffd${tail}`, 'lead_form')])).toBe(true);
    expect(await owned(t1, a1, [as(`\ud800${tail}`, 'lead_form')])).toBe(false);
  });

  it('asks each table once, and for a route only for what nothing else explains', async () => {
    asked.length = 0;
    const statements: string[] = [];
    let transactions = 0;
    const watched: TenantDb = {
      ...t1,
      tenantId: t1.tenantId,
      read: (fn) => {
        transactions += 1;
        return t1.read((tx) => {
          const query = (sql: string, params?: unknown[]) => {
            statements.push(/tenant\.\w+/.exec(sql)?.[0] as string);
            return tx.query(sql, params as never);
          };
          return fn({ tenantId: tx.tenantId, query } as TenantReadTx);
        });
      },
    };
    const known = [
      as('src-campaign'),
      as('src-ad', 'ad'),
      as('page-a1', 'identity'),
      as('src-ready', 'video'),
      as('src-report', 'report'),
      as('back', 'billing_setup'),
    ];
    const ask = { accountId: a1, recorded: [as('back', 'billing_setup')] };
    expect((await sourcesOf(watched, { ...ask, ids: known })).ok).toBe(true);
    expect(asked).toEqual([]);
    expect(transactions).toBe(1);
    expect(statements.sort()).toEqual([
      'tenant.ads_accounts',
      'tenant.ads_assets',
      'tenant.ads_objects',
      'tenant.ads_reads',
    ]);
    const nobody = [as('nobody', 'lead_form'), as('nobody-else', 'lead_form')];
    const ids = [...known, as(page, 'identity'), ...nobody];
    expect(await sourcesOf(watched, { ...ask, ids })).toEqual({ ok: false, id: nobody[0] });
    expect(asked).toEqual([`page ${page}`, 'form nobody']);
  });
});

describe('an account that was closed', () => {
  // Its routes were given back, so another tenant may hold the same account and Page by now.
  const world = async (origin: 'connected' | 'managed') => {
    const identityId = externalId();
    const { id } = await putAccount(t1, { platform: 'tiktok', origin, identityId, routes: false });
    await putObjects(t1, id, ['closed-campaign']);
    await putAsset(t1, id, { platformId: 'closed-asset' });
    await putReport(t1, id, 'closed-report');
    const rows = [
      as('closed-campaign'),
      as('closed-asset', 'video'),
      as('closed-report', 'report'),
    ];
    for (const one of [...rows, as(identityId, 'identity')])
      expect(await owned(t1, id, [one])).toBe(true);
    await inTx(t1, (tx) =>
      tx.query(
        `update tenant.ads_accounts set status = 'closed', closed_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    return { id, identityId, rows };
  };

  it.each([
    ['connected', false],
    ['managed', true],
  ] as const)('%s: its rows vouch: %s; its identity never', async (origin, yes) => {
    const { id, identityId, rows } = await world(origin);
    for (const row of rows) expect(await owned(t1, id, [row])).toBe(yes);
    expect(await owned(t1, id, [as(identityId, 'identity')])).toBe(false);
    // The Page has a new holder.
    const key = { platform: 'tiktok', kind: 'page', externalId: identityId } as const;
    await claim(t2, key, b1);
    expect(await owned(t1, id, [as(identityId, 'identity')])).toBe(false);
  });

  it('its identity and forms still pass until their routes are given back', async () => {
    const number = externalId();
    const form = externalId();
    const identityId = `G${number}`;
    const status = 'closed';
    const { id } = await putAccount(t1, { platform: 'tiktok', identityId, status });
    // As `routeText` writes it: the names of the identity, here without the letter.
    const key = { platform: 'tiktok', kind: 'page', externalId: number } as const;
    const claimId = newId();
    await claim(t1, key, id, claimId);
    await claim(t1, { platform: 'tiktok', kind: 'form', externalId: form }, id);
    const namedAs: IdNames = (text) => [text.replace(/^G/, '')];
    const ids = [as(identityId, 'identity'), as(form, 'lead_form')];
    const ask = { accountId: id, ids, recorded: [], namedAs };
    expect(await sourcesOf(t1, ask)).toEqual({ ok: true, names: [number, form] });
    const at = new Date().toISOString();
    await platformApi().ads_route_remove('tiktok', 'page', number, t1.tenantId, claimId, at);
    expect(await sourcesOf(t1, ask)).toEqual({ ok: false, id: ids[0] });
  });
});

describe('ids of more than one part', () => {
  beforeAll(async () => {
    await putObjects(t1, a1, ['22~44', '33~77', '12~3~S', '15~9~S', 'g7']);
    await putObjects(t2, b1, ['55~66']);
  });

  it('never builds one from two rows, of one tenant or of two', async () => {
    const parts = { namedAs: inParts };
    expect(await owned(t1, a1, ['22~44', '33~77'], parts)).toBe(true);
    for (const id of ['22~77', '33~44', '44~22', '22~66', '55~44', '55~66', '22', '44']) {
      expect(await owned(t1, a1, [id], parts)).toBe(false);
      expect(await owned(t1, a1, ['22~44', id, '33~77'], parts)).toBe(false);
    }
    // Two parts of two rows as two ids: neither has a source.
    expect(await owned(t1, a1, ['22', '77'])).toBe(false);
  });

  it('refuses the campaign 12 with the budget of the campaign 15', async () => {
    for (const id of ['12~9~S', '15~3~S']) {
      expect(await owned(t1, a1, [id], { namedAs: inParts })).toBe(false);
    }
  });

  it('takes a budget that was swapped only from a read of this run', async () => {
    const swapped = {
      accountId: a1,
      ids: [as('12~8~S')],
      namedAs: (id: string) => inParts(id).slice(0, 2),
    };
    expect(await sourcesOf(t1, { ...swapped, recorded: [] })).toEqual({
      ok: false,
      id: as('12~8~S'),
    });
    expect(await sourcesOf(t1, { ...swapped, recorded: [as('12~8~S')] })).toEqual({
      ok: true,
      names: ['12', '8'],
    });
  });

  it('asks for the names of the sources only, and only once all are known', async () => {
    const namedAs = vi.fn(inParts);
    const ask = (ids: string[]) =>
      sourcesOf(t1, { accountId: a1, ids: all(ids), recorded: [], namedAs });
    expect((await ask(['22~44', 'nobody'])).ok).toBe(false);
    expect(namedAs).not.toHaveBeenCalled();
    expect(await ask(['22~44', '22~44'])).toEqual({ ok: true, names: ['22', '44'] });
    expect(namedAs.mock.calls).toEqual([['22~44']]);
  });

  it.each<[string, string[], boolean]>([
    ['g7', ['7'], true],
    ['22~44', ['22'], true],
    ['22~44', ['44', '22'], true],
    ['22~44', ['22~44'], true],
    ['22~44', ['2'], false],
    ['22~44', ['4'], false],
    ['22~44', ['22', '2'], false],
    ['22~44', ['2~4'], false],
    ['22~44', ['33'], false],
    ['22~44', ['22~444'], false],
    ['22~44', [''], false],
    ['22~44', [], false],
  ])('%s named as %j: %s', async (id, texts, yes) => {
    const found = await sourcesOf(t1, {
      accountId: a1,
      ids: [as(id)],
      recorded: [],
      namedAs: () => texts,
    });
    expect(found).toEqual(yes ? { ok: true, names: texts } : { ok: false, id: as(id) });
  });

  it('finds a text that stands whole only the second time', async () => {
    const ids = [as('122~22')];
    const ask = { accountId: a1, ids, recorded: ids, namedAs: () => ['22'] };
    expect(await sourcesOf(t1, ask)).toEqual({ ok: true, names: ['22'] });
  });

  it('tells the door nothing but these names', async () => {
    const ask = { accountId: a1, ids: [as('22~44')], recorded: [], namedAs: inParts };
    const found = await sourcesOf(t1, ask);
    const names = found.ok ? found.names : [];
    const door = makeOwned(names);
    expect(await door(t1, a1, ['44', '22', '22'])).toBe(true);
    for (const id of ['22~44', '2', '224', '33']) {
      expect(await door(t1, a1, ['22', id])).toBe(false);
    }
    // Nor to another account or tenant, nor what was added to the list or put together by hand.
    for (const [db, account] of [
      [t1, a3],
      [t2, a1],
      [t2, b1],
    ] as const) {
      expect(await door(db, account, ['22'])).toBe(false);
    }
    names.push('33');
    expect(await makeOwned(names)(t1, a1, ['33'])).toBe(false);
    expect(await makeOwned(names)(t1, a1, ['22'])).toBe(true);
    expect(await makeOwned(['22', '44'])(t1, a1, ['22'])).toBe(false);
  });

  it('says which ids are composed', () => {
    expect(isComposed('12~3~S')).toBe(false);
    expect(isComposed('7', inParts)).toBe(false);
    expect(isComposed('12~3~S', inParts)).toBe(true);
    expect(isComposed('g7', () => ['7'])).toBe(true);
    expect(isComposed('g7', () => [])).toBe(true);
  });
});

describe('the attack cases', () => {
  it(attackCase('A2-1').title, async () => {
    await putObjects(t1, a1, ['a2-111']);
    await putObjects(t2, b1, ['a2-222']);
    expect(await owned(t1, a1, ['a2-222'])).toBe(false);
    expect(await owned(t2, b1, ['a2-111'])).toBe(false);
    expect(await owned(t1, b1, ['a2-222'])).toBe(false);
    expect(await owned(t1, a1, ['a2-111'])).toBe(true);
  });

  it(attackCase('A2-2').title, async () => {
    await putObjects(t1, a1, ['a22-111']);
    await putObjects(t1, a3, ['a22-333']);
    expect(await owned(t1, a1, ['a22-333'])).toBe(false);
    expect(await owned(t1, a3, ['a22-111'])).toBe(false);
  });

  it(attackCase('A2-3').title, async () => {
    const nine = Array.from({ length: 9 }, (_, n) => `${111 + n}`);
    await putObjects(t1, a1, nine);
    await putObjects(t2, b1, ['222']);
    expect(await owned(t1, a1, [...nine, '222'])).toBe(false);
    expect(await owned(t1, a1, ['222', ...nine])).toBe(false);
    expect(await owned(t1, a1, nine)).toBe(true);
  });

  it(attackCase('A2-4').title, async () => {
    await putObjects(t1, a1, ['111~501~search']);
    await putObjects(t2, b1, ['222~601~search']);
    const swapped = ['111~999~search'];
    for (const namedAs of [(id: string) => [id], inParts]) {
      expect(await owned(t1, a1, swapped, { namedAs })).toBe(false);
      expect(await owned(t1, a1, swapped, { namedAs, recorded: swapped })).toBe(true);
      for (const id of ['222~501~search', '1110~501~search', '11~501~search']) {
        expect(await owned(t1, a1, [id], { namedAs })).toBe(false);
      }
    }
  });

  it(attackCase('A2-5').title, async () => {
    const [mine, theirs] = [externalId(), externalId()];
    const a2 = (await putAccount(t1, { platform: 'meta', origin: 'managed', routes: false })).id;
    const a5 = (await putAccount(t1, { platform: 'meta', routes: false })).id;
    await claim(t1, { platform: 'meta', kind: 'page', externalId: mine }, a5);
    await claim(t2, { platform: 'meta', kind: 'page', externalId: theirs }, a2);
    const page = (id: string) => [as(id, 'identity')];
    expect(await owned(t1, a2, page(mine))).toBe(false);
    expect(await owned(t1, a2, page(theirs))).toBe(false);
    expect(await owned(t1, a5, page(mine))).toBe(true);
    // The tenant of the route reaches it no better through an account that is not its own.
    expect(await owned(t2, a2, page(theirs))).toBe(false);
  });

  it(attackCase('A2-6').title, async () => {
    expect(await refusal(putAsset(t1, b1, { kind: 'dataset', platformId: '880001' }))).toEqual([
      'not_found accountId',
    ]);
    for (const db of [t1, t2]) {
      expect(await assets(db, '880001')).toEqual([]);
    }
    expect(await owned(t1, a1, [as('880001', 'dataset')])).toBe(false);
  });
});

describe('the kind of an id', () => {
  const OBJECTS = ['campaign', 'ad_group', 'ad', 'keyword', 'lead_form', 'conversion'];
  const ASSETS: AssetKind[] = ['place', 'target', 'image', 'video', 'dataset', 'lead'];
  const ROUTES = { identity: 'page', lead_form: 'form' } as const;
  const STORED = [...OBJECTS, ...ASSETS, 'report', 'identity'] as ObjectIdKind[];

  /** Stores the text at the account as each of the kinds. */
  async function store(accountId: string, id: string, kinds: readonly ObjectIdKind[]) {
    for (const kind of kinds) {
      if (OBJECTS.includes(kind)) await putObjects(t1, accountId, [id], { kind });
      else if (kind === 'report') await putReport(t1, accountId, id);
      else if (kind !== 'identity')
        await putAsset(t1, accountId, { kind: kind as AssetKind, platformId: id });
      if (kind === 'identity' || kind === 'lead_form')
        await claim(t1, { platform: 'google', kind: ROUTES[kind], externalId: id }, accountId);
    }
  }

  describe(attackCase('A2-32').title, () => {
    it.each(KINDS)('as %s', async (kind) => {
      const id = externalId();
      // A reading has one row for each account.
      const { id: account } = await putAccount(t1, { routes: false });
      const others = STORED.filter((one) => one !== kind);
      await store(account, id, others);
      expect(await owned(t1, account, [as(id, kind)])).toBe(false);
      const recorded = KINDS.filter((one) => one !== kind).map((one) => as(id, one));
      expect(await owned(t1, account, [as(id, kind)], { recorded })).toBe(false);
      // Asked beside the kinds it is known as: that one id ends it.
      const known = others.map((one) => as(id, one));
      expect(await owned(t1, account, known)).toBe(true);
      expect(
        await sourcesOf(t1, { accountId: account, ids: [...known, as(id, kind)], recorded: [] }),
      ).toEqual({ ok: false, id: as(id, kind) });
    });
  });

  it('what an answer gave counts as what was asked for, but for a task and at its platform', async () => {
    const at = (kind: ObjectIdKind) => {
      const only = { account_budget: ['google', 'microsoft'], billing_setup: ['google'] } as const;
      if (kind === 'task') return [];
      if (kind === 'extension') return ['microsoft'];
      return only[kind as keyof typeof only] ?? PLATFORMS;
    };
    for (const platform of PLATFORMS) {
      const { id: account } = await putAccount(t1, { platform, routes: false });
      const yes: ObjectIdKind[] = [];
      for (const kind of KINDS) {
        const recorded = [as('99001', kind)];
        if (await owned(t1, account, recorded, { recorded })) yes.push(kind);
        expect(await owned(t1, account, recorded)).toBe(false);
      }
      expect(yes, platform).toEqual(KINDS.filter((kind) => at(kind).includes(platform)));
    }
  });

  it(attackCase('A2-37').title, async () => {
    const { id: account } = await putAccount(t1, { routes: false });
    await store(account, '1 2', ['campaign']);
    await store(account, '2', ['ad']);
    expect(await owned(t1, account, [as('1 2'), as('2', 'ad')])).toBe(true);
    for (const kind of [
      'campaign 1',
      'page',
      'Campaign',
      '',
      'constructor',
      '__proto__',
      null,
      7,
    ]) {
      const asked = [as('2', kind as ObjectIdKind)];
      for (const recorded of [[], asked, [as('1 2')]]) {
        const ask = { accountId: account, ids: [as('1 2'), ...asked], recorded };
        expect(await sourcesOf(t1, ask), String(kind)).toEqual({ ok: false, id: asked[0] });
      }
    }
    // An answer under such a kind says nothing for the id that its text would spell.
    const { id: bare } = await putAccount(t1, { routes: false });
    const spelt = [as('2', 'campaign 1' as ObjectIdKind)];
    const ask = { accountId: bare, ids: [as('1 2')] };
    expect(await sourcesOf(t1, { ...ask, recorded: spelt })).toEqual({ ok: false, id: as('1 2') });
    expect((await sourcesOf(t1, { ...ask, recorded: [as('1 2')] })).ok).toBe(true);
  });

  it('a text that is stored as two kinds is known as each of the two', async () => {
    const id = externalId();
    await store(a1, id, ['campaign', 'image']);
    expect(await owned(t1, a1, [as(id), as(id, 'image')])).toBe(true);
    expect(
      await sourcesOf(t1, { accountId: a1, ids: [as(id), as(id, 'image')], recorded: [] }),
    ).toEqual({
      ok: true,
      names: [id],
    });
    expect(await owned(t1, a1, [as(id), as(id, 'ad')])).toBe(false);
  });

  /** An account of each platform with an ad group, a result target, a picture and an ad. */
  const world = async (platform: (typeof PLATFORMS)[number]) => {
    const { id: account, externalId: number } = await putAccount(t1, { platform, routes: false });
    const [group, target, picture, ad] = ['610001', '620002', '630003', '640004'] as const;
    await store(account, group, ['ad_group']);
    await store(account, target, ['conversion']);
    await store(account, picture, ['image']);
    await store(account, ad, ['ad']);
    return { account, number, group, target, picture, ad };
  };

  it.each(PLATFORMS)(`${attackCase('A2-33').title}: %s`, async (platform) => {
    const { account, number, group, target } = await world(platform);
    const right = [as(group, 'ad_group'), as(target, 'conversion')];
    const tie = { adGroupId: group, conversionId: target };
    expect(unlistedId('tieConversion', tie, right)).toBeNull();
    expect(await owned(t1, account, right)).toBe(true);

    const swapped = { adGroupId: target, conversionId: group };
    const same = [as(target, 'ad_group'), as(group, 'conversion')];
    expect(unlistedId('tieConversion', swapped, same)).toBeNull();
    expect(await owned(t1, account, same)).toBe(false);
    expect(unlistedId('tieConversion', swapped, right)).toEqual(same[0]);

    if (platform !== 'linkedin') return;
    // The door has only the texts: with the right ones it lets the swapped request go.
    const context = { accountId: number, managerId: null, currency: 'USD', currencyDigits: 2 };
    const ctx = { ...context, timeZone: 'UTC', identityId: null, now: NOW };
    const request = linkedinAds.tieConversion.build(ctx, swapped);
    const row = { externalId: number, parentExternalId: null };
    const objects = { ids: [group, target], owned: true };
    expect(checkAccount({ platform, request, row, accountOf: null, objects }).ok).toBe(true);
  });

  it.each(PLATFORMS)(`${attackCase('A2-34').title}: %s`, async (platform) => {
    const { account, group, picture, ad } = await world(platform);
    const asAd = (id: string) => ({ kind: 'ad', id, parentId: group, status: 'active' });
    const made = (platformId: string) => ({
      ...{ campaignId: null, adGroupId: group, leadFormId: null, productIds: [], requestId: 'r' },
      ...{ images: [{ platformId, ratio: '1:1' }], logos: [], videos: [] },
    });
    const parent = as(group, 'ad_group');
    for (const [operation, input, kind, right, wrong] of [
      ['createAd', made, 'image', picture, ad],
      ['setStatus', asAd, 'ad', ad, picture],
    ] as const) {
      const listed = [parent, as(right, kind)];
      expect(unlistedId(operation, input(right), listed)).toBeNull();
      expect(await owned(t1, account, listed)).toBe(true);
      const same = [parent, as(wrong, kind)];
      expect(unlistedId(operation, input(wrong), same)).toBeNull();
      expect(await owned(t1, account, same)).toBe(false);
      expect(unlistedId(operation, input(wrong), listed)).toEqual(as(wrong, kind));
    }
  });

  it(attackCase('A2-35').title, async () => {
    const at = { platform: 'tiktok', routes: false } as const;
    const { id: mine } = await putAccount(t1, at);
    const { id: second } = await putAccount(t1, at);
    const { id: theirs } = await putAccount(t2, at);
    const [own, other, foreign] = [externalId(), externalId(), externalId()];
    await putAsset(t1, mine, { kind: 'lead', platformId: own });
    await putAsset(t1, second, { kind: 'lead', platformId: other });
    await putAsset(t2, theirs, { kind: 'lead', platformId: foreign });
    // The table refuses the kind until 4198. A lead stands for it there: the statement is the real one, and
    // only the word changes on its way in and out.
    const [real, there] = ['call_to_action', 'lead'];
    const later: TenantDb = {
      ...t1,
      tenantId: t1.tenantId,
      read: (fn) =>
        t1.read((tx) => {
          const query = async (sql: string, params: unknown[] = []) => {
            const swap = (one: unknown) => (one === real ? there : one);
            const sent = params.map((one) => (Array.isArray(one) ? one.map(swap) : one));
            const rows = await tx.query<{ kind?: string }>(sql, sent as never);
            return rows.map((row) => (row.kind === there ? { ...row, kind: real } : row));
          };
          return fn({ tenantId: tx.tenantId, query } as TenantReadTx);
        }),
    };
    const button = (id: string) => [as(id, 'call_to_action')];
    expect(await owned(later, mine, button(own))).toBe(true);
    for (const id of [other, foreign, externalId()]) {
      expect(await owned(later, mine, button(id))).toBe(false);
    }
    expect(await owned(later, theirs, button(foreign))).toBe(false);
    // Today none is stored.
    await expect(
      putAsset(t1, mine, { kind: real as AssetKind, platformId: own }),
    ).rejects.toThrow();
    for (const id of [own, other, foreign]) expect(await owned(t1, mine, button(id))).toBe(false);
  });
});

const assets = (db: TenantDb, platformId: string) =>
  db.read((tx) =>
    tx.query(
      `select account_id as "accountId", kind, asset_key as key, label, country, state,
              found_at as "foundAt"
         from tenant.ads_assets where tenant_id = $1::uuid and platform_id = $2`,
      [tx.tenantId, platformId],
    ),
  );

describe('noteAsset', () => {
  it('keeps one row for one key, with the last values', async () => {
    const key = assetKey('dataset', { name: 'leads', region: 'x' });
    await putAsset(t1, a1, { kind: 'dataset', key, platformId: 'd-1', state: 'running' });
    await putAsset(t1, a1, { kind: 'dataset', key, platformId: 'd-2', label: 'Leads', now: LATER });
    expect(await assets(t1, 'd-1')).toEqual([]);
    expect(await assets(t1, 'd-2')).toEqual([
      {
        accountId: a1,
        kind: 'dataset',
        key,
        label: 'Leads',
        country: null,
        state: 'ready',
        foundAt: new Date(LATER),
      },
    ]);
  });

  it('refuses an account of another tenant, one that does not exist and a text that is no id', async () => {
    for (const account of [b1, newId(), 'x']) {
      expect(await refusal(putAsset(t1, account, { platformId: 'd-3' }))).toEqual([
        'not_found accountId',
      ]);
    }
    expect([...(await assets(t1, 'd-3')), ...(await assets(t2, 'd-3'))]).toEqual([]);
  });

  it('cuts a label that is too long instead of failing', async () => {
    await putAsset(t1, a1, { platformId: 'd-4', label: '\u{1F600}'.repeat(501) });
    expect((await assets(t1, 'd-4'))[0]?.label).toBe('\u{1F600}'.repeat(500));
  });

  it('drops from a label what the database cannot hold', async () => {
    await putAsset(t1, a1, { platformId: 'd-5', label: 'a\0b\ud800c' });
    expect((await assets(t1, 'd-5'))[0]?.label).toBe('abc');
  });

  it('keeps the label of a place word for word', async () => {
    // 500 characters, of which some are two units long, with what a cleaning would touch.
    const answer = `  Springfield,\tIllinois \u{1F600}\u00a0${'é'.repeat(474)}`;
    expect([...answer]).toHaveLength(500);
    await putAsset(t1, a1, { kind: 'place', platformId: 'p-1', label: answer });
    expect((await assets(t1, 'p-1'))[0]?.label).toBe(answer);
  });

  it.each([
    ['501 characters', '\u{1F600}'.repeat(501)],
    ['a lone surrogate', 'Springfield\ud800, Illinois'],
    ['a NUL', 'Springfield\0'],
  ])('refuses a place whose label has %s, and writes no row', async (_what, label) => {
    const key = assetKey('place', { label: _what });
    const place = { kind: 'place', key, platformId: `p-2 ${_what}` } as const;
    expect(await refusal(putAsset(t1, a1, { ...place, label }))).toEqual(['place_unclear label']);
    expect(await assets(t1, place.platformId)).toEqual([]);
    // Nor does it touch the row that stands there.
    await putAsset(t1, a1, { ...place, label: 'Springfield', country: 'US' });
    expect(await refusal(putAsset(t1, a1, { ...place, label, now: LATER }))).toHaveLength(1);
    expect(await assets(t1, place.platformId)).toMatchObject([
      { label: 'Springfield', country: 'US', foundAt: new Date(NOW) },
    ]);
  });

  it("keeps the platform's country of a place, and forgets it with the answer it came with", async () => {
    const place = { kind: 'place', key: assetKey('place', { city: 'Paris' }) } as const;
    const countryOf = async (platformId: string) =>
      (await assets(t1, platformId)).map(({ country }) => country);
    await putAsset(t1, a1, { ...place, platformId: 'p-3', country: 'FR' });
    expect(await countryOf('p-3')).toEqual(['FR']);
    // Another place under the same key, of which the platform says no country.
    await putAsset(t1, a1, { ...place, platformId: 'p-4' });
    expect([await countryOf('p-3'), await countryOf('p-4')]).toEqual([[], [null]]);
    await putAsset(t1, a1, { ...place, platformId: 'p-4', country: 'US' });
    await putAsset(t1, a1, { ...place, platformId: 'p-4', country: null });
    expect(await countryOf('p-4')).toEqual([null]);
    await expect(putAsset(t1, a1, { ...place, country: 'France' })).rejects.toThrow(
      /ads_assets_country_check/,
    );
  });

  it('makes one key of one description, whatever the order of its parts', () => {
    const key = assetKey('place', { country: 'US', city: 'Springfield' });
    expect(key).toMatch(/^place:[0-9a-f]{64}$/);
    expect(assetKey('place', { city: 'Springfield', country: 'US' })).toBe(key);
    const others: [AssetKind, object][] = [
      ['target', { country: 'US', city: 'Springfield' }],
      ['place', { country: 'US', city: 'Springfield', region: 'Illinois' }],
    ];
    for (const [kind, description] of others) expect(assetKey(kind, description)).not.toBe(key);
  });
});

describe('noteConversion', () => {
  type Conversion = Parameters<typeof noteConversion>[1];
  const note = (db: TenantDb, over: Partial<Conversion> = {}) =>
    inTx(db, async (tx) => {
      await lockSettings(tx);
      return noteConversion(tx, {
        accountId: a1,
        externalId: 'conv-1',
        label: 'Qualified lead',
        state: 'ready',
        data: { source: 'results', kind: 'qualified' },
        now: NOW,
        ...over,
      });
    });
  const conversions = (db: TenantDb, externalId: string) =>
    db.read((tx) =>
      tx.query(
        `select id, account_id as "accountId", kind, status, ours, data, first_seen_at as "firstSeenAt"
           from tenant.ads_objects where tenant_id = $1::uuid and external_id = $2`,
        [tx.tenantId, externalId],
      ),
    );

  it('twice is one row; removed keeps it, ready brings it back', async () => {
    const id = await note(t1);
    const row = {
      id,
      accountId: a1,
      kind: 'conversion',
      status: 'ready',
      ours: true,
      data: { source: 'results', kind: 'qualified', name: 'Qualified lead' },
      firstSeenAt: new Date(NOW),
    };
    expect(await conversions(t1, 'conv-1')).toEqual([row]);
    expect(await note(t1, { now: LATER })).toBe(id);
    expect(await conversions(t1, 'conv-1')).toEqual([row]);
    expect(await note(t1, { state: 'removed' })).toBe(id);
    expect(await conversions(t1, 'conv-1')).toEqual([{ ...row, status: 'removed' }]);
    expect(await owned(t1, a1, [as('conv-1', 'conversion')])).toBe(true);
    expect(await note(t1, { label: 'Lead' })).toBe(id);
    expect(await conversions(t1, 'conv-1')).toEqual([
      { ...row, data: { ...row.data, name: 'Lead' } },
    ]);
  });

  it('drops from the label what the database cannot hold', async () => {
    await note(t1, { externalId: 'conv-5', label: 'a\0b\ud800c' });
    expect((await conversions(t1, 'conv-5'))[0]?.data).toMatchObject({ name: 'abc' });
  });

  it('leaves an object of another kind with the same id alone', async () => {
    await putObjects(t1, a1, ['conv-2']);
    await note(t1, { externalId: 'conv-2', state: 'removed' });
    const rows = await conversions(t1, 'conv-2');
    expect(rows.map(({ kind, status }) => `${kind} ${status}`).sort()).toEqual([
      'campaign paused',
      'conversion removed',
    ]);
  });

  const dataOf = (bytes: number) => ({ a: 'x'.repeat(bytes - '{"a":""}'.length) });
  it.each<[string, () => Partial<Conversion>, string]>([
    ['another tenant’s account', () => ({ accountId: b1 }), 'not_found accountId'],
    ['an account that does not exist', () => ({ accountId: newId() }), 'not_found accountId'],
    ['data of more than 2 KiB', () => ({ data: dataOf(2049) }), 'too_large data'],
    ['data that is a list', () => ({ data: [] as never }), 'invalid_value data'],
    ['data that is no plain object', () => ({ data: new Date() as never }), 'invalid_value data'],
    ['no data', () => ({ data: null as never }), 'invalid_value data'],
    ['a status of a campaign', () => ({ state: 'active' as never }), 'invalid_value state'],
    ['an id of 201 characters', () => ({ externalId: '1'.repeat(201) }), 'too_long externalId'],
    ['an empty id', () => ({ externalId: '' }), 'invalid_value externalId'],
  ])('refuses %s', async (_what, over, issue) => {
    const input = { externalId: 'conv-3', ...over() };
    expect(await refusal(note(t1, input))).toEqual([issue]);
    for (const db of [t1, t2]) expect(await conversions(db, input.externalId)).toEqual([]);
  });

  it('refuses a closed account, also to take a conversion away', async () => {
    const closed = (await putAccount(t1, { status: 'closed' })).id;
    for (const state of ['ready', 'removed'] as const) {
      expect(await refusal(note(t1, { accountId: closed, externalId: 'conv-4', state }))).toEqual([
        'account_closed accountId',
      ]);
    }
    expect(await conversions(t1, 'conv-4')).toEqual([]);
  });

  it('takes exactly 2 KiB of data and an id of 200 characters', async () => {
    const externalId = '1'.repeat(200);
    await note(t1, { externalId, data: dataOf(2048) });
    expect(await conversions(t1, externalId)).toHaveLength(1);
  });
});
