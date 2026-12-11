// The print permission matrix of part 10A (docs/design/part-10.md section 5, T10A, "K2 cases";
// 2.15, 2.16, 2.17; KPI K2 beside the frozen `../contract/matrix.test.ts`). Every case of
// `part-10a-oracle.ts` builds a document for one person on both storage settings: a template of
// the person's resolved configuration (built here for the call, hidden fields left out as
// configuration.md §5 resolves them), their policy by `buildAccessPolicy` and their record store,
// and what the document shows must be what the reference model expects:
// - preview HTML: `buildPrint`, and the procedure `print.preview` with the same access;
// - PDF text: `buildPrint`, then `renderPdf` of the fake renderer, read back by `readFakePdfs`;
// - print.value: a formula over the field; print.lines: a column of the field on a line type with
//   the same rules; print.image: an image of an attachment field, from the local object store;
// - strict: every template built with `strict`.
// Records are made and files claimed through a `systemPolicy()` store (tests may); file rows and
// scan verdicts are written as the upload and the scanner leave them.
import { Buffer } from 'node:buffer';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import {
  createRecordStore,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../../server/src/adapters/object-store.ts';
import { readFakePdfs, renderPdf } from '../../../server/src/adapters/pdf.ts';
import {
  type BuildPrintInput,
  buildPrint,
  PrintRenderError,
  PrintStrictError,
} from '../../../server/src/print/index.ts';
import { print } from '../../../server/src/procedures/print.ts';
import { png } from '../../../server/test/branding/images.ts';
import { useLocalStore } from '../../../server/test/files/support.ts';
import { buildAccessPolicy, GRANT_KEYS, type RoleDef } from '../../src/index.ts';
import { actorOf, OTHER, STORAGES, USER } from '../contract/support.ts';
import {
  FIELD_MODES,
  type Fixture,
  fieldOf,
  fixtureOf,
  formulaText,
  type KeyValues,
  type Outcome,
  PATHS,
  PHOTO_FILES,
  type PrintTypes,
  part10aCases,
  part10aSchema,
  READ_RULES,
  type Storage,
  TEMPLATE_NAMES,
  TEMPLATES,
  type TemplateBlock,
  type TemplateName,
  typesIn,
} from './part-10a-oracle.ts';

const SCHEMA = part10aSchema();
/** The tenant's features a print template needs. */
const FEATURES = ['print.templates'];
/** The bytes of the files of `photo`, by `PHOTO_FILES`: two different PNGs, per storage. */
const PHOTO_BYTES: Record<Storage, Record<(typeof PHOTO_FILES)[number], Buffer>> = {
  json: { clean: png(5, 5), infected: png(6, 6) },
  table: { clean: png(7, 7), infected: png(8, 8) },
};
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const fixtureFor = (storage: Storage): Fixture =>
  fixtureOf(storage, {
    clean: b64(PHOTO_BYTES[storage].clean),
    infected: b64(PHOTO_BYTES[storage].infected),
  });

const valuesOf = (type: RecordTypeDef, values: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(type, k), v])) as Values;

it('the matrix of part 10A has at least 60 cases on each storage setting (design part 10, section 5)', () => {
  const product = READ_RULES.length * FIELD_MODES.length * PATHS.length;
  let total = 0;
  for (const storage of STORAGES) {
    const n = part10aCases(typesIn(SCHEMA, storage), storage, fixtureFor(storage)).length;
    expect(n).toBe(product);
    expect(n).toBeGreaterThanOrEqual(60);
    total += n;
  }
  expect(total).toBe(144);
});

// The local object store and the fake renderer, each on a folder of its own for this file.
let fakeDir: string;
beforeAll(() => {
  useLocalStore();
  fakeDir = mkdtempSync(join(tmpdir(), 'erp-part10a-pdf-'));
  vi.stubEnv('PDF_RENDERER_URL', '');
  vi.stubEnv('FAKE_PDF_DIR', fakeDir);
});
afterAll(() => {
  vi.unstubAllEnvs();
});

/** A block node of `type` (version 1). */
const node = (
  type: string,
  settings: Record<string, unknown>,
  slots?: Record<string, unknown>,
) => ({
  id: newId(),
  type,
  v: 1,
  settings,
  ...(slots ? { slots } : {}),
});

/** The block of the oracle's description, with field ids of `types`. */
function blockOf(types: PrintTypes, b: TemplateBlock) {
  const { printed, line } = types;
  switch (b.type) {
    case 'print.field':
      return node('print.field', { fieldId: fieldOf(printed, b.field) });
    case 'print.value':
      return node('print.value', { formula: formulaText(b), label: { en: 'Formula' } });
    case 'print.image':
      return node('print.image', {
        source: { kind: 'field', fieldId: fieldOf(printed, b.field), index: b.index },
      });
    case 'print.lines':
      return node('print.lines', {
        typeId: line.id,
        refFieldId: fieldOf(line, b.refField),
        columns: b.columns.map((k) => ({ key: k, fieldId: fieldOf(line, k) })),
        sort: b.sort.map((k) => ({ field: fieldOf(line, k), dir: 'asc' })),
        maxRows: 50,
      });
  }
}

/** A template page: root `print.document` of the printed type with the template's blocks. */
const pageOf = (types: PrintTypes, id: string, name: TemplateName) => ({
  id,
  key: `x_part10a_${name.replaceAll(' ', '_')}`,
  title: { en: `Part 10A ${name}` },
  params: [{ name: 'id', type: 'id', required: true }],
  vars: [],
  root: node(
    'print.document',
    { typeId: types.printed.id },
    { header: [], body: TEMPLATES[name].map((b) => blockOf(types, b)), footer: [] },
  ),
});

/**
 * The person's resolved configuration for one role: the pages, and the two types with the fields
 * the role does not hide, read-only ones marked (configuration.md §5.8).
 */
function configOf(types: PrintTypes, role: RoleDef, pages: ReturnType<typeof pageOf>[]) {
  const typeOf = (type: RecordTypeDef) => {
    const rule = role.rules[type.id] ?? {};
    const mode = (id: string) => rule.fields?.[id];
    return {
      id: type.id,
      key: type.key,
      name: { en: type.key },
      storage: type.storage,
      ...(type.table ? { table: type.table } : {}),
      labelFieldId: type.labelFieldId,
      fields: type.fields
        .filter((f) => mode(f.id) !== 'hidden')
        .map((f, order) => ({
          ...f,
          typeId: type.id,
          name: { en: f.key },
          order,
          readonly: mode(f.id) === 'readonly',
        })),
      access: {
        read: { allow: rule.read?.allow === true },
        create: { allow: false },
        update: { allow: false },
        delete: { allow: false },
      },
    };
  };
  return {
    recordTypes: [typeOf(types.printed), typeOf(types.line)],
    navigation: [],
    pages,
    roles: [],
    heldRoleIds: [role.id],
    grants: Object.fromEntries(GRANT_KEYS.map((k) => [k, false])),
  } as unknown as BuildPrintInput['access']['config'];
}

describe.each(STORAGES)('permission matrix of part 10A on %s storage', (storage) => {
  const types = typesIn(SCHEMA, storage);
  const fixture = fixtureFor(storage);
  const cases = part10aCases(types, storage, fixture);
  const pageIds = Object.fromEntries(TEMPLATE_NAMES.map((n) => [n, newId()])) as Record<
    TemplateName,
    string
  >;
  const pages = TEMPLATE_NAMES.map((n) => pageOf(types, pageIds[n], n));
  let tenant: TestTenant;
  let db: TenantDb;
  let printedRow: RecordRow;

  const sys = (): RecordStore =>
    createRecordStore({ db, schema: SCHEMA, policy: systemPolicy(), actor: actorOf(OTHER) });
  /** Runs `sql` as the table owner, under the tenant's row security. */
  const asOwner = (sql: string, params: unknown[]) =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(sql, params);
      await c.query('commit');
    });
  /** An attachment uploaded by OTHER and scanned clean: its row and its bytes. */
  async function upload(bytes: Uint8Array): Promise<string> {
    const id = newId();
    const store = objectStore();
    if (!store) throw new Error('no object store');
    await store.write({ tenantId: tenant.tenantId, fileId: id, contentType: 'image/png', bytes });
    await asOwner(
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
       values ($1::uuid, $2::uuid, 'attachment', $3, 'image/png', $4, 'clean', $5::uuid)`,
      [tenant.tenantId, id, `photo ${id}.png`, bytes.byteLength, OTHER],
    );
    return id;
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const files: string[] = [];
    for (const f of PHOTO_FILES) files.push(await upload(PHOTO_BYTES[storage][f]));
    printedRow = await sys().create(types.printed.id, {
      values: valuesOf(types.printed, { ...fixture.printed, photo: files }),
    });
    // Scanned after it was attached: the scan found something in every file but the clean one.
    for (const [i, f] of PHOTO_FILES.entries()) {
      if (f === 'clean') continue;
      await asOwner(`update tenant.file_objects set status = 'infected' where id = $1::uuid`, [
        files[i],
      ]);
    }
    const other = await sys().create(types.printed.id, {
      values: valuesOf(types.printed, fixture.other),
    });
    for (const l of fixture.lines) {
      await sys().create(types.line.id, {
        values: valuesOf(types.line, {
          ...(l.values as KeyValues),
          parent: l.ofPrinted ? printedRow.id : other.id,
        }),
      });
    }
  }, 120_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** The person of a case: their access as `buildPrint` takes it, and their store. */
  function personOf(roles: RoleDef[]) {
    const [role] = roles;
    if (!role) throw new Error('a case without a role');
    const policy = buildAccessPolicy(roles, { id: USER });
    const store = createRecordStore({ db, schema: SCHEMA, policy, actor: actorOf(USER) });
    const config = configOf(types, role, pages);
    return { access: { config, schema: SCHEMA, policy, features: FEATURES }, store };
  }

  /** `print.preview` called with the person's access, as the request path gives it. */
  function preview(person: ReturnType<typeof personOf>, pageId: string) {
    const context = {
      requestId: `part-10a-${newId()}`,
      scope: 'tenant',
      host: 'part10a.erp.test',
      tenant: {
        id: tenant.tenantId,
        name: 'Part 10A',
        subdomain: 'part10a',
        host: 'part10a.erp.test',
        databaseId: 'unused',
        region: 'unused',
        branding: {},
      },
      user: { id: USER, email: 'person@example.test', name: 'Person' },
      actor: actorOf(USER),
      headers: new Headers(),
      auth: undefined,
      features: FEATURES,
      limits: {},
      db,
      session: { user: { id: USER } },
      runtime: { features: FEATURES },
      config: person.access.config,
      schema: SCHEMA,
      policy: person.access.policy,
      store: person.store,
      configVersion: 1,
      grants: person.access.config.grants,
    };
    const call = print.preview.callable({ context } as unknown as Parameters<
      typeof print.preview.callable
    >[0]);
    return call({ pageId, recordId: printedRow.id });
  }

  /** The texts the oracle names are in `html`, and the blank ones are not. */
  function expectShows(
    html: string,
    outcome: Extract<Outcome, { kind: 'printed' }>,
    where: string,
  ) {
    expect(html.length, where).toBeGreaterThan(0);
    for (const text of outcome.shown) expect(html, `${where} shows ${text}`).toContain(text);
    for (const text of outcome.blank) expect(html, `${where} hides ${text}`).not.toContain(text);
  }

  for (const c of cases) {
    it(c.title, async () => {
      expect.hasAssertions();
      const person = personOf(c.roles);
      for (const b of c.builds) {
        const pageId = pageIds[b.template];
        const where = `${b.template}${b.strict ? ' (strict)' : ''}`;
        const run = () =>
          buildPrint({
            access: person.access,
            store: person.store,
            db,
            tenantId: tenant.tenantId,
            userId: USER,
            pageId,
            recordId: printedRow.id,
            lang: 'en',
            timeZone: 'UTC',
            root: 'print.document',
            strict: b.strict,
          });
        const kept = readFakePdfs().length;
        const outcome = b.outcome;
        if (b.strict && c.mode === 'hidden' && outcome.kind !== 'record missing') {
          // Every template reads the moded field, so strict refuses each readable record with
          // `print_hidden_field` (design 2.17), for the image too, before any print_image_missing.
          expect(outcome, `${where}: the oracle refuses`).toMatchObject({
            kind: 'refused',
            code: 'print_hidden_field',
          });
        }

        if (outcome.kind === 'record missing') {
          const error = await run().then(
            () => 'a document was built',
            (e: unknown) => e,
          );
          expect(error, where).toBeInstanceOf(PrintRenderError);
          expect((error as PrintRenderError).code, where).toBe('print_record_missing');
          if (c.path === 'PDF text') expect(readFakePdfs().length, where).toBe(kept);
          if (c.path === 'preview HTML') {
            await expect(preview(person, pageId), where).rejects.toMatchObject({
              code: 'NOT_FOUND',
            });
          }
          continue;
        }

        if (outcome.kind === 'refused') {
          const error = await run().then(
            () => 'a document was built',
            (e: unknown) => e,
          );
          expect(error, where).toBeInstanceOf(PrintStrictError);
          const { code, fieldIds } = error as PrintStrictError;
          if (c.mode === 'hidden') expect(code, where).toBe('print_hidden_field');
          expect({ code, fieldIds }, where).toEqual({
            code: outcome.code,
            fieldIds: outcome.fieldIds,
          });
          continue;
        }

        const built = await run();
        expect(built.usedFieldIds, `${where} used fields`).toEqual(outcome.used);
        expect(built.hiddenFieldIds, `${where} hidden fields`).toEqual(outcome.hidden);
        const document = built.document;
        if (!document) throw new Error(`${where}: no document`);
        if (c.path === 'PDF text') {
          const rendered = await renderPdf({ document });
          expect(Buffer.from(rendered.pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
          const all = readFakePdfs();
          expect(all.length, where).toBe(kept + 1);
          expectShows(all.at(-1)?.html ?? '', outcome, `${where}, PDF`);
        } else {
          expectShows(document.html, outcome, where);
        }
        if (c.path === 'preview HTML') {
          const answer = await preview(person, pageId);
          expectShows(answer.html, outcome, `${where}, print.preview`);
        }
      }
    });
  }
});
