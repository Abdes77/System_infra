// What a staff script is written against (design part 19, 4.1). Types only, except the version
// constant: this file imports no workspace package and is safe in the browser. Scripts write
// `import type { ScriptContext } from '@erp/script-sdk'`; the compiler allows nothing else.
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export interface ScriptContext {
  input: Json;
  tenant: { id: string };
  run: {
    id: string;
    key: string;
    attempt: number;
    trigger: 'workflow' | 'datasource' | 'test';
    readOnly: boolean;
  };
  records: {
    list(typeId: string, query?: Json): Promise<Json>; // POST /records/list, the input of records.list minus typeId
    get(typeId: string, id: string): Promise<Json | null>;
    create(typeId: string, values: Record<string, Json>, opts?: { id?: string }): Promise<Json>;
    update(
      typeId: string,
      id: string,
      expectedVersion: number,
      values: Record<string, Json>,
    ): Promise<Json>;
    remove(typeId: string, id: string, expectedVersion: number): Promise<void>;
    search(text: string, opts?: Json): Promise<Json>;
    totals(typeId: string, query?: Json): Promise<Json>;
  };
  connectors: {
    call(
      connection: string,
      operation: string,
      input: Record<string, Json>,
    ): Promise<{ status: number; output: Record<string, Json> }>;
  };
  api(path: string, body: Json): Promise<Json>; // any public procedure, e.g. 'publicApi.schema'
  log(...values: unknown[]): void;
  newId(): string; // a UUID v7, as the platform makes them
}
export type ScriptMain = (ctx: ScriptContext) => Json | Promise<Json>;
export const SDK_VERSION = 1;
// Declared only: a script imports the type; the class that exists at run time is the one of
// `runtime/core.mjs` (T19AS02).
export declare class ScriptApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly issues?: { path: string; code: string }[];
}
