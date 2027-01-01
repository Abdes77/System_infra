// SR-8: the staff app's cookies have names only its host can set (packages/server/src/middleware/host-cookie.ts; the client's cases:
// packages/server/test/security/F-17-host-cookies.test.ts).
import { beforeAll, describe, expect, it } from 'vitest';
import { createAdminApp } from '../../src/app.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';

const OLD = '__Secure-erp_admin.session_token';
const NEW = '__Host-erp_admin.session_token';
const sessionIn = (cookie: string) =>
  cookie
    .split('; ')
    .find((c) => c.startsWith(`${NEW}=`))
    ?.slice(NEW.length + 1) ?? '';
let owner = '';
let support = '';

beforeAll(async () => {
  owner = sessionIn((await signInStaff('owner')).cookie);
  support = sessionIn((await signInStaff('support')).cookie);
});

describe('SR-8: the session cookie of the staff app', () => {
  it("the host's own counts, wherever one of another name of the domain stands", async () => {
    expect([owner, support]).not.toContain('');
    const mine = await staffApp().call('staff.me', undefined, `${NEW}=${owner}`);
    expect(mine.status).toBe(200);
    for (const cookie of [
      `${OLD}=${support}; ${NEW}=${owner}`,
      `${NEW}=${owner}; ${OLD}=${support}`,
    ]) {
      expect(await staffApp().call('staff.me', undefined, cookie)).toMatchObject({
        status: 200,
        data: mine.data,
      });
    }
  });

  it('a name that only looks like it, two of it, and the name of before count for nobody', async () => {
    const staffMe = async (cookie: string) => staffApp().call('staff.me', undefined, cookie);
    const mine = await staffMe(`${NEW}=${owner}`);
    expect(await staffMe(`\u00a0${NEW}=${support}; ${NEW}=${owner}`)).toMatchObject({
      status: 200,
      data: mine.data,
    });
    for (const cookie of [
      `\u00a0${NEW}=${support}`,
      `${NEW}=${support}; ${NEW}=${owner}`,
      `${OLD}=${owner}`,
    ]) {
      expect((await staffMe(cookie)).status).toBe(401);
    }
  });

  it('the sign-in routes read none either, and one of the name of before is cleared', async () => {
    const ask = (cookie: string) =>
      createAdminApp({}).fetch(
        new Request('https://admin.erp.test/api/auth/get-session', { headers: { cookie } }),
      );
    expect(await (await ask(`${NEW}=${owner}`)).json()).toHaveProperty('user');
    expect(await (await ask(`\u00a0${NEW}=${owner}`)).json()).toBeNull();
    const old = await ask(`${OLD}=${owner}`);
    expect(await old.json()).toBeNull();
    expect(old.headers.getSetCookie()).toEqual([
      `${OLD}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    ]);
    expect(old.headers.get('cache-control')).toContain('no-store');
  });
});
