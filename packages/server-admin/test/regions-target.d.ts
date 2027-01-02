// The types of the local two regions (tools/db/regions-target.mjs), as far as the fixture of
// packages/db/test/regions/two-regions.ts takes them, for `pnpm typecheck` of these tests.
declare module '*/db/regions-target.mjs' {
  type Region = 'eu' | 'na';
  type Vars = Record<string, string | undefined>;
  /** A connection to the platform database, as tools/db/databases.mjs takes one. */
  interface Registry {
    unsafe(text: string, params?: unknown[]): Promise<object[]>;
  }
  export function localUrl(
    role: 'client' | 'admin' | 'ops' | 'migrator' | 'dispatch',
    name: string,
  ): string;
  export function regionVars(region: Region, names: Record<string, string>, keys: string): Vars;
  export function registerRegionDatabase(
    sql: Registry,
    database: { id: string; region: string; name: string; vars: Vars; keys: unknown },
  ): Promise<void>;
  export function openRegion(sql: Registry, region: string): Promise<void>;
}
