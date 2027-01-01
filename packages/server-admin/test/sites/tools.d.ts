// The local target of two regions is plain JavaScript; `twoRegions` of packages/db, which
// switch.test.ts uses, takes these parts of it.
declare module '*/db/regions-target.mjs' {
  type Vars = Record<string, string | undefined>;
  export function localUrl(role: string, name: string): string;
  export function regionVars(
    region: 'eu' | 'na',
    names: Record<string, string>,
    keys: string,
  ): Vars;
  export function registerRegionDatabase(
    sql: unknown,
    database: { id: string; region: string; name: string; vars: unknown; keys: unknown },
  ): Promise<void>;
  export function openRegion(sql: unknown, region: string): Promise<void>;
}
