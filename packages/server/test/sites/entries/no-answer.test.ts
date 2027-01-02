// A form sent while the tenant's database gives no answer (track TWS8, step S02m; form.ts): with the
// limits the website's own process has, through a proxy that falls silent in the middle of the change.
// The person is never told that it was sent, nor that it was not; loaded again, the page sends the same
// once more, and one entry stands there whether or not the first change was written. This file has a
// process of its own: the limits are set once for a process, before its first connection.
import { type AddressInfo, connect, createServer, type Server, type Socket } from 'node:net';
import { registerPreCommitCheck, setDbLimits } from '@erp/db';
import { closeConnections, purgeTenant, unsafeDbEnv } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../site/locales/en.json' with { type: 'json' };
import { createSiteApp } from '../../../src/sites/app.ts';
import type { DoorDeps } from '../../../src/sites/door/index.ts';
import { formRoutes } from '../../../src/sites/entries/form.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { env } from '../door/support.ts';
import { example, type Online, onlineSite } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { removeSiteNames, setFeatures } from '../support.ts';
import {
  BROWSER,
  formSender,
  pageOf,
  placed,
  placeOf,
  SCRIPT,
  type Typed,
  ticket,
} from './form-support.ts';

/** When a connection falls silent: before its entry is written, or after its commit was. */
let silentAt: 'never' | 'insert' | 'commit' = 'never';
/** The connections that fell silent. */
let silenced = 0;
let proxy: Server;
const sockets = new Set<Socket>();

/** Stands before the database; what it does not stop it passes on as it is. */
function passOn(from: Socket, host: string, port: number): void {
  const to = connect(port, host);
  for (const socket of [from, to]) {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  }
  let inserted = false;
  /** Nothing is passed on any more; with `answers` alone only what the database says. */
  let stopped: 'no' | 'answers' | 'all' = 'no';
  from.on('data', (data) => {
    const text = data.toString('latin1');
    if (/insert into tenant\.site_entries/.test(text)) inserted = true;
    if (stopped === 'no' && silentAt === 'insert' && inserted) stopped = 'all';
    if (stopped === 'no' && silentAt === 'commit' && inserted && /\bcommit\b/i.test(text)) {
      stopped = 'answers';
      silenced += 1;
      silentAt = 'never';
      to.write(data);
      return;
    }
    if (stopped === 'all' && silentAt === 'insert') {
      silenced += 1;
      silentAt = 'never';
    }
    if (stopped !== 'all') to.write(data);
  });
  to.on('data', (data) => {
    if (stopped === 'no') from.write(data);
  });
  from.on('close', () => to.destroy());
  to.on('close', () => from.destroy());
}

let at: Online;
const reported: string[] = [];
const logged: string[] = [];
const door: DoorDeps = { env, count: async () => ({ allowed: true, count: 1, retryAfter: null }) };
let app: ReturnType<typeof createSiteApp>;
const { post } = formSender(() => app);

beforeAll(async () => {
  // `@erp/db/testing` knows the names of the addresses an app reads; each keeps its role and database
  // and leads through the proxy. Platform and tenant stand on one server here.
  const names = Object.keys(unsafeDbEnv('owner')).filter((name) => process.env[name]);
  const urls = names.map((name) => new URL(process.env[name] as string));
  const [real] = urls as [URL];
  expect(new Set(urls.map((url) => url.host)).size).toBe(1);
  proxy = createServer((from) => passOn(from, real.hostname, Number(real.port || 5432)));
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const { port } = proxy.address() as AddressInfo;
  for (const [n, name] of names.entries()) {
    const url = new URL(urls[n] as URL);
    url.hostname = '127.0.0.1';
    url.port = String(port);
    process.env[name] = url.toString();
  }
  // The numbers of apps/site/server/index.ts, and a shorter wait.
  setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 400 });
  registerSites();
  at = await onlineSite(example('consultancy'));
  await setFeatures(at.t.tenantId, { 'sites.core': true, 'sites.forms': true });
  app = createSiteApp({
    routes: formRoutes({ door }),
    reportError: (error) => void reported.push(String(error)),
  });
});
beforeEach(() => {
  silentAt = 'never';
  silenced = 0;
  reported.length = 0;
  logged.length = 0;
  vi.spyOn(console, 'error').mockImplementation(
    (...args) => void logged.push(JSON.stringify(args)),
  );
});
afterAll(async () => {
  vi.restoreAllMocks();
  await removeSiteNames();
  if (at) await purgeTenant(at.t.tenantId);
  await closeConnections();
  for (const socket of sockets) socket.destroy();
  await new Promise<void>((resolve) => proxy.close(() => resolve()));
});

const ALVA = {
  name: 'Alva Zqname',
  email: 'alva@zqmail.example.test',
  phone: '',
  message: 'zqmessage about the hall',
};
const words = (): Typed => ({ ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) });
/** The entries of one sending, past the app and its memory of a silent database. */
const stored = async (of: string): Promise<number> =>
  (
    await rowsOf<{ id: string }>(
      at.t,
      `select id::text as id from tenant.site_entries
        where tenant_id = $1::uuid and answers->'person'->>'name' = $2`,
      [at.t.tenantId, of],
    )
  ).length;

/** What a person reads then: that nobody knows, how to send it again, and no word of theirs. */
async function expectNobodyKnows(answer: Response): Promise<void> {
  expect([answer.status, answer.headers.has('x-door')]).toEqual([503, false]);
  expect(answer.headers.get('cache-control')).toBe('no-store');
  const page = await pageOf(answer);
  expect(page.text).toContain(en['form.reload']);
  expect(page.text).not.toContain(en['form.sent']);
  expect(page.form).toBeNull();
  expect(page.html).not.toMatch(/zq/i);
  // It is told once in the log, with ids and a code; the app has no error of its own to report.
  expect(logged.join()).toContain('sites.form.no_answer');
  expect(logged.join() + reported.join()).not.toMatch(/zq/i);
}
/** Loads the page again as its browser does, until the database is asked again. */
async function loadAgain(fields: Typed, accept = BROWSER): Promise<Response> {
  let answer = await post(at, fields, { accept });
  for (const end = Date.now() + 4_000; answer.status >= 500 && Date.now() < end; ) {
    await new Promise((done) => setTimeout(done, 100));
    answer = await post(at, fields, { accept });
  }
  return answer;
}

describe('a database that does not answer', () => {
  it.each([
    ['insert', 0],
    ['commit', 1],
  ] as const)(
    'silent at the %s: nobody knows, and the same once more is one entry',
    async (when, before) => {
      const fields = { ...words(), name: `Alva Zq${when}` };
      silentAt = when;
      await expectNobodyKnows(await post(at, fields));
      expect(silenced).toBe(1);
      await vi.waitFor(async () => expect(await stored(fields.name)).toBe(before));
      const again = await loadAgain(fields);
      expect([again.status, again.headers.get('location')]).toEqual([
        303,
        '/_s/form/sent?p=contact&l=en',
      ]);
      expect(await stored(fields.name)).toBe(1);
    },
  );

  it.each(['insert', 'commit'] as const)(
    'silent at the %s, to the script: no header of the door, so its ticket stays; one entry',
    async (when) => {
      const fields = { ...words(), name: `Alva Zqscript${when}` };
      silentAt = when;
      const answer = await post(at, fields, { accept: SCRIPT });
      expect(answer.status).toBeGreaterThanOrEqual(500);
      expect(answer.headers.has('x-door')).toBe(false);
      expect(await answer.text()).not.toMatch(/zq|sent/i);
      expect(silenced).toBe(1);
      const again = await loadAgain(fields, SCRIPT);
      expect([again.status, await again.json()]).toEqual([200, { state: 'sent' }]);
      expect(await stored(fields.name)).toBe(1);
    },
  );

  it('one that ends the connection within the change: the same page, and nothing is stored', async () => {
    const fields = { ...words(), name: 'Alva Zqended' };
    const remove = registerPreCommitCheck(async (_change, tx) => {
      if (tx.tenantId === at.t.tenantId) {
        await tx.query('select pg_terminate_backend(pg_backend_pid())');
      }
    });
    try {
      await expectNobodyKnows(await post(at, fields));
    } finally {
      remove();
    }
    expect(await stored(fields.name)).toBe(0);
    expect((await loadAgain(fields)).status).toBe(303);
    expect(await stored(fields.name)).toBe(1);
  });
});
