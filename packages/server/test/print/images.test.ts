// `loadImage` (step T10AS04; design part 10, 2.17): the only way an image reaches a document. A
// field image is read as the person prints it, after the checks of a download (the record through
// their store, the id in the value they see, the claim, status `clean`); the logo is the id the
// caller took from the branding, re-checked as a clean logo of this tenant. Only PNG, JPEG, WebP
// and GIF by their bytes, at most 5 MB each and 10 MB per document. Every refusal is null.
import { Buffer } from 'node:buffer';
import type { ConfigObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeFile } from '../../src/adapters/files.ts';
import { brandingOf } from '../../src/branding.ts';
import type { TenantInfo } from '../../src/middleware/context.ts';
import {
  DOCUMENT_IMAGE_BYTES,
  IMAGE_MAX_BYTES,
  type ImageBudget,
  imageBudget,
  type LoadImageRef,
  loadImage,
} from '../../src/print/index.ts';
import { jpeg, png, webp } from '../branding/images.ts';
import { useLocalStore } from '../files/support.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  attachmentOf,
  HIDING_ROLE,
  IMAGE_FIELD,
  inTenant,
  type PrintWorkspace,
  printWorkspace,
  republish,
  SECRET_IMAGE,
} from './support.ts';

const MB = 1024 * 1024;
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><script>alert(1)</script></svg>',
);
/** A PNG of `size` bytes: a small image followed by padding (the type is in the first bytes). */
const pngOf = (size: number): Buffer => {
  const head = png(4, 4);
  return Buffer.concat([head, Buffer.alloc(size - head.byteLength)]);
};
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

const seedActor = { userId: null, staffId: null, requestId: 'print-images-seed' };

let a: PrintWorkspace;
let b: PrintWorkspace;
let access: Awaited<ReturnType<typeof accessOf>>;
let dir: string;

interface Images {
  deal: RecordRow;
  png: string;
  jpeg: string;
  webp: string;
  gif: string;
  infected: string;
  svg: string;
  svgAsPng: string;
  big: string;
  four: string[];
  secret: string;
}
let images: Images;
/** A deal of B holding a PNG of B. */
let bDeal: RecordRow;

const fieldRef = (record: RecordRow, index: number, fieldId = IMAGE_FIELD): LoadImageRef => ({
  kind: 'field',
  typeId: DEAL,
  id: record.id,
  fieldId,
  index,
});
const load = (ref: LoadImageRef, budget: ImageBudget = imageBudget(), as = access) =>
  loadImage(a.db, as.access, ref, budget);

/** A deal of the workspace's admin with `values`. */
async function deal(ws: PrintWorkspace, values: Record<string, unknown>): Promise<RecordRow> {
  const admin = await accessOf(ws, ws.members.admin.userId);
  return admin.store.create(DEAL, {
    values: { [NAME]: `Print ${newId().slice(-6)}`, [STAGE]: 'lead', ...values },
  });
}

/** The tenant of `ws` as the host stage gives it, with stored branding of our choice. */
const tenantInfo = (ws: PrintWorkspace, branding: TenantInfo['branding'] = {}): TenantInfo => ({
  id: ws.tenantId,
  name: 'Print tenant',
  subdomain: ws.host.split('.')[0] as string,
  host: ws.host,
  databaseId: 'unused',
  region: 'unused',
  branding,
});

beforeAll(async () => {
  dir = useLocalStore();
  a = await printWorkspace();
  b = await printWorkspace();
  const admin = a.members.admin.userId;
  const file = (bytes: Uint8Array, type: string) => attachmentOf(a.tenantId, admin, bytes, type);
  const pngId = await file(png(8, 8), 'image/png');
  const four = [];
  for (let i = 0; i < 3; i += 1) four.push(await file(pngOf(4 * MB), 'image/png'));
  const ids = {
    png: pngId,
    jpeg: await file(jpeg(), 'image/jpeg'),
    webp: await file(webp(), 'image/webp'),
    gif: await file(GIF, 'image/gif'),
    infected: await file(png(8, 8), 'image/png'),
    svg: await file(SVG, 'image/svg+xml'),
    svgAsPng: await file(SVG, 'image/png'),
    big: await file(pngOf(6 * MB), 'image/png'),
    secret: await file(png(9, 9), 'image/png'),
  };
  const held = await deal(a, {
    [IMAGE_FIELD]: [
      ids.png,
      ids.jpeg,
      ids.webp,
      ids.gif,
      ids.infected,
      ids.svg,
      ids.svgAsPng,
      ids.big,
      ...four,
    ],
    [SECRET_IMAGE]: [ids.secret],
  });
  // Scanned after it was attached: the scan found something.
  await inTenant(a.tenantId, `update tenant.file_objects set status = 'infected' where id = $1`, [
    ids.infected,
  ]);
  images = { deal: held, four, ...ids };
  const bPng = await attachmentOf(b.tenantId, b.members.admin.userId, png(7, 7), 'image/png');
  bDeal = await deal(b, { [IMAGE_FIELD]: [bPng] });
  access = await accessOf(a, admin);
  vi.unstubAllEnvs();
}, 180_000);

/** The local object store in the folder of `beforeAll`: the bytes written there stay readable. */
function sameStore(): void {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_SCAN', 'eicar');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', dir);
}
beforeEach(sameStore);
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('loadImage: a field image', () => {
  it('inlines a clean PNG, JPEG, WebP and GIF of an attachment field, byte for byte', async () => {
    expect(await load(fieldRef(images.deal, 0))).toEqual({
      mime: 'image/png',
      base64: b64(png(8, 8)),
    });
    expect(await load(fieldRef(images.deal, 1))).toEqual({
      mime: 'image/jpeg',
      base64: b64(jpeg()),
    });
    expect(await load(fieldRef(images.deal, 2))).toEqual({
      mime: 'image/webp',
      base64: b64(webp()),
    });
    expect(await load(fieldRef(images.deal, 3))).toEqual({ mime: 'image/gif', base64: b64(GIF) });
  });

  it('gives null for an infected file', async () => {
    expect(await load(fieldRef(images.deal, 4))).toBeNull();
  });

  it('gives null for an SVG, as its own type or named a PNG', async () => {
    expect(await load(fieldRef(images.deal, 5))).toBeNull();
    expect(await load(fieldRef(images.deal, 6))).toBeNull();
  });

  it('gives null for an image over 5 MB', async () => {
    expect(6 * MB).toBeGreaterThan(IMAGE_MAX_BYTES);
    expect(await load(fieldRef(images.deal, 7))).toBeNull();
  });

  it('gives null for an id that is not in the field value', async () => {
    // No id at the index; an index that is no whole number.
    expect(await load(fieldRef(images.deal, 50))).toBeNull();
    expect(await load(fieldRef(images.deal, -1))).toBeNull();
    expect(await load(fieldRef(images.deal, 0.5))).toBeNull();
    // A record that does not hold the file: the value is read from that record.
    const other = await deal(a, {});
    expect(await load(fieldRef(other, 0))).toBeNull();
    // A field that holds the file under another field id.
    expect(await load(fieldRef(images.deal, 0, NAME))).toBeNull();
  });

  it("gives null for another tenant's record and file", async () => {
    expect(await load(fieldRef(bDeal, 0))).toBeNull();
    // The control: B's own member reads it.
    const bAccess = await accessOf(b, b.members.admin.userId);
    expect(await loadImage(b.db, bAccess.access, fieldRef(bDeal, 0), imageBudget())).not.toBeNull();
    // B's store with A's database: the record is not found in A.
    expect(await loadImage(a.db, bAccess.access, fieldRef(bDeal, 0), imageBudget())).toBeNull();
  });

  it('gives null for a field hidden from the person', async () => {
    expect(await load(fieldRef(images.deal, 0, SECRET_IMAGE))).toEqual({
      mime: 'image/png',
      base64: b64(png(9, 9)),
    });
    await setUserRoles(a.db, seedActor, a.mover.userId, [HIDING_ROLE]);
    const hiding = await accessOf(a, a.mover.userId);
    expect(await load(fieldRef(images.deal, 0, SECRET_IMAGE), imageBudget(), hiding)).toBeNull();
    // The visible field of the same record still prints for them.
    expect(await load(fieldRef(images.deal, 0), imageBudget(), hiding)).not.toBeNull();
  });

  it('gives null for the eleventh MB of a document', async () => {
    const budget = imageBudget();
    expect(budget.left).toBe(DOCUMENT_IMAGE_BYTES);
    expect(await load(fieldRef(images.deal, 8), budget)).not.toBeNull();
    expect(await load(fieldRef(images.deal, 9), budget)).not.toBeNull();
    expect(budget.left).toBe(DOCUMENT_IMAGE_BYTES - 8 * MB);
    expect(await load(fieldRef(images.deal, 10), budget)).toBeNull();
    // A small image still fits; a refused one took nothing.
    expect(await load(fieldRef(images.deal, 0), budget)).not.toBeNull();
    expect(budget.left).toBe(DOCUMENT_IMAGE_BYTES - 8 * MB - png(8, 8).byteLength);
  });

  it('shares one budget between images loaded at once', async () => {
    const budget = imageBudget();
    const got = await Promise.all([8, 9, 10].map((i) => load(fieldRef(images.deal, i), budget)));
    expect(got.filter((x) => x !== null)).toHaveLength(2);
    expect(budget.left).toBe(DOCUMENT_IMAGE_BYTES - 8 * MB);
  });

  it('gives null without an object store', async () => {
    // In production without a bucket there is no object store.
    vi.stubEnv('APP_ENV', 'production');
    expect(await load(fieldRef(images.deal, 0))).toBeNull();
  });
});

describe('loadImage: the logo', () => {
  let storedLogo: string;
  let themeLogo: string;
  let bLogo: string;

  beforeAll(async () => {
    sameStore();
    const actor = { userId: null, staffId: null, requestId: 'print-logo' };
    storedLogo = await storeFile(a.db, actor, {
      kind: 'logo',
      contentType: 'image/png',
      bytes: png(20, 10),
    });
    themeLogo = await storeFile(a.db, actor, {
      kind: 'logo',
      contentType: 'image/jpeg',
      bytes: jpeg(),
    });
    bLogo = await storeFile(getTenantDb(b.tenantId), actor, {
      kind: 'logo',
      contentType: 'image/png',
      bytes: png(30, 10),
    });
  });

  it('reads the logo of the stored branding', async () => {
    const branding = await brandingOf(tenantInfo(a, { logoFileId: storedLogo }));
    expect(branding.logoFileId).toBe(storedLogo);
    expect(await load({ kind: 'logo', logoFileId: branding.logoFileId })).toEqual({
      mime: 'image/png',
      base64: b64(png(20, 10)),
    });
  });

  it('reads the logo of the published theme alike, over the stored one', async () => {
    const theme: ConfigObject = {
      id: newId(),
      kind: 'theme',
      key: 'x_print_theme',
      rev: 1,
      body: { appName: 'Print Works', logoFileId: themeLogo },
    } as ConfigObject;
    await republish(a, [theme]);
    const branding = await brandingOf(tenantInfo(a, { logoFileId: storedLogo }));
    expect(branding.logoFileId).toBe(themeLogo);
    expect(await load({ kind: 'logo', logoFileId: branding.logoFileId })).toEqual({
      mime: 'image/jpeg',
      base64: b64(jpeg()),
    });
  });

  it("gives null for a logo id of another tenant, an attachment's id, no id or no uuid", async () => {
    expect(await load({ kind: 'logo', logoFileId: bLogo })).toBeNull();
    const bAccess = await accessOf(b, b.members.admin.userId);
    expect(
      await loadImage(b.db, bAccess.access, { kind: 'logo', logoFileId: bLogo }, imageBudget()),
    ).not.toBeNull();
    expect(await load({ kind: 'logo', logoFileId: images.png })).toBeNull();
    expect(await load({ kind: 'logo', logoFileId: newId() })).toBeNull();
    expect(await load({ kind: 'logo' })).toBeNull();
    expect(await load({ kind: 'logo', logoFileId: 'not-an-id' })).toBeNull();
  });

  it('gives null for a deleted logo and a logo past the budget', async () => {
    const budget: ImageBudget = { left: 10 };
    expect(await load({ kind: 'logo', logoFileId: storedLogo }, budget)).toBeNull();
    expect(budget.left).toBe(10);
    await inTenant(a.tenantId, 'update tenant.file_objects set deleted_at = now() where id = $1', [
      storedLogo,
    ]);
    expect(await load({ kind: 'logo', logoFileId: storedLogo })).toBeNull();
  });
});
