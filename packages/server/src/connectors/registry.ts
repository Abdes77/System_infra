// The connector registry (docs/design/part-08.md 2.12 and 4.2): the approved kinds of outside
// system, as code. A connector names its feature key, the hosts it may call, its settings, the
// names of its secrets and its operations; an operation builds an `EgressRequest` that holds
// secrets only as `{{secret:<name>}}` placeholders, which the gate fills in. This module holds
// the types and the functions; `types/index.ts` registers the built-in connectors.
import { FEATURE_KEYS, type FeatureKey, type Json, type JsonObject } from '@erp/config';
import type { EgressPolicy, EgressRequest, EgressResponse } from '@erp/egress';

export interface ConnectorField {
  name: string;
  type: 'text' | 'url' | 'number' | 'boolean' | 'choice' | 'json';
  /** Catalog key (namespace `connectors`); the server never translates it. */
  labelKey: string;
  required?: boolean;
  /** Required only when another field of the same form holds this value. */
  requiredWhen?: { field: string; equals: string };
  options?: string[];
  /** Text and url: the most characters; number: the largest value. */
  max?: number;
  /** Text: an anchored regular expression source the value must match (data, not code). */
  pattern?: string;
}

export interface ConnectorOutputField {
  name: string;
  type: 'text' | 'number' | 'boolean' | 'date';
  labelKey: string;
}

/** An output a workflow step declares for a `declared` operation: a JSON pointer and a type. */
export interface DeclaredOutput {
  name: string;
  pointer: string;
  type: string;
}

export interface ConnectionView {
  host: string;
  settings: JsonObject;
}

export interface ConnectorOperation {
  key: string;
  labelKey: string;
  /** What a workflow step fills. */
  input: ConnectorField[];
  /** 'declared': the step declares JSON pointers (http). */
  output: ConnectorOutputField[] | 'declared';
  /** Throws `ConnectorInputError` for an input it refuses. Secrets only as placeholders. */
  build(
    conn: ConnectionView,
    input: JsonObject,
  ): EgressRequest & { policy?: Partial<EgressPolicy> };
  read(res: EgressResponse, declared?: DeclaredOutput[]): Record<string, Json>;
  /**
   * For an answer of status 400 or more: a small JSON detail of the outside system's error (for
   * the Graph API its `code`, `error_subcode` and `type`), or null. `callConnector` cleans it like
   * an output and returns it as `detail` of the failed result; the call record never holds it.
   * Pure; it reads only the answer it is given.
   */
  readError?(res: EgressResponse): JsonObject | null;
  /**
   * The success result carries the answer's bytes and content type (`body`, `contentType`)
   * besides `output`; `build`'s `policy.maxResponseBytes` bounds them (a larger answer is the
   * gate's `response_too_large`).
   */
  raw?: true;
}

export interface ConnectorDef {
  key: string;
  feature: FeatureKey;
  nameKey: string;
  hosts: { fixed: string[] } | { fromSetting: 'baseUrl' };
  settings: ConnectorField[];
  secrets: { name: string; labelKey: string }[];
  operations: ConnectorOperation[];
  /** The call `connections.test` makes, and the statuses that count as success. */
  test?: { operation: string; input: JsonObject; ok?: (status: number) => boolean };
  /**
   * Extra secrets handed to the gate, derived from the opened values (never put in a request
   * by `build`). Pure; throws `ConnectorInputError` for a secret value it refuses.
   */
  deriveSecrets?(values: Readonly<Record<string, string>>): Record<string, string>;
  /**
   * Opened values `callConnector` cleans from an answer besides the ones the gate injected (the
   * gate cleans only those): a value an outside system can give back in another form, such as
   * the password of a `basic` header it decodes. Pure; an empty value is ignored.
   */
  cleanSecrets?(values: Readonly<Record<string, string>>): string[];
}

/** An input (or a secret value) a connector refuses; T08AS07 reports it as `invalid_input`. */
export class ConnectorInputError extends Error {
  readonly code: string;
  readonly path: string;

  constructor(code: string, path: string, message?: string) {
    super(message ?? `connector input refused: ${code} at ${path}`);
    this.name = 'ConnectorInputError';
    this.code = code;
    this.path = path;
  }
}

/** Every built-in connector reaches its host on port 443 only (design 2.7). */
export const CONNECTOR_PORTS: readonly number[] = [443];

const registry = new Map<string, ConnectorDef>();

/** Registers a connector at module load; a duplicate key, unknown feature or missing build throws. */
export function defineConnector(def: ConnectorDef): ConnectorDef {
  if (typeof def.key !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(def.key)) {
    throw new TypeError(`defineConnector: invalid key ${String(def.key)}`);
  }
  if (registry.has(def.key)) throw new TypeError(`defineConnector: duplicate key ${def.key}`);
  if (!(FEATURE_KEYS as readonly string[]).includes(def.feature)) {
    throw new TypeError(`defineConnector: ${def.key} names an unknown feature key ${def.feature}`);
  }
  if ('fixed' in def.hosts && def.hosts.fixed.length === 0) {
    throw new TypeError(`defineConnector: ${def.key} lists no fixed host`);
  }
  if ('fromSetting' in def.hosts && !def.settings.some((s) => s.name === 'baseUrl')) {
    throw new TypeError(`defineConnector: ${def.key} takes its host from a missing setting`);
  }
  const ops = new Set<string>();
  for (const op of def.operations) {
    if (typeof op.build !== 'function') {
      throw new TypeError(`defineConnector: ${def.key}.${op.key} has no build`);
    }
    if (typeof op.read !== 'function') {
      throw new TypeError(`defineConnector: ${def.key}.${op.key} has no read`);
    }
    if (op.readError !== undefined && typeof op.readError !== 'function') {
      throw new TypeError(
        `defineConnector: ${def.key}.${op.key} has a readError that is no function`,
      );
    }
    if (op.raw !== undefined && op.raw !== true) {
      throw new TypeError(`defineConnector: ${def.key}.${op.key} has a raw that is not true`);
    }
    if (ops.has(op.key)) throw new TypeError(`defineConnector: ${def.key}.${op.key} is repeated`);
    ops.add(op.key);
  }
  if (def.test && !ops.has(def.test.operation)) {
    throw new TypeError(`defineConnector: ${def.key} tests a missing operation`);
  }
  registry.set(def.key, def);
  return def;
}

/** The registered connectors, in registration order. */
export function connectorTypes(): readonly ConnectorDef[] {
  return [...registry.values()];
}

export function getConnector(key: string): ConnectorDef | undefined {
  return registry.get(key);
}

function baseUrlOf(settings: JsonObject): URL {
  const raw = settings.baseUrl;
  if (typeof raw !== 'string') throw new ConnectorInputError('invalid_setting', 'settings.baseUrl');
  try {
    return new URL(raw);
  } catch {
    throw new ConnectorInputError('invalid_setting', 'settings.baseUrl');
  }
}

/** The host a connection calls: the fixed host, or the lower-case host of `baseUrl`. */
export function hostOf(def: ConnectorDef, settings: JsonObject): string {
  if ('fixed' in def.hosts) return def.hosts.fixed[0] ?? '';
  return baseUrlOf(settings).hostname.toLowerCase().replace(/\.$/, '');
}

/** The one policy of create, update and `callConnector`: the connector's hosts, port 443 only. */
export function policyFor(def: ConnectorDef, settings: JsonObject): EgressPolicy {
  const hosts = 'fixed' in def.hosts ? [...def.hosts.fixed] : [hostOf(def, settings)];
  return { hosts, ports: [...CONNECTOR_PORTS] };
}

const isBlank = (v: unknown): boolean => v === undefined || v === null || v === '';

/** Problems of an `https` URL that bounds every call: parse, scheme, user info, query, fragment. */
function urlIssue(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return true;
  }
  return (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== '' ||
    value.includes('#') ||
    value.includes('?')
  );
}

function fieldIssue(field: ConnectorField, value: Json): boolean {
  switch (field.type) {
    case 'text':
      if (typeof value !== 'string') return true;
      if (field.max !== undefined && value.length > field.max) return true;
      return field.pattern !== undefined && !new RegExp(`^(?:${field.pattern})$`).test(value);
    case 'url':
      if (typeof value !== 'string') return true;
      if (field.max !== undefined && value.length > field.max) return true;
      return urlIssue(value);
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return true;
      return field.max !== undefined && value > field.max;
    case 'boolean':
      return typeof value !== 'boolean';
    case 'choice':
      return typeof value !== 'string' || !(field.options ?? []).includes(value);
    case 'json':
      return false;
  }
}

/** The settings a connector refuses: unknown names, required fields, types, options, `max`. */
export function settingIssues(
  def: ConnectorDef,
  settings: JsonObject,
): { path: string; code: 'invalid_setting' }[] {
  const issues: { path: string; code: 'invalid_setting' }[] = [];
  const known = new Set(def.settings.map((f) => f.name));
  for (const name of Object.keys(settings)) {
    if (!known.has(name)) issues.push({ path: `settings.${name}`, code: 'invalid_setting' });
  }
  for (const field of def.settings) {
    const value = Object.hasOwn(settings, field.name) ? settings[field.name] : undefined;
    const when = field.requiredWhen;
    const required =
      field.required === true ||
      (when !== undefined &&
        Object.hasOwn(settings, when.field) &&
        settings[when.field] === when.equals);
    if (isBlank(value)) {
      if (required) issues.push({ path: `settings.${field.name}`, code: 'invalid_setting' });
      continue;
    }
    if (fieldIssue(field, value as Json)) {
      issues.push({ path: `settings.${field.name}`, code: 'invalid_setting' });
    }
  }
  return issues;
}
