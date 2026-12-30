// What a stranger sends is judged as before members could upload e-mails and web pages (TAS12S03): the
// website chat, incoming mail and files fetched from other systems, and the files the product keeps.

import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkUploadStart } from '../../src/files/complete.ts';
import { storeSystemAttachment } from '../../src/files/system-file.ts';
import { keepBytes } from '../../src/kept-files/keep.ts';
import type { TestApp } from '../../src/testing.ts';
import { grantFeatures, type InboxTenant, inboxTenant, rows } from '../inbox/support.ts';
import {
  hostOf,
  postMessages,
  postSession,
  releaseWidgetRoutes,
  widgetApp,
  widgetChannel,
} from '../inbox/widget/http-support.ts';
import { MAIL, MAIL_BYTES, PAGE_BYTES } from './member-support.ts';
import { bytesOf, sha256Hex, useLocalStore } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
let t: InboxTenant;
let app: TestApp;
let host: string;
beforeAll(async () => {
  useLocalStore();
  t = await inboxTenant('tasnw');
  await grantFeatures(t.tenantId, ['inbox.widget']);
  host = await hostOf(t.tenantId);
  app = widgetApp();
}, 120_000);
afterAll(async () => {
  await releaseWidgetRoutes();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const filesOf = (name: string) =>
  rows<{ id: string; name: string; content_type: string }>(
    t,
    `select id::text as id, name, content_type from tenant.file_objects
      where tenant_id = $1::uuid and name like $2 order by name`,
    [`${name}%`],
  );
const actor = { userId: null, staffId: null, requestId: 'no-new-way-in' };

describe('strangers', () => {
  it('the website chat refuses html, htm and eml', async () => {
    const { key } = await widgetChannel(t);
    const session = await postSession(app, host, { key });
    expect(session.status).toBe(200);
    const { token } = (await session.json()) as { token: string };
    const start = (name: string, type: string, bytes: Uint8Array) =>
      postMessages(app, host, token, {
        uploadStart: { name, type, size: bytes.byteLength, sha256: sha256Hex(bytes) },
      });
    for (const [name, type, bytes] of [
      ['chat.html', 'text/html', PAGE_BYTES],
      ['chat.html', 'text/plain', PAGE_BYTES],
      ['chat.htm', 'text/plain', PAGE_BYTES],
      ['chat.HTM', 'text/plain; charset=utf-8', PAGE_BYTES],
      ['chat.eml', MAIL, MAIL_BYTES],
      ['chat.eml', 'text/plain', MAIL_BYTES],
    ] as const) {
      expect((await start(name, type, bytes)).status, `${name} ${type}`).toBe(401);
      expect(checkUploadStart({ name, contentType: type, size: 9 })).toEqual({
        refused: { path: 'contentType', code: 'file_type' },
      });
    }
    expect(await filesOf('chat')).toEqual([]);
    // The control: a text is taken in the same session.
    expect((await start('chat.txt', 'text/plain', bytesOf('Hello'))).status).toBe(200);
    expect((await filesOf('chat')).map(({ name }) => name)).toEqual(['chat.txt']);
  });

  it('a system file is judged as before', async () => {
    for (const [name, bytes] of [
      ['page.html', PAGE_BYTES],
      ['mail.eml', MAIL_BYTES],
    ] as const) {
      for (const declaredType of ['text/html', MAIL, 'application/octet-stream', null, undefined]) {
        expect(
          await storeSystemAttachment(t.db, actor, {
            bytes,
            name,
            declaredType: declaredType ?? null,
          }),
          `${name} ${declaredType}`,
        ).toEqual({ refused: 'type' });
      }
      expect(await filesOf(name)).toEqual([]);
      const kept = await storeSystemAttachment(t.db, actor, {
        bytes,
        name,
        declaredType: 'text/plain',
      });
      expect(kept).toEqual({ fileId: expect.any(String) });
      expect(await filesOf(name)).toEqual([
        {
          id: (kept as { fileId: string }).fileId,
          name: `${name}.txt`,
          content_type: 'text/plain',
        },
      ]);
    }
  });

  it('a kept file is judged as before', async () => {
    const person = { ...actor, userId: newId() };
    for (const [name, bytes] of [
      ['kept.html', PAGE_BYTES],
      ['kept.htm', PAGE_BYTES],
      ['kept.eml', MAIL_BYTES],
    ] as const) {
      expect(await keepBytes(t.db, person, { fileId: newId(), name, bytes }), name).toEqual({
        ok: false,
        reason: 'file_type',
      });
    }
    expect(await filesOf('kept')).toEqual([]);
  });
});
