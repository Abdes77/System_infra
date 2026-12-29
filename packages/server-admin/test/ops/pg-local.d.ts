// `tools/standby/pg-local.mjs` is plain JavaScript; the helpers of packages/db/test/ops-role use this
// part of it.
declare module '*/standby/pg-local.mjs' {
  export interface LocalCluster {
    query(database: string, sql: string): Promise<unknown>;
    createDatabase(name: string): Promise<void>;
    stop(): Promise<void>;
  }
  export function startCluster(): Promise<LocalCluster>;
  export function envOf(
    cluster: LocalCluster,
    database: string,
  ): Record<string, string | undefined>;
}
