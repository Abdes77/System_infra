// The views and operations of one module, and a list of modules (design part 60, 4.1).
import { partName, refuse } from './check.ts';
import type { ModuleOperationSpec } from './operation.ts';
import type { ModuleViewSpec } from './view.ts';

export interface ModuleParts {
  readonly module: string;
  readonly views: readonly ModuleViewSpec[];
  readonly operations: readonly ModuleOperationSpec[];
}

/** Groups the parts of one module: all of that module, no name twice, be it a view or an operation. */
export function defineModuleParts(
  module: string,
  parts: Pick<ModuleParts, 'views' | 'operations'>,
): ModuleParts {
  // A module without parts is checked too: any name will do beside it.
  partName(module, 'any');
  const names = new Set<string>();
  for (const part of [...parts.views, ...parts.operations]) {
    if (part.module !== module) refuse(`${part.fullName} is not a part of module ${module}.`);
    if (names.has(part.name)) refuse(`${part.fullName} is declared twice.`);
    names.add(part.name);
  }
  return Object.freeze({
    module,
    views: Object.freeze([...parts.views]),
    operations: Object.freeze([...parts.operations]),
  });
}

/** A list of modules in which each stands once: `MODULE_PARTS` and `STAFF_MODULE_PARTS`. */
export function defineModuleList(modules: readonly ModuleParts[]): readonly ModuleParts[] {
  const names = new Set<string>();
  for (const { module } of modules) {
    if (names.has(module)) refuse(`The module ${module} is listed twice.`);
    names.add(module);
  }
  return Object.freeze([...modules]);
}
