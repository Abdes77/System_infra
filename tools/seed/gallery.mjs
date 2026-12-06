// The own layer of the tenant `gallery` (pnpm seed): a record type `item` with all fourteen field
// types, a role `member`, one page per JSON file under e2e/fixtures/gallery/ and the navigation
// built from those files. `galleryOps` compares what is wanted with the published tenant document
// and returns the draft operations that bring it there; ids of objects that exist are kept.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId } from '../../packages/db/src/id.ts';

export const galleryDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'e2e',
  'fixtures',
  'gallery',
);

export const ADMIN_GROUP = { key: 'x_nav_admin_area', label: 'Admin area' };

const canonical = (v) =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );

/** The page files, sorted by name: `{ name, key, body }`. */
export function readPageFiles(dir = galleryDir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const name = f.slice(0, -'.json'.length);
      return {
        name,
        key: `x_${name.toLowerCase().replaceAll('-', '_')}`,
        body: JSON.parse(readFileSync(join(dir, f), 'utf8')),
      };
    });
}

const text = (en) => ({ en });
const choice = (...ids) =>
  ids.map((id) => ({ id, label: text(id[0].toUpperCase() + id.slice(1)) }));

/** The fields of `item`: key, field type and what else the body needs. */
export const ITEM_FIELDS = [
  { key: 'x_title', type: 'text', name: 'Title', required: true },
  { key: 'x_description', type: 'longText', name: 'Description' },
  { key: 'x_quantity', type: 'number', name: 'Quantity' },
  { key: 'x_price', type: 'money', name: 'Price' },
  { key: 'x_due', type: 'date', name: 'Due date' },
  { key: 'x_seen', type: 'dateTime', name: 'Last seen' },
  { key: 'x_active', type: 'boolean', name: 'Active' },
  { key: 'x_status', type: 'choice', name: 'Status', options: choice('draft', 'open', 'closed') },
  { key: 'x_tags', type: 'multiChoice', name: 'Tags', options: choice('red', 'green', 'blue') },
  { key: 'x_parent', type: 'reference', name: 'Parent item', self: true },
  { key: 'x_owner', type: 'user', name: 'Owner' },
  { key: 'x_email', type: 'email', name: 'Email' },
  { key: 'x_phone', type: 'phone', name: 'Phone' },
  { key: 'x_website', type: 'url', name: 'Website' },
];

/**
 * The operations that make the tenant document hold the gallery layer.
 * `existing`: the entries of the published tenant document; `template`: the objects of the
 * pinned template version by key; `pages`: `readPageFiles()`.
 */
export function galleryOps({ existing, template, pages }) {
  const byKey = new Map(existing.filter((o) => o.body).map((o) => [o.key, o]));
  const idOf = (key) => byKey.get(key)?.id ?? newId();
  const wanted = [];
  const want = (key, kind, body, id = idOf(key)) => {
    wanted.push({ id, key, kind, body });
    return id;
  };

  const typeId = idOf('x_item');
  const fieldIds = Object.fromEntries(ITEM_FIELDS.map((f) => [f.key, idOf(f.key)]));
  want(
    'x_item',
    'record_type',
    {
      name: text('Item'),
      pluralName: text('Items'),
      storage: 'json',
      labelFieldId: fieldIds.x_title,
    },
    typeId,
  );
  ITEM_FIELDS.forEach((f, i) => {
    const body = { typeId, type: f.type, name: text(f.name), order: (i + 1) * 10 };
    if (f.required) body.required = true;
    if (f.options) body.options = f.options;
    if (f.self) body.targetTypeId = typeId;
    want(f.key, 'field', body, fieldIds[f.key]);
  });

  const full = { read: { allow: true }, create: { allow: true } };
  const memberId = want('x_member', 'role', {
    name: text('Member'),
    grants: {},
    rules: { [typeId]: full },
  });

  // The template's admin role also covers `item`, so the gallery's admin can work with it.
  const admin = template.get('admin');
  const overrides = [];
  if (admin) {
    const rules = {
      ...admin.body.rules,
      [typeId]: {
        read: { allow: true },
        create: { allow: true },
        update: { allow: true },
        delete: { allow: true },
      },
    };
    overrides.push({ id: admin.id, body: { ...admin.body, rules } });
  }

  const pageIds = [];
  const adminPages = [];
  for (const p of pages) {
    const id = want(p.key, 'page', p.body);
    pageIds.push({ ...p, id });
    if (p.name.startsWith('admin-')) adminPages.push({ ...p, id });
  }
  const groupId = adminPages.length > 0 ? idOf(ADMIN_GROUP.key) : null;
  let order = 10;
  for (const p of pageIds) {
    order += 10;
    const inGroup = p.name.startsWith('admin-');
    want(`x_nav_${p.key.slice(2)}`, 'nav_item', {
      label: p.body.title,
      order,
      pageId: p.id,
      ...(inGroup ? { parentId: groupId } : {}),
    });
  }
  if (groupId) {
    want(
      ADMIN_GROUP.key,
      'nav_item',
      {
        label: text(ADMIN_GROUP.label),
        order: 1000,
        roles: [admin?.id].filter(Boolean),
      },
      groupId,
    );
  }

  const ops = [];
  const wantedIds = new Set(wanted.map((w) => w.id));
  const have = new Map(existing.map((o) => [o.id, o]));
  for (const w of wanted) {
    const old = have.get(w.id);
    if (!old) ops.push({ op: 'add', object: w });
    else if (canonical(old.body) !== canonical(w.body))
      ops.push({ op: 'update', id: w.id, body: w.body });
  }
  for (const o of overrides) {
    const old = have.get(o.id);
    if (!old || canonical(old.body) !== canonical(o.body)) {
      ops.push({ op: 'update', id: o.id, body: o.body });
    }
  }
  for (const o of existing) {
    if (o.key.startsWith('x_') && !wantedIds.has(o.id)) ops.push({ op: 'remove', id: o.id });
  }
  return { ops, typeId, memberRoleId: memberId };
}
