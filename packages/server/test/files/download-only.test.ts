// An e-mail and a web page that hold a script leave the server as a download only (TAS12S03): through
// each way a member's attachment can go out, with the type and the disposition that are sent.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOCAL_DOWNLOAD_PATH,
  type ObjectStore,
  objectStore,
  readLocalToken,
} from '../../src/adapters/object-store.ts';
import { createEmailAdapter } from '../../src/inbox/email/adapter.ts';
import { setMailTransportForTests } from '../../src/inbox/email/mailbox.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { imageBudget, loadImage } from '../../src/print/index.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';
import { createFakeMailTransport } from '../inbox/email/mail-server.ts';
import { callAs } from '../isolation/api.ts';
import { accessOf } from '../print/support.ts';
import { DEAL } from '../procedures/support.ts';
import {
  type Failure,
  FILES,
  MAIL,
  MAIL_BYTES,
  type MemberSpace,
  memberSpace,
  PAGE_BYTES,
  SCRIPT,
} from './member-support.ts';
import { queryOf, useLocalStore, useS3Store } from './support.ts';

const OCTETS = 'application/octet-stream';
const PORTAL_ROLE = newId();
const linked = {
  v: 1,
  root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
};
const portalRole = {
  id: PORTAL_ROLE,
  kind: 'role',
  key: 'x_customers',
  rev: 1,
  body: {
    name: { en: 'Customers' },
    audience: 'portal',
    grants: {},
    rules: { [DEAL]: { read: { allow: true, when: linked } } },
  },
} as ConfigObject;

type Held = { name: string; type: string; bytes: Uint8Array; fileId: string; recordId: string };
let space: MemberSpace;
let mail: Held;
let page: Held;
let dir: string;

async function held(name: string, bytes: Uint8Array, type: string): Promise<Held> {
  return { name, type, bytes, ...(await space.held(name, bytes, type)) };
}
beforeAll(async () => {
  dir = useLocalStore();
  space = await memberSpace([portalRole]);
  mail = await held('offer.eml', MAIL_BYTES, MAIL);
  page = await held('offer.html', PAGE_BYTES, 'text/plain');
}, 120_000);
beforeEach(() => {
  useLocalStore();
  vi.stubEnv('FILES_DIR', dir);
});
// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterEach(() => {
  setMailTransportForTests(null);
  vi.unstubAllEnvs();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

async function linkOf({ recordId, fileId }: Held, inline?: boolean): Promise<string> {
  const { status, data } = await space.call<{ url: string } & Failure>('files.download', {
    typeId: DEAL,
    recordId,
    fieldId: FILES,
    fileId,
    ...(inline !== undefined && { inline }),
  });
  expect(status, JSON.stringify(data)).toBe(200);
  return data.url;
}
const factsOf = (url: string) => readLocalToken(url.slice(LOCAL_DOWNLOAD_PATH.length), 'download');
const disposition = (name: string) =>
  `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`;

/** A browser saves this answer: it is told no type it could show, and not to guess one. */
async function expectSaved(answer: Response, file: Pick<Held, 'name' | 'bytes'>): Promise<void> {
  expect(answer.status).toBe(200);
  expect(answer.headers.get('content-type')).toBe(OCTETS);
  expect(answer.headers.get('content-disposition')).toBe(disposition(file.name));
  expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
  expect(answer.headers.get('cache-control')).toBe('private, no-store');
  expect(Buffer.from(await answer.arrayBuffer()).equals(file.bytes)).toBe(true);
}

describe('a mail and a page that hold a script', () => {
  it('files.download with and without inline', async () => {
    for (const file of [mail, page]) {
      const shown = { contentType: OCTETS, disposition: disposition(file.name) };
      for (const inline of [undefined, false, true]) {
        expect(factsOf(await linkOf(file, inline)), `${file.name} ${inline}`).toMatchObject(shown);
      }
      // With a bucket the link itself orders the headers.
      useS3Store();
      for (const inline of [undefined, false, true]) {
        const query = queryOf(await linkOf(file, inline));
        expect(query['response-content-type']).toBe(OCTETS);
        expect(query['response-content-disposition']).toBe(disposition(file.name));
      }
      useLocalStore();
      vi.stubEnv('FILES_DIR', dir);
    }
  });

  it('the local route', async () => {
    for (const file of [mail, page]) {
      for (const inline of [false, true]) {
        await expectSaved(await space.fetch(await linkOf(file, inline)), file);
      }
      // Even a link signed for the types a browser would open.
      for (const contentType of ['text/html', MAIL, 'text/plain', 'application/xhtml+xml']) {
        const { url } = await (objectStore() as ObjectStore).signDownload({
          tenantId: space.ws.tenantId,
          fileId: file.fileId,
          fileName: file.name,
          contentType,
          inline: true,
          expiresInS: 60,
        });
        await expectSaved(await space.fetch(url), file);
      }
      // A changed link opens nothing.
      const url = await linkOf(file, true);
      expect((await space.fetch(`${url.slice(0, -2)}xx`)).status).toBe(403);
    }
  });

  it('a name that tries to end the header or to look like a picture', async () => {
    const cases = [
      ['a"; filename="b.png"\r\nContent-Type: text\\x"\r\n\r\n.html', PAGE_BYTES, 'text/plain'],
      ["a\r\nX-Evil: 1;filename*=UTF-8''b.png;.html", PAGE_BYTES, 'text/plain'],
      ['photo.png.html', PAGE_BYTES, 'text/plain'],
      ['photo\u202egnp.html', PAGE_BYTES, 'text/plain'],
      [`photo.png${' '.repeat(230)}.html`, PAGE_BYTES, 'text/plain'],
      [`${'\u{1F4C4}'.repeat(230)}.html`, PAGE_BYTES, 'text/plain'],
      [`photo.png${' '.repeat(230)}.eml`, MAIL_BYTES, MAIL],
      ['inline; photo.png\u0000.eml', MAIL_BYTES, MAIL],
      ['f\u00f6r p\u00e5sk\u2028.eml', MAIL_BYTES, MAIL],
    ] as const;
    for (const [name, bytes, type] of cases) {
      const file = await held(name, bytes, type);
      const answer = await space.fetch(await linkOf(file, true));
      expect(answer.headers.get('content-type'), name).toBe(OCTETS);
      expect(answer.headers.get('x-evil'), name).toBeNull();
      // One `attachment` with two names, the one in quotes without a quote of its own.
      const said = answer.headers.get('content-disposition') ?? '';
      expect(said, name).toMatch(
        /^attachment; filename="[^"\\;%\r\n]*"; filename\*=UTF-8''[\w.!~%-]*$/,
      );
      const kept = (await space.row(file.fileId))?.name ?? '';
      const told = decodeURIComponent(said.split("UTF-8''").at(-1) ?? '');
      expect(kept, name).toMatch(/\.(?:html|eml)$/);
      expect(kept, name).not.toMatch(/[\p{Cc}\u202e]/u);
      // The name with its ending, also when it is too long to be told whole.
      const ending = kept.slice(kept.lastIndexOf('.'));
      expect(told.endsWith(ending), name).toBe(true);
      expect(kept.startsWith(told.slice(0, -ending.length)), name).toBe(true);
    }
    // A picture's type needs a picture's name, and its bytes.
    expect((await space.start('photo.html', PAGE_BYTES, 'image/png')).status).toBe(422);
    expect((await space.send('photo.png', PAGE_BYTES, 'image/png')).status).toBe(422);
  });
});

describe("every sender that can carry a member's attachment", () => {
  it.each(['offer.eml', 'offer.html'])('the portal: %s', async (name) => {
    const file = name === mail.name ? mail : page;
    const host = portalHostFor(space.ws.host.split('.')[0] as string);
    const email = `${newId()}@example.test`;
    await seedPortalUser({
      tenantId: space.ws.tenantId,
      email,
      record: { typeId: DEAL, id: file.recordId },
      roleIds: [PORTAL_ROLE],
    });
    const { cookie } = await portalSignIn(email, host);
    const input = { typeId: DEAL, recordId: file.recordId, fieldId: FILES, fileId: file.fileId };
    const answer = (await callAs(portalApp(), { host, cookie }, 'portal.files.download', {
      ...input,
      inline: true,
    })) as { status: number; data: { url: string } };
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    await expectSaved(await space.fetch(answer.data.url), file);
  });

  it.each([
    ['offer.eml', MAIL],
    ['offer.html', 'text/plain'],
  ])('an outgoing mail of the inbox: %s as %s', async (name, type) => {
    const file = name === mail.name ? mail : page;
    const transport = createFakeMailTransport('mail-password');
    setMailTransportForTests(transport);
    const adapter = createEmailAdapter({
      media: async () => ({ bytes: file.bytes, mimeType: file.type, fileName: file.name }),
    });
    const server = { security: 'tls', username: 'desk@example.com' };
    const sent = await adapter.send(
      {
        channelId: newId(),
        tenantId: space.ws.tenantId,
        kind: 'email',
        externalId: 'desk@example.com',
        credentials: { imapPassword: 'mail-password', smtpPassword: 'mail-password' },
        settings: {
          imap: { ...server, host: 'imap.example.com', port: 993 },
          smtp: { ...server, host: 'smtp.example.com', port: 465 },
        },
      } as never,
      {
        message: {
          kind: 'media',
          mediaKind: 'file',
          storage: { bucket: 'b', path: 'p' },
          mimeType: file.type,
          caption: 'The offer',
        },
        conversationId: newId(),
        recipientExternalId: 'bob@example.com',
        externalThreadId: null,
        replyToExternalMessageId: null,
        window: { open: true, closesAt: null },
      } as never,
      'download-only',
    );
    expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true });
    const raw = transport.sent[0]?.raw ?? '';
    // The headers of the part that holds the file.
    const part = raw.split(/\r\n--/).find((piece) => piece.includes(`filename=${file.name}`)) ?? '';
    const headers = (part.split('\r\n\r\n')[0] ?? '').replace(/\r\n[ \t]+/g, ' ');
    expect(headers).toMatch(new RegExp(`^Content-Type: ${type}\\b`, 'm'));
    expect(headers).toContain(`Content-Disposition: attachment; filename=${file.name}`);
    expect(raw).not.toMatch(/Content-Disposition: inline/i);
  });

  it('a printed page takes neither for a picture', async () => {
    const access = await accessOf(space.ws, space.ws.members.admin.userId);
    for (const { recordId } of [mail, page]) {
      const ref = { kind: 'field', typeId: DEAL, id: recordId, fieldId: FILES, index: 0 } as const;
      expect(await loadImage(space.ws.db, access, ref, imageBudget())).toBeNull();
    }
  });

  it('the open route of logos knows neither', async () => {
    for (const { fileId } of [mail, page]) {
      const answer = await space.fetch(`/api/files/${fileId}`);
      expect(answer.status).toBe(404);
      expect(await answer.text()).not.toContain(SCRIPT);
    }
  });
});
