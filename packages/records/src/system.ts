// @erp/records/system: the policy that allows everything (docs/contracts/records.md §3.5), and
// what server code asks inside a change of its own. Only the files listed in
// docs/contracts/permissions.md may import it.
import type { AccessPolicy, TypePolicy } from './contract.ts';

export { allowsInChange } from './store/actions.ts';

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
