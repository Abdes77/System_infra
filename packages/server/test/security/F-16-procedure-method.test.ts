// SR-7 (docs/THREAT_MODEL.md): a procedure is called with POST and nothing else. The origin check lets
// HEAD, GET and OPTIONS pass, and a browser names no origin with them, so a procedure that answered
// one could be run by a page of another site of the same domain, with the visitor's cookie. The staff
// API is tested in packages/server-admin/test/security/F-07-08-09-admin-api.test.ts, the portal in
// ../portal/signout.test.ts.
import { os } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { Hono } from 'hono';
import { beforeAll, describe, expect, it } from 'vitest';
import { platformAppHost } from '../../src/domain.ts';
import type { AppEnv } from '../../src/middleware/context.ts';
import { type SeededTenant, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../auth/support.ts';

const OTHERS = ['HEAD', 'GET', 'OPTIONS', 'PUT', 'PATCH', 'DELETE'];
const email = `${unique('method')}@example.test`;
const appHost = platformAppHost('localhost');
const app = testApp();
let tenant: SeededTenant;

beforeAll(async () => {
  tenant = await seedTenant({ subdomain: unique('method'), plan: 'standard', users: [email] });
});

const send = (host: string, procedure: string, method: string, cookie: string) =>
  app.fetch(new Request(`https://${host}/api/rpc/${procedure}`, { method, headers: { cookie } }));

describe('SR-7: a procedure answers POST only', () => {
  it('no other method ends the person’s other sessions', async () => {
    const mine = await signInAs(email, appHost);
    const other = await signInAs(email, appHost);
    const alive = async () =>
      (await send(appHost, 'tenants/mine', 'POST', other.cookie)).status === 200;
    for (const method of OTHERS) {
      const res = await send(appHost, 'signin/devicesEndOthers', method, mine.cookie);
      expect([method, res.status, await alive()]).toEqual([method, 404, true]);
    }
    expect((await send(appHost, 'signin/devicesEndOthers', 'POST', mine.cookie)).status).toBe(200);
    expect(await alive()).toBe(false);
  });

  it('no other method reads at a workspace either, also below a trailing path', async () => {
    const { cookie } = await signInAs(email, tenant.host);
    expect((await send(tenant.host, 'me/get', 'POST', cookie)).status).toBe(200);
    for (const method of OTHERS) {
      for (const path of ['me/get', 'me/get/', 'me%2Fget', '/me/get']) {
        expect([method, path, (await send(tenant.host, path, method, cookie)).status]).toEqual([
          method,
          path,
          404,
        ]);
      }
    }
  });

  it('no other method of a sign-in route ends a session', async () => {
    const { cookie } = await signInAs(email, appHost);
    for (const method of OTHERS) {
      const url = `https://${appHost}/api/auth/sign-out`;
      const res = await app.fetch(new Request(url, { method, headers: { cookie } }));
      expect([method, res.status >= 400]).toEqual([method, true]);
    }
    expect((await send(appHost, 'tenants/mine', 'POST', cookie)).status).toBe(200);
  });

  it('the stage is what refuses them: the procedures behind it would answer HEAD', async () => {
    // Without the stage, as it was: so this file would notice if the stage were taken away.
    const behind = new Hono<AppEnv>();
    const reached: string[] = [];
    const ping = os.handler(() => {
      reached.push('ping');
      return 'done';
    });
    const handler = new RPCHandler({ ping });
    behind.all('/api/rpc/*', async (c) => {
      const { response } = await handler.handle(c.req.raw, { prefix: '/api/rpc', context: {} });
      return response ?? c.notFound();
    });
    const res = await behind.request('/api/rpc/ping', { method: 'HEAD' });
    expect([res.status, reached]).toEqual([200, ['ping']]);
  });
});
