// `contractToJson`: a stable JSON description of a contract, the input of the compatibility check
// (`pnpm check:contract`). Procedures ordered by path, every object's keys and every `required`
// list sorted, input and output as JSON Schema; equal contracts give equal text, whatever the
// order they were written in.
import { type AnyContractRouter, isContractProcedure } from '@orpc/contract';
import { z } from 'zod';

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface ProcedureJson {
  /** The keys from the root of the router, joined with `.`: `records.list`. */
  path: string;
  meta: JsonValue;
  /** JSON Schema of what the client sends; `null` for a procedure without input. */
  input: JsonValue;
  /** JSON Schema of what the server answers; `null` when not declared. */
  output: JsonValue;
  /** Error code to its status and the JSON Schema of its data (`null` without data). */
  errors: { [code: string]: { status: number | null; data: JsonValue } };
}
export interface ContractJson {
  format: 1;
  procedures: ProcedureJson[];
}

const sorted = (v: unknown): JsonValue => {
  if (Array.isArray(v)) return v.map(sorted);
  if (v !== null && typeof v === 'object') {
    const out: { [key: string]: JsonValue } = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x === undefined) continue;
      // `required` is a set of names: its order says nothing.
      out[k] = k === 'required' && Array.isArray(x) ? sorted([...x].sort()) : sorted(x);
    }
    return out;
  }
  if (v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null) {
    return v;
  }
  throw new TypeError(`not JSON: ${typeof v}`);
};

function schemaJson(schema: unknown, io: 'input' | 'output', where: string): JsonValue {
  if (schema === undefined) return null;
  if (!(schema instanceof z.ZodType)) {
    throw new TypeError(`${where}: only Zod schemas can be described`);
  }
  return sorted(z.toJSONSchema(schema, { io, target: 'draft-2020-12' }));
}

/** Calls `fn` for every procedure of `router` with its path, in path order. */
export function eachProcedure(
  router: AnyContractRouter,
  fn: (path: string[], procedure: AnyContractRouter) => void,
  prefix: string[] = [],
): void {
  if (isContractProcedure(router)) {
    fn(prefix, router);
    return;
  }
  const entries = Object.entries(router as Record<string, AnyContractRouter>);
  for (const [key, child] of entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    eachProcedure(child, fn, [...prefix, key]);
  }
}

/** The paths of every procedure, sorted: `['billing.portal', 'billing.status', ...]`. */
export function procedurePaths(router: AnyContractRouter): string[] {
  const out: string[] = [];
  eachProcedure(router, (path) => out.push(path.join('.')));
  return out;
}

/**
 * The meta of every procedure by its path (`records/list`), as `contractToJson` gives it. For code
 * that reads only the metas: it describes no schema, which takes most of the time of `contractToJson`.
 */
export function procedureMetas<Meta>(router: AnyContractRouter): ReadonlyMap<string, Meta> {
  const out = new Map<string, Meta>();
  eachProcedure(router, (segments, p) => {
    if (isContractProcedure(p)) out.set(segments.join('/'), sorted(p['~orpc'].meta) as Meta);
  });
  return out;
}

export function contractToJson(router: AnyContractRouter): ContractJson {
  const procedures: ProcedureJson[] = [];
  eachProcedure(router, (segments, p) => {
    if (!isContractProcedure(p)) return;
    const path = segments.join('.');
    const def = p['~orpc'];
    const errors: ProcedureJson['errors'] = {};
    for (const code of Object.keys(def.errorMap).sort()) {
      const item = def.errorMap[code];
      if (!item) continue;
      errors[code] = {
        status: item.status ?? null,
        data: schemaJson(item.data, 'output', `${path} error ${code}`),
      };
    }
    procedures.push({
      path,
      meta: sorted(def.meta),
      input: schemaJson(def.inputSchema, 'input', `${path} input`),
      output: schemaJson(def.outputSchema, 'output', `${path} output`),
      errors,
    });
  });
  return { format: 1, procedures };
}
