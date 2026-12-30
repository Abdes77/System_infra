// The one sender with a caller that is not advertising (autobuild/SPEC.md Q58.101, step TPO1S01):
// its two hooks per attempt, the features a caller gives for a renewal, the seal and the pacing
// that all senders of a vendor share, and the texts and secrets that are the caller's. The
// database, the gate and its sockets are real; only the vendor is ours, and it counts what reaches
// it. `moved.test.ts` proves that advertising sends what it sent before.
import { createHmac } from 'node:crypto';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type Egress, EgressError, type EgressErrorCode } from '@erp/egress';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import * as oldConnected from '../../../src/advertising/transport/connected.ts';
import * as oldDoor from '../../../src/advertising/transport/index.ts';
import * as oldPacing from '../../../src/advertising/transport/pacing.ts';
import { getConnector, oauthClient, readConnection } from '../../../src/connectors/index.ts';
import * as door from '../../../src/connectors/send/index.ts';
import type { Outcome, Refusal } from '../../../src/connectors/send/outcome.ts';
import * as pacing from '../../../src/connectors/send/pacing.ts';
import { sendAsPage } from '../../../src/connectors/send/page.ts';
import * as seal from '../../../src/connectors/send/seal.ts';
import {
  type AttemptOutcome,
  type Call,
  exchange,
  sendThrough,
} from '../../../src/connectors/send/send.ts';
import {
  type Connection,
  connectionSource,
  type TokenSource,
} from '../../../src/connectors/send/token.ts';
import {
  type AdsTenant,
  ALL_ON,
  adsTenant,
  inputFor,
  MARKED,
  markPlain,
  type Platforms,
  READS,
  reply,
  rowOf,
  type SignIn,
  signIn,
  startPlatforms,
  stubAds,
} from '../../advertising/transport/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PAGE = '777000111';
const NAME = { text: 'posting', log: 'posts' };
const ON = Object.keys(ALL_ON);

let world: Platforms;
let tenant: AdsTenant;
let app: ReturnType<typeof stubAds>;
let scope: string;
let log: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  world = await startPlatforms();
  tenant = await adsTenant();
}, 60_000);

beforeEach(() => {
  world.reset();
  app = stubAds();
  setEgressForTests(world.gate());
  scope = `${newId()}:`;
  // By the old path, for calls by the new one.
  oldPacing.setPaceScopeForTests(scope);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  seal.registerPlatformStop(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  pacing.setPaceScopeForTests(null);
  vi.unstubAllEnvs();
  await world?.close();
});

/** The hooks of a case: what was asked and heard, in its order, beside what reached the vendor. */
function hooks(before: (nth: number) => Refusal | null | Promise<Refusal | null> = () => null) {
  const heard: AttemptOutcome[] = [];
  const steps: string[] = [];
  let asked = 0;
  return {
    heard,
    steps,
    asked: () => asked,
    async beforeAttempt() {
      asked += 1;
      steps.push(`before ${asked}, ${world.api.length} sent`);
      return before(asked);
    },
    async afterAttempt(outcome: AttemptOutcome) {
      heard.push(outcome);
      steps.push(`after, ${world.api.length} sent`);
    },
  };
}

const callFor = (change: Partial<Call> = {}, of = tenant): Call => ({
  tenantId: of.tenantId,
  vendor: 'meta',
  paceKey: 'page-1',
  hosts: ['graph.facebook.com'],
  request: READS.meta.request,
  connector: 'meta_ads',
  secrets: ['oauthAccessToken', 'appSecretProof'],
  name: NAME,
  priority: 'safety',
  ...change,
});
const sourceOf = (
  { connectionId }: SignIn,
  change: Partial<Connection> = {},
  of = tenant,
): TokenSource =>
  connectionSource({
    db: of.db,
    actor: of.actor,
    connectionId,
    connector: 'meta_ads',
    vendor: 'meta',
    features: async () => ON,
    name: NAME,
    ...change,
  });
const sinceOf = async ({ connectionId }: SignIn, of = tenant): Promise<Date> => {
  const row = await readConnection(of.db, connectionId);
  if (row === null) throw new Error('no connection');
  return row.updatedAt;
};
const refused = (reason: string, retryAfterMs: number | null = null) => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const statusOf = (answer: Outcome): unknown =>
  answer.kind === 'answered' ? answer.response.status : answer;
const reached = () => [world.api.length, world.tokens.length];
const renews = (access: string) => () =>
  reply(200, { access_token: access, expires_in: 7200, refresh_token: markPlain('refresh') });
const only = (token: string) => {
  world.onApi = (req) => reply(req.headers.authorization === `Bearer ${token}` ? 200 : 401);
};
/** A gate that ends every call with the code, or with an error that is none of its own. */
const failing = (code: EgressErrorCode | null): Egress => ({
  check: world.gate().check,
  request: async (req) => {
    if (code === null) throw new Error(`at ${req.url} ${JSON.stringify(req.secrets)}`);
    throw new EgressError(code);
  },
});

describe('one pair of hooks for each attempt', () => {
  it('an answer: asked before it leaves, told its status and the time of its token', async () => {
    const held = await signIn(tenant, 'meta');
    const h = hooks();
    expect(statusOf(await sendThrough(callFor(h), sourceOf(held)))).toBe(200);
    expect(h.steps).toEqual(['before 1, 0 sent', 'after, 1 sent']);
    expect(h.heard).toEqual([
      { kind: 'answered', status: 200, purpose: 'request', tokenSince: await sinceOf(held) },
    ]);
  });

  it('401, then a refused renewal: one pair with 401, and the answer is not_sent', async () => {
    const held = await signIn(tenant, 'meta');
    const since = await sinceOf(held);
    world.onApi = () => reply(401);
    const h = hooks();
    expect(await sendThrough(callFor(h), sourceOf(held))).toEqual(refused('sign_in_again'));
    expect(h.asked()).toBe(1);
    expect(h.heard).toEqual([
      { kind: 'answered', status: 401, purpose: 'request', tokenSince: since },
    ]);
    expect(reached()).toEqual([1, 1]);
  });

  it('401, then a repeat: two pairs, the second with the time of the row read again', async () => {
    const held = await signIn(tenant, 'meta');
    const before = await sinceOf(held);
    const fresh = markPlain('access');
    only(fresh);
    world.onToken = renews(fresh);
    const h = hooks();
    expect(statusOf(await sendThrough(callFor(h), sourceOf(held)))).toBe(200);
    const after = await sinceOf(held);
    expect(after.getTime()).toBeGreaterThan(before.getTime());
    expect(h.heard).toEqual([
      { kind: 'answered', status: 401, purpose: 'request', tokenSince: before },
      { kind: 'answered', status: 200, purpose: 'request', tokenSince: after },
    ]);
    expect(h.steps).toEqual([
      'before 1, 0 sent',
      'after, 1 sent',
      'before 2, 1 sent',
      'after, 2 sent',
    ]);
  });

  it('a renewal before the call: the time is that of the new row', async () => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    const before = await sinceOf(held);
    world.onToken = renews(markPlain('access'));
    const h = hooks();
    expect(statusOf(await sendThrough(callFor(h), sourceOf(held)))).toBe(200);
    const after = await sinceOf(held);
    expect(after.getTime()).toBeGreaterThan(before.getTime());
    expect(h.heard).toEqual([
      { kind: 'answered', status: 200, purpose: 'request', tokenSince: after },
    ]);
  });

  it('a request without a token has no time of one', async () => {
    const held = await signIn(tenant, 'meta');
    world.onApi = () => reply(401);
    const h = hooks();
    const url = 'https://graph.facebook.com/v27.0/1/picture';
    const request = { method: 'GET' as const, url, headers: {}, secrets: [] };
    expect(statusOf(await sendThrough(callFor({ ...h, request }), sourceOf(held)))).toBe(401);
    expect(h.heard).toEqual([
      { kind: 'answered', status: 401, purpose: 'request', tokenSince: null },
    ]);
  });

  it('nothing that is ours to keep is in what a hook hears', async () => {
    const held = await signIn(tenant, 'meta');
    const said = [held.access, held.refresh, app.appSecret];
    world.onApi = () => reply(401, { said });
    world.onToken = renews(markPlain('access'));
    const h = hooks();
    const answer = await sendThrough(callFor(h), sourceOf(held));
    expect(h.heard).toHaveLength(2);
    const members = h.heard.map((o) => Object.keys(o).sort().join());
    expect(members).toEqual(Array(2).fill('kind,purpose,status,tokenSince'));
    if (answer.kind !== 'answered') throw new Error('not answered');
    expect(Buffer.from(answer.response.body).toString()).toBe(
      JSON.stringify({ said: said.map(() => '[secret]') }),
    );
    expect(JSON.stringify([h.heard, log.mock.calls])).not.toContain(MARKED);
  });
});

describe('beforeAttempt', () => {
  it('a refusal: nothing at the gate, afterAttempt not told, the reason word for word', async () => {
    const held = await signIn(tenant, 'meta');
    for (const refusal of [
      { reason: 'an invented reason: 7 % of it', retryAfterMs: 12_345 },
      { reason: 'switched_off', retryAfterMs: null },
    ]) {
      const h = hooks(() => refusal);
      expect(await sendThrough(callFor(h), sourceOf(held))).toEqual({
        kind: 'not_sent',
        ...refusal,
      });
      expect(h.asked()).toBe(1);
      expect(h.heard).toEqual([]);
    }
    expect(reached()).toEqual([0, 0]);
    expect(log).not.toHaveBeenCalled();
  });

  it('is asked for the repeat too: its refusal is the answer, although one request left', async () => {
    const held = await signIn(tenant, 'meta');
    world.onApi = () => reply(401);
    world.onToken = renews(markPlain('access'));
    const h = hooks((nth) => (nth === 1 ? null : { reason: 'too_dear', retryAfterMs: 9 }));
    expect(await sendThrough(callFor(h), sourceOf(held))).toEqual(refused('too_dear', 9));
    expect([h.asked(), h.heard.length, ...reached()]).toEqual([2, 1, 1, 1]);
  });

  it('one that throws, or answers neither null nor a refusal, is not_available', async () => {
    const held = await signIn(tenant, 'meta');
    const answers: (() => unknown)[] = [
      () => {
        throw new Error(`the register is down ${held.access}`);
      },
      () => Promise.reject(new Error(held.access)),
      () => undefined,
      () => true,
      () => false,
      () => ({}),
      () => ({ reason: 7, retryAfterMs: null }),
      () => ({ reason: 'x', retryAfterMs: 'soon' }),
    ];
    for (const answer of answers) {
      log.mockClear();
      const h = hooks(answer as () => null);
      expect(await sendThrough(callFor(h), sourceOf(held))).toEqual(refused('not_available'));
      expect(h.heard).toEqual([]);
      expect(log.mock.calls).toEqual([['posts.attempt_check_failed', { platform: 'meta' }]]);
    }
    expect(reached()).toEqual([0, 0]);
  });

  it('comes after the slot and the seal: neither a paced nor a sealed call asks it', async () => {
    const held = await signIn(tenant, 'meta');
    const order: string[] = [];
    const h = hooks(async () => {
      const [row] = await withConn('migrator', 'platform', (c) =>
        c.query('select used from platform.ads_pace where bucket = $1', [`${scope}app`]),
      );
      order.push(`hook with ${row?.used} taken`);
      return null;
    });
    let isSealed = false;
    seal.registerPlatformStop(async () => {
      order.push('seal');
      return isSealed;
    });
    expect(statusOf(await sendThrough(callFor(h), sourceOf(held)))).toBe(200);
    expect(order).toEqual(['seal', 'hook with 1 taken']);

    isSealed = true;
    expect(await sendThrough(callFor(h), sourceOf(held))).toEqual(
      refused('platform_stopped', MINUTE),
    );
    isSealed = false;
    await pacing.noteRate({ vendor: 'meta', key: 'page-1', retryAfterMs: 90_000, log: 'posts' });
    expect(await sendThrough(callFor(h), sourceOf(held))).toMatchObject({ reason: 'paced' });
    expect([h.asked(), h.heard.length, ...reached()]).toEqual([1, 1, 1, 0]);
  });
});

describe('afterAttempt', () => {
  it('one that throws keeps the answer and brings no second request', async () => {
    const held = await signIn(tenant, 'meta', null);
    for (const status of [200, 401, 500]) {
      world.reset();
      log.mockClear();
      world.onApi = () => reply(status, { it: status });
      const afterAttempt = vi.fn(async () => {
        throw new Error(held.access);
      });
      const answer = await sendThrough(callFor({ afterAttempt }), sourceOf(held));
      expect(statusOf(answer)).toBe(status);
      expect(afterAttempt).toHaveBeenCalledTimes(1);
      expect(reached()).toEqual([1, 0]);
      expect(log.mock.calls).toEqual([['posts.attempt_note_failed', { platform: 'meta' }]]);
    }
  });

  it('hears what the gate did: lost when it may have arrived, else not_sent', async () => {
    const held = await signIn(tenant, 'meta');
    const tokenSince = await sinceOf(held);
    const cases: [EgressErrorCode | null, 'lost' | 'not_sent', unknown][] = [
      ['timeout', 'lost', { kind: 'lost', code: 'timeout' }],
      ['connect_failed', 'lost', { kind: 'lost', code: 'connect_failed' }],
      ['response_too_large', 'lost', { kind: 'lost', code: 'response_too_large' }],
      ['dns_failed', 'not_sent', refused('paced', MINUTE)],
      ['tls', 'not_sent', refused('paced', MINUTE)],
      ['host_blocked', 'not_sent', refused('not_available')],
      ['self_host', 'not_sent', refused('not_available')],
      ['address_not_public', 'not_sent', refused('not_available')],
      ['host_not_allowed', 'not_sent', 'posting transport: host_not_allowed'],
      ['body_too_large', 'not_sent', 'posting transport: body_too_large'],
      // Mistakes of ours too, but the request may have been on its way.
      ['too_many_redirects', 'lost', 'posting transport: too_many_redirects'],
      [null, 'lost', 'posting transport: unexpected'],
    ];
    for (const [code, kind, expected] of cases) {
      setEgressForTests(failing(code));
      const h = hooks();
      const answer = await sendThrough(callFor(h), sourceOf(held)).catch((e: Error) => {
        expect(e.cause).toBeUndefined();
        return e.message;
      });
      expect(answer, String(code)).toEqual(expected);
      expect(h.asked(), String(code)).toBe(1);
      expect(h.heard, String(code)).toEqual([{ kind, purpose: 'request', tokenSince }]);
    }
  });
});

describe('a Page call', () => {
  const token = markPlain('page');
  const asPage = (change: Partial<Call>, held: SignIn) =>
    sendAsPage(callFor({ cost: 3, ...change }), sourceOf(held), PAGE);
  const isRead = (path: string) => path === `/v27.0/${PAGE}`;
  const meta = (dead?: string) => {
    world.onApi = (req) => {
      if (req.headers.authorization === `Bearer ${dead}`) return reply(401);
      return isRead(req.path) ? reply(200, { access_token: token, id: PAGE }) : reply(201);
    };
  };

  it('gives two pairs, both with the time of the token the Page’s was read with', async () => {
    const held = await signIn(tenant, 'meta');
    meta();
    const h = hooks();
    expect(statusOf(await asPage(h, held))).toBe(201);
    const tokenSince = await sinceOf(held);
    expect(h.heard).toEqual([
      { kind: 'answered', status: 200, purpose: 'page_token', tokenSince },
      { kind: 'answered', status: 201, purpose: 'request', tokenSince },
    ]);
    expect(h.steps.filter((s) => s.startsWith('before'))).toEqual([
      'before 1, 0 sent',
      'before 2, 1 sent',
    ]);
    expect(world.api.map((req) => isRead(req.path))).toEqual([true, false]);
  });

  it('after a renewal for the read: three pairs, the last two with the new row’s time', async () => {
    const held = await signIn(tenant, 'meta');
    const before = await sinceOf(held);
    meta(held.access);
    world.onToken = renews(markPlain('access'));
    const h = hooks();
    expect(statusOf(await asPage(h, held))).toBe(201);
    const after = await sinceOf(held);
    expect(after.getTime()).toBeGreaterThan(before.getTime());
    expect(h.heard.map((o) => o.tokenSince)).toEqual([before, after, after]);
  });

  it('a refusal before the read sends nothing, one before the call only the read', async () => {
    const held = await signIn(tenant, 'meta');
    meta();
    for (const at of [1, 2]) {
      world.api.length = 0;
      const h = hooks((nth) => (nth === at ? { reason: 'too_dear', retryAfterMs: 5 } : null));
      expect(await asPage(h, held)).toEqual(refused('too_dear', 5));
      expect([h.asked(), h.heard.length, world.api.length]).toEqual([at, at - 1, at - 1]);
    }
  });

  it('takes the id of a Page alone: the address of the read is made from it', async () => {
    const first = vi.fn();
    const fake = vi.fn(() => null);
    const h = hooks();
    const strange = [
      '',
      'me',
      `${PAGE}/accounts`,
      `${PAGE}?fields=id`,
      `${PAGE}&x=1`,
      `${PAGE}#`,
      `../${PAGE}`,
      ` ${PAGE}`,
      `${PAGE}\n`,
      '{{secret:oauthAccessToken}}',
      17,
      null,
      undefined,
    ];
    for (const id of strange)
      await expect(
        sendAsPage(callFor({ ...h, fake }), { first, after: first }, id as string),
        String(id),
      ).rejects.toThrow(new TypeError('posting request: no id of a Page'));
    expect([first.mock.calls.length, fake.mock.calls.length, h.asked()]).toEqual([0, 0, 0]);
    expect(reached()).toEqual([0, 0]);
  });

  it('is Meta’s alone', async () => {
    const source = sourceOf(await signIn(tenant, 'meta'));
    await expect(sendAsPage(callFor({ vendor: 'linkedin' }), source, PAGE)).rejects.toThrow(
      new TypeError('posting request: only Meta has Pages'),
    );
    expect(reached()).toEqual([0, 0]);
  });
});

describe('the features of a renewal are the caller’s', () => {
  const NEEDED = ['connectors.core', 'connectors.oauth', 'advertising.meta'];

  it('a caller with less than the tenant has: no renewal', async () => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    const features = async () => ['connectors.core'];
    expect(await sendThrough(callFor(), sourceOf(held, { features }))).toEqual(
      refused('feature_off'),
    );
    expect(reached()).toEqual([0, 0]);
    // The tenant's own list, which advertising gives, would have allowed it.
    world.onToken = renews(markPlain('access'));
    const row = rowOf('meta', held.connectionId);
    expect((await oldDoor.sendWire(inputFor(tenant, row))).kind).toBe('answered');
    expect(reached()).toEqual([1, 1]);
  });

  it('a caller with more than the tenant has: renewed', async () => {
    const off = await adsTenant({ 'advertising.meta': false, 'connectors.oauth': false });
    const held = await signIn(off, 'meta', 4 * MINUTE);
    const row = rowOf('meta', held.connectionId);
    expect(await oldDoor.sendWire(inputFor(off, row))).toEqual(refused('feature_off'));
    const fresh = markPlain('access');
    world.onToken = renews(fresh);
    const source = sourceOf(held, { features: async () => NEEDED }, off);
    expect(statusOf(await sendThrough(callFor({}, off), source))).toBe(200);
    expect(world.api[0]?.headers.authorization).toBe(`Bearer ${fresh}`);
    expect(reached()).toEqual([1, 1]);
  });

  it('are asked when the renewal comes, not when the call began', async () => {
    const held = await signIn(tenant, 'meta');
    let list: string[] = NEEDED;
    world.onApi = () => {
      list = [];
      return reply(401);
    };
    world.onToken = renews(markPlain('access'));
    const source = sourceOf(held, { features: async () => list });
    expect(await sendThrough(callFor(), source)).toEqual(refused('feature_off'));
    expect(reached()).toEqual([1, 0]);
  });

  it('without them a token that lives is taken only for a caller that says so', async () => {
    const held = await signIn(tenant, 'meta', HOUR);
    const features = async () => [];
    expect(await sourceOf(held, { features }).first()).toEqual(refused('feature_off'));
    const alive = sourceOf(held, { features, aliveWithoutFeatures: true });
    expect(await alive.first()).toMatchObject({ value: held.access });
  });

  it('a token of another connector is wrong_account', async () => {
    const held = await signIn(tenant, 'linkedin');
    expect(await sendThrough(callFor(), sourceOf(held))).toEqual(refused('wrong_account'));
    expect(reached()).toEqual([0, 0]);
  });
});

describe('a renewal that brings no token', () => {
  const failsWith = (code: EgressErrorCode): Egress => {
    const gate = world.gate();
    return {
      check: gate.check,
      request: async (req, policy) => {
        if (!String(req.body).includes('grant_type=refresh_token'))
          return gate.request(req, policy);
        throw new EgressError(code);
      },
    };
  };
  const later = refused('paced', MINUTE);
  const setRow = (id: string, set: string) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(`update tenant.integration_oauth set ${set} where connection_id = $1::uuid`, [
        id,
      ]);
      await c.query('commit');
    });

  it('a vendor that is away: paced, and from the third time on it is not asked', async () => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    world.onToken = () => reply(503);
    for (let i = 0; i < 5; i += 1) {
      expect(await sendThrough(callFor(), sourceOf(held))).toEqual(later);
    }
    expect(reached()).toEqual([0, 3]);
  });

  it.each([
    ['a refused client of ours', 401, 'invalid_client'],
    ['a word nobody listed', 400, 'some_new_word'],
    ['a vendor that says later', 400, 'temporarily_unavailable'],
  ])('%s: paced, before the call and after a 401', async (_name, status, error) => {
    world.onToken = () => reply(status, { error });
    world.onApi = () => reply(401);
    for (const [endsIn, api] of [
      [4 * MINUTE, 0],
      [HOUR, 1],
    ] as const) {
      const held = await signIn(tenant, 'meta', endsIn);
      world.api.length = 0;
      expect(await sendThrough(callFor(), sourceOf(held))).toEqual(later);
      expect(world.api).toHaveLength(api);
    }
  });

  it.each(['too_many_redirects', 'response_too_large', 'timeout', 'connect_failed'] as const)(
    'the gate ends it with %s: paced, not thrown',
    async (code) => {
      const held = await signIn(tenant, 'meta', 4 * MINUTE);
      setEgressForTests(failsWith(code));
      expect(await sendThrough(callFor(), sourceOf(held))).toEqual(later);
      expect(reached()).toEqual([0, 0]);
    },
  );

  it('a connection marked after a day of refusals: sign_in_again, and a yes brings it back', async () => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    const marked = `refresh_failed_at = now() - interval '1 day', refresh_failed_code = 'oauth_refresh_refused'`;
    await setRow(held.connectionId, `${marked}, refresh_retry_at = now() + interval '1 hour'`);
    expect(await sendThrough(callFor(), sourceOf(held))).toEqual(refused('sign_in_again'));
    expect(reached()).toEqual([0, 0]);
    await setRow(held.connectionId, 'refresh_retry_at = now()');
    world.onToken = renews(markPlain('access'));
    expect(statusOf(await sendThrough(callFor(), sourceOf(held)))).toBe(200);
    expect(reached()).toEqual([1, 1]);
  });
});

describe('what exists once', () => {
  it('both paths have the same functions', () => {
    expect(oldPacing.setPaceScopeForTests).toBe(pacing.setPaceScopeForTests);
    expect(oldConnected.registerPlatformStop).toBe(seal.registerPlatformStop);
    expect(oldDoor.registerPlatformStop).toBe(seal.registerPlatformStop);
    expect(door.registerPlatformStop).toBe(seal.registerPlatformStop);
    expect(door.setPaceScopeForTests).toBe(pacing.setPaceScopeForTests);
    expect([door.sendThrough, door.sendAsPage]).toEqual([sendThrough, sendAsPage]);
    expect(pacing.VENDOR_RATE).toMatchObject(oldPacing.ADS_APP_RATE);
  });

  it('the door hands out nothing that answers or makes the values of a call', () => {
    for (const name of ['exchange', 'cleaned', 'gateSecrets', 'appSecretsOf', 'appSecretProof'])
      expect(Object.keys(door)).not.toContain(name);
  });

  it('a scope set by the old path holds for a slot taken by the new one, and back', async () => {
    const buckets = (prefix: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('select bucket from platform.ads_pace where starts_with(bucket, $1)', [prefix]),
      );
    const slot = () => pacing.takeSlot({ vendor: 'tiktok', key: '1', tenantId: tenant.tenantId });
    expect((await slot()).ok).toBe(true);
    expect(await buckets(scope)).toEqual([{ bucket: `${scope}app` }]);
    // A stop of the one is a stop of the other.
    await oldPacing.noteRate({ platform: 'tiktok', accountId: '1', retryAfterMs: 90_000 });
    expect(await slot()).toMatchObject({ ok: false });
    const other = `${newId()}:`;
    pacing.setPaceScopeForTests(other);
    const { tenantId } = tenant;
    const mine = { platform: 'tiktok', accountId: '1', tenantId, priority: 'safety' } as const;
    expect((await oldPacing.takeSlot(mine)).ok).toBe(true);
    expect(await buckets(other)).toEqual([{ bucket: `${other}app` }]);
  });

  it('a seal registered by advertising holds every sender of the vendor, before each attempt', async () => {
    const held = await signIn(tenant, 'meta');
    const check = vi.fn(async (vendor: string) => vendor === 'meta');
    oldDoor.registerPlatformStop(check);
    const stopped = refused('platform_stopped', MINUTE);
    expect(await seal.mayLeave('meta', async () => null)).toEqual(stopped);
    expect(await seal.mayLeave('google', async () => null)).toBeNull();
    expect(await sendThrough(callFor(), sourceOf(held))).toEqual(stopped);
    expect(reached()).toEqual([0, 0]);

    // Put on while the first answer is on its way.
    let isSealed = false;
    seal.registerPlatformStop(async () => isSealed);
    world.onApi = () => {
      isSealed = true;
      return reply(401);
    };
    world.onToken = renews(markPlain('access'));
    expect(await sendThrough(callFor(), sourceOf(held))).toEqual(stopped);
    // The renewal, which carries the secret of our app, does not leave either.
    expect(reached()).toEqual([1, 0]);
  });

  it('what the caller has against a send comes before the seal', async () => {
    const check = vi.fn(async () => true);
    seal.registerPlatformStop(check);
    const own = { kind: 'not_sent', reason: 'its own', retryAfterMs: 1 } as const;
    expect(await seal.mayLeave('meta', async () => own)).toBe(own);
    expect(check).not.toHaveBeenCalled();
  });
});

describe('an unknown vendor', () => {
  it.each(['amazon', 'nobody', '', 'toString', '__proto__'])(
    '%j is a TypeError before anything is claimed',
    async (name) => {
      const vendor = name as pacing.Vendor;
      const first = vi.fn();
      const source = { first, after: first };
      const h = hooks();
      const call = callFor({ ...h, vendor });
      for (const run of [
        () => exchange(call, source),
        () => sendThrough(call, source),
        () => sendAsPage(call, source, PAGE),
        () => pacing.takeSlot({ vendor, key: '1', tenantId: tenant.tenantId }),
      ])
        await expect(run()).rejects.toThrow(new TypeError('pacing: unknown vendor'));
      expect(first).not.toHaveBeenCalled();
      expect(h.asked()).toBe(0);
      expect(reached()).toEqual([0, 0]);
    },
  );
});

describe('the secrets and the texts are the caller’s', () => {
  it('the app is that of the connection’s connector, not one of the vendor', async () => {
    const held = await signIn(tenant, 'meta');
    vi.stubEnv('OAUTH_META_ADS_SECRET', 'the-secret-of-one-app');
    vi.stubEnv('OAUTH_LINKEDIN_ADS_SECRET', 'the-secret-of-another');
    const proof = (secret: string) =>
      createHmac('sha256', secret).update(held.access).digest('hex');
    for (const connector of ['meta_ads', 'linkedin_ads']) {
      world.reset();
      const def = getConnector(connector);
      const secret = def === undefined ? '' : (oauthClient(def)?.secret ?? '');
      expect(secret).toMatch(/^the-secret-of/);
      await sendThrough(callFor({ connector }), sourceOf(held));
      expect(world.api[0]?.query.appsecret_proof).toBe(proof(secret));
    }
  });

  it('a secret that is not allowed, or not configured, is a TypeError and nothing leaves', async () => {
    const held = await signIn(tenant, 'meta');
    const send = (change: Partial<Call>) => sendThrough(callFor(change), sourceOf(held));
    await expect(send({ secrets: ['oauthAccessToken'] })).rejects.toThrow(
      new TypeError('posting secrets: not a secret of the platform'),
    );
    const { request } = READS.meta;
    const strange = { ...request, secrets: ['oauthAccessToken', 'ownKey'] };
    const secrets = ['oauthAccessToken', 'ownKey'];
    await expect(send({ request: strange, secrets })).rejects.toThrow(
      new TypeError('posting secrets: not a secret of the platform'),
    );
    await expect(send({ request: strange, secrets, own: { ownKey: () => ' ' } })).rejects.toThrow(
      new TypeError('posting secrets: not configured'),
    );
    expect(reached()).toEqual([0, 0]);
  });

  it('a credential in the body is refused in the caller’s words, a failed note is on its log', async () => {
    const held = await signIn(tenant, 'meta');
    const body = JSON.stringify({ message: held.refresh });
    const request = { ...READS.meta.request, method: 'POST' as const, body };
    await expect(sendThrough(callFor({ request }), sourceOf(held))).rejects.toThrow(
      new TypeError('posting request: a credential in the body'),
    );
    const down = () => Promise.reject(new Error('down'));
    const database = {
      ads_pace_take: down,
      ads_hold_get: down,
      ads_hold_put: down,
      ads_hold_clear: down,
    };
    await pacing.noteRate(
      { vendor: 'meta', key: null, retryAfterMs: null, log: 'posts' },
      { database },
    );
    expect(log.mock.calls).toEqual([['posts.pace_note_failed', { platform: 'meta' }]]);
  });
});
