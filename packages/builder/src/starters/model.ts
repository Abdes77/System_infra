// The starters of the menu "New page" (QU10.7; design part 10, section 4.2 "Builder"): each makes
// one page, ready to be edited, as draft operations. Pure but for the ids and the English
// catalog text of a page's first line. The third entry is the report page (QU10.13).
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
import { FIELD_TYPES } from '@erp/records/model';
import { addOps, buildNav } from '../nav-editor/tree.ts';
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
  /** The company's features. */
  features: readonly string[];
  /** Whether a starter with `menu` also puts its page at the end of the navigation. */
  toMenu?: boolean | undefined;
}

export interface Starter {
  /** Also the catalog part `builder:starters.<key>`. */
  key: string;
  /** Offered only to a company with this feature. */
  feature: string;
  needsType: 'yes' | 'optional' | 'no';
  /** The dialog asks "Add to the menu": the page has no record to be opened with. */
  menu?: boolean;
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

/**
 * The fields a new report may group and filter by. A calculated field is left out: one that is
 * calculated when shown does not exist for the store's totals, and the page would open refused.
 */
const storedOf = ({ fields }: TypeView) => fields.filter((f) => !f.body.computed);

/** The first choice field, else the first that can be grouped by, else the month of creation. */
function groupOf(type: TypeView): { field: string; period?: 'month' } {
  const fields = storedOf(type);
  const found =
    fields.find((f) => f.body.type === 'choice') ??
    fields.find((f) => FIELD_TYPES[f.body.type].groupable);
  return found ? { field: found.id } : { field: 'createdAt', period: 'month' };
}

/** The first date or date and time field, else the day of creation. */
const dateFieldOf = (type: TypeView): string =>
  storedOf(type).find((f) => f.body.type === 'date' || f.body.type === 'dateTime')?.id ??
  'createdAt';

export const reportPage: Starter = {
  key: 'report',
  feature: 'reports.pages',
  needsType: 'yes',
  menu: true,
  ops(input) {
    const { type, registry, prefix, objects } = input;
    if (!type) throw new Error('a report page needs a record type');
    const id = newId();
    const title = clipped(input.title);
    const range = { fieldId: dateFieldOf(type), fromVar: 'from', toVar: 'to' };
    const blocks = [
      node(registry, 'report.params', {
        items: [{ kind: 'period', fromVar: 'from', toVar: 'to', initial: 'thisMonth' }],
      }),
      node(registry, 'report.table', {
        typeId: type.id,
        range,
        groupBy: groupOf(type),
        measures: [{ key: 'count', fn: 'count' }],
      }),
      ...(input.features.includes('reports.export')
        ? [node(registry, 'report.export', { formats: ['pdf', 'xlsx'] })]
        : []),
    ];
    const line = getI18n().getFixedT('en', 'builder')('starters.report.body');
    const root = { ...node(registry, 'text', { text: { en: line } }), children: blocks };
    const ops: DraftOp[] = [
      {
        op: 'add',
        object: {
          id,
          kind: 'page',
          key: keyOf(input, 'report', id),
          body: {
            title,
            params: [],
            vars: [
              { name: 'from', type: 'date' },
              { name: 'to', type: 'date' },
            ],
            feature: 'reports.pages',
            root,
          },
        },
      },
    ];
    if (input.toMenu) {
      const item = { id: newId(), label: title, pageId: id };
      // An item at the top level always has a place.
      ops.push(...(addOps(buildNav(objects), item, prefix) as DraftOp[]));
    }
    return { pageId: id, ops };
  },
};

export const starters: readonly Starter[] = [printTemplate, emailTemplate, reportPage];
