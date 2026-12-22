// Helpers of the tests of `src/intake-setup`: ids, two template layers (the CRM template and a
// small one), and the application of draft operations to a workspace with the real `applyOps`.
// No database.
import { join } from 'node:path';
import {
  applyOps,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type ConfigIssue,
  type ConfigLayer,
  type ConfigLimits,
  type ConfigStack,
  changeIssues,
  DEFAULT_CONFIG_LIMITS,
  type DraftOp,
  effectiveConfig,
  type LiveObject,
  parseConfigDoc,
  stackIssues,
} from '@erp/config';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import type { Wishes } from '../../src/intake-setup/types.ts';

/** A template that lies below the workspace's own document. */
export interface Layer {
  id: string;
  doc: ConfigDoc;
}

/** Lower-case UUIDs, the same sequence every time; they differ in their last five digits. */
export function ids(start = 1): () => string {
  let n = start;
  return () => `0190f5b0-0000-7000-8000-${(n++).toString(16).padStart(12, '0')}`;
}

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: unknown };
export const CRM: Layer = { id: crm.id, doc: parseConfigDoc(crm.doc) };

const P = '0190f5a0-0000-7000-8000-';
export const SMALL_IDS = {
  layer: `${P}000000000001`,
  thing: `${P}000000000101`,
  name: `${P}000000000201`,
  state: `${P}000000000202`,
  admin: `${P}000000000301`,
  editor: `${P}000000000302`,
  plain: `${P}000000000303`,
} as const;

export const SMALL: Layer = {
  id: SMALL_IDS.layer,
  doc: parseConfigDoc({
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: [
      {
        id: SMALL_IDS.thing,
        kind: 'record_type',
        key: 'thing',
        rev: 1,
        body: {
          name: { en: 'Thing' },
          pluralName: { en: 'Things' },
          storage: 'json',
          labelFieldId: SMALL_IDS.name,
        },
      },
      {
        id: SMALL_IDS.name,
        kind: 'field',
        key: 'name',
        rev: 1,
        body: { typeId: SMALL_IDS.thing, type: 'text', name: { en: 'Name' }, order: 10 },
      },
      {
        id: SMALL_IDS.state,
        kind: 'field',
        key: 'state',
        rev: 1,
        body: {
          typeId: SMALL_IDS.thing,
          type: 'choice',
          name: { en: 'State' },
          order: 20,
          options: [
            { id: 'open', label: { en: 'Open' } },
            { id: 'closed', label: { en: 'Closed' } },
          ],
        },
      },
      {
        id: SMALL_IDS.admin,
        kind: 'role',
        key: 'admin',
        rev: 1,
        body: { name: { en: 'Admin' }, grants: { customize: true }, rules: {} },
      },
      {
        id: SMALL_IDS.editor,
        kind: 'role',
        key: 'editor',
        rev: 1,
        body: { name: { en: 'Editor' }, grants: { 'config.edit.roles': true }, rules: {} },
      },
      {
        id: SMALL_IDS.plain,
        kind: 'role',
        key: 'plain',
        rev: 1,
        body: { name: { en: 'Plain' }, grants: {}, rules: {} },
      },
    ],
  }),
};

/** A workspace that has changed nothing. */
export const EMPTY: ConfigDoc = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };

const layersOf = (layer: Layer): ConfigLayer[] => [
  { templateId: layer.id, version: 1, doc: layer.doc },
];
const stackOf = (layer: Layer, doc: ConfigDoc): ConfigStack => ({ layers: layersOf(layer), doc });

export function liveOf(layer: Layer, doc: ConfigDoc): LiveObject[] {
  return effectiveConfig(stackOf(layer, doc)).objects;
}

/**
 * The batches applied one after the other to the workspace document, as `builder.draftApply`
 * does from the published `doc`. Throws what `applyOps` throws, an empty batch and one of more
 * than 200 operations included.
 */
export function applyBatches(
  layer: Layer,
  doc: ConfigDoc,
  batches: readonly (readonly DraftOp[])[],
  limits?: Partial<ConfigLimits>,
): ConfigDoc {
  return batches.reduce(
    (draft, ops) =>
      applyOps(
        {
          owner: 'tenant',
          patches: true,
          layers: layersOf(layer),
          base: doc,
          doc: draft,
          limits: { ...DEFAULT_CONFIG_LIMITS, ...limits },
        },
        ops,
      ),
    doc,
  );
}

/** What is wrong with `after`, or changes something permanent of `before`. */
export function unsound(layer: Layer, before: ConfigDoc, after: ConfigDoc): ConfigIssue[] {
  return [
    ...stackIssues(stackOf(layer, after)),
    ...changeIssues(stackOf(layer, before), stackOf(layer, after)),
  ];
}

export function wishes(part: Partial<Wishes> = {}): Wishes {
  return { language: 'en', types: [], fields: [], options: [], ...part };
}
