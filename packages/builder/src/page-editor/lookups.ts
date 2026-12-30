// What the pickers of the settings form choose from, read from the live objects of the draft.
import { type LiveObject, toSchemaView } from '@erp/config';
import { computedModes } from '@erp/records/model';
import type { FormLookups } from '../forms/index.ts';

export function lookupsOf(objects: readonly LiveObject[]): FormLookups {
  const fields = objects.flatMap((o) => (o.kind === 'field' ? [o] : []));
  // The formulas are read only for a draft that has any.
  const modes = fields.some((f) => f.body.computed)
    ? computedModes(toSchemaView({ objects: [...objects] }))
    : undefined;
  return {
    recordTypes: objects.flatMap((o) =>
      o.kind === 'record_type'
        ? [
            {
              id: o.id,
              name: o.body.name,
              fields: fields
                .filter((f) => f.body.typeId === o.id)
                .sort((a, b) => a.body.order - b.body.order)
                .map((f) => ({
                  id: f.id,
                  type: f.body.type,
                  name: f.body.name,
                  options: f.body.options,
                  targetTypeId: f.body.targetTypeId,
                  ...(modes?.get(f.id) === 'read' ? { whenShown: true } : {}),
                })),
            },
          ]
        : [],
    ),
    pages: objects.flatMap((o) => (o.kind === 'page' ? [{ id: o.id, title: o.body.title }] : [])),
    dataSources: objects.flatMap((o) =>
      o.kind === 'data_source'
        ? [{ id: o.id, name: o.body.name, params: o.body.params, columns: o.body.columns }]
        : [],
    ),
  };
}
