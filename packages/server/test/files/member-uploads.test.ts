// A member uploads an e-mail and a web page over the API (TAS12S03): each is kept under its own name,
// the page as the text its bytes are. ODS was taken before and still is.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import {
  MAIL,
  MAIL_BYTES,
  type MemberSpace,
  memberSpace,
  PAGE_BYTES,
  PNG_BYTES,
  PROGRAM_BYTES,
} from './member-support.ts';
import { bytesOf, useLocalStore } from './support.ts';

const ODS = 'application/vnd.oasis.opendocument.spreadsheet';
const FILE_TYPE = [{ path: 'contentType', code: 'file_type' }];

let space: MemberSpace;
beforeAll(async () => {
  useLocalStore();
  space = await memberSpace();
}, 120_000);
// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const stored = (fileId: string) => objectStore()?.read({ tenantId: space.ws.tenantId, fileId });

describe('uploads of a member', () => {
  it('a member uploads a.eml, page.html and PAGE.HTM', async () => {
    const oldMail = new Uint8Array(Buffer.from('Subject: Tack för köket\n\nHej då', 'latin1'));
    for (const [name, bytes, type] of [
      ['a.eml', MAIL_BYTES, MAIL],
      ['old.EML', oldMail, `${MAIL}; charset=x`],
      ['page.html', PAGE_BYTES, 'text/plain'],
      ['PAGE.HTM', PAGE_BYTES, 'text/plain; charset=utf-8'],
    ] as const) {
      const { fileId, status, data } = await space.send(name, bytes, type);
      expect([status, data], name).toEqual([200, { fileId, status: 'scanning' }]);
      expect(await space.row(fileId)).toEqual({
        name,
        content_type: type.split(';')[0],
        status: 'scanning',
      });
      expect(Buffer.from((await stored(fileId)) as Uint8Array).equals(bytes), name).toBe(true);
    }
  });

  it('page.html claimed text/html is still refused', async () => {
    for (const [name, bytes, type] of [
      ['page.html', PAGE_BYTES, 'text/html'],
      ['page.txt', PAGE_BYTES, 'text/html'],
      ['page.html', PAGE_BYTES, 'text/csv'],
      ['page.html', PAGE_BYTES, MAIL],
      ['page.html', PAGE_BYTES, 'image/png'],
      ['page.xhtml', PAGE_BYTES, 'text/plain'],
      ['page.svg', PAGE_BYTES, 'text/plain'],
      ['a.eml', MAIL_BYTES, 'text/plain'],
      ['a.txt', MAIL_BYTES, MAIL],
      ['.html', PAGE_BYTES, 'text/plain'],
    ] as const) {
      const { status, data } = await space.start(name, bytes, type);
      expect([status, data.data?.issues], `${name} ${type}`).toEqual([422, FILE_TYPE]);
    }
  });

  it('a program named .eml fails and its bytes go', async () => {
    for (const [name, bytes, type] of [
      ['a.eml', PROGRAM_BYTES, MAIL],
      ['b.eml', PNG_BYTES, MAIL],
      ['c.eml', PAGE_BYTES, MAIL],
      ['d.eml', bytesOf('%PDF-1.7\n'), MAIL],
      ['e.html', PROGRAM_BYTES, 'text/plain'],
    ] as const) {
      const { fileId, status, data } = await space.send(name, bytes, type);
      expect([status, data.data?.issues], name).toEqual([
        422,
        [{ path: 'fileId', code: 'file_content' }],
      ]);
      expect(await space.row(fileId)).toMatchObject({ status: 'failed' });
      expect(await stored(fileId)).toBeNull();
    }
  });

  it('ODS through start and complete', async () => {
    const path = '../../../intake-files/test/fixtures-shown/libreoffice-types.ods';
    const bytes = new Uint8Array(readFileSync(new URL(path, import.meta.url)));
    const { fileId, status } = await space.send('sheet.ods', bytes, ODS);
    expect(status).toBe(200);
    expect(await space.row(fileId)).toEqual({
      name: 'sheet.ods',
      content_type: ODS,
      status: 'scanning',
    });
  });
});
