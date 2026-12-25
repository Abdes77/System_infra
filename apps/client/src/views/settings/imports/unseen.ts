// What a scheduled import names that the reader's own configuration does not hold: a record type,
// a mapped field or the match field. Such a thing is shown as one the reader cannot see, with no id
// and no key. Saving and taking over are not offered while there is one.
import type { ImportScheduleDefinition } from '@erp/api-contract';
import type { api } from '../../../api';

export type ReaderConfig = Awaited<ReturnType<typeof api.config.resolved>>['config'];
type Definition = Pick<ImportScheduleDefinition, 'typeId' | 'mapping' | 'matchFieldId'>;

export interface Unseen {
  type: boolean;
  /** The places in `mapping` of the fields that cannot be seen. */
  fields: number[];
  match: boolean;
  /** Whether anything at all cannot be seen. */
  any: boolean;
}

export function unseenOf(definition: Definition, config: ReaderConfig): Unseen {
  const type = config.recordTypes.find((x) => x.id === definition.typeId);
  const seen = new Set(type?.fields.map((f) => f.id));
  const fields = definition.mapping.flatMap((m, i) => (seen.has(m.fieldId) ? [] : [i]));
  const match = definition.matchFieldId !== undefined && !seen.has(definition.matchFieldId);
  return { type: !type, fields, match, any: !type || fields.length > 0 || match };
}
