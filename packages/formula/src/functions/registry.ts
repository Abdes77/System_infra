// The function registry: the extension point of the language. Each function module calls
// `defineFunction` once; the checker and the interpreter read flags, never names.
import type { FunctionDef } from '../types.ts';

const registry = new Map<string, FunctionDef>();
const NAME = /^[A-Z][A-Z0-9_]*$/;

export function defineFunction(def: FunctionDef): void {
  if (!NAME.test(def.name)) throw new Error(`formula function name "${def.name}" is not valid`);
  if (registry.has(def.name)) throw new Error(`formula function ${def.name} is defined twice`);
  registry.set(def.name, def);
}

export function lookupFunction(name: string): FunctionDef | undefined {
  return registry.get(name);
}

export function functionList(): {
  name: string;
  params: string[];
  returns: string;
  volatile: boolean;
  docKey: string;
}[] {
  return [...registry.values()]
    .map((d) => ({
      name: d.name,
      params: d.params,
      returns: d.returns,
      volatile: d.volatile === true,
      docKey: `formula:fn.${d.name}`,
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
