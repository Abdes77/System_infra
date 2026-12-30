// Isolation input of `screens.check`: a screen with a list of A's own type and field and a detail
// of A's record. An id of tenant B in place of A's is answered 200 without the block that names
// it, exactly as an unknown id is, so no id of B comes back; nothing is written either way.
import { newId } from '@erp/db/id';
import catalogue from '../../src/ai/block-catalogue.json' with { type: 'json' };
import type { ProcedureInputs } from './types.ts';

const block = (type: string, settings: Record<string, unknown>) => ({
  id: newId(),
  type,
  // What a stored node of today has.
  v: catalogue.find((e) => e.type === type)?.version ?? 1,
  settings,
});

export const procedures: ProcedureInputs = {
  'screens.check': {
    input: (t) => ({
      screen: {
        format: 1,
        title: 'My screen',
        root: {
          ...block('text', { text: { en: 'Overview' } }),
          children: [
            block('list', { typeId: t.typeId, columns: [{ field: t.fieldId }] }),
            block('detail', {
              typeId: t.sharedTypeId,
              recordId: { value: t.recordId },
              sections: [{ fields: [t.nameFieldId] }],
            }),
          ],
        },
      },
    }),
    swap: { typeId: 'typeId', fieldId: 'fieldId', recordId: 'recordId' },
  },
};
