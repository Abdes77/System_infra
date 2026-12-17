// The adapter registry (docs/design/part-37.md M2 and section 10), on the pattern of the
// connector registry (`defineConnector`): each vendor file registers its adapter at module load.
// Production code reaches the adapters only through `adapters/index.ts`, which imports the vendor
// files; this module holds the functions.
import { getConnector } from '../connectors/index.ts';
import type { IntegrationAdapter } from './adapter.ts';

const registry = new Map<string, IntegrationAdapter>();

/**
 * Registers an adapter. Throws for a duplicate key, a connector `getConnector` does not know (or
 * one another adapter already uses), a repeated object key, and a `parent` that names no object
 * of the adapter.
 */
export function defineAdapter(adapter: IntegrationAdapter): IntegrationAdapter {
  if (typeof adapter.key !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(adapter.key)) {
    throw new TypeError(`defineAdapter: invalid key ${String(adapter.key)}`);
  }
  if (registry.has(adapter.key)) throw new TypeError(`defineAdapter: duplicate key ${adapter.key}`);
  if (getConnector(adapter.connector) === undefined) {
    throw new TypeError(`defineAdapter: ${adapter.key} names an unknown connector`);
  }
  if (adapterForConnector(adapter.connector) !== undefined) {
    throw new TypeError(`defineAdapter: ${adapter.key} names a connector of another adapter`);
  }
  if (typeof adapter.push !== 'function') {
    throw new TypeError(`defineAdapter: ${adapter.key} has no push`);
  }
  const keys = new Set<string>();
  for (const object of adapter.objects) {
    if (keys.has(object.key)) {
      throw new TypeError(`defineAdapter: ${adapter.key}.${object.key} is repeated`);
    }
    keys.add(object.key);
  }
  for (const object of adapter.objects) {
    if (object.parent !== undefined && !keys.has(object.parent.object)) {
      throw new TypeError(`defineAdapter: ${adapter.key}.${object.key} names a missing parent`);
    }
  }
  registry.set(adapter.key, adapter);
  return adapter;
}

export function getAdapter(key: string): IntegrationAdapter | undefined {
  return registry.get(key);
}

/** The adapter that calls through a connector, if any. */
export function adapterForConnector(connectorKey: string): IntegrationAdapter | undefined {
  for (const adapter of registry.values()) {
    if (adapter.connector === connectorKey) return adapter;
  }
  return undefined;
}

/** The registered adapters, in registration order. */
export function adapters(): readonly IntegrationAdapter[] {
  return [...registry.values()];
}
