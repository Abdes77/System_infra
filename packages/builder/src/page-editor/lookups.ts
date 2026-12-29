// What the pickers of the settings form choose from, read from the live objects of the draft.
import type { LiveObject } from '@erp/config';
import type { FormLookups } from '../forms/index.ts';
import { type WorkflowButtonChoice, workflowButtonChoices } from '../workflow-editor/button.ts';

/** The button workflows of every record type and of none, each once, by key then id. */
function workflowsOf(objects: readonly LiveObject[]): WorkflowButtonChoice[] {
  const types = objects.flatMap((o) => (o.kind === 'record_type' ? [o.id] : []));
  const all = [undefined, ...types].flatMap((type) => workflowButtonChoices(objects, type));
  return [...new Map(all.map((w) => [w.id, w])).values()].sort(
    (a, b) => a.key.localeCompare(b.key) || a.id.localeCompare(b.id),
  );
}

export function lookupsOf(objects: readonly LiveObject[]): FormLookups {
  const fields = objects.flatMap((o) => (o.kind === 'field' ? [o] : []));
  return {
    workflows: workflowsOf(objects),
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
