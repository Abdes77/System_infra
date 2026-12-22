// The kinds of data source (docs/design/part-09.md 4.6): the extension point through which rows
// come from somewhere. `connector` (`connector-kind.ts`) is the first; the scripts of T19 add
// theirs with `defineDataSourceKind`.
import type { DataSourceBody, FeatureKey, Json } from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import type { ParamValues } from './rows.ts';

export interface DataSourceContext {
  db: TenantDb;
  actor: Actor;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
  body: DataSourceBody;
  params: ParamValues;
}

export interface DataSourceKind {
  kind: string;
  feature: FeatureKey;
  /** Asked on every call, before any cache: what the rows depend on besides body and params, or a refusal. */
  state(ctx: DataSourceContext): Promise<{ state: string } | { error: string }>;
  rows(
    ctx: DataSourceContext,
    maxRows: number,
  ): Promise<{ rows: Json[][]; truncated: boolean } | { error: string; status?: number }>;
}

const kinds = new Map<string, DataSourceKind>();

/** Registers a kind at module load; a second, different one of the same name throws. */
export function defineDataSourceKind(kind: DataSourceKind): void {
  const known = kinds.get(kind.kind);
  if (known !== undefined && known !== kind) {
    throw new TypeError(`defineDataSourceKind: duplicate kind ${kind.kind}`);
  }
  kinds.set(kind.kind, kind);
}

export function dataSourceKind(kind: string): DataSourceKind | undefined {
  return kinds.get(kind);
}
