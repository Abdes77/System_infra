// The website chat while the billing state takes one of its features away: a running trial whose offer
// switches it off, or an unpaid bill under a policy that does not keep it. A stranger begins a chat by
// hand, so none begins: no session starts or resumes, no message or file is taken, nothing is listed,
// and nothing is written. The page may read the answer, which says that the chat is closed and not why.
// What the company has or pays for again is open again, with the visitor's conversation in it.
import { platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestApp } from '../../../src/testing.ts';
import { useLocalStore } from '../../files/support.ts';
import {
  endTrial,
  keepWhenReadOnly,
  removeOffers,
  startTrialWithout,
  unpaidFor,
} from '../billing-support.ts';
import { grantFeatures, type InboxTenant, inboxTenant, rows } from '../support.ts';
import {
  EVIL_SITE,
  getMessages,
  hostOf,
  postMessages,
  postSession,
  releaseWidgetRoutes,
  SITE,
  shapeOf,
  type WidgetChannel,
  widgetApp,
  widgetChannel,
} from './http-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await removeOffers();
  await releaseWidgetRoutes();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let t: InboxTenant;
let host: string;
let ch: WidgetChannel;
let app: TestApp;

beforeAll(async () => {
  useLocalStore();
  t = await inboxTenant('inwgx');
  await grantFeatures(t.tenantId, ['inbox.widget']);
  host = await hostOf(t.tenantId);
  ch = await widgetChannel(t);
  app = widgetApp();
}, 120_000);

const UPLOAD = {
  uploadStart: { name: 'a.txt', size: 3, type: 'text/plain', sha256: 'a'.repeat(64) },
};

async function started(): Promise<string> {
  const res = await postSession(app, host, { key: ch.key });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

/** Everything a visitor could write, and when a session was last seen. */
async function written() {
  const [row] = await rows(
    t,
    `select (select count(*)::int from tenant.inbox_widget_sessions where tenant_id = $1::uuid) as sessions,
            (select max(last_seen_at)::text from tenant.inbox_widget_sessions
              where tenant_id = $1::uuid) as seen,
            (select max(expires_at)::text from tenant.inbox_widget_sessions
              where tenant_id = $1::uuid) as expires,
            (select count(*)::int from tenant.inbox_messages where tenant_id = $1::uuid) as messages,
            (select count(*)::int from tenant.file_objects where tenant_id = $1::uuid) as files`,
  );
  return row;
}

/** The five things a visitor can do. */
const doors = (token: string): [string, () => Promise<Response>][] => [
  ['start', () => postSession(app, host, { key: ch.key })],
  ['resume', () => postSession(app, host, { key: ch.key, token })],
  ['message', () => postMessages(app, host, token, { text: 'Is anybody there?' })],
  ['upload', () => postMessages(app, host, token, UPLOAD)],
  ['list', () => getMessages(app, host, token)],
];

async function expectClosed(what: string, res: Response): Promise<void> {
  expect(res.status, what).toBe(403);
  expect(res.headers.get('access-control-allow-origin'), what).toBe(SITE);
  expect(res.headers.get('cache-control'), what).toBe('no-store');
  const text = await res.text();
  expect(JSON.parse(text), what).toEqual({
    json: {
      defined: false,
      code: 'FORBIDDEN',
      status: 403,
      message: 'The chat is closed right now. Please try again later.',
    },
    meta: [],
  });
  // Nothing about the company's account.
  expect(text, what).not.toMatch(/pay|paid|bill|trial|plan|subscri|feature|workspace/i);
}

/** Each way the billing state takes the chat away from a company that has it. */
const STATES: [string, () => Promise<void>][] = [
  ['a trial without the chat', () => startTrialWithout(t.tenantId, ['inbox.widget'])],
  ['a trial without the inbox', () => startTrialWithout(t.tenantId, ['inbox.core'])],
  [
    'read-only, the policy keeps neither',
    async () => {
      await keepWhenReadOnly(t.tenantId, ['core']);
      await unpaidFor(t.tenantId, 15);
    },
  ],
  [
    'read-only, the policy keeps the inbox alone',
    async () => {
      await keepWhenReadOnly(t.tenantId, ['core', 'inbox.core']);
      await unpaidFor(t.tenantId, 15);
    },
  ],
];

describe('the website chat while the billing state takes it away', () => {
  it.each(STATES)(
    '%s: closed at every door, nothing written, open again after',
    async (_state, begin) => {
      const token = await started();
      expect((await postMessages(app, host, token, { text: 'Hello' })).status).toBe(200);
      const before = await written();
      await begin();
      try {
        // The plan still has both: only the billing state takes them away.
        const runtime = await platformApi().tenant_runtime(t.tenantId);
        expect(runtime?.features).toEqual(expect.arrayContaining(['inbox.core', 'inbox.widget']));
        for (const [what, call] of doors(token)) await expectClosed(what, await call());
        expect(await written()).toEqual(before);
      } finally {
        await keepWhenReadOnly(t.tenantId, null);
        await endTrial(t.tenantId);
      }
      for (const [what, call] of doors(token)) expect((await call()).status, what).toBe(200);
      const resumed = await postSession(app, host, { key: ch.key, token });
      expect(await resumed.json()).toMatchObject({ resumed: true });
    },
    30_000,
  );

  it('who was refused before is refused as before, and is not told that the chat is closed', async () => {
    const token = await started();
    const unknown = `wpk_${'x'.repeat(24)}`;
    const calls = () => [
      postSession(app, host, { key: unknown }),
      postSession(app, host, { key: ch.key }, { origin: EVIL_SITE }),
      postSession(app, host, { key: ch.key }, { origin: null }),
      postSession(app, host, { key: ch.key, more: 1 }),
      getMessages(app, host, `${token}x`),
      getMessages(app, host, undefined),
      getMessages(app, host, token, null, { origin: EVIL_SITE }),
      postMessages(app, host, token, { text: '' }),
    ];
    const shapes = async () => Promise.all((await Promise.all(calls())).map((res) => shapeOf(res)));
    const open = await shapes();
    await startTrialWithout(t.tenantId, ['inbox.widget']);
    try {
      expect(await shapes()).toEqual(open);
    } finally {
      await endTrial(t.tenantId);
    }
    expect(open.map((shape) => shape.status)).toEqual(open.map(() => 401));
    expect(new Set(open.map((shape) => shape.body)).size).toBe(1);
  }, 30_000);

  it('stays open where the billing state leaves the chat its features', async () => {
    // A trial without something else.
    await startTrialWithout(t.tenantId, ['inbox.email', 'domains.custom']);
    try {
      const token = await started();
      for (const [what, call] of doors(token)) expect((await call()).status, what).toBe(200);
      // Read-only under the default policy, which takes no feature away: a customer can still write.
      await unpaidFor(t.tenantId, 15);
      for (const [what, call] of doors(token)) expect((await call()).status, what).toBe(200);
      // Shut: the key names no company any more, so this is the one refusal.
      await unpaidFor(t.tenantId, 31);
      for (const [what, call] of doors(token)) expect((await call()).status, what).toBe(401);
    } finally {
      await endTrial(t.tenantId);
    }
  }, 30_000);
});
