// A program that is no browser (TUI18S23): "answers only on these sites" is a rule browsers keep,
// because the `Origin` header is the only proof of the site. This shows what still bounds a program
// that forges it, and what an administrator can do. That the forged start is taken at all stands in
// autobuild/FINDINGS.md (TUI18, L4).
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { rotateWidgetKey } from '../../../src/inbox/widget/connection.ts';
import { WIDGET_MESSAGE_LIMIT, WIDGET_SESSION_LIMIT } from '../../../src/inbox/widget/limits.ts';
import { grantFeatures, type InboxTenant, inboxTenant, inChange } from '../support.ts';
import {
  address,
  getMessages,
  hostOf,
  postMessages,
  postSession,
  releaseWidgetRoutes,
  type WidgetChannel,
  widgetApp,
  widgetChannel,
} from './http-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const app = widgetApp();
let t: InboxTenant;
let host: string;
let ch: WidgetChannel;

beforeAll(async () => {
  t = await inboxTenant('inwgn');
  await grantFeatures(t.tenantId, ['inbox.widget']);
  host = await hostOf(t.tenantId);
  ch = await widgetChannel(t);
}, 120_000);
afterAll(releaseWidgetRoutes);

it('attack-no-browser: a forged Origin gets its few sessions and messages, a new secret ends them, a pause ends the chat', async () => {
  const ip = address();
  const tokens: string[] = [];
  for (let i = 0; i < WIDGET_SESSION_LIMIT.max; i++) {
    const res = await postSession(app, host, { key: ch.key }, { ip });
    expect(res.status).toBe(200);
    tokens.push(((await res.json()) as { token: string }).token);
  }
  expect((await postSession(app, host, { key: ch.key }, { ip })).status).toBe(429);

  const [first = '', second = ''] = tokens;
  for (let i = 0; i < WIDGET_MESSAGE_LIMIT.max; i++) {
    expect((await postMessages(app, host, first, { text: `${i}` }, { ip })).status).toBe(200);
  }
  expect((await postMessages(app, host, first, { text: 'more' }, { ip })).status).toBe(429);
  // A token is worth nothing without the site it was given to.
  for (const origin of [null, 'https://evil.widget.test']) {
    expect((await getMessages(app, host, second, null, { ip, origin })).status).toBe(401);
  }

  expect((await getMessages(app, host, second, null, { ip })).status).toBe(200);
  await rotateWidgetKey(t.db, { userId: null, staffId: null, requestId: 'no-browser' }, ch.id);
  for (const token of tokens) {
    expect((await getMessages(app, host, token, null, { ip })).status).toBe(401);
  }
  // The key is in the page for everybody to read and stays: only a pause or a removal ends it.
  const after = await postSession(app, host, { key: ch.key }, { ip: address() });
  expect(after.status).toBe(200);
  const { token } = (await after.json()) as { token: string };
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_channels set status = 'paused' where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, ch.id],
    ),
  );
  expect((await getMessages(app, host, token, null, { ip })).status).toBe(401);
  expect((await postSession(app, host, { key: ch.key }, { ip: address() })).status).toBe(401);
});
