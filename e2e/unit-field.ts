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

export const COMPANY_TYPE = '0190f200-0000-7000-8000-000000000101';

export interface ReachSetup {
  admin: ApiSession;
  /** A role without any rule. */
  role: { id: string; name: string };
  /** A role whose rule for changing contacts no choice of the editor stands for. */
  kept: { id: string; name: string; typeId: string; rule: unknown };
  unitFieldId: string;
  /** The role as the draft holds it. */
  roleBody(id: string): Promise<Json>;
  restore(): Promise<void>;
}

/**
 * For the role editor (TUI02S07b): a unit field on companies and two roles, in the draft, which is
 * published with `publish`. `restore` drops the draft and rolls the publish back.
 */
export async function reachSetup(publish: boolean): Promise<ReachSetup> {
  const admin = await apiSignIn('admin@nordic.test', NORDIC);
  let start = await ok(admin, 'builder.draftGet');
  if (start.draft.open) {
    await ok(admin, 'builder.draftDiscard', { expectedRev: start.draft.rev });
    start = await ok(admin, 'builder.draftGet');
  }
  const before = (await ok(admin, 'builder.versions')).versions[0]?.version as number;
  const objects: Json[] = start.layers.flatMap((l: Json) => l.doc.objects);
  const contact = objects.find((o) => o.kind === 'record_type' && o.key === 'contact');
  const company = objects.find(
    (o) =>
      o.kind === 'field' &&
      o.body.typeId === contact.id &&
      o.body.type === 'reference' &&
      o.body.targetTypeId === COMPANY_TYPE,
  );
  const unitFieldId = randomUUID();
  const roleName = unique('Reach');
  const keptName = unique('Kept');
  const rule = { allow: true, via: [{ field: company.id, action: 'update' }] };
  const role = (name: string, rules: Json) => ({
    op: 'add',
    object: {
      id: randomUUID(),
      kind: 'role',
      key: `x_${name.replaceAll('-', '_').toLowerCase()}`,
      body: { name: { en: name }, grants: {}, rules },
    },
  });
  const plain = role(roleName, {});
  const holding = role(keptName, { [contact.id]: { update: rule } });
  const applied = await ok(admin, 'builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [
      {
        op: 'add',
        object: {
          id: unitFieldId,
          kind: 'field',
          key: `x_${unique('unit').replaceAll('-', '_')}`,
          body: { typeId: COMPANY_TYPE, name: { en: 'Branch' }, type: 'orgUnit', order: 900 },
        },
      },
      plain,
      holding,
    ],
  });
  if (publish) {
    await ok(admin, 'builder.publish', {
      baseVersion: start.draft.baseVersion,
      expectedRev: applied.rev,
    });
  }
  return {
    admin,
    role: { id: plain.object.id, name: roleName },
    kept: { id: holding.object.id, name: keptName, typeId: contact.id, rule },
    unitFieldId,
    roleBody: async (id) => {
      const { draft } = await ok(admin, 'builder.draftGet');
      return draft.doc.objects.find((o: Json) => o.id === id)?.body;
    },
    restore: async () => {
      const { draft } = await ok(admin, 'builder.draftGet');
      if (draft.open) await ok(admin, 'builder.draftDiscard', { expectedRev: draft.rev });
      const latest = (await ok(admin, 'builder.versions')).versions[0]?.version as number;
      if (latest > before) await ok(admin, 'builder.rollback', { toVersion: before });
    },
  };
}

/** The phone of a company, in the template. */
export const COMPANY_PHONE = '0190f200-0000-7000-8000-000000011103';

/** Gives a field these tags in the draft (TUI02S08a); nothing is published. */
export async function tagField(admin: ApiSession, fieldId: string, tags: string[]): Promise<void> {
  const { draft, layers } = await ok(admin, 'builder.draftGet');
  const own = draft.doc?.objects.find((o: Json) => o.id === fieldId && o.body);
  const field =
    own ?? layers.flatMap((l: Json) => l.doc.objects).find((o: Json) => o.id === fieldId);
  await ok(admin, 'builder.draftApply', {
    expectedRev: draft.rev,
    ops: [{ op: 'update', id: fieldId, body: { ...field.body, tags } }],
  });
}
