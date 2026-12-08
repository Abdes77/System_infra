// `envFromJson(name)`: a `TypeEnv` over `test/envs.json` (docs/FORMULAS.md, "Environments").
// Shared by the tests that check or run formulas. Lookups use `Object.hasOwn`, so `__proto__`,
// `constructor` and the like are no names; envs are built once and point at each other lazily
// (`task.deal` leads back to `deal`).
import type { FieldInfo, FType, TypeEnv } from '../src/types.ts';
import { type EnvJson, type Envs, loadEnvs } from './corpus-format.ts';

let envs: Envs | undefined;
const cache = new Map<string, TypeEnv>();

function own<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The env of envs.json named `name`; throws for a name the file does not have. */
export function envFromJson(name: string): TypeEnv {
  const cached = cache.get(name);
  if (cached !== undefined) return cached;
  envs ??= loadEnvs();
  const json: EnvJson | undefined = own(envs, name);
  if (json === undefined) throw new Error(`envs.json has no env "${name}"`);
  const env: TypeEnv = {
    field(key) {
      const f = own(json.fields, key);
      if (f === undefined) return undefined;
      const info: FieldInfo = { id: f.id, type: f.type };
      if (f.target !== undefined) info.target = envFromJson(f.target);
      if (f.options !== undefined) info.options = f.options.map((o) => ({ ...o }));
      if (f.computed !== undefined) info.computed = f.computed;
      if (f.filterOps !== undefined) info.filterOps = [...f.filterOps];
      if (f.unusable === true) info.unusable = true;
      return info;
    },
    reverse(key) {
      const r = own(json.reverse, key);
      if (r === undefined) return undefined;
      return { typeId: r.typeId, fieldId: r.fieldId, env: envFromJson(r.env) };
    },
    variable(key) {
      const v = own(json.vars, key);
      if (v === undefined) return undefined;
      if (typeof v === 'object' && 'record' in v) return { record: envFromJson(v.record) };
      return v as FType;
    },
  };
  cache.set(name, env);
  return env;
}

/** The type id of an env of envs.json. */
export function typeIdOf(name: string): string {
  envs ??= loadEnvs();
  const json = own(envs, name);
  if (json === undefined) throw new Error(`envs.json has no env "${name}"`);
  return json.typeId;
}
