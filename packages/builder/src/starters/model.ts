// The starters of the menu "New page" (QU10.7; design part 10, section 4.2 "Builder"): each makes
// one template page, ready to be edited, as draft operations. Pure but for the ids and the English
// catalog text of a template's first line. TUI10S16 adds the report page as the third entry.
import type { BlockRegistry } from '@erp/blocks';
import {
  type BlockNode,
  type DraftOp,
  type LiveObject,
  type LocalizedText,
  type PageBody,
  TEXT_MAX,
} from '@erp/config';
import { newId } from '@erp/db/id';
import { getI18n } from '@erp/i18n';
import { freeKey, type TypeView } from '../schema-editor/model.ts';

export interface StarterInput {
  /** The record type chosen; absent only where the starter does not need one. */
  type?: TypeView | undefined;
  title: LocalizedText;
  takenKeys: ReadonlySet<string>;
  /** The start of the key of an object this editor adds (`DraftSource.keyPrefix`). */
  prefix: string;
  /** The builder's registry (`builderRegistry`): it gives the version of each block. */
  registry: BlockRegistry;
  /** The live objects of the draft. */
  objects: readonly LiveObject[];
}

export interface Starter {
  /** Also the catalog part `builder:starters.<key>`. */
  key: string;
  /** Offered only to a company with this feature. */
  feature: string;
  needsType: 'yes' | 'optional' | 'no';
  ops(input: StarterInput): { ops: DraftOp[]; pageId: string };
}

/** The fields a new print template shows. */
export const STARTER_FIELDS = 5;

/** Each text of `value` cut to what a page title, a subject and a text block take. */
export function clipped(value: LocalizedText, max: number = TEXT_MAX): LocalizedText {
  return Object.fromEntries(
    Object.entries(value).map(([lang, text]) => {
      let out = text;
      while (out.length > max) out = [...out].slice(0, -1).join('');
      return [lang, out];
    }),
  );
}

function node(
  registry: BlockRegistry,
  type: string,
  settings: BlockNode['settings'],
  slots?: Record<string, BlockNode[]>,
): BlockNode {
  const def = registry.get(type);
  if (!def) throw new Error(`no block "${type}"`);
  return { id: newId(), type, v: def.version, settings, ...(slots ? { slots } : {}) };
}

/** `<prefix><type>_<suffix>`, within the length of a key and free among `taken`. */
function keyOf(input: StarterInput, suffix: string, id: string): string {
  const { type, prefix, takenKeys } = input;
  if (!type) return freeKey(`${prefix}${suffix}`, id, takenKeys);
  const base = type.key.startsWith(prefix) ? type.key : `${prefix}${type.key}`;
  return freeKey(`${base.slice(0, 33 - suffix.length)}_${suffix}`, id, takenKeys);
}

function page(
  input: StarterInput,
  suffix: string,
  body: Omit<PageBody, 'title' | 'vars' | 'params'>,
): { ops: DraftOp[]; pageId: string } {
  const id = newId();
  const params: PageBody['params'] = input.type ? [{ name: 'id', type: 'id', required: true }] : [];
  return {
    pageId: id,
    ops: [
      {
        op: 'add',
        object: {
          id,
          kind: 'page',
          key: keyOf(input, suffix, id),
          body: { title: clipped(input.title), params, vars: [], ...body },
        },
      },
    ],
  };
}

export const printTemplate: Starter = {
  key: 'print',
  feature: 'print.templates',
  needsType: 'yes',
  ops(input) {
    const { type, registry } = input;
    if (!type) throw new Error('a print template needs a record type');
    const fields = type.fields.slice(0, STARTER_FIELDS).map((f) => ({ fieldId: f.id }));
    const body = [
      node(registry, 'print.text', { text: clipped(type.body.name), style: 'title' }),
      // `print.fields` takes at least one field: a type without any gets none.
      ...(fields.length > 0 ? [node(registry, 'print.fields', { fields, columns: 1 })] : []),
    ];
    return page(input, 'print', {
      feature: 'print.templates',
      root: node(
        registry,
        'print.document',
        { typeId: type.id },
        { header: [], body, footer: [node(registry, 'print.pageNumber', {})] },
      ),
    });
  },
};

export const emailTemplate: Starter = {
  key: 'email',
  feature: 'print.emails',
  needsType: 'optional',
  ops(input) {
    const { type, registry } = input;
    const line = getI18n().getFixedT('en', 'builder')('starters.email.body');
    return page(input, 'email', {
      feature: 'print.emails',
      root: node(
        registry,
        'email.document',
        { ...(type ? { typeId: type.id } : {}), subject: clipped(input.title) },
        { body: [node(registry, 'print.text', { text: { en: line } })] },
      ),
    });
  },
};

export const starters: readonly Starter[] = [printTemplate, emailTemplate];
