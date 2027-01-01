// What the pickers of the settings form choose from, read from the live objects of the draft.
import { CONFIG_SCHEMA_VERSION, effectiveConfig, type LiveObject, toSchemaView } from '@erp/config';
import { computedModes } from '@erp/records/model';
import { useRef } from 'react';
import type { FormLookups } from '../forms/index.ts';
import type { DraftState } from '../source.ts';
import { type WorkflowButtonChoice, workflowButtonChoices } from '../workflow-editor/button.ts';

/** The button workflows of every record type and of none, each once, by key then id. */
function workflowsOf(objects: readonly LiveObject[]): WorkflowButtonChoice[] {
  const types = objects.flatMap((o) => (o.kind === 'record_type' ? [o.id] : []));
  const all = [undefined, ...types].flatMap((type) => workflowButtonChoices(objects, type));
  return [...new Map(all.map((w) => [w.id, w])).values()].sort(
    (a, b) => a.key.localeCompare(b.key) || a.id.localeCompare(b.id),
  );
}

export interface LookupOptions {
  /** By field id, how each computed field is calculated (`draftModes`). */
  modes?: ReadonlyMap<string, 'save' | 'read' | 'job'>;
  /** The feature keys that are on: with `views.core` the saved views are offered. */
  features?: readonly string[];
}

const VIEWS_FEATURE = 'views.core';

/** The modes of the computed fields of the draft; a document that cannot be read has none. */
export function draftModes(state: DraftState | null): ReadonlyMap<string, 'save' | 'read' | 'job'> {
  if (!state) return new Map();
  try {
    const doc = state.doc ?? { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };
    return computedModes(toSchemaView(effectiveConfig({ layers: state.layers, doc })));
  } catch {
    return new Map();
  }
}

/**
 * `next`, or the object handed out before while both hold the same. Every save of the page makes the
 * lookups anew, and for `ExprEditor` new fields mean: start again from the stored condition, without
 * the lines only begun.
 */
export function useSame(next: FormLookups): FormLookups {
  const held = useRef({ next, same: next });
  if (held.current.next !== next) {
    const { same } = held.current;
    held.current = { next, same: JSON.stringify(same) === JSON.stringify(next) ? same : next };
  }
  return held.current.same;
}

export function lookupsOf(
  objects: readonly LiveObject[],
  { modes, features }: LookupOptions = {},
): FormLookups {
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
                  targetTypeId: f.body.targetTypeId,
                  mode: modes?.get(f.id),
                  indexed: f.body.indexed === true,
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
    ...(features?.includes(VIEWS_FEATURE)
      ? {
          views: objects.flatMap((o) =>
            o.kind === 'view'
              ? [{ id: o.id, key: o.key, name: o.body.name, typeId: o.body.typeId, body: o.body }]
              : [],
          ),
        }
      : {}),
  };
}
