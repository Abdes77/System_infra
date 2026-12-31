// Shared by access-rules.spec.ts and a11y/access.spec.ts: a unit field on deals of `nordic`,
// published through the API, and three units (two at the top, one below the first). The returned
// `restore` rolls the publish back.
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { type ApiSession, apiSignIn, tenantHost, unique } from './helpers';

export const NORDIC = tenantHost('nordic');

const DEAL = '0190f200-0000-7000-8000-000000000103';
const PAGES = {
  list: '0190f200-0000-7000-8000-00000000300c',
  detail: '0190f200-0000-7000-8000-00000000300d',
  create: '0190f200-0000-7000-8000-00000000300f',
};

type Unit = { id: string; version: number; name: { en: string }; parentId: string | null };
// biome-ignore lint/suspicious/noExplicitAny: a configuration object is edited as plain JSON
type Json = any;

async function ok(admin: ApiSession, procedure: string, input: unknown = {}): Promise<Json> {
  const r = await admin.call(procedure, input);
  expect(r.status, `${procedure}: ${JSON.stringify(r.data)}`).toBe(200);
  return r.data;
}

export interface UnitSetup {
  pages: typeof PAGES;
  fieldId: string;
  /** The unit below `top`. */
  lower: Unit;
  top: Unit;
  archive(unit: Unit): Promise<void>;
  restore(): Promise<void>;
}

export async function unitSetup(): Promise<UnitSetup> {
  const admin = await apiSignIn('admin@nordic.test', NORDIC);
  const unit = (name: string, parentId: string | null): Promise<Unit> =>
    ok(admin, 'org.unitSave', { parentId, kind: 'team', name: { en: unique(name) } });
  const top = await unit('North', null);
  const lower = await unit('Harbour', top.id);
  await unit('South', null);

  let start = await ok(admin, 'builder.draftGet');
  if (start.draft.open) {
    await ok(admin, 'builder.draftDiscard', { expectedRev: start.draft.rev });
    start = await ok(admin, 'builder.draftGet');
  }
  const before = (await ok(admin, 'builder.versions')).versions[0]?.version as number;
  const objects: Json[] = start.layers.flatMap((l: Json) => l.doc.objects);
  const body = (id: string) => structuredClone(objects.find((o) => o.id === id).body);
  const fieldId = randomUUID();
  const [list, detail, create] = [body(PAGES.list), body(PAGES.detail), body(PAGES.create)];
  list.root.settings.columns.splice(1, 0, { field: fieldId });
  list.root.settings.userFilter = true;
  detail.root.slots.details[0].settings.sections[0].fields.push(fieldId);
  create.root.settings.sections[0].fields.push(fieldId);
  const applied = await ok(admin, 'builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [
      {
        op: 'add',
        object: {
          id: fieldId,
          kind: 'field',
          key: `x_${unique('unit').replaceAll('-', '_')}`,
          body: { typeId: DEAL, name: { en: 'Unit' }, type: 'orgUnit', order: 900 },
        },
      },
      { op: 'update', id: PAGES.list, body: list },
      { op: 'update', id: PAGES.detail, body: detail },
      { op: 'update', id: PAGES.create, body: create },
    ],
  });
  await ok(admin, 'builder.publish', {
    baseVersion: start.draft.baseVersion,
    expectedRev: applied.rev,
  });

  return {
    pages: PAGES,
    fieldId,
    top,
    lower,
    archive: async (u) => {
      await ok(admin, 'org.unitSave', {
        id: u.id,
        parentId: u.parentId,
        kind: 'team',
        name: u.name,
        archived: true,
        version: u.version,
      });
    },
    restore: async () => {
      await ok(admin, 'builder.rollback', { toVersion: before });
    },
  };
}
