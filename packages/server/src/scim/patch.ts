// Reading the bodies of the SCIM server, for every resource (docs/design/part-12.md 2.21; RFC 7643
// section 2.1, RFC 7644 section 3.5.2; step T12ES12a): attributes by name without regard to case, and
// a `PatchOp` as a flat list of changes. Both ways the directories write a change arrive the same:
// `{ op, path, value }` (Entra ID) and `{ op, value: { <attribute>: ... } }` without a path (Okta).
// What a change means for a resource is that resource's file (`users.ts`).
import { invalidPath, invalidSyntax, invalidValue, ScimError } from './errors.ts';

export const PATCH_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
export const USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const GROUP_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Group';
export const ENTERPRISE_SCHEMA = 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User';

type JsonObject = Record<string, unknown>;

export const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The value of an attribute, whatever the case of its name; undefined when it is absent. */
export function attributeOf(object: JsonObject, name: string): unknown {
  const wanted = name.toLowerCase();
  const key = Object.keys(object).find((k) => k.toLowerCase() === wanted);
  return key === undefined ? undefined : object[key];
}

/** A request body as an object that names `schema` in its `schemas`; throws `invalidSyntax`. */
export function messageOf(body: unknown, schema: string): JsonObject {
  if (!isObject(body)) throw invalidSyntax('The body must be a JSON object');
  const schemas = attributeOf(body, 'schemas');
  const named =
    Array.isArray(schemas) &&
    schemas.some((s) => typeof s === 'string' && s.toLowerCase() === schema.toLowerCase());
  if (!named) throw invalidSyntax(`schemas must contain ${schema}`);
  return body;
}

/** True or false; Entra ID also sends the texts `"True"` and `"False"`. Throws `invalidValue`. */
export function booleanOf(name: string, value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const text = typeof value === 'string' ? value.toLowerCase() : '';
  if (text !== 'true' && text !== 'false') throw invalidValue(`${name} must be true or false`);
  return text === 'true';
}

/** One change of one attribute. Names are in lower case. */
export interface PatchChange {
  op: 'add' | 'replace' | 'remove';
  /** The attribute, for example `name`, `active`, `members`. */
  attribute: string;
  /** Its sub-attribute (`givenname` of `name.givenName`), or null. */
  sub: string | null;
  /** The text inside `[...]` of the path, for `parseFilter`, or null. */
  filter: string | null;
  /** True for an attribute of the enterprise extension: no resource here stores one. */
  extension: boolean;
  /** Undefined for a `remove` without one. */
  value: unknown;
}

type Target = Omit<PatchChange, 'op' | 'value'>;

const CORE_SCHEMAS = [USER_SCHEMA, GROUP_SCHEMA].map((s) => s.toLowerCase());
const EXTENSION = ENTERPRISE_SCHEMA.toLowerCase();
/** `attribute`, `attribute.sub`, `attribute[filter]` or `attribute[filter].sub`. */
const PATH = /^([a-z$][\w$-]*)(?:\[(.+)\])?(?:\.([a-z$][\w$-]*))?$/i;

/** What a path names; throws `invalidPath`. */
function targetOf(path: string): Target {
  let rest = path.trim();
  const lower = rest.toLowerCase();
  if (lower === EXTENSION || lower.startsWith(`${EXTENSION}:`)) {
    return { attribute: lower, sub: null, filter: null, extension: true };
  }
  const core = CORE_SCHEMAS.find((s) => lower.startsWith(`${s}:`));
  if (core) rest = rest.slice(core.length + 1);
  const [, attribute, filter, sub] = PATH.exec(rest) ?? [];
  if (attribute === undefined) throw invalidPath('The path of an operation is not valid');
  return {
    attribute: attribute.toLowerCase(),
    sub: sub?.toLowerCase() ?? null,
    filter: filter ?? null,
    extension: false,
  };
}

function changesOf(operation: unknown): PatchChange[] {
  if (!isObject(operation)) throw invalidSyntax('An operation must be an object');
  const name = attributeOf(operation, 'op');
  const op = typeof name === 'string' ? name.toLowerCase() : '';
  if (op !== 'add' && op !== 'replace' && op !== 'remove') {
    throw invalidSyntax('op must be add, replace or remove');
  }
  const path = attributeOf(operation, 'path');
  const value = attributeOf(operation, 'value');
  if (path !== undefined && path !== null) {
    if (typeof path !== 'string') throw invalidPath('The path of an operation must be a text');
    if (op !== 'remove' && value === undefined) throw invalidValue(`${op} needs a value`);
    return [{ op, ...targetOf(path), value }];
  }
  if (op === 'remove') throw new ScimError(400, 'remove needs a path', 'noTarget');
  if (!isObject(value)) throw invalidValue(`${op} without a path needs an object as its value`);
  return Object.entries(value).map(([key, item]) => ({ op, ...targetOf(key), value: item }));
}

/** The changes of a `PatchOp` body, in their order. Throws a `400`. */
export function parsePatch(body: unknown): PatchChange[] {
  const operations = attributeOf(messageOf(body, PATCH_SCHEMA), 'operations');
  if (!Array.isArray(operations) || operations.length === 0) {
    throw invalidSyntax('Operations must be a list of at least one operation');
  }
  return operations.flatMap(changesOf);
}
