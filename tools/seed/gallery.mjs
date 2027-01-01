// The own layer of the tenant `gallery` (pnpm seed): a record type `item` with all eighteen field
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

/**
 * The features the tenant `gallery` has by override, whatever its plan holds (`standard` has only
 * `records.csv` of them). `connectors.oauth` is left out: no connector uses it yet.
 */
export const GALLERY_FEATURES = [
  'calendar.view',
  'settings.module',
  'design.packs',
  'money.entities',
  'money.currencies',
  'money.packs',
  'datasources.core',
  'imports.scheduled',
  'connectors.core',
  'connectors.http',
  'records.csv',
  'email.domains',
  // The page `Timeline`. Without the last nobody is told of a mention.
  'records.comments',
  'records.history',
  'notifications.inbox',
  'print.templates',
  'print.emails',
  'reports.pages',
  'reports.export',
  'files.attachments',
];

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
      const key = `x_${name.toLowerCase().replaceAll('-', '_')}`;
      return {
        name,
        // Keys are one space for all objects: `email.json` may not take the field's `x_email`.
        key: ITEM_FIELDS.some((field) => field.key === key) ? `x_page_${key.slice(2)}` : key,
        body: JSON.parse(readFileSync(join(dir, f), 'utf8')),
      };
    });
}

const text = (en) => ({ en });
const choice = (...ids) =>
  ids.map((id) => ({ id, label: text(id[0].toUpperCase() + id.slice(1)) }));

const REF = /^\$id:([a-z][a-z0-9_]{0,39})$/;

/**
 * The body with every string `$id:<key>` replaced by the id of the object with that key (also as an object key): page
 * files are written before the ids exist (they are made with `newId()` on the first seed).
 */
export function resolveRefs(value, idOfKey) {
  if (typeof value === 'string') {
    const m = REF.exec(value);
    return m ? idOfKey(m[1]) : value;
  }
  if (Array.isArray(value)) return value.map((v) => resolveRefs(v, idOfKey));
  if (value && typeof value === 'object') {
    // A key may name an object too: the values of `createRecord` are keyed by field id.
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [resolveRefs(k, idOfKey), resolveRefs(v, idOfKey)]),
    );
  }
  return value;
}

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
  { key: 'x_related', type: 'multiReference', name: 'Related items', self: true },
  { key: 'x_files', type: 'attachment', name: 'Files' },
  { key: 'x_unit', type: 'orgUnit', name: 'Unit' },
  { key: 'x_entity', type: 'legalEntity', name: 'Legal entity' },
];

/**
 * The operations that make the tenant document hold the gallery layer.
 * `existing`: the entries of the published tenant document; `template`: the objects of the
 * pinned template version by key; `pages`: `readPageFiles()`.
 */
export function galleryOps({ existing, template, pages }) {
  const byKey = new Map(existing.filter((o) => o.body).map((o) => [o.key, o]));
  // One id per key for the whole run, so a page file can name an object by `$id:<key>`.
  const ids = new Map();
  const idOf = (key) => {
    if (!ids.has(key)) ids.set(key, byKey.get(key)?.id ?? newId());
    return ids.get(key);
  };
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

  // The keys a page file may name with `$id:<key>`: the gallery's own objects and the template's.
  const known = new Set([
    'x_item',
    'x_member',
    ...ITEM_FIELDS.map((f) => f.key),
    ...pages.map((p) => p.key),
  ]);
  const refOf = (key, file) => {
    if (known.has(key)) return idOf(key);
    const fromTemplate = template.get(key)?.id;
    if (fromTemplate) return fromTemplate;
    throw new Error(`gallery page ${file}: "$id:${key}" names no object of the gallery`);
  };
  const pageIds = [];
  const adminPages = [];
  for (const p of pages) {
    const id = want(
      p.key,
      'page',
      resolveRefs(p.body, (key) => refOf(key, `${p.name}.json`)),
    );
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
