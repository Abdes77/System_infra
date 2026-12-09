// Names of the units of a merged object in words, and the text of a unit's value (design part 4,
// 3.4: the path, or `node:<id>`, `node:<id>/settings/<key>`, `option:<id>/label/<lang>`, …). The
// functions return a catalog key (under `upgradeReview.unit`) and its values; the screen translates.

export interface UnitName {
  key: string;
  values: Record<string, string>;
}

/** The last eight characters of an id (the first ones are alike in ids made together): enough to tell blocks apart. */
const short = (id: string): string => id.slice(-8);

const NODE_PARTS: Record<string, string> = {
  place: 'nodePlace',
  type: 'nodeType',
  settings: 'nodeSettings',
  visibleWhen: 'nodeVisibleWhen',
  roles: 'nodeRoles',
};
const TEXT_MEMBERS = new Set(['title', 'label', 'name']);

/** The name of a unit as a catalog key with its values; an unknown shape is a member by its path. */
export function describeUnit(unit: string): UnitName {
  const node = /^node:([^/]+)(?:\/(.+))?$/.exec(unit);
  if (node) {
    const id = short(node[1] as string);
    const [part, ...rest] = (node[2] ?? '').split('/');
    const key = rest.join('/');
    if (part === '') return { key: 'node', values: { id } };
    if (part === 'settings' && key !== '') return { key: 'nodeSetting', values: { id, name: key } };
    if (part === 'on' && key !== '') return { key: 'nodeOn', values: { id, name: key } };
    const known = NODE_PARTS[part as string];
    if (known && key === '') return { key: known, values: { id } };
    return { key: 'member', values: { path: unit } };
  }
  const option = /^option:([^/]+)(?:\/(.+))?$/.exec(unit);
  if (option) {
    const id = short(option[1] as string);
    const rest = option[2] ?? '';
    if (rest === '') return { key: 'option', values: { id } };
    if (rest === 'place') return { key: 'optionPlace', values: { id } };
    if (rest.startsWith('label/')) {
      return { key: 'optionLabel', values: { id, name: rest.slice('label/'.length) } };
    }
    return { key: 'member', values: { path: unit } };
  }
  const [member = '', a, b, c] = unit.replace(/^\//, '').split('/');
  const count = unit.replace(/^\//, '').split('/').length;
  if (member === 'root' && count === 1) return { key: 'root', values: {} };
  if (TEXT_MEMBERS.has(member) && a !== undefined && count === 2) {
    return { key: 'text', values: { member, name: a } };
  }
  if (member === 'grants' && a !== undefined && count === 2) {
    return { key: 'grant', values: { name: a } };
  }
  if (member === 'colors' && a !== undefined && count === 2) {
    return { key: 'color', values: { name: a } };
  }
  if (member === 'rules' && a !== undefined) {
    const id = short(a);
    if (count === 2) return { key: 'rule', values: { id } };
    if (count === 3 && b !== undefined) return { key: 'ruleAction', values: { id, name: b } };
    if (count === 4 && b === 'fields' && c !== undefined) {
      return { key: 'ruleField', values: { id, name: short(c) } };
    }
  }
  return { key: 'member', values: { path: unit } };
}

/** How long a value may be before it is folded. */
export const FOLD_AT = 80;

/** A value as text for the screen: compact JSON when short, else indented; `undefined` for a value that is not there. */
export function valueText(value: unknown): string | undefined {
  const compact = JSON.stringify(value);
  if (compact === undefined) return undefined;
  return compact.length <= FOLD_AT ? compact : (JSON.stringify(value, null, 2) ?? compact);
}

/** Whether a value is long enough to be folded on the screen. */
export const isFolded = (text: string): boolean => text.length > FOLD_AT;

/** The line a folded value shows: the text on one line, cut at `FOLD_AT`. */
export function foldedHead(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > FOLD_AT ? `${flat.slice(0, FOLD_AT)}…` : flat;
}
