// How a version's document is read, in both storages (docs/design/part-04.md 2.5, 3.1): a
// version whose `doc` is the marker `ROWS_MARKER` is read from `tenant.config_object_revs` as of
// that version; any other version is its `doc`. The form of a version is decided per version, so
// a tenant in either storage reads every version it has. Shared by `tenant-store.ts` (storage 1)
// and `object-store.ts` (storage 2), which re-exports what is public. Server only.
import type { SqlRunner } from '@erp/db';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type ConfigObject,
  migrateConfigDoc,
  parseConfigDoc,
} from '../index.ts';

/** A transaction of one tenant: every query names its tenant as well as running under it. */
export type TenantTx = SqlRunner & { readonly tenantId: string };

/**
 * The `doc` of a version written in storage 2 and the `draft` of an open storage-2 draft. Always
 * this literal, whatever `CONFIG_SCHEMA_VERSION` is: it has no `objects`, so a build from before
 * part 4 refuses it as `CONFIG_FORMAT` (fails closed).
 */
export const ROWS_MARKER: { readonly schemaVersion: 2; readonly stored: 'rows' } = Object.freeze({
  schemaVersion: 2,
  stored: 'rows',
});

/** Whether a stored `doc` (or `draft`) is the marker and its entries are rows. */
export function isRowsMarker(stored: unknown): boolean {
  const value = typeof stored === 'string' ? safeParse(stored) : stored;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const { schemaVersion, stored: form } = value as Record<string, unknown>;
  return keys.length === 2 && schemaVersion === 2 && form === 'rows';
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Thrown by a store whose lock finds the tenant in the other storage; nothing was written. */
export class ConfigStorageMoved extends Error {
  constructor(readonly storage: number) {
    super(`the configuration of the tenant is in storage ${storage}`);
    this.name = 'ConfigStorageMoved';
  }
}

/** A stored entry: the object it holds (null: none), in the format it was written in. */
export interface StoredEntry {
  id: string;
  format: number;
  entry: unknown;
}

const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);

/**
 * The entries in the current format, by object id (null: no entry). An entry of an older format
 * is brought forward with `migrateConfigDoc`; one of a format this build does not know, or one
 * whose `id` is not the object id it is stored under, is refused (`CONFIG_FORMAT` or an error).
 */
export function entriesOf(stored: readonly StoredEntry[]): Map<string, ConfigObject | null> {
  const result = new Map<string, ConfigObject | null>();
  const byFormat = new Map<number, { id: string; entry: unknown }[]>();
  for (const row of stored) {
    const entry = row.entry == null ? null : json(row.entry);
    if (entry === null) {
      result.set(row.id, null);
      continue;
    }
    const format = Number(row.format);
    const group = byFormat.get(format) ?? [];
    group.push({ id: row.id, entry });
    byFormat.set(format, group);
  }
  for (const [format, group] of byFormat) {
    const objects =
      format === CONFIG_SCHEMA_VERSION
        ? group.map((g) => g.entry)
        : migrateConfigDoc({ schemaVersion: format, objects: group.map((g) => g.entry) }).objects;
    group.forEach((g, i) => {
      const object = objects[i] as ConfigObject | undefined;
      if (!object || object.id !== g.id) {
        throw new Error(`config entry ${g.id} does not hold its own object`);
      }
      result.set(g.id, object);
    });
  }
  return result;
}

/** A document of the current format from entries by id; null entries are left out. */
export function docOfEntries(entries: Map<string, ConfigObject | null>): ConfigDoc {
  const objects = [...entries.values()].filter((o): o is ConfigObject => o !== null);
  objects.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return parseConfigDoc({ schemaVersion: CONFIG_SCHEMA_VERSION, objects });
}

/**
 * The document the rows of `tenant.config_object_revs` give as of `version`: per object the newest
 * row with `from_version <= version`, without the null entries (design 3.1).
 */
export async function rowsDoc(tx: TenantTx, version: number): Promise<ConfigDoc> {
  const rows = await tx.query(
    `select distinct on (object_id) object_id::text as id, format, entry
       from tenant.config_object_revs
      where tenant_id = $1::uuid and from_version <= $2
      order by object_id, from_version desc`,
    [tx.tenantId, version],
  );
  return docOfEntries(entriesOf(rows as unknown as StoredEntry[]));
}

/**
 * The document of a version, or null when the tenant has no such version: when the version's
 * `doc` is the marker, from the rows as of that version; otherwise the `doc` itself. The one
 * reader of a version's document in both stores.
 */
export async function readVersionDoc(tx: TenantTx, version: number): Promise<ConfigDoc | null> {
  const rows = await tx.query(
    `select doc from tenant.config_versions where tenant_id = $1::uuid and version = $2`,
    [tx.tenantId, version],
  );
  const row = rows[0];
  if (!row) return null;
  const stored = json(row.doc);
  return isRowsMarker(stored) ? rowsDoc(tx, version) : parseConfigDoc(stored);
}

/** Whether a version of the tenant is stored as rows (its `doc` is the marker). */
export async function isRowsVersion(tx: TenantTx, version: number): Promise<boolean> {
  const rows = await tx.query(
    `select doc = $3::jsonb as rows from tenant.config_versions
      where tenant_id = $1::uuid and version = $2`,
    [tx.tenantId, version, JSON.stringify(ROWS_MARKER)],
  );
  return rows[0]?.rows === true;
}
