// `strict` (step T10AS16; design part 10, 2.15 and 10.1): a strict build refuses with
// `PrintStrictError` `print_hidden_field` and the hidden ids when the template reads any field the
// person may not see, whether through a field, a formula, a list column, a list's filter field or
// an image field; the check comes before images, so a hidden image field is never
// `print_image_missing`. A read-only field prints; a template without hidden fields builds.
import { Buffer } from 'node:buffer';
import type { BlockNode, ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPrint, PrintStrictError } from '../../src/print/index.ts';
import { png } from '../branding/images.ts';
import { useLocalStore } from '../files/support.ts';
import { AMOUNT, DEAL, NAME, PROBABILITY, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  attachmentOf,
  dealField,
  IMAGE_FIELD,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  SECRET_IMAGE,
} from './support.ts';

const PARENT = newId();
/** Reads deals; never sees PARENT or SECRET_IMAGE; NAME is read-only to them. */
const STRICT_ROLE = newId();
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>');

const allow = { allow: true };
const strictRole = {
  id: STRICT_ROLE,
  kind: 'role',
  key: 'x_print_strict',
  rev: 1,
  body: {
    name: { en: 'Strict' },
    grants: {},
    rules: {
      [DEAL]: {
        read: allow,
        update: allow,
        fields: { [PARENT]: 'hidden', [SECRET_IMAGE]: 'hidden', [NAME]: 'readonly' },
      },
    },
  },
} as ConfigObject;

const PAGES = {
  field: newId(),
  formula: newId(),
  column: newId(),
  filter: newId(),
  secretImage: newId(),
  image: newId(),
  readOnly: newId(),
} as const;

const doc = (...body: BlockNode[]) =>
  printBlock('print.document', { typeId: DEAL }, { header: [], body, footer: [] });
const lines = (fieldId: string) =>
  printBlock('print.lines', {
    typeId: DEAL,
    refFieldId: PARENT,
    columns: [{ key: 'c', fieldId }],
  });
const image = (fieldId: string) =>
  printBlock('print.image', { source: { kind: 'field', fieldId, index: 0 } });

let ws: PrintWorkspace;
let dir: string;
let deal: RecordRow;
type As = Awaited<ReturnType<typeof accessOf>>;
let admin: As;
let limited: As;
let strictMember: As;

const build = (as: As, pageId: string, strict = true) =>
  buildPrint({
    access: as.access,
    store: as.store,
    db: ws.db,
    tenantId: ws.tenantId,
    pageId,
    recordId: deal.id,
    lang: 'en',
    timeZone: 'UTC',
    strict,
    root: 'print.document',
  });

const refusal = (code: string, fieldIds: string[]) => ({
  name: 'PrintStrictError',
  code,
  fieldIds,
});

beforeAll(async () => {
  dir = useLocalStore();
  ws = await printWorkspace([
    dealField(PARENT, 'x_parent', { type: 'reference', targetTypeId: DEAL, onDelete: 'clear' }),
    strictRole,
    pageWithRoot(
      PAGES.field,
      'x_strict_field',
      doc(printBlock('print.field', { fieldId: AMOUNT })),
    ),
    pageWithRoot(
      PAGES.formula,
      'x_strict_formula',
      doc(printBlock('print.value', { formula: 'amount * 2' })),
    ),
    pageWithRoot(PAGES.column, 'x_strict_column', doc(lines(AMOUNT))),
    pageWithRoot(PAGES.filter, 'x_strict_filter', doc(lines(NAME))),
    pageWithRoot(PAGES.secretImage, 'x_strict_secret', doc(image(SECRET_IMAGE))),
    pageWithRoot(PAGES.image, 'x_strict_image', doc(image(IMAGE_FIELD))),
    pageWithRoot(
      PAGES.readOnly,
      'x_strict_readonly',
      doc(
        printBlock('print.field', { fieldId: NAME }),
        printBlock('print.field', { fieldId: PROBABILITY }),
      ),
    ),
  ]);
  const adminId = ws.members.admin.userId;
  const secret = await attachmentOf(ws.tenantId, adminId, png(6, 6), 'image/png');
  const svg = await attachmentOf(ws.tenantId, adminId, SVG, 'image/png');
  admin = await accessOf(ws, adminId);
  deal = await admin.store.create(DEAL, {
    values: {
      [NAME]: 'Strict deal',
      [STAGE]: 'lead',
      [PROBABILITY]: 40,
      [AMOUNT]: { amount: 424242, currency: 'EUR' },
      [SECRET_IMAGE]: [secret],
      [IMAGE_FIELD]: [svg],
    },
  });
  await admin.store.create(DEAL, {
    values: { [NAME]: 'Strict child', [STAGE]: 'lead', [PARENT]: deal.id },
  });
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'print-strict-seed' },
    ws.mover.userId,
    [STRICT_ROLE],
  );
  limited = await accessOf(ws, ws.members.limited.userId);
  strictMember = await accessOf(ws, ws.mover.userId);
  vi.unstubAllEnvs();
}, 180_000);

/** The local object store of `beforeAll`: the bytes written there stay readable. */
beforeEach(() => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_SCAN', 'eicar');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', dir);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('strict: print_hidden_field with the hidden ids', () => {
  it('from a field', async () => {
    const refused = build(limited, PAGES.field);
    await expect(refused).rejects.toBeInstanceOf(PrintStrictError);
    await expect(refused).rejects.toMatchObject(refusal('print_hidden_field', [AMOUNT]));
    // Without strict the field prints blank and the id is reported.
    const built = await build(limited, PAGES.field, false);
    expect(built.hiddenFieldIds).toEqual([AMOUNT]);
    expect(built.document?.html).not.toContain('4,242.42');
  });

  it('from a formula', async () => {
    await expect(build(limited, PAGES.formula)).rejects.toMatchObject(
      refusal('print_hidden_field', [AMOUNT]),
    );
  });

  it('from a list column', async () => {
    await expect(build(limited, PAGES.column)).rejects.toMatchObject(
      refusal('print_hidden_field', [AMOUNT]),
    );
  });

  it("from a list's filter field", async () => {
    await expect(build(strictMember, PAGES.filter)).rejects.toMatchObject(
      refusal('print_hidden_field', [PARENT]),
    );
  });

  it('from an image field, before images: never print_image_missing', async () => {
    await expect(build(strictMember, PAGES.secretImage)).rejects.toMatchObject(
      refusal('print_hidden_field', [SECRET_IMAGE]),
    );
    // The same template for someone who sees the field inlines the image.
    const built = await build(admin, PAGES.secretImage);
    expect(built.document?.html).toContain('data:image/png;base64,');
  });
});

describe('strict: images and fields that print', () => {
  it('gives print_image_missing for a refused image of a visible field', async () => {
    await expect(build(admin, PAGES.image)).rejects.toMatchObject(
      refusal('print_image_missing', [IMAGE_FIELD]),
    );
    // Without strict the image prints as an empty frame.
    const built = await build(admin, PAGES.image, false);
    expect(built.document?.html).not.toContain('data:image');
  });

  it('prints a read-only field', async () => {
    const built = await build(strictMember, PAGES.readOnly);
    expect(built.hiddenFieldIds).toEqual([]);
    expect(built.document?.html).toContain('Strict deal');
  });

  it('does not throw without hidden fields', async () => {
    for (const pageId of [PAGES.field, PAGES.formula, PAGES.column, PAGES.filter]) {
      const built = await build(admin, pageId);
      expect(built.hiddenFieldIds).toEqual([]);
    }
    const built = await build(admin, PAGES.field);
    expect(built.document?.html).toContain('4,242.42');
  });
});
