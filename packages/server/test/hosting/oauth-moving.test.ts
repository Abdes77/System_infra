// A vendor gives new tokens while the workspace moves (TS6DS14a, point 4; design part 30, 2.4): the old
// refresh token is dead the moment the vendor answers, and the window is longer than anybody waits. The
// tokens are stored when the move is over, in the database that serves the workspace by then, whoever
// comes first after it. The window is the one of a move (`setHosting` of @erp/db), and the last case is
// a whole move from `main` to `b`. The databases are this file's own, as in app-during-move.test.ts.
import type { Actor } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { rebuildPointers } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setHosting } from '../../../db/src/copy/hosting.ts';
import { runMove } from '../../../db/src/copy/index.ts';
import { endTenantPools } from '../../../db/src/tenant-db.ts';
import { secondTenantDatabase } from '../../../db/test/copy/kit.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../../../db/test/dated/scratch.ts';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import {
  boxOwner,
  claimRefreshLease,
  createConnection,
  markRefreshFailed,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  openSecrets,
  readConnection,
  readOAuthStatus,
  refreshConnection,
  storeTokens,
} from '../../src/connectors/index.ts';
import { storeSurely } from '../../src/connectors/oauth/store-surely.ts';
import { refreshOAuthConnections } from '../../src/jobs/connections-oauth-refresh.ts';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import { testApp } from '../../src/testing.ts';
import {
  defineFakeOAuthConnector,
  type FakeVendor,
  startFakeVendor,
} from '../connectors/oauth-fake.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';

const FEATURES = ['connectors.core', 'connectors.oauth'];
const VENDOR = 'id.ts6d14.example.test';
const def = defineFakeOAuthConnector({ key: 'ts6d14_code', host: VENDOR, flow: 'code' });

const scratch = scratchDatabases('erp_ts6d_oauthmove_');
const second = secondTenantDatabase('oauthmoveb');
let bName = '';
let fake: FakeVendor;
let ws: Workspace;
let actor: Actor;
const app = testApp();
/** Runs once the vendor has answered a token request and before the answer is read. */
let answered: (() => Promise<void>) | null = null;

beforeAll(async () => {
  const stub = (env: Record<string, string>) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  };
  stub((await scratch.createMigrated()).env);
  const { b, env } = await second();
  bName = b.name;
  stub(env);
  fake = await startFakeVendor({ host: VENDOR, redirectUri: oauthRedirectUri() as string });
  fake.stubClientEnv(def);
  const gate: Egress = {
    check: (url, policy) => fake.gate.check(url, policy),
    async request(req, policy) {
      const res = await fake.gate.request(req, policy);
      const then = answered;
      answered = null;
      await then?.();
      return res;
    },
  };
  setEgressForTests(gate);
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'oauth-moving' };
}, SCRATCH_TIMEOUT_MS);

const lane = <T>(fn: (c: Parameters<typeof setHosting>[0]) => Promise<T>) =>
  withConn('migrator', 'tenant', fn);
const close = () => lane((c) => setHosting(c, ws.tenantId, 'read_only'));
const open = () => lane((c) => setHosting(c, ws.tenantId, null));

afterEach(async () => {
  answered = null;
  await open();
  await afterAnswerDone();
});
afterAll(async () => {
  setEgressForTests(null);
  await fake?.close();
  await endTenantPools();
});

const db = () => getTenantDb(ws.tenantId);
const tokenCalls = () => fake.requests.filter((r) => r.path === '/token').length;

async function boxOf(id: string): Promise<Record<string, string>> {
  const row = await readConnection(db(), id);
  if (!row?.secretBox) return {};
  return openSecrets(row.tenantId, boxOwner(row), row.secretBox);
}
async function connectionOf(): Promise<string> {
  const id = newId();
  const key = `o_${id.replaceAll('-', '').slice(-10)}`;
  const input = { id, key, name: 'Vendor', connector: def.key, settings: {} };
  await createConnection(ws.db, actor, input, { features: FEATURES });
  return id;
}
/** Signs in at the vendor through the app; the answer of the finish. */
async function signIn(id: string): Promise<{ finish: () => Promise<string | null> }> {
  const as = app.as(ws.members.admin.session, ws.host);
  const started = await answer<{ url: string }>(
    as.call('connections.oauth.start', { connectionId: id }),
  );
  expect(started.status).toBe(200);
  const asked = new URL(started.data.url).searchParams;
  const state = asked.get('state') as string;
  const code = fake.issueCode(asked.get('code_challenge') as string);
  const path = `${OAUTH_FINISH_PATH}?${new URLSearchParams({ state, code })}`;
  return { finish: async () => (await as.get(path)).headers.get('location') };
}
const FINISHED = '/settings/connections?oauth=ok';
const LATER = '/settings/connections?oauth=failed&code=oauth_refresh_busy';

/** A connected connection whose token has run out. */
async function due(): Promise<{ id: string; old: string }> {
  const id = await connectionOf();
  expect(await (await signIn(id)).finish()).toBe(FINISHED);
  const box = await boxOf(id);
  await onRow(id, `expires_at = now() - interval '1 minute'`);
  fake.requests.length = 0;
  return { id, old: box.oauthRefreshToken as string };
}
/** Sets columns of the connection's OAuth row. */
const onRow = (id: string, set: string) =>
  lane(async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query(`update tenant.integration_oauth set ${set} where connection_id = $1::uuid`, [
      id,
    ]);
    await c.query('commit');
  });
const refresh = (id: string) =>
  refreshConnection(db(), actor, id, { within: 60, features: FEATURES });
const BUSY = { ok: false, code: 'oauth_refresh_busy', transient: true };

/** The box holds the pair of tokens the vendor knows as alive. */
async function expectAlive(id: string, old: string): Promise<void> {
  const { oauthAccessToken: access, oauthRefreshToken: token } = await boxOf(id);
  expect(token).not.toBe(old);
  expect(fake.live.refresh.has(token as string)).toBe(true);
  expect(fake.live.access.has(access as string)).toBe(true);
  expect(await readOAuthStatus(db(), id)).toMatchObject({
    connected: true,
    refreshFailedAt: null,
    refreshFailedCode: null,
  });
}

describe('a refresh whose vendor answers in the window', () => {
  it('is told busy, and the new tokens are stored after it, once', async () => {
    const { id, old } = await due();
    answered = close;
    expect(await refresh(id)).toEqual(BUSY);
    expect(fake.live.refresh.has(old)).toBe(false);
    expect((await boxOf(id)).oauthRefreshToken).toBe(old);
    await open();
    await afterAnswerDone();
    await expectAlive(id, old);
    expect(await refresh(id)).toEqual({ ok: true, refreshed: false });
    expect(tokenCalls()).toBe(1);
  });

  it('comes before whoever takes over its lease, which ran out in the window', async () => {
    const { id, old } = await due();
    answered = close;
    expect(await refresh(id)).toEqual(BUSY);
    await onRow(id, `refresh_lease_until = now() - interval '1 second'`);
    await open();
    // At once, before the store looks again: the dead token is not sent.
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    expect(tokenCalls()).toBe(1);
    await afterAnswerDone();
    await expectAlive(id, old);
  });

  it('brings back a connection that was marked meanwhile because of the dead token', async () => {
    const { id, old } = await due();
    answered = close;
    expect(await refresh(id)).toEqual(BUSY);
    await onRow(id, `refresh_lease_until = now() - interval '1 second'`);
    // The kept store changes the connection's row, so it waits for this lock; the claim of a lease and
    // the mark only need the row to stay, and come first.
    await lane(async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const locked = await c.query(
        'select 1 from tenant.integration_connections where id = $1::uuid for no key update',
        [id],
      );
      expect(locked).toHaveLength(1);
      await open();
      const lease = (await claimRefreshLease(db(), actor, id, def)) as string;
      await markRefreshFailed(db(), actor, id, 'oauth_invalid_grant', lease);
      expect(await readOAuthStatus(db(), id)).toMatchObject({
        refreshFailedAt: expect.any(Date),
        refreshFailedCode: 'oauth_invalid_grant',
      });
      expect((await boxOf(id)).oauthRefreshToken).toBe(old);
      await c.query('commit');
    });
    await afterAnswerDone();
    await expectAlive(id, old);
  });

  it('leaves a sign-in that came first as it is', async () => {
    const { id } = await due();
    answered = close;
    expect(await refresh(id)).toEqual(BUSY);
    await open();
    await storeTokens(db(), actor, {
      connectionId: id,
      flow: 'code',
      kind: 'connect',
      tokens: { accessToken: 'at-newer', refreshToken: 'rt-newer', expiresAt: null, scopes: [] },
    });
    await afterAnswerDone();
    expect(await boxOf(id)).toMatchObject({
      oauthAccessToken: 'at-newer',
      oauthRefreshToken: 'rt-newer',
    });
  });

  it('the schedule comes again after the window and asks no vendor in it', async () => {
    const { id, old } = await due();
    // The schedule leaves a token alone that was given just now.
    await onRow(id, `connected_at = now() - interval '1 hour'`);
    await close();
    const ctx = {
      tenantId: ws.tenantId,
      db: db(),
      actor,
      signal: new AbortController().signal,
    } as Parameters<typeof refreshOAuthConnections>[0];
    const refused = await refreshOAuthConnections(ctx).then(
      () => null,
      (error: unknown) => error,
    );
    expect(hostingRefusal(refused)).not.toBeNull();
    expect(tokenCalls()).toBe(0);
    expect((await boxOf(id)).oauthRefreshToken).toBe(old);
  });
});

describe('a sign-in that is finished in the window', () => {
  it('uses up nothing when the window came first: the same address works after it', async () => {
    const id = await connectionOf();
    const { finish } = await signIn(id);
    fake.requests.length = 0;
    await close();
    expect(await finish()).toBe(LATER);
    expect(tokenCalls()).toBe(0);
    await open();
    expect(await finish()).toBe(FINISHED);
  });

  it('is stored after the window when it came during the exchange', async () => {
    const id = await connectionOf();
    const { finish } = await signIn(id);
    answered = close;
    expect(await finish()).toBe(LATER);
    expect(await boxOf(id)).toEqual({});
    await open();
    await afterAnswerDone();
    await expectAlive(id, '');
  });
});

it.each([
  ['a sign-in at a vendor that gives no refresh token', undefined],
  ['a refresh at a vendor that leaves its refresh token as it is', 'rt-same'],
])('%s, kept from the window, does not write over a newer one', async (_what, refreshToken) => {
  const id = await connectionOf();
  const given = (accessToken: string) => ({
    connectionId: id,
    flow: 'code' as const,
    kind: 'connect' as const,
    tokens: {
      accessToken,
      ...(refreshToken ? { refreshToken } : {}),
      expiresAt: null,
      scopes: [],
    },
  });
  await storeTokens(db(), actor, given('at-first'));
  const replaces = { accessToken: 'at-first', ...(refreshToken ? { refreshToken } : {}) };
  await close();
  expect(await storeSurely(db(), actor, { ...given('at-older'), replaces })).toBe('later');
  await open();
  await storeTokens(db(), actor, given('at-newer'));
  await afterAnswerDone();
  expect((await boxOf(id)).oauthAccessToken).toBe('at-newer');
});

describe('a whole move', () => {
  it('the new tokens are stored in the new database', async () => {
    const { id, old } = await due();
    const move = newId();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, window_at, notice_hours, expected_minutes,
            reason)
         values ($1::uuid, $2::uuid, 'main', 'b', now() + interval '1 hour', 0, 3, 'a test')`,
        [move, ws.tenantId],
      ),
    );
    // Asked while the workspace is copied; the vendor's answer comes in the window.
    let inWindow = (): void => {};
    const comes = new Promise<void>((resolve) => {
      inWindow = resolve;
    });
    answered = () => comes;
    const told = refresh(id);
    await vi.waitFor(() => expect(tokenCalls()).toBe(1));
    const at = async (point: string) => {
      if (point !== 'verification') return;
      inWindow();
      expect(await told).toEqual(BUSY);
    };
    const ended = await runMove(move, { now: true, rebuildPointers }, { at });
    expect(ended).toMatchObject({ error: null, refusals: [] });
    await afterAnswerDone();
    await expectAlive(id, old);
    const [served] = await db().read((tx) =>
      tx.query<{ name: string }>('select current_database() as name'),
    );
    expect(served?.name).toBe(bName);
  }, 60_000);
});
