// @vitest-environment node
// The needs of every track and the states of platforms without an account (Q41.1185, step TADSS07d): a name
// and a link are ours or are not shown, and one track that fails takes nothing of another's away.
import { schemas } from '@erp/api-contract';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AdsNeed,
  type NeedLinkLine,
  needLink,
  needsOf,
  registerNeedLinks,
  registerNeeds,
} from '../../src/advertising/core/needs.ts';
import {
  type PlatformState,
  platformStatesOf,
  registerPlatformStates,
} from '../../src/advertising/core/platform-states.ts';
import { closeAccount, purgeAll, putAccount, tenant } from './limits/setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let undo: (() => void)[] = [];
const after = (away: () => void) => {
  undo.push(away);
  return away;
};
const noted = vi.fn();
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(noted);
});
afterEach(() => {
  for (const one of undo) one();
  undo = [];
  vi.restoreAllMocks();
  noted.mockReset();
});
afterAll(purgeAll);

const db = { tenantId: newId() } as TenantDb;
/** The alarm that follows the line of each mistake. */
const alarm = (at: TenantDb) => ['ads.alarm', { code: 'our_mistake', tenantId: at.tenantId }];
const mistakes = () => noted.mock.calls.filter(([name]) => name === 'ads.our_mistake');
/** How many mistakes were counted for the tenant. */
const counted = async ({ tenantId }: TenantDb) =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query<{ platform: string; code: string; count: number }>(
        'select platform, code, count from platform.ads_alarms where tenant_id = $1::uuid',
        [tenantId],
      ),
    )
  ).map((row) => ({ ...row }));
const need = (over: Partial<AdsNeed> = {}): AdsNeed => ({
  code: 'accept_invite',
  platform: 'meta',
  accountId: null,
  name: null,
  link: null,
  ...over,
});
const say = (...needs: AdsNeed[]) => after(registerNeeds(async () => needs));
const lines = (over: Partial<NeedLinkLine> = {}): Record<string, NeedLinkLine> => ({
  accept_invite: {
    host: 'business.facebook.com',
    path: '/settings/requests?business_id={business}&tab=a.b',
    parts: { business: 'digits' },
    ...over,
  },
});
const OURS = 'https://business.facebook.com/settings/requests?business_id=12&tab=a.b';

describe('the link of a need', () => {
  it('is built from the line of its code', () => {
    after(registerNeedLinks('TADM', lines()));
    expect(needLink('accept_invite', { business: '12' })).toBe(OURS);
    after(
      registerNeedLinks('TADY', { open_page: { host: 'ads.google.com', path: '/aw/billing' } }),
    );
    expect(needLink('open_page')).toBe('https://ads.google.com/aw/billing');
    expect(noted).not.toHaveBeenCalled();
  });

  it.each<[string, string, Record<string, string>]>([
    ['a code nobody registered', 'other', { business: '12' }],
    ['a part that is missing', 'accept_invite', {}],
    ['a part too many', 'accept_invite', { business: '12', more: '1' }],
    ['another part', 'accept_invite', { buisness: '12' }],
    ['no digits', 'accept_invite', { business: '12&next=//evil.test' }],
    ['a line behind the digits', 'accept_invite', { business: '12\n' }],
    ['nothing', 'accept_invite', { business: '' }],
    ['digits of another script', 'accept_invite', { business: '١٢' }],
  ])('is null for %s, and staff hear of it', (_, code, parts) => {
    after(registerNeedLinks('TADM', lines()));
    expect(needLink(code, parts)).toBeNull();
    expect(noted.mock.calls).toEqual([['ads.our_mistake', { where: 'need_link', code }]]);
  });

  it('has one owner: a code that is registered, by itself or by another, throws', () => {
    const away = after(registerNeedLinks('TADM', lines()));
    const free = { free: { host: 'ads.google.com', path: '/' } } as const;
    for (const owner of ['TADM', 'TADY']) {
      expect(() => registerNeedLinks(owner, { ...free, ...lines({ path: '/x' }) })).toThrow(
        `registerNeedLinks: ${owner}, accept_invite: it is registered by TADM`,
      );
    }
    // Nothing of a refused list is there.
    expect(needLink('free')).toBeNull();
    expect(needLink('accept_invite', { business: '12' })).toBe(OURS);
    away();
    after(registerNeedLinks('TADY', { ...free, ...lines() }));
    away();
    expect(needLink('free')).toBe('https://ads.google.com/');
  });

  it.each<[string, Partial<NeedLinkLine>]>([
    ['a host that is none of the list', { host: 'evil.test' as never }],
    ['a host with a user part', { host: 'x@business.facebook.com' as never }],
    ['a payment page', { host: 'invoice.stripe.com' as never }],
    ['a path that goes on with the host', { path: '.evil.test/{business}' }],
    ['a path without the part', { path: '/settings' }],
    ['a part without its form', { parts: {} }],
    ['a form that is none', { parts: { business: '.*' as never } }],
    ['a space in the path', { path: '/a b/{business}' }],
    ['a path that is too long', { path: `/${'a'.repeat(1_950)}{business}` }],
  ])('refuses a line with %s', (_, over) => {
    expect(() => registerNeedLinks('TADM', lines(over))).toThrow('registerNeedLinks: TADM');
    expect(needLink('accept_invite', { business: '12' })).toBeNull();
  });
});

describe('needsOf', () => {
  it('is empty without a provider, and gives every need in the order of the providers', async () => {
    expect(await needsOf(db)).toEqual([]);
    say(need({ code: 'pay', platform: null }));
    say(need(), need({ code: 'mailbox', platform: null }));
    expect((await needsOf(db)).map(({ code, platform }) => [code, platform])).toEqual([
      ['pay', null],
      ['accept_invite', 'meta'],
      // Two without a platform: both are there.
      ['mailbox', null],
    ]);
  });

  it('asks a provider that is registered twice once, for the tenant it is asked about', async () => {
    const provider = vi.fn(async () => [need()]);
    after(registerNeeds(provider));
    const away = after(registerNeeds(provider));
    expect(await needsOf(db)).toHaveLength(1);
    expect(provider.mock.calls).toEqual([[db]]);
    away();
    expect(await needsOf(db)).toEqual([]);
  });

  it('hands on a need of a request that has no account, with its name and link', async () => {
    after(registerNeedLinks('TADM', lines()));
    const one = need({ accountId: newId(), name: 'Shop – Göteborg', link: OURS });
    say(one);
    expect(await needsOf(db)).toEqual([one]);
    expect(schemas.advertisingNeedSchema.safeParse(one).success).toBe(true);
    expect(noted).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<AdsNeed>]>([
    ['javascript:', { link: 'javascript:alert(1)' }],
    ['http:', { link: OURS.replace('https', 'http') }],
    ['another host', { link: OURS.replace('business.facebook.com', 'facebook.evil.test') }],
    ['a host of the list that is not the one of the code', { link: 'https://ads.google.com/' }],
    ['a user part', { link: OURS.replace('https://', 'https://business.facebook.com@evil.test/') }],
    ['a user part before the host', { link: OURS.replace('https://', 'https://u:p@') }],
    // The third letter is Cyrillic.
    ['a host with a mixed alphabet', { link: OURS.replace('face', 'fa\u0441e') }],
    ['a port', { link: OURS.replace('.com/', '.com:8443/') }],
    ['another path', { link: OURS.replace('settings', 'other') }],
    ['a point that stands for any letter', { link: OURS.replace('a.b', 'axb') }],
    ['more behind it', { link: `${OURS}&next=x` }],
    ['a line behind it', { link: `${OURS}\n` }],
    ['capitals', { link: OURS.replace('https', 'HTTPS') }],
    ['the right link of a code nobody registered', { code: 'other', link: OURS }],
    ['no text', { link: 5 as never }],
    ['a name of 201 characters', { name: 'n'.repeat(201), link: OURS }],
    ['a name with a line break', { name: 'one\ntwo', link: OURS }],
    ['a name with a separator of lines', { name: 'one\u2028two' }],
    ['an empty name', { name: '' }],
    ['a name that is none', { name: undefined as never }],
  ])('shows a need with %s without name and link, and staff hear of it', async (_, over) => {
    after(registerNeedLinks('TADM', lines()));
    const wrong = need({ accountId: newId(), name: 'Ours', ...over });
    say(wrong);
    expect(await needsOf(db)).toEqual([{ ...wrong, name: null, link: null }]);
    expect(noted.mock.calls).toEqual([
      ['ads.our_mistake', { where: 'need', tenantId: db.tenantId, code: wrong.code }],
      alarm(db),
    ]);
  });

  it('a need without anything to show is left out alone, and nothing but its members goes on', async () => {
    say(
      need({ code: 'The platform said: pay' }),
      need({ platform: 'myspace' as never }),
      need({ accountId: '123-456' }),
      { ...need(), message: 'SECRET' } as AdsNeed,
    );
    expect(await needsOf(db)).toEqual([need()]);
    expect(mistakes()).toHaveLength(3);
    expect(JSON.stringify(noted.mock.calls)).not.toContain('said');
  });

  it('one provider that throws takes only its own needs away', async () => {
    say(need({ code: 'first' }));
    after(registerNeeds(() => Promise.reject(new Error('SECRET'))));
    // Broken half way: the need before it goes too.
    after(registerNeeds(async () => [need(), null as never]));
    say(need({ code: 'last' }));
    expect((await needsOf(db)).map(({ code }) => code)).toEqual(['first', 'last']);
    const at = { where: 'need_provider', tenantId: db.tenantId };
    expect(noted.mock.calls).toEqual([
      ['ads.our_mistake', { ...at, error: 'Error' }],
      alarm(db),
      ['ads.our_mistake', { ...at, error: 'TypeError' }],
      alarm(db),
    ]);
  });

  it('a mistake is counted once for its tenant, and for no other', async () => {
    const [own, other] = [await tenant(), await tenant()];
    say(need({ name: '' }));
    expect(await needsOf(own)).toEqual([need()]);
    expect(await counted(own)).toEqual([{ platform: 'all', code: 'our_mistake', count: 1 }]);
    expect(await counted(other)).toEqual([]);
  });
});

describe('platformStatesOf', () => {
  const state = (over: Partial<PlatformState> = {}): PlatformState => ({
    platform: 'meta',
    state: 'preparing',
    because: null,
    ...over,
  });
  const states = (...all: PlatformState[]) => after(registerPlatformStates(async () => all));

  it('answers for platforms without an account alone; a closed one is none', async () => {
    const own = await tenant();
    expect(await platformStatesOf(own)).toEqual([]);
    const id = await putAccount(own);
    const google = state({ platform: 'google', state: 'waiting_for_you', because: 'pay' });
    states(google, state());
    expect(await platformStatesOf(own)).toEqual([state()]);
    await closeAccount(own, id);
    expect(await platformStatesOf(own)).toEqual([google, state()]);
    // Another tenant's account says nothing here.
    const other = await tenant();
    await putAccount(other, { managed: 'meta' });
    expect(await platformStatesOf(own)).toHaveLength(2);
    expect(await platformStatesOf(other)).toEqual([google]);
  });

  it('gives a platform one state: the one in which a person has most to do', async () => {
    const own = await tenant();
    states(state({ state: 'not_used' }), state({ platform: 'tiktok', state: 'waiting_for_you' }));
    states(state({ because: 'first' }), state({ platform: 'tiktok' }));
    states(state({ because: 'second' }));
    expect(await platformStatesOf(own)).toEqual([
      state({ because: 'first' }),
      state({ platform: 'tiktok', state: 'waiting_for_you' }),
    ]);
  });

  it('leaves out what is no state, and a provider that throws takes only its own away', async () => {
    const own = await tenant();
    states(
      state({ platform: 'myspace' as never }),
      state({ state: 'running' as never }),
      state({ because: 'The platform said no' }),
      { ...state(), message: 'SECRET' } as PlatformState,
    );
    after(registerPlatformStates(() => Promise.reject(new Error('SECRET'))));
    states(state({ platform: 'tiktok' }));
    expect(await platformStatesOf(own)).toEqual([state(), state({ platform: 'tiktok' })]);
    expect(mistakes()).toHaveLength(4);
    expect(await counted(own)).toEqual([{ platform: 'all', code: 'our_mistake', count: 4 }]);
    expect(JSON.stringify(noted.mock.calls)).not.toMatch(/SECRET|said/);
  });
});
