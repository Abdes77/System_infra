// The type digest and the off-device fields of `device.open` (docs/design/part-13.md §2.5,
// §2.6). A stored entry of a type whose digest changed is dropped whole on the device: the
// digest covers the visible fields (id and type), the hidden field ids and the read rule, so a
// stored row equals what the store returns now when its id, version and digest are equal.

import { createHash } from 'node:crypto';
import type { RecordTypeDef, TypePolicy } from '@erp/records';
import { canonicalJson } from '@erp/workflow';

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The first 16 lowercase hex characters of SHA-256 over the type's visible shape and rule. */
export function typeDigest(type: RecordTypeDef, policy: TypePolicy): string {
  const hidden = new Set(policy.hidden);
  const fields = type.fields
    .filter((f) => !hidden.has(f.id))
    .map((f) => ({ id: f.id, type: f.type }))
    .sort((a, b) => byText(a.id, b.id));
  const text = canonicalJson({
    fields,
    hidden: [...policy.hidden].sort(byText),
    read: policy.read,
  });
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

/**
 * The ids, sorted, of the fields whose `tags` is a non-empty array; their values never reach a
 * device. `FieldDef` gets `tags` from part 12 (T12D); until then no field has any.
 */
export function offDeviceFields(type: RecordTypeDef): string[] {
  return type.fields
    .filter((f) => {
      const tags = (f as { tags?: unknown }).tags;
      return Array.isArray(tags) && tags.length > 0;
    })
    .map((f) => f.id)
    .sort(byText);
}
