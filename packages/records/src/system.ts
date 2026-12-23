// @erp/records/system: the policy that allows everything (docs/contracts/records.md §3.5), and
// writing a record back from a restored copy (docs/design/part-30.md 2.26), the one operation that
// brings a deleted record back. Only the files listed in docs/contracts/permissions.md §6.1 may
// import this module. `readCopied` and `writeBackRecord` are exported here and nowhere else, so no
// API handler can reach them; nothing but this file imports `store/write-back.ts`.
import type { AccessPolicy, TypePolicy } from './contract.ts';

export {
  type CopiedRecord,
  type CopySource,
  readCopied,
  type WriteBackResult,
  writeBackRecord,
} from './store/write-back.ts';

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
