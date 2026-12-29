// The policy that allows everything (docs/contracts/records.md §3.5). Part of the module
// `@erp/records/system` (system.ts), which hands it out; this file is for store/computed.ts alone,
// which system.ts stands on and so cannot import. It is named like the module on purpose: the scan
// of docs/contracts/permissions.md §6.2 takes an import of either file for an import of the module,
// and refuses it to every file that is not listed there.
import type { AccessPolicy, TypePolicy } from './contract.ts';

/** `{ types: {}, all }`: `all` allows the four actions without condition, hides and locks nothing. */
export function systemPolicy(): AccessPolicy {
  const all: TypePolicy = {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
    hidden: [],
    readonly: [],
  };
  return { types: {}, all };
}
