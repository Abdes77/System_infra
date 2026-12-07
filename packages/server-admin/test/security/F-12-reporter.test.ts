// F-12 (docs/security/findings.json), the staff API: its default reporter writes the stack of an
// unanswered error with addresses, tokens, URL credentials and keys scrubbed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdminApp } from '../../src/app.ts';

afterEach(() => vi.restoreAllMocks());

describe('F-12: the staff API default reporter scrubs what it logs', () => {
  it('F-12: the logged text has [email], [token], [credentials] and [secret] and none of the originals', async () => {
    const logged: unknown[][] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args));
    const token = 'a1b2c3d4'.repeat(8);
    const app = createAdminApp({
      getStaffSession: () => ({
        staffId: 'staff-1',
        roleKey: 'owner',
        secondFactor: true as const,
      }),
      rolePermissions: () => {
        throw new Error(
          `boom for a@b.co ${token} postgres://erp_admin:pw@db/x sk_test_abc123 whsec_xyz`,
        );
      },
    });
    const res = await app.fetch(
      new Request('https://admin.erp.test/api/rpc/staff/me', { method: 'POST' }),
    );
    expect(res.status).toBe(500);
    expect(logged).toHaveLength(1);
    const text = logged[0]?.map(String).join(' ') ?? '';
    for (const secret of ['a@b.co', token, 'erp_admin:pw', 'sk_test_abc123', 'whsec_xyz']) {
      expect(text).not.toContain(secret);
    }
    for (const marker of ['[email]', '[token]', '[credentials]', '[secret]']) {
      expect(text).toContain(marker);
    }
  });
});
