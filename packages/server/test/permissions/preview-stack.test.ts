// K2 case 4 (design part 4, 2.9 and section 5; configuration.md §8.3): a user who may only edit
// pages previews the published configuration with the draft's pages and navigation items laid
// over it. The draft's roles, record types and fields are not in that preview, including a field
// removed from the published configuration and added again in the draft under its old id, whose
// old values stay hidden. The preview of a holder of `config.publish` draws the whole draft, and
// reads and writes records with the published record types and fields too. Every preview is read-only, unless the header is `live` and the user
// holds `config.publish`. A draft page that names draft-only roles, record types and fields
// answers without a server error.
import { newId } from '@erp/db/id';
import type { Grants } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEAL, type Member, NAME, objectOf, ROLE_IDS, STAGE } from '../procedures/support.ts';
import { type GrantWorkspace, grantWorkspace, type View } from './support.ts';

const READ_ONLY = { 'x-config-preview': '1' };
const LIVE = { 'x-config-preview': 'live' };
const PREVIEWS = [READ_ONLY, LIVE];
const SECRET = `old-secret-${newId()}`;
const actor = { userId: null, staffId: null, requestId: 'preview-stack-test' };

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Resolved {
  grants: Grants;
  pages: { id: string }[];
  navigation: { id: string; children: unknown[] }[];
  roles: { id: string }[];
  recordTypes: { id: string; fields: { id: string }[] }[];
}

let g: GrantWorkspace;
const admin = () => g.ws.members.admin;
const editor = () => g.ws.mover;

/** Applies operations to the draft as the admin; with `publish`, publishes it. */
async function adminApply(ops: unknown[], publish = false): Promise<View> {
  const d = await g.draft();
  const applied = await g.call(admin(), 'builder.draftApply', { expectedRev: d.rev, ops });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const view = applied.data as View;
  if (publish) {
    const res = await g.call(admin(), 'builder.publish', {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }
  return view;
}

const text = (n: string) => ({ id: newId(), type: 'text', v: 1, settings: { text: { en: n } } });
const page = (id: string, key: string, root: unknown, roles?: string[]) => ({
  op: 'add',
  object: {
    id,
    kind: 'page',
    key,
    body: { title: { en: key }, params: [], vars: [], root, ...(roles ? { roles } : {}) },
  },
});
const navItem = (id: string, key: string, pageId: string, roles?: string[]) => ({
  op: 'add',
  object: {
    id,
    kind: 'nav_item',
    key,
    body: { label: { en: key }, order: 50, pageId, ...(roles ? { roles } : {}) },
  },
});
const textField = (id: string, key: string, typeId: string, order: number) => ({
  op: 'add',
  object: { id, kind: 'field', key, body: { typeId, type: 'text', name: { en: key }, order } },
});

async function resolvedAs(m: Member, headers: Record<string, string> = {}) {
  const res = await g.call(m, 'config.resolved', undefined, headers);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { config: Resolved }).config;
}

const OLD_FIELD = newId();
const DRAFT_FIELD = newId();
const DRAFT_TYPE = newId();
const DRAFT_TYPE_FIELD = newId();
const DRAFT_ROLE = newId();
const OPEN_PAGE = newId();
const ROLE_PAGE = newId();
const OPEN_NAV = newId();
const ROLE_NAV = newId();
let oldRecordId = '';

beforeAll(async () => {
  g = await grantWorkspace();
  await g.discard();
  // The editor holds the pages grant and, for record access, the template's sales role.
  await setUserRoles(g.ws.db, actor, editor().userId, [
    g.roleOf['config.edit.pages'],
    ROLE_IDS.sales,
  ]);

  // A field that held a value and was removed from the published configuration.
  await adminApply([textField(OLD_FIELD, 'x_old', DEAL, 90)], true);
  const created = await g.call(admin(), 'records.create', {
    typeId: DEAL,
    values: { [STAGE]: 'lead', [NAME]: 'old deal', [OLD_FIELD]: SECRET },
  });
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  oldRecordId = (created.data as Row).id;
  await adminApply([{ op: 'remove', id: OLD_FIELD }], true);

  // The draft: the old field again under its old id, a new field, a new record type with a
  // field, a new role, the sales role widened, and pages and navigation items naming them.
  const salesBody = objectOf('role', 'sales').body as { rules: Record<string, unknown> };
  const all = {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
  };
  const dangling = {
    id: newId(),
    type: 'list',
    v: 1,
    settings: { typeId: DRAFT_TYPE, columns: [{ field: DRAFT_TYPE_FIELD }] },
  };
  const onDeals = {
    id: newId(),
    type: 'list',
    v: 1,
    settings: { typeId: DEAL, columns: [{ field: NAME }, { field: DRAFT_FIELD }] },
  };
  await adminApply([
    textField(OLD_FIELD, 'x_old', DEAL, 90),
    textField(DRAFT_FIELD, 'x_draft_field', DEAL, 91),
    {
      op: 'add',
      object: {
        id: DRAFT_TYPE,
        kind: 'record_type',
        key: 'x_draft_type',
        body: { name: { en: 'Draft' }, pluralName: { en: 'Drafts' }, storage: 'json' },
      },
    },
    textField(DRAFT_TYPE_FIELD, 'x_draft_type_name', DRAFT_TYPE, 1),
    {
      op: 'add',
      object: {
        id: DRAFT_ROLE,
        kind: 'role',
        key: 'x_draft_role',
        body: { name: { en: 'Draft role' }, grants: {}, rules: { [DRAFT_TYPE]: all } },
      },
    },
    {
      op: 'update',
      id: ROLE_IDS.sales,
      body: {
        ...salesBody,
        grants: { 'config.publish': true },
        rules: { ...salesBody.rules, [DRAFT_TYPE]: all, [DEAL]: all },
      },
    },
    page(OPEN_PAGE, 'x_open_page', { ...text('open'), children: [dangling, onDeals] }),
    page(ROLE_PAGE, 'x_role_page', text('for the draft role'), [DRAFT_ROLE]),
    navItem(OPEN_NAV, 'x_open_nav', OPEN_PAGE),
    navItem(ROLE_NAV, 'x_role_nav', OPEN_PAGE, [DRAFT_ROLE]),
  ]);
  // The editor is also assigned the draft's role: it exists only in the draft.
  await setUserRoles(g.ws.db, actor, editor().userId, [
    g.roleOf['config.edit.pages'],
    ROLE_IDS.sales,
    DRAFT_ROLE,
  ]);
}, 180_000);

afterAll(async () => {
  await g.discard();
});

describe('the preview of a user who may edit pages and not publish', () => {
  it('shows the draft pages and navigation, and none of the draft roles, record types and fields', async () => {
    const published = await resolvedAs(editor());
    expect(published.pages.some((p) => p.id === OPEN_PAGE)).toBe(false);
    for (const headers of PREVIEWS) {
      const label = headers['x-config-preview'];
      const config = await resolvedAs(editor(), headers);
      // The draft's page for everyone shows; the one for the draft role does not.
      expect(
        config.pages.map((p) => p.id),
        label,
      ).toContain(OPEN_PAGE);
      expect(
        config.pages.map((p) => p.id),
        label,
      ).not.toContain(ROLE_PAGE);
      const navIds = JSON.stringify(config.navigation);
      expect(navIds, label).toContain(OPEN_NAV);
      expect(navIds, label).not.toContain(ROLE_NAV);
      // Roles, record types and fields are the published ones.
      expect(
        config.roles.map((r) => r.id),
        label,
      ).not.toContain(DRAFT_ROLE);
      expect(
        config.recordTypes.map((t) => t.id),
        label,
      ).not.toContain(DRAFT_TYPE);
      const deal = config.recordTypes.find((t) => t.id === DEAL);
      expect(
        deal?.fields.map((f) => f.id),
        label,
      ).not.toContain(OLD_FIELD);
      expect(
        deal?.fields.map((f) => f.id),
        label,
      ).not.toContain(DRAFT_FIELD);
      expect(config.grants['config.publish'], label).toBe(false);
      expect(config.recordTypes.map((t) => t.id).sort(), label).toEqual(
        published.recordTypes.map((t) => t.id).sort(),
      );
    }
  }, 60_000);

  it('does not return the old values of a field the draft adds again under its old id', async () => {
    for (const headers of PREVIEWS) {
      const label = headers['x-config-preview'];
      const got = await g.call(editor(), 'records.get', { typeId: DEAL, id: oldRecordId }, headers);
      expect(got.status, label).toBe(200);
      expect(Object.keys((got.data as Row).values), label).not.toContain(OLD_FIELD);
      expect(JSON.stringify(got.data), label).not.toContain(SECRET);
      const list = await g.call(editor(), 'records.list', { typeId: DEAL, limit: 200 }, headers);
      expect(list.status, label).toBe(200);
      expect(JSON.stringify(list.data), label).not.toContain(SECRET);
    }
    // Nor to the holder of `config.publish`, who previews the whole draft.
    for (const headers of PREVIEWS) {
      const full = await g.call(admin(), 'records.get', { typeId: DEAL, id: oldRecordId }, headers);
      expect(full.status).toBe(200);
      expect((full.data as Row).values[NAME]).toBe('old deal');
      expect(JSON.stringify(full.data)).not.toContain(SECRET);
    }
  }, 60_000);

  it('answers a draft page with dangling references without a server error', async () => {
    for (const headers of PREVIEWS) {
      const label = headers['x-config-preview'];
      const config = await resolvedAs(editor(), headers);
      expect(
        config.pages.map((p) => p.id),
        label,
      ).toContain(OPEN_PAGE);
      for (const call of [
        ['records.list', { typeId: DRAFT_TYPE }],
        ['records.totals', { typeId: DRAFT_TYPE, measures: [{ fn: 'count' }] }],
        ['records.create', { typeId: DRAFT_TYPE, values: { [DRAFT_TYPE_FIELD]: 'x' } }],
      ] as const) {
        const res = await g.call(editor(), call[0], call[1], headers);
        expect(res.status, `${label} ${call[0]}: ${JSON.stringify(res.data)}`).toBe(404);
      }
    }
  }, 60_000);

  it('refuses every record write with `1` and with `live`', async () => {
    // Without the header the editor may write deals (the sales role).
    const own = await g.call(editor(), 'records.create', {
      typeId: DEAL,
      values: { [STAGE]: 'lead', [NAME]: 'own deal' },
    });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    const row = own.data as Row;
    for (const headers of PREVIEWS) {
      const label = headers['x-config-preview'];
      const create = await g.call(
        editor(),
        'records.create',
        { typeId: DEAL, values: { [STAGE]: 'lead', [NAME]: `preview ${label}` } },
        headers,
      );
      expect(create.status, `${label}: ${JSON.stringify(create.data)}`).toBe(403);
      const update = await g.call(
        editor(),
        'records.update',
        { typeId: DEAL, id: row.id, expectedVersion: row.version, values: { [NAME]: 'changed' } },
        headers,
      );
      expect(update.status, `${label}: ${JSON.stringify(update.data)}`).toBe(403);
      const remove = await g.call(
        editor(),
        'records.remove',
        { typeId: DEAL, id: row.id, expectedVersion: row.version },
        headers,
      );
      expect(remove.status, `${label}: ${JSON.stringify(remove.data)}`).toBe(403);
    }
    // Nothing was written.
    const after = await g.call(editor(), 'records.get', { typeId: DEAL, id: row.id });
    expect(after.status).toBe(200);
    expect((after.data as Row).version).toBe(row.version);
    const removed = await g.call(editor(), 'records.remove', {
      typeId: DEAL,
      id: row.id,
      expectedVersion: row.version,
    });
    expect(removed.status).toBe(200);
  }, 60_000);
});

describe('the preview of a holder of config.publish', () => {
  it('writes with `live` and not with `1`', async () => {
    const readOnly = await g.call(
      admin(),
      'records.create',
      { typeId: DEAL, values: { [STAGE]: 'lead', [NAME]: 'read-only preview' } },
      READ_ONLY,
    );
    expect(readOnly.status, JSON.stringify(readOnly.data)).toBe(403);
    // A field only the draft has is unknown to a live preview too.
    const drafted = await g.call(
      admin(),
      'records.create',
      {
        typeId: DEAL,
        values: { [STAGE]: 'lead', [NAME]: 'live preview', [DRAFT_FIELD]: 'draft value' },
      },
      LIVE,
    );
    expect(drafted.status, JSON.stringify(drafted.data)).toBe(422);
    expect(JSON.stringify(drafted.data)).toContain('unknown_field');
    const live = await g.call(
      admin(),
      'records.create',
      { typeId: DEAL, values: { [STAGE]: 'lead', [NAME]: 'live preview' } },
      LIVE,
    );
    expect(live.status, JSON.stringify(live.data)).toBe(200);
    const row = live.data as Row;
    expect(row.values[NAME]).toBe('live preview');
    const removed = await g.call(
      admin(),
      'records.remove',
      { typeId: DEAL, id: row.id, expectedVersion: row.version },
      LIVE,
    );
    expect(removed.status).toBe(200);
  }, 60_000);
});
