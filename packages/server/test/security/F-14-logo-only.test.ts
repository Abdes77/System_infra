// F-14 (docs/security/findings.json): /api/files/:id serves only files of kind 'logo'; any other
// kind answers 404, with or without a member's cookie.
import { getTenantDb } from '@erp/db';
import { describe, expect, it } from 'vitest';
import { storeFile } from '../../src/adapters/index.ts';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const actor = { userId: null, staffId: null, requestId: 'f14-security-test' };

describe('F-14: only logos are public', () => {
  it("F-14: a file of kind 'attachment' answers 404 on its own host, without and with a member cookie; a logo answers 200 with nosniff", async () => {
    const ws = await crmWorkspace();
    const db = getTenantDb(ws.tenantId);
    const attachment = await storeFile(db, actor, {
      kind: 'attachment',
      contentType: 'image/png',
      bytes: PNG,
    });
    const logo = await storeFile(db, actor, { kind: 'logo', contentType: 'image/png', bytes: PNG });
    const app = testApp();
    const get = (id: string, cookie?: string) =>
      app.fetch(
        new Request(`https://${ws.host}/api/files/${id}`, {
          headers: cookie ? { cookie } : {},
        }),
      );

    expect((await get(attachment)).status).toBe(404);
    const withCookie = await get(attachment, ws.members.admin.session.cookie);
    expect(withCookie.status).toBe(404);
    expect(withCookie.headers.get('content-type')).not.toBe('image/png');

    for (const cookie of [undefined, ws.members.admin.session.cookie]) {
      const res = await get(logo, cookie);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    }
  });
});
