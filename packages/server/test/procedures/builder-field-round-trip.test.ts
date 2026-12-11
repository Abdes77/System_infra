// TPERFS01 (QPERF.1): through the API, a field read with `builder.draftGet` and written back
// unchanged with `builder.draftApply` is stored exactly as it was, whatever its type and settings:
// for every field type, with every setting the type accepts (`unique`, `onDelete` and
// `autoNumber` included), `draftApply` (add) → `draftGet` → `draftApply` (update with the body
// read) → `draftGet` → `publish` keeps the body, the published version holds it and
// `toSchemaView` hands its settings to the record store. The same for a field of the CRM template
// (an `update` of an object live below: a patch entry in storage 2), each setting set and then
// removed. The tenant is in storage 2 and has the feature `access.rules`, which an `orgUnit` field needs.
import { effectiveConfig, type FieldBody, toSchemaView } from '@erp/config';
import { getPublished, loadConfigInput } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache } from '@erp/permissions/server';
import { FIELD_TYPE_KEYS, type FieldTypeKey } from '@erp/records/model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  type Workspace,
} from './support.ts';

const COMPANY_FIELD = objectOf('field', 'company', DEAL).id;

interface Entry {
  id: string;
  kind: string;
  key: string;
  body?: unknown;
  patch?: unknown;
}
interface View {
  open: boolean;
  baseVersion: number;
  rev: number;
  doc: { objects: Entry[] };
  issues: unknown[];
}

let ws: Workspace;
let app: ReturnType<typeof testApp>;

async function call(m: Member, procedure: string, input?: unknown) {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
}
const admin = () => ws.members.admin;
/**
 * The draft as last seen (read with `draftGet` or answered by `draftApply`), so that a write needs
 * no extra `draftGet` for its `expectedRev`; null after a publish.
 */
let last: View | null = null;
const draft = async () => {
  last = ((await call(admin(), 'builder.draftGet')).data as { draft: View }).draft;
  return last;
};
const apply = async (ops: unknown[]) => {
  const before = last ?? (await draft());
  const res = await call(admin(), 'builder.draftApply', { expectedRev: before.rev, ops });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect((res.data as View).issues, JSON.stringify(res.data)).toEqual([]);
  last = res.data as View;
};
const publish = async () => {
  const view = last ?? (await draft());
  last = null;
  const res = await call(admin(), 'builder.publish', {
    baseVersion: view.baseVersion,
    expectedRev: view.rev,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
};
const bodyIn = (view: View, id: string) => view.doc.objects.find((o) => o.id === id)?.body;
/**
 * The body `draftGet` shows for an object: its draft entry's, else (no entry: an override equal to
 * the body below is absent, §6.2) the one of the template layers.
 */
async function shown(id: string): Promise<{ entry: boolean; body: unknown }> {
  const res = await call(admin(), 'builder.draftGet');
  const { draft: view, layers } = res.data as { draft: View; layers: { doc: View['doc'] }[] };
  last = view;
  const own = view.doc.objects.find((o) => o.id === id);
  if (own) return { entry: true, body: own.body };
  const below = layers.flatMap((l) => l.doc.objects).filter((o) => o.id === id);
  return { entry: false, body: below.at(-1)?.body };
}
/** The published field as the record store takes it. */
async function schemaField(id: string) {
  const schema = toSchemaView(effectiveConfig(await loadConfigInput(ws.tenantId)));
  return schema.types.find((t) => t.id === DEAL)?.fields.find((f) => f.id === id);
}
/** The `FieldDef` of `toSchemaView` for a body (configuration.md §3.6). */
const defOf = (id: string, key: string, body: FieldBody) => {
  const { typeId: _t, name: _n, order: _o, options, ...rest } = body;
  return { id, key, ...rest, ...(options ? { options: options.map((o) => ({ id: o.id })) } : {}) };
};

const UNIQUE_TYPES = new Set<FieldTypeKey>([
  'text',
  'number',
  'date',
  'email',
  'phone',
  'url',
  'reference',
]);
/**
 * The bodies of a field of `type` with every setting the type accepts; where two settings
 * exclude each other (`unique` and `autoNumber` on `text`), one body for each.
 */
function bodiesOf(type: FieldTypeKey): FieldBody[] {
  const base: FieldBody = {
    typeId: DEAL,
    type,
    name: { en: `A ${type}`, fr: `Un ${type}` },
    order: 500,
    required: true,
    indexed: true,
  };
  if (type === 'choice' || type === 'multiChoice') {
    base.options = [
      { id: 'open', label: { en: 'Open', fr: 'Ouvert' } },
      { id: 'won', label: { en: 'Won' } },
    ];
  }
  if (type === 'reference' || type === 'multiReference') {
    base.targetTypeId = COMPANY;
    base.onDelete = type === 'reference' ? 'block' : 'cascade';
  }
  if (type === 'orgUnit') base.orgUnitDefault = 'creator';
  const out: FieldBody[] = [];
  if (UNIQUE_TYPES.has(type)) out.push({ ...base, unique: true });
  if (type === 'text') out.push({ ...base, autoNumber: { prefix: 'DL-', digits: 6 } });
  if (out.length === 0) out.push(base);
  return out;
}

beforeAll(async () => {
  ws = await crmWorkspace();
  // Storage 2, where an `update` of a template field is stored as a patch entry (§6.2).
  await toRows(ws.db);
  expect(await storageOf(ws.db)).toBe(2);
  await overrideFeatures(ws.tenantId, { 'access.rules': true });
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
}, 120_000);
afterAll(async () => {
  const d = await draft();
  if (d.open) await call(admin(), 'builder.draftDiscard', { expectedRev: d.rev });
});

describe('a field of the tenant, through draftGet and draftApply', () => {
  it.each(FIELD_TYPE_KEYS)(
    '%s keeps every setting',
    async (type) => {
      for (const [i, body] of bodiesOf(type).entries()) {
        const id = newId();
        const key = `x_${type.toLowerCase()}_${i}`;
        await apply([{ op: 'add', object: { id, kind: 'field', key, body } }]);
        const read = bodyIn(await draft(), id);
        expect(read).toEqual(body);
        await apply([{ op: 'update', id, body: read }]);
        expect(bodyIn(await draft(), id)).toEqual(body);
        await publish();
        const stored = await getPublished(ws.db);
        const objects = (stored?.doc as { objects: Entry[] } | undefined)?.objects ?? [];
        expect(objects.find((o) => o.id === id)?.body).toEqual(body);
        expect(await schemaField(id)).toEqual(defOf(id, key, body));
      }
    },
    30_000,
  );
});

describe('a field of the CRM template (a patch entry)', () => {
  const name = objectOf('field', 'name', DEAL);
  const company = objectOf('field', 'company', DEAL);
  /** [what, the field, its body with the setting]. */
  const SETTINGS: [string, typeof name, FieldBody][] = [
    ['unique', name, { ...(name.body as FieldBody), unique: true }],
    ['autoNumber', name, { ...(name.body as FieldBody), autoNumber: { prefix: 'D-', digits: 4 } }],
    ['indexed', name, { ...(name.body as FieldBody), indexed: true }],
    ['required false', name, { ...(name.body as FieldBody), required: false }],
    ['onDelete', company, { ...(company.body as FieldBody), onDelete: 'clear' }],
    ['unique on a reference', company, { ...(company.body as FieldBody), unique: true }],
    [
      'every setting at once',
      company,
      { ...(company.body as FieldBody), unique: true, onDelete: 'block', indexed: true },
    ],
  ];

  it('sets and removes each setting of a template field', async () => {
    expect([NAME, COMPANY_FIELD]).toEqual([name.id, company.id]);
    for (const [what, field, body] of SETTINGS) {
      const below = field.body as FieldBody;
      for (const [step, want] of [
        ['set', body],
        ['removed', below],
      ] as const) {
        const label = `${what}, ${step}`;
        await apply([{ op: 'update', id: field.id, body: want }]);
        const read = await shown(field.id);
        expect(read, label).toEqual({ entry: step === 'set', body: want });
        await apply([{ op: 'update', id: field.id, body: read.body }]);
        expect(await shown(field.id), label).toEqual(read);
        await publish();
        const stored = await getPublished(ws.db);
        const entry = ((stored?.doc as { objects: Entry[] } | undefined)?.objects ?? []).find(
          (o) => o.id === field.id,
        );
        // Storage 2 keeps the tenant's change as a patch; with none left the entry is gone.
        if (step === 'set') expect(entry?.patch, label).toBeDefined();
        else expect(entry, label).toBeUndefined();
        const live = effectiveConfig(await loadConfigInput(ws.tenantId)).objects.find(
          (o) => o.id === field.id,
        );
        expect(live?.body, label).toEqual(want);
        expect(await schemaField(field.id), label).toEqual(defOf(field.id, field.key, want));
      }
    }
  }, 60_000);
});
