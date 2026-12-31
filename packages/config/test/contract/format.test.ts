// Frozen contract test: docs/contracts/configuration.md §1, §2, §3.5, §3.6, §4, §11.2 and §11.3
// (R38, R39). The format of one document (`parseConfigDoc`), the rules on a whole stack
// (`stackIssues`), permanence (`changeIssues`) and the pure readers, as tables of edits on the
// fixtures of packages/config/fixtures/v1, which format 2 reads with only `schemaVersion` changed.
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigStack,
  changeIssues,
  effectiveConfig,
  migrateConfigDoc,
  parseConfigDoc,
  referencedIds,
  rolesOf,
  stackIssues,
  toSchemaView,
} from '../../src/index.ts';
import { CRM, docOf, fixture, id, layerOf, NAV } from './helpers.ts';

/** `[path, value]`. The path starts with `$` (the document) or an object id as for `id()`; a
 * segment `@n` is `id(n)`, `+` appends. A string value `@n` is `id(n)`; `DEL` deletes. */
type Edit = [string, unknown];
type Issue = { path: string; code: string };
const DEL = Symbol('delete');
const ref = (x: unknown) => (typeof x === 'string' && x.startsWith('@') ? id(x.slice(1)) : x);

function edited(doc: ConfigDoc, edits: Edit[]): unknown {
  const out = structuredClone(doc) as unknown as Record<string, unknown>;
  for (const [path, value] of edits) {
    const [first, ...rest] = path.split('.');
    const objects = out.objects as Record<string, unknown>[];
    if (first !== '$' && rest.length === 0) {
      out.objects = objects.filter((o) => o.id !== id(first as string));
      continue;
    }
    let at: Record<string, unknown> =
      first === '$' ? out : (objects.find((o) => o.id === id(first as string)) as never);
    const keys = rest.map(ref) as string[];
    for (const key of keys.slice(0, -1)) at = at[key] as Record<string, unknown>;
    const last = keys[keys.length - 1] as string;
    if (value === DEL) delete at[last];
    else if (last === '+') (at as unknown as unknown[]).push(value);
    else at[last] = ref(value);
  }
  return out;
}
const at = (n: string, code: string): Issue => ({ path: `objects.${id(n)}`, code });
const body = (n: string) =>
  structuredClone(docOf('crm-template-v1').objects.find((o) => o.id === id(n))?.body);
const own = (n: string, kind: string, key: string, b: unknown) => ({
  id: id(n),
  kind,
  key,
  rev: 1,
  body: b,
});
const over = (n: string, kind: string, key: string, b: unknown, layer = CRM) => ({
  ...own(n, kind, key, b),
  base: { layer, rev: 1 },
});
/** A patch entry (format 2, §1.2): an override stored as the units it changes. */
const patched = (n: string, kind: string, key: string, patch: unknown, layer = CRM) => ({
  id: id(n),
  kind,
  key,
  rev: 1,
  base: { layer, rev: 1 },
  patch,
});
const NAME_PATCH = { set: { '/name/en': 'Memo' } };
const tomb = (n: string, kind: string, key: string) => {
  const { body: _body, ...rest } = over(n, kind, key, null);
  return { ...rest, removed: true };
};
const text = (n: string) => ({ id: id(n), type: 'text', v: 1, settings: {} });
const chain = (depth: number, n = 0): unknown =>
  depth === 1 ? text(`7${n}`) : { ...text(`7${n}`), children: [chain(depth - 1, n + 1)] };
const wide = (nodes: number) => ({
  ...text('7fff'),
  children: Array.from({ length: nodes - 1 }, (_, i) => text(`8${i.toString(16)}`)),
});
const manyTypes = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    own(`9${i.toString(16).padStart(4, '0')}`, 'record_type', `t${i}`, {
      name: { en: 'T' },
      pluralName: { en: 'Ts' },
      storage: 'json',
    }),
  );
const when = (field: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: id(field) }, right: { value: 'x' } },
});

/** An edit that adds an entry to the document. */
const append = (o: unknown): Edit => ['$.objects.+', o];
/** A theme body with every member (§2.9). */
const THEME = {
  appName: 'Acme',
  shortName: 'A',
  colors: { primary: '#1d4ed8', accent: '#f59e0b' },
  logoFileId: id('e81'),
  icons: { s192: id('e82'), s512: id('e83'), maskable512: id('e84') },
};
/** A `runOperation` action with every member (§2.7); 403 is the page `deal_detail`. */
const RUN_OPERATION = {
  do: 'runOperation',
  operation: 'members.invite',
  args: { email: { field: 'email' }, note: { value: 'x' } },
  ask: ['email', 'roleIds'],
  // biome-ignore lint/suspicious/noThenProperty: `then` is the member of the format that names what follows an operation (part-60 4.4)
  then: { do: 'openModal', pageId: id('403'), params: { id: { field: 'id' } } },
};
/** The same with another action after it. */
const followedBy = (then: unknown) => ({ ...RUN_OPERATION, then });

function issuesOf(fn: () => unknown): Issue[] | string {
  try {
    fn();
  } catch (error) {
    expect((error as { code?: string }).code).toBe('CONFIG_FORMAT');
    return (error as { issues: Issue[] }).issues.map(({ path, code }) => ({ path, code }));
  }
  return 'no error was thrown';
}

// §4.1, §2: one document alone, through parseConfigDoc; the base is the template crm v1.
// biome-ignore format: a case table, one case per line
const PARSE: [string, string, Edit[], Issue[]][] = [
  ['the template with every kind', '§1.1 §2 R38 R39', [], []],
  ['the empty document', '§1.1', [['$.objects', []]], []],
  ['settings are opaque', '§2.6 R39', [['401.body.root.settings', { a: [null, { b: 1.5 }], Z: '' }]], []],
  ['a page of 500 nodes, 12 deep', '§2.6', [['401.body.root', wide(500)], ['403.body.root', chain(12)]], []],
  ['2000 objects', '§1.1', [['$.objects', manyTypes(2000)]], []],
  ['schemaVersion missing', '§4.1 R39', [['$.schemaVersion', DEL]], [{ path: 'schemaVersion', code: 'invalid_shape' }]],
  ['schemaVersion not an integer', '§4.1', [['$.schemaVersion', 1.5]], [{ path: 'schemaVersion', code: 'invalid_shape' }]],
  ['schemaVersion of no known format', '§11.2 R39', [['$.schemaVersion', 3]], [{ path: 'schemaVersion', code: 'unsupported_version' }]],
  ['schemaVersion 2', '§11.2', [['$.schemaVersion', 2]], []],
  ['schemaVersion 0', '§11.2', [['$.schemaVersion', 0], ['$.objects', 5]], [{ path: 'schemaVersion', code: 'unsupported_version' }]],
  ['another member', '§1.1', [['$.about', 'x']], [{ path: 'objects', code: 'invalid_shape' }]],
  ['objects not an array', '§4.1', [['$.objects', {}]], [{ path: 'objects', code: 'invalid_shape' }]],
  ['2001 objects (a fair-use limit, not a format rule)', '§1.1 §6.7', [['$.objects', manyTypes(2001)]], []],
  ['an entry that is no object', '§4.1', [['$.objects.3', 7]], [{ path: 'objects.3', code: 'invalid_id' }]],
  ['an id in upper case', '§1.3', [['$.objects.0.id', id('101').toUpperCase()], ['$.objects.0.key', 'Bad']], [{ path: 'objects.0', code: 'invalid_id' }]],
  ['an id twice', '§1.3', [['$.objects.1.id', '@101'], ['$.objects.1.key', 'Bad']], [at('101', 'duplicate_id')]],
  ['a key out of pattern', '§1.4', [['202.key', 'Title']], [at('202', 'invalid_key')]],
  ['an unknown member', '§1.2', [['202.note', 'x']], [at('202', 'invalid_shape')]],
  ['an unknown kind', '§1.2', [['202.kind', 'widget']], [at('202', 'invalid_shape')]],
  ['rev 0', '§1.5', [['202.rev', 0]], [at('202', 'invalid_shape')]],
  ['no body', '§1.2', [['202.body', DEL]], [at('202', 'invalid_shape')]],
  ['a tombstone with a body', '§1.2', [['202.removed', true], ['202.base', { layer: CRM, rev: 1 }]], [at('202', 'invalid_shape')]],
  ['a text without en', '§2.1', [['101.body.name', { de: 'Firma' }]], [at('101', 'invalid_shape')]],
  ['a text of 201 characters', '§2.1', [['101.body.name.en', 'x'.repeat(201)]], [at('101', 'invalid_shape')]],
  ['a language tag out of pattern', '§2.1', [['101.body.name.EN', 'x']], [at('101', 'invalid_shape')]],
  ['null for an optional member', '§2', [['301.body.icon', null]], [at('301', 'invalid_shape')]],
  ['an unknown field type', '§2.3', [['206.body.type', 'blob']], [at('206', 'invalid_shape')]],
  ['an order that is no number', '§2.3', [['206.body.order', '5']], [at('206', 'invalid_shape')]],
  ['an icon out of pattern', '§2.4', [['301.body.icon', 'Home']], [at('301', 'invalid_shape')]],
  ['an empty role list', '§2.4', [['304.body.roles', []]], [at('304', 'invalid_shape')]],
  ['a list of 21 roles (a fair-use limit, not a format rule)', '§2.4 §6.7', [['304.body.roles', Array.from({ length: 21 }, (_, i) => id(`b${i.toString(16)}`))]], []],
  ['a role twice in a list', '§2.4', [['304.body.roles', [id('501'), id('501')]]], [at('304', 'invalid_shape')]],
  ['a feature out of pattern', '§2.5', [['404.body.feature', 'Builder']], [at('404', 'invalid_shape')]],
  ['a param name out of pattern', '§2.5', [['403.body.params.0.name', '1id']], [at('403', 'invalid_shape')]],
  ['a variable name twice', '§2.5', [['403.body.vars.+', { name: 'tab', type: 'text' }]], [at('403', 'invalid_shape')]],
  ['an initial value of another type', '§2.5', [['403.body.vars.0.initial', 5]], [at('403', 'invalid_shape')]],
  ['an initial date that does not exist', '§2.5', [['403.body.vars.0', { name: 'tab', type: 'date', initial: '2026-02-30' }]], [at('403', 'invalid_shape')]],
  ['a block node id twice', '§2.6', [['403.body.root.slots.notes.0.id', '@622']], [at('403', 'duplicate_id')]],
  ['a block type out of pattern', '§2.6', [['401.body.root.type', 'Text']], [at('401', 'invalid_shape')]],
  ['block version 0', '§2.6', [['401.body.root.v', 0]], [at('401', 'invalid_shape')]],
  ['settings that are no object', '§2.6', [['401.body.root.settings', []]], [at('401', 'invalid_shape')]],
  ['children and slots on one node', '§2.6', [['403.body.root.children', []]], [at('403', 'invalid_shape')]],
  ['a slot name out of pattern', '§2.6', [['403.body.root.slots.Main', []]], [at('403', 'invalid_shape')]],
  ['an event name out of pattern', '§2.6', [['401.body.root.on', { Click: { do: 'openPage', pageId: id('402') } }]], [at('401', 'invalid_shape')]],
  ['a page of 501 nodes (a fair-use limit, not a format rule)', '§2.6 §6.7', [['401.body.root', wide(501)]], []],
  ['a page 13 deep', '§2.6', [['401.body.root', chain(13)]], [at('401', 'too_large')]],
  ['an unknown action', '§2.7 R40', [['402.body.root.children.1.on.click.do', 'runScript']], [at('402', 'invalid_shape')]],
  ['an action with another member', '§2.7', [['402.body.root.children.0.on.rowClick.typeId', '@102']], [at('402', 'invalid_shape')]],
  ['setVariable of no variable of the page', '§2.7', [['403.body.root.slots.notes.1.on.click.name', 'mode']], [at('403', 'invalid_shape')]],
  ['a display condition parseExpr refuses', '§2.6', [['403.body.root.slots.main.0.visibleWhen', { v: 1, root: { op: 'like' } }]], [at('403', 'invalid_condition')]],
  ['a rule condition parseExpr refuses', '§2.8', [['502.body.rules.@102.update.when', { v: 2, root: {} }]], [at('502', 'invalid_condition')]],
  ['an unknown grant', '§2.8', [['502.body.grants.deleteAll', true]], [at('502', 'invalid_shape')]],
  ['a grant that is no boolean', '§2.8', [['501.body.grants.customize', 'yes']], [at('501', 'invalid_shape')]],
  ['an unknown rule action', '§2.8', [['502.body.rules.@101.export', { allow: true }]], [at('502', 'invalid_shape')]],
  ['an unknown field mode', '§2.8', [['502.body.rules.@102.fields.@203', 'secret']], [at('502', 'invalid_shape')]],
  ['a theme with every member', '§2.9', [append(own('e01', 'theme', 'theme', THEME))], []],
  ['an empty theme', '§2.9', [append(own('e01', 'theme', 'theme', {}))], []],
  ['a theme with another member', '§2.9', [append(own('e01', 'theme', 'theme', { ...THEME, font: 'serif' }))], [at('e01', 'invalid_shape')]],
  ['a theme colour out of pattern', '§2.9', [append(own('e01', 'theme', 'theme', { colors: { primary: '#1D4ED8' } }))], [at('e01', 'invalid_shape')]],
  ['a theme colour of three digits', '§2.9', [append(own('e01', 'theme', 'theme', { colors: { accent: '#fff' } }))], [at('e01', 'invalid_shape')]],
  ['theme colours with another member', '§2.9', [append(own('e01', 'theme', 'theme', { colors: { primary: '#1d4ed8', text: '#000000' } }))], [at('e01', 'invalid_shape')]],
  ['an app name of 61 characters', '§2.9', [append(own('e01', 'theme', 'theme', { appName: 'x'.repeat(61) }))], [at('e01', 'invalid_shape')]],
  ['an empty app name', '§2.9', [append(own('e01', 'theme', 'theme', { appName: '' }))], [at('e01', 'invalid_shape')]],
  ['a short name of 13 characters', '§2.9', [append(own('e01', 'theme', 'theme', { shortName: 'x'.repeat(13) }))], [at('e01', 'invalid_shape')]],
  ['a logo id in upper case', '§2.9', [append(own('e01', 'theme', 'theme', { logoFileId: id('e81').toUpperCase() }))], [at('e01', 'invalid_shape')]],
  ['icons without s512', '§2.9', [append(own('e01', 'theme', 'theme', { icons: { s192: id('e82') } }))], [at('e01', 'invalid_shape')]],
  ['icons with another member', '§2.9', [append(own('e01', 'theme', 'theme', { icons: { ...THEME.icons, s1024: id('e85') } }))], [at('e01', 'invalid_shape')]],
  ['roles on block nodes', '§2.6', [['403.body.root.roles', [id('501')]], ['403.body.root.slots.notes.0.roles', [id('501'), id('502')]]], []],
  ['an empty role list on a node', '§2.6', [['403.body.root.slots.notes.0.roles', []]], [at('403', 'invalid_shape')]],
  ['a role twice on a node', '§2.6', [['403.body.root.slots.notes.0.roles', [id('501'), id('501')]]], [at('403', 'invalid_shape')]],
  ['node roles that are no ids', '§2.6', [['401.body.root.roles', ['admin']]], [at('401', 'invalid_shape')]],
  ['an openModal action', '§2.7', [['401.body.root.on', { click: { do: 'openModal', pageId: id('403'), params: { id: { value: 'x' } } } }]], []],
  ['openModal with another member', '§2.7', [['401.body.root.on', { click: { do: 'openModal', pageId: id('403'), typeId: id('102') } }]], [at('401', 'invalid_shape')]],
  ['openModal without a page', '§2.7', [['401.body.root.on', { click: { do: 'openModal' } }]], [at('401', 'invalid_shape')]],
  ['a runOperation action with every member', '§2.7', [['401.body.root.on', { click: RUN_OPERATION }]], []],
  ['a runOperation action of an operation nobody knows', '§2.7 §4.3', [['401.body.root.on', { click: { do: 'runOperation', operation: 'nobody.knowsThis' } }]], []],
  ['runOperation without an operation', '§2.7', [['401.body.root.on', { click: { do: 'runOperation' } }]], [at('401', 'invalid_shape')]],
  ['an operation name out of pattern', '§2.7', [['401.body.root.on', { click: { do: 'runOperation', operation: 'invite' } }]], [at('401', 'invalid_shape')]],
  ['runOperation with another member', '§2.7', [['401.body.root.on', { click: { ...RUN_OPERATION, pageId: id('403') } }]], [at('401', 'invalid_shape')]],
  ['runOperation with an arg that is no operand', '§2.7', [['401.body.root.on', { click: { ...RUN_OPERATION, args: { email: 'x' } } }]], [at('401', 'invalid_shape')]],
  ['runOperation that asks for one arg twice', '§2.7', [['401.body.root.on', { click: { ...RUN_OPERATION, ask: ['email', 'email'] } }]], [at('401', 'invalid_shape')]],
  ['runOperation followed by createRecord', '§2.7', [['401.body.root.on', { click: followedBy({ do: 'createRecord', typeId: id('102'), values: {} }) }]], [at('401', 'invalid_shape')]],
  ['runOperation followed by runOperation', '§2.7', [['401.body.root.on', { click: followedBy({ do: 'runOperation', operation: 'members.remove' }) }]], [at('401', 'invalid_shape')]],
  ['runOperation followed by setVariable of a variable of the page', '§2.7', [['403.body.root.on', { click: followedBy({ do: 'setVariable', name: 'tab', value: { field: 'id' } }) }]], []],
  ['runOperation followed by setVariable of no variable of the page', '§2.7', [['403.body.root.on', { click: followedBy({ do: 'setVariable', name: 'mode', value: { field: 'id' } }) }]], [at('403', 'invalid_shape')]],
  ['a role with a home page and an order', '§2.8', [['501.body.homePageId', '@404'], ['501.body.order', -2.5]], []],
  ['a home page that is no id', '§2.8', [['501.body.homePageId', 'settings']], [at('501', 'invalid_shape')]],
  ['a role order that is no number', '§2.8', [['502.body.order', '1']], [at('502', 'invalid_shape')]],
  ['a role order that is not finite', '§2.8', [['502.body.order', Number.POSITIVE_INFINITY]], [at('502', 'invalid_shape')]],
  ['two issues, sorted by path', '§4', [['301.body.icon', 'Home'], ['202.key', 'Title']], [at('202', 'invalid_key'), at('301', 'invalid_shape')]],
  ['a patch entry', '§1.2 §4.1', [append(patched('a21', 'field', 'notes', NAME_PATCH))], []],
  ['a patch entry of a page with node changes', '§1.2 §4.1', [append(patched('a22', 'page', 'home', { set: { '/title/en': 'Start' }, nodes: { [id('7a1')]: { add: { type: 'text', v: 1, settings: {} }, place: { parent: id('601'), after: null } } } }))], []],
  ['a patch without base', '§1.2 §4.1', [append({ ...patched('a21', 'field', 'notes', NAME_PATCH), base: undefined })], [at('a21', 'invalid_shape')]],
  ['a patch and a body', '§1.2 §4.1', [append({ ...patched('a21', 'field', 'notes', NAME_PATCH), body: body('206') })], [at('a21', 'invalid_shape')]],
  ['a tombstone with a patch', '§1.2 §4.1', [append({ ...tomb('a21', 'field', 'notes'), patch: NAME_PATCH })], [at('a21', 'invalid_shape')]],
  ['a patch the shape check refuses: nodes of a field', '§1.2 §4.1', [append(patched('a21', 'field', 'notes', { nodes: {} }))], [at('a21', 'invalid_shape')]],
  ['a patch the shape check refuses: a unit the kind does not have', '§1.2 §4.1', [append(patched('a21', 'nav_item', 'home', { set: { '/colour': 'red' } }))], [at('a21', 'invalid_shape')]],
  ['a patch that is no object', '§1.2 §4.1', [append(patched('a21', 'field', 'notes', [NAME_PATCH]))], [at('a21', 'invalid_shape')]],
];

describe('parseConfigDoc (§4.1, §11.3)', () => {
  it.each(PARSE)('%s (%s)', (_name, _clause, edits, expected) => {
    const input = edited(docOf('crm-template-v1'), edits);
    const copy = structuredClone(input);
    // The base is a format-1 document: it is read with only `schemaVersion` changed (§11.2).
    if (expected.length === 0)
      expect(parseConfigDoc(input)).toEqual({ ...(input as object), schemaVersion: 2 });
    else expect(issuesOf(() => parseConfigDoc(input))).toEqual(expected);
    expect(input).toEqual(copy);
  });
  it.each(['config', null, [], 5])('%j is no document (§4.1)', (input) => {
    expect(issuesOf(() => parseConfigDoc(input))).toEqual([
      { path: 'schemaVersion', code: 'invalid_shape' },
    ]);
  });
  it('migrateConfigDoc returns a current document as it is and refuses an unknown version (§11.2, R39)', () => {
    const current = fixture('apps-template-v1', 'v2').doc;
    expect(current.schemaVersion).toBe(2);
    expect(migrateConfigDoc(Object.freeze(current))).toEqual(fixture('apps-template-v1', 'v2').doc);
    for (const version of [3, 9]) {
      expect(issuesOf(() => migrateConfigDoc({ schemaVersion: version, objects: [] }))).toEqual([
        { path: 'schemaVersion', code: 'unsupported_version' },
      ]);
    }
  });
  it('migrateConfigDoc reads a format-1 document with only schemaVersion changed (§11.2, R39)', () => {
    const doc = Object.freeze(docOf('crm-template-v1'));
    const migrated = migrateConfigDoc(doc);
    expect(migrated).toEqual({ ...docOf('crm-template-v1'), schemaVersion: 2 });
    expect(doc.schemaVersion).toBe(1);
  });
});

/** The stack of a fixture after edits: a template alone, or a tenant document on its layers. */
function stackOf(name: string, edits: Edit[]): ConfigStack {
  const f = fixture(name);
  if (f.templateId)
    return {
      layers: [{ ...layerOf(name), doc: edited(f.doc, edits) }],
      doc: { schemaVersion: 1, objects: [] },
    };
  return { layers: f.on.map((n) => layerOf(n.replace('.json', ''))), doc: edited(f.doc, edits) };
}
const add = (o: unknown): Edit => ['$.objects.+', o];
const deal = body('102') as Record<string, unknown>;
const notes = body('206') as Record<string, unknown>;
const page = (roles?: string[], on?: unknown) => ({
  title: { en: 'P' },
  params: [],
  vars: [],
  ...(roles ? { roles: roles.map(id) } : {}),
  root: { ...text('7a0'), ...(on ? { on: { click: on } } : {}) },
});
const role = (rules: unknown) => ({ name: { en: 'R' }, grants: {}, rules });
/** A page whose root's child is shown only to `roles` (§2.6). */
const blockRoles = (roles: string[]) => ({
  ...page(),
  root: { ...text('7a0'), children: [{ ...text('7a1'), roles: roles.map(id) }] },
});

// §4.2: a whole stack, through stackIssues.
// biome-ignore format: a case table, one case per line
const STACK: [string, string, string, Edit[], Issue[]][] = [
  ['a template alone', '§3.1 §4.2', 'crm-template-v1', [], []],
  ['the R17 tenant on its template', '§3.3 R38', 'tenant-customized', [], []],
  ['base in a lowest layer', '§3.4', 'crm-template-v1', [['202.base', { layer: CRM, rev: 1 }]], [at('202', 'invalid_base')]],
  ['a tenant key in a template', '§1.4', 'crm-template-v1', [['206.key', 'x_notes']], [at('206', 'reserved_key')]],
  ['an override without base', '§3.3', 'tenant-empty', [add(own('206', 'field', 'notes', notes))], [at('206', 'invalid_base'), at('206', 'reserved_key')]],
  ['a base that names no layer below', '§3.3', 'tenant-empty', [add(over('206', 'field', 'notes', notes, NAV))], [at('206', 'invalid_base')]],
  ['an own object without x_', '§1.4', 'tenant-empty', [add(own('a09', 'field', 'budget', { ...notes, type: 'number' }))], [at('a09', 'reserved_key')]],
  ['an override with another key', '§4.2 §4.4', 'tenant-empty', [add(over('206', 'field', 'memo', notes))], [at('206', 'key_changed')]],
  ['an override with another field type', '§4.4', 'tenant-empty', [add(over('206', 'field', 'notes', { ...notes, type: 'text' }))], [at('206', 'type_changed')]],
  ['an override with another typeId', '§4.4', 'tenant-empty', [add(over('206', 'field', 'notes', { ...notes, typeId: id('101') }))], [at('206', 'type_changed')]],
  ['an override with another storage', '§4.4', 'tenant-empty', [add(over('102', 'record_type', 'deal', { ...deal, storage: 'table', table: 'rt_sample' }))], [at('102', 'storage_changed')]],
  ['a tombstone of another kind', '§4.4', 'tenant-empty', [add(tomb('206', 'nav_item', 'notes'))], [at('206', 'kind_changed')]],
  ['a key twice among the fields of a type', '§1.4', 'tenant-added-field', [add(own('a08', 'field', 'x_priority', { ...notes, typeId: id('102') }))], [at('a08', 'duplicate_key')]],
  ['one key on fields of two types', '§1.4', 'tenant-added-field', [add(own('a08', 'field', 'x_priority', { ...notes, typeId: id('101') }))], []],
  ['a label field that is no text', '§4.2', 'tenant-empty', [add(over('102', 'record_type', 'deal', { ...deal, labelFieldId: id('203') }))], [at('102', 'invalid_label')]],
  ['a reference to no record type', '§4.2', 'tenant-empty', [add(own('a07', 'field', 'x_ref', { ...notes, type: 'reference', targetTypeId: id('402') }))], [at('a07', 'invalid_target')]],
  ['a navigation item to no page', '§4.3', 'tenant-empty', [add(own('a11', 'nav_item', 'x_lost', { label: { en: 'L' }, order: 1, pageId: id('999') }))], [at('a11', 'missing_ref')]],
  ['a parent of another kind', '§4.3', 'tenant-empty', [add(own('a11', 'nav_item', 'x_lost', { label: { en: 'L' }, order: 1, parentId: id('401') }))], [at('a11', 'missing_ref')]],
  ['a field of no record type', '§4.3', 'tenant-empty', [add(own('a07', 'field', 'x_lost', { ...notes, typeId: id('999') }))], [at('a07', 'missing_ref')]],
  ['page roles that name a record type', '§4.3', 'tenant-empty', [add(own('b09', 'page', 'x_p', page(['101'])))], [at('b09', 'missing_ref')]],
  ['action values of another type', '§4.3', 'tenant-empty', [add(own('b09', 'page', 'x_p', page(undefined, { do: 'createRecord', typeId: id('102'), values: { [id('201')]: { value: 'x' } } })))], [at('b09', 'missing_ref')]],
  ['rules keyed by a field', '§4.3', 'tenant-empty', [add(own('c01', 'role', 'x_r', role({ [id('202')]: { read: { allow: true } } })))], [at('c01', 'missing_ref')]],
  ['rule fields of another type', '§4.3', 'tenant-empty', [add(own('c01', 'role', 'x_r', role({ [id('102')]: { read: { allow: true }, fields: { [id('201')]: 'hidden' } } })))], [at('c01', 'missing_ref')]],
  ['a removed page a template item names', '§4.5 §4.3', 'tenant-empty', [add(tomb('402', 'page', 'deal_list'))], [at('303', 'missing_ref')]],
  ['an orphan override and an orphan tombstone', '§3.3', 'tenant-empty', [add(over('9f1', 'page', 'old', page())), add(tomb('9f2', 'field', 'gone'))], []],
  ['navigation in a cycle', '§4.2', 'tenant-empty', [add(own('a11', 'nav_item', 'x_a', { label: { en: 'A' }, order: 1, parentId: id('a12') })), add(own('a12', 'nav_item', 'x_b', { label: { en: 'B' }, order: 1, parentId: id('a11') }))], [at('a11', 'invalid_nesting'), at('a12', 'invalid_nesting')]],
  ['navigation five levels deep (a fair-use limit, not a format rule)', '§4.2 §6.7', 'nested-nav-template', [add(own('1206', 'nav_item', 'deeper', { label: { en: 'D' }, order: 1, parentId: id('1204'), pageId: id('1301') }))], []],
  ['block roles that name roles', '§4.3', 'tenant-empty', [add(own('b09', 'page', 'x_p', blockRoles(['501', '502'])))], []],
  ['block roles that name a record type', '§4.3', 'tenant-empty', [add(own('b09', 'page', 'x_p', blockRoles(['501', '101'])))], [at('b09', 'missing_ref')]],
  ['openModal of a page', '§4.3', 'tenant-empty', [add(own('b09', 'page', 'x_p', page(undefined, { do: 'openModal', pageId: id('403') })))], []],
  ['openModal of no page', '§4.3', 'tenant-empty', [add(own('b09', 'page', 'x_p', page(undefined, { do: 'openModal', pageId: id('101') })))], [at('b09', 'missing_ref')]],
  ['runOperation followed by a page', '§4.3', 'tenant-empty', [add(own('b09', 'page', 'x_p', page(undefined, RUN_OPERATION)))], []],
  ['runOperation followed by no page', '§4.3', 'tenant-empty', [add(own('b09', 'page', 'x_p', page(undefined, followedBy({ do: 'openPage', pageId: id('101') }))))], [at('b09', 'missing_ref')]],
  ['a home page', '§4.3', 'tenant-empty', [add(own('c01', 'role', 'x_r', { ...role({}), homePageId: id('401'), order: 3 }))], []],
  ['a home page that is a navigation item', '§4.3', 'tenant-empty', [add(own('c01', 'role', 'x_r', { ...role({}), homePageId: id('301') }))], [at('c01', 'missing_ref')]],
  ['one theme', '§4.2', 'tenant-empty', [add(own('e01', 'theme', 'x_theme', THEME))], []],
  ['three themes', '§4.2', 'tenant-empty', [add(own('e03', 'theme', 'x_c', {})), add(own('e01', 'theme', 'x_a', {})), add(own('e02', 'theme', 'x_b', {}))], [at('e02', 'duplicate_theme'), at('e03', 'duplicate_theme')]],
  ['a rule condition on a field of another type', '§4.2', 'tenant-empty', [add(own('c01', 'role', 'x_r', role({ [id('102')]: { read: { allow: true, when: when('201') } } })))], [at('c01', 'invalid_condition')]],
  ['a patch entry over a template object', '§1.2 §3.2 §3.3', 'tenant-empty', [add(patched('206', 'field', 'notes', NAME_PATCH))], []],
  ['a patch entry in a template', '§3.4', 'crm-template-v1', [['206.patch', NAME_PATCH], ['206.body', DEL], ['206.base', { layer: CRM, rev: 1 }]], [at('206', 'invalid_base'), at('206', 'stale_patch')]],
  ['a patch entry without base over a template object', '§3.3', 'tenant-empty', [add({ ...patched('206', 'field', 'notes', NAME_PATCH), base: { layer: NAV, rev: 1 } })], [at('206', 'invalid_base')]],
  ['a patch entry of another kind than the object below', '§4.2 §4.4', 'tenant-empty', [add(patched('206', 'nav_item', 'notes', { set: { '/order': 3 } }))], [at('206', 'kind_changed')]],
  ['a patch entry with another key', '§4.2 §4.4', 'tenant-empty', [add(patched('206', 'field', 'memo', NAME_PATCH))], [at('206', 'key_changed')]],
  ['a patch that changes a field type', '§4.2 §4.4', 'tenant-empty', [add(patched('206', 'field', 'notes', { set: { '/type': 'text' } }))], [at('206', 'type_changed')]],
  ['a patch entry over no live object', '§3.2 §4.2', 'tenant-empty', [add(patched('9f3', 'field', 'gone', NAME_PATCH))], [at('9f3', 'stale_patch')]],
  ['a patch with a unit that does not apply', '§3.2 §4.2', 'tenant-empty', [add(patched('401', 'page', 'home', { nodes: { [id('7ff')]: { type: 'chart' } } }))], [at('401', 'stale_patch')]],
  ['a patch whose result fails the format of its kind', '§3.2 §4.2', 'tenant-empty', [add(patched('206', 'field', 'notes', { set: { '/name/en': '' } }))], [at('206', 'stale_patch')]],
];

describe('stackIssues (§4.2, §4.3)', () => {
  it.each(STACK)('%s (%s)', (_name, _clause, base, edits, expected) => {
    expect(stackIssues(stackOf(base, edits))).toEqual(expected);
  });
});

// §4.4: before is the template crm v1 alone, after it the edited template alone.
// biome-ignore format: a case table, one case per line
const CHANGE: [string, Edit[], Issue[]][] = [
  ['bodies, flags and names change', [['206.body.name.en', 'Memo'], ['204.body.indexed', false], ['206.body.required', true]], []],
  ['an object is removed', [['206', DEL]], []],
  ['a key changes', [['206.key', 'memo']], [at('206', 'key_changed')]],
  ['a kind changes', [['206.kind', 'nav_item'], ['206.body', { label: { en: 'N' }, order: 1 }]], [at('206', 'kind_changed')]],
  ['a field type changes', [['206.body.type', 'text']], [at('206', 'type_changed')]],
  ['storage and table change', [['102.body.storage', 'table'], ['102.body.table', 'deals']], [at('102', 'storage_changed')]],
];
describe('changeIssues (§4.4, R35)', () => {
  it.each(CHANGE)('%s', (_name, edits, expected) => {
    expect(changeIssues(stackOf('crm-template-v1', []), stackOf('crm-template-v1', edits))).toEqual(
      expected,
    );
  });
  it('the next version of the template changes nothing permanent (§4.4, R16)', () => {
    expect(changeIssues(stackOf('crm-template-v1', []), stackOf('crm-template-v2', []))).toEqual(
      [],
    );
  });
});

describe('the readers of a stack (§3.5, §3.6, §4.3)', () => {
  it('referencedIds names block roles, the page of openModal and of a then of runOperation, and a home page, and nothing of a theme (§4.3)', () => {
    const p = blockRoles(['502']);
    const modal = {
      ...p,
      root: { ...p.root, on: { click: { do: 'openModal', pageId: id('403') } } },
    };
    expect(referencedIds(own('b09', 'page', 'x_p', modal) as never)).toEqual([
      id('403'),
      id('502'),
    ]);
    const operation = page(undefined, RUN_OPERATION);
    expect(referencedIds(own('b09', 'page', 'x_p', operation) as never)).toEqual([id('403')]);
    const home = { ...role({}), homePageId: id('401') };
    expect(referencedIds(own('c01', 'role', 'x_r', home) as never)).toEqual([id('401')]);
    expect(referencedIds(own('e01', 'theme', 'x_t', THEME) as never)).toEqual([]);
  });
  const customized = stackOf('tenant-customized', []);
  it('effectiveConfig: a patch entry patches the body below; one that does not apply leaves it unpatched (§3.2)', () => {
    const notes = docOf('crm-template-v1').objects.find((o) => o.id === id('206'));
    const live = (patch: unknown) =>
      effectiveConfig(
        stackOf('tenant-empty', [add(patched('206', 'field', 'notes', patch))]),
      ).objects.find((o) => o.id === id('206'));
    expect(live(NAME_PATCH)).toEqual({
      ...notes,
      base: { layer: CRM, rev: 1 },
      body: { ...(notes?.body as object), name: { en: 'Memo', de: 'Notizen' } },
    });
    expect(live({ set: { '/name/en': '' } })).toEqual(notes);
    expect(live({ set: { '/order': 7 }, unset: ['/name/de'] })?.body).toEqual({
      ...(notes?.body as object),
      name: { en: 'Notes' },
      order: 7,
    });
  });
  it('effectiveConfig: live objects by kind, then id; overrides whole, tombstones hide (§3.2, §3.5, R38)', () => {
    const effective = effectiveConfig(customized);
    const ids = '101 102 201 202 203 204 205 206 a01 302 303 304 401 402 403 404 501 502';
    expect(effective.objects.map((o) => o.id)).toEqual(ids.split(' ').map(id));
    const tenantPage = docOf('tenant-customized').objects.find((o) => o.id === id('402'));
    expect(effective.objects.find((o) => o.id === id('402'))).toEqual(tenantPage);
    const reversed = {
      ...customized,
      doc: { schemaVersion: 1, objects: [...docOf('tenant-customized').objects].reverse() },
    };
    expect(effectiveConfig(reversed)).toEqual(effective);
  });
  it('toSchemaView: types by key, fields by order, options reduced to ids (§3.6)', () => {
    const schema = toSchemaView(effectiveConfig(stackOf('tenant-added-field', [])));
    expect(schema.types.map((t) => [t.key, t.fields.map((f) => f.key).join(' ')])).toEqual([
      ['company', 'name'],
      ['deal', 'title amount x_priority stage company notes'],
    ]);
    expect(schema.types[0]).toEqual({
      id: id('101'),
      key: 'company',
      storage: 'json',
      labelFieldId: id('201'),
      fields: [{ id: id('201'), key: 'name', type: 'text', required: true }],
    });
    expect(schema.types[1]?.fields.slice(3, 5)).toEqual([
      {
        id: id('204'),
        key: 'stage',
        type: 'choice',
        indexed: true,
        options: [{ id: 'open' }, { id: 'won' }, { id: 'lost' }],
      },
      { id: id('205'), key: 'company', type: 'reference', targetTypeId: id('101') },
    ]);
  });
  it('rolesOf: the live roles named, once each, ascending by id (§3.6)', () => {
    const effective = effectiveConfig(stackOf('crm-template-v1', []));
    expect(rolesOf(effective, [id('502'), id('999'), id('502'), id('501')])).toEqual(
      ['501', '502'].map((n) => {
        const { grants, rules } = body(n) as { grants: unknown; rules: unknown };
        return { id: id(n), grants, rules };
      }),
    );
  });
  it.each([
    ['crm-template-v1', '402', ['102', '202', '403']],
    ['crm-template-v1', '403', ['102', '204']],
    ['crm-template-v1', '303', ['302', '402']],
    ['crm-template-v1', '304', ['404', '501']],
    ['crm-template-v1', '502', ['101', '102', '203']],
    ['tabs-page-template', '2401', []],
    ['tenant-drawer', 'b01', ['b02']],
    ['tenant-removed-nav', '301', []],
  ])('referencedIds of %s %s (§4.3)', (name, n, expected) => {
    const object = docOf(name).objects.find((o) => o.id === id(n));
    expect(referencedIds(object as never)).toEqual(expected.map(id));
  });
});
