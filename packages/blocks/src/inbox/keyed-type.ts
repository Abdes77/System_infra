// The one place that turns the key of a record type or of a field into its id (TUI17): the blocks
// of the inbox and the meetings, and the runtime behind them, know keys only, and ids differ per
// tenant. It reads the page's record types, which hold what this member may see and no more, so a
// type or field that is hidden is simply not there.
import type { ResolvedRecordType } from '@erp/config';

/** The fields without which a block of these types cannot be drawn (spec D7), per type key. */
export const REQUIRED_FIELD_KEYS = {
  lead: ['name', 'last_message_at'],
  inbox_message: ['body', 'conversation', 'direction', 'sent_at'],
  inbox_conversation: ['lead', 'channel', 'status'],
  schedule_booking: ['title', 'starts_at', 'ends_at', 'status'],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export interface KeyedType {
  type: ResolvedRecordType;
  typeId: string;
  /** The id of a field named in `required` or `optional`; undefined when the type has it not. */
  field(key: string): string | undefined;
  /** The required keys the type has no field for, in the order given. */
  missing: string[];
}

/** The record type `typeKey` with its fields by key, or null when the type is not there. */
export function keyedType(
  recordTypes: readonly ResolvedRecordType[],
  typeKey: string,
  required: readonly string[],
  optional: readonly string[],
): KeyedType | null {
  const type = recordTypes.find((t) => t.key === typeKey);
  if (!type) return null;
  const byKey = new Map(type.fields.map((f) => [f.key, f.id]));
  const ids = new Map<string, string>();
  for (const key of [...required, ...optional]) {
    const id = byKey.get(key);
    if (id !== undefined) ids.set(key, id);
  }
  return {
    type,
    typeId: type.id,
    field: (key) => ids.get(key),
    missing: required.filter((key) => !ids.has(key)),
  };
}
