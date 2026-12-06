// A user provisioned before their first sign-in (a signup owner, a member added by server code)
// has an unproven address. Their first sign-in by code makes the sign-in library reserve a
// verification row under a key it derives itself; the adapter stores it under a uuid.
import { describe, expect, it } from 'vitest';
import { keyUuid } from '../../src/auth/adapter.ts';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

describe('a user whose address is unproven', () => {
  it('signs in by code on their first sign-in, and again afterwards', async () => {
    const tenant = await seedTenant({
      subdomain: unique('t'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    const email = `${unique('new')}@example.test`;
    const userId = await findOrCreateUser(email);
    await addOrganizationMember(tenant.tenantId, userId);

    const first = await signInAs(email, tenant.host);
    expect(first.userId).toBe(userId);
    const app = testApp();
    const me = await app.as(first, tenant.host).call('me.get');
    expect(me.status).toBe(200);
    expect((me.data as { user: { email: string } }).user.email).toBe(email);

    const second = await signInAs(email, tenant.host);
    expect((await app.as(second, tenant.host).call('me.get')).status).toBe(200);
  });

  it('a derived verification key is stored under the same version 8 uuid every time', () => {
    const key = 'pncBfpIjhxL1M-mrlF9Fvdut0YclXPP8tiO_sWx8jag';
    const id = keyUuid(key);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(keyUuid(key)).toBe(id);
    expect(keyUuid(`${key}x`)).not.toBe(id);
  });
});
