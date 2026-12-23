// The paper form of a screen: `screenPage` turns the blocks of a screen into the blocks of a
// report page (`report.*` and the two of `screenDefs`), which `buildPrint` then reads and prints as
// one person. Pure: nothing is read, checked against a schema or a person, and the screen is not
// changed. The server may not import `@erp/blocks`, so each block's settings are read here as far
// as the paper form needs them; the result is checked by the settings of the paper block itself.
// A filter is passed on as it is, never dropped: a block that cannot be written is left out whole.
import { type BlockNode, LANGUAGE_PATTERN, type ResolvedPage } from '@erp/config';
import { newId } from '@erp/db/id';
import { screenFigure, screenText } from '@erp/print/report';
import {
  chartSettingsDef,
  exportSettingsDef,
  listSettingsDef,
  REPORT_LIST_COLUMNS_MAX,
} from '@erp/print/report/settings';
import { z } from 'zod';
import { printText } from '../print/text.ts';

/** What a copy needs of a screen; the shape a checked screen will have (`format` is not read). */
export interface ScreenTree {
  title: string;
  root: BlockNode;
}

/** The columns of a list above which the paper is landscape. */
const PORTRAIT_COLUMNS = 6;
/** Fields of one list of a `detail` section. */
const DETAIL_COLUMNS = REPORT_LIST_COLUMNS_MAX;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ---------- what is read of a screen block's settings ----------

const name = z.string().min(1).max(64);
/** Kept as it is; the paper block's settings and the record store check it. */
const asIs = z.unknown().optional();
const labelMap = z.record(z.string(), z.string().max(200));

const figureSource = z.object({
  typeId: asIs,
  filter: asIs,
  measure: asIs,
  label: labelMap.optional(),
  format: asIs,
});
const chartSource = z.object({
  typeId: asIs,
  filter: asIs,
  groupBy: asIs,
  measure: asIs,
  kind: z.enum(['bar', 'line', 'pie']).default('bar'),
  label: labelMap.optional(),
});
const listSource = z.object({
  typeId: asIs,
  columns: z
    .array(z.object({ field: name, total: z.enum(['count', 'sum', 'avg']).optional() }))
    .min(1),
  filter: asIs,
  sort: z.array(z.unknown()).optional(),
});
const boardSource = z.object({
  typeId: asIs,
  columnFieldId: name,
  titleFieldId: name,
  cardFieldIds: z.array(name).max(3).default([]),
  filter: asIs,
  sumFieldId: name.optional(),
});
const calendarSource = z.object({
  label: labelMap.optional(),
  sources: z
    .array(
      z.object({
        typeId: asIs,
        startFieldId: name,
        endFieldId: name.optional(),
        titleFieldId: name.optional(),
        colorFieldId: name.optional(),
        filter: asIs,
      }),
    )
    .min(1)
    .max(3),
});
const detailSource = z.object({
  typeId: asIs,
  // `{ var }` needs the page of the screen, which a copy does not have.
  recordId: z.strictObject({ value: z.string().regex(UUID) }),
  sections: z
    .array(z.object({ title: labelMap.optional(), fields: z.array(name).min(1).max(60) }))
    .min(1)
    .max(20),
});
const tabsSource = z.object({
  tabs: z
    .array(z.object({ id: name, label: labelMap }))
    .min(1)
    .max(20)
    // As the block's own settings: a repeated id would print a slot twice, and 20 times 20 when
    // nested.
    .refine((tabs) => new Set(tabs.map((t) => t.id)).size === tabs.length),
});

// ---------- the paper blocks ----------

const node = (type: string, settings: object): BlockNode => ({
  id: newId(),
  type,
  v: 1,
  settings: settings as BlockNode['settings'],
});

/** A block of `def`, or a thrown error when its settings do not fit. */
function checked(
  def: { type: string; migrate(settings: unknown, fromVersion: number): unknown },
  settings: object,
): BlockNode {
  def.migrate(settings, 1);
  return node(def.type, settings);
}

/** The languages of a label that the paper can print; undefined when none is left. */
function label(map: Record<string, string> | undefined): Record<string, string> | undefined {
  const entries = Object.entries(map ?? {}).filter(
    ([lang, text]) => LANGUAGE_PATTERN.test(lang) && text !== '',
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** `{ [key]: value }`, or nothing when the value is not there. */
const given = (key: string, value: unknown) => (value === undefined ? {} : { [key]: value });

const textNode = (text: Record<string, string>, style?: 'heading' | 'muted'): BlockNode =>
  checked(screenText, { text, ...given('style', style) });

const list = (
  typeId: unknown,
  columns: readonly (string | undefined)[],
  more: { filter?: unknown; sort?: unknown; title?: unknown },
): BlockNode =>
  checked(listSettingsDef, {
    typeId,
    columns: [...new Set(columns.filter((c): c is string => c !== undefined))],
    ...given('filter', more.filter),
    ...given('sort', more.sort),
    ...given('title', more.title),
  });

// ---------- one screen block ----------

interface Mapping {
  lang: string;
  notPart: string[];
}

/** The line on paper for a part that is not in the copy, and the part's type in `notPart`. */
function leftOut(mapping: Mapping, type: string): BlockNode {
  mapping.notPart.push(type);
  const text = printText('reports:screen.notPart', mapping.lang, { type: type.slice(0, 64) });
  return textNode({ en: text }, 'muted');
}

/**
 * The paper blocks of one screen block without its `children` (tabs: with the content of its
 * tabs). Null for a type with no paper form; a `ZodError` for settings that do not fit.
 */
function paperOf(block: BlockNode, mapping: Mapping): BlockNode[] | null {
  const settings: unknown = block.settings;
  switch (block.type) {
    case 'figure': {
      const s = figureSource.parse(settings);
      return [
        checked(screenFigure, {
          typeId: s.typeId,
          measure: s.measure,
          ...given('filter', s.filter),
          ...given('label', label(s.label)),
          ...given('format', s.format),
        }),
      ];
    }
    case 'chart': {
      const s = chartSource.parse(settings);
      return [
        checked(chartSettingsDef, {
          typeId: s.typeId,
          groupBy: s.groupBy,
          measure: s.measure,
          kind: s.kind,
          ...given('filter', s.filter),
          ...given('title', label(s.label)),
        }),
      ];
    }
    case 'list': {
      const s = listSource.parse(settings);
      const columns = s.columns.slice(0, REPORT_LIST_COLUMNS_MAX);
      const out = [
        list(
          s.typeId,
          columns.map((c) => c.field),
          { filter: s.filter, sort: s.sort?.length ? s.sort : undefined },
        ),
      ];
      for (const c of columns) {
        if (!c.total) continue;
        out.push(
          checked(screenFigure, {
            typeId: s.typeId,
            measure: c.total === 'count' ? { fn: 'count' } : { fn: c.total, field: c.field },
            ...given('filter', s.filter),
          }),
        );
      }
      if (s.columns.length > columns.length) out.push(leftOut(mapping, block.type));
      return out;
    }
    case 'board': {
      const s = boardSource.parse(settings);
      return [
        list(s.typeId, [s.columnFieldId, s.titleFieldId, ...s.cardFieldIds, s.sumFieldId], {
          filter: s.filter,
          sort: [{ field: s.columnFieldId, dir: 'asc' }],
        }),
      ];
    }
    case 'calendar': {
      const s = calendarSource.parse(settings);
      const lists = s.sources.map((source) =>
        list(
          source.typeId,
          [source.startFieldId, source.endFieldId, source.titleFieldId, source.colorFieldId],
          { filter: source.filter, sort: [{ field: source.startFieldId, dir: 'asc' }] },
        ),
      );
      const heading = label(s.label);
      return heading ? [textNode(heading, 'heading'), ...lists] : lists;
    }
    case 'detail': {
      const s = detailSource.parse(settings);
      const only = {
        v: 1,
        root: { op: 'eq', left: { field: 'id' }, right: { value: s.recordId.value } },
      };
      return s.sections.flatMap((section) => {
        const out: BlockNode[] = [];
        for (let at = 0; at < section.fields.length; at += DETAIL_COLUMNS) {
          out.push(
            list(s.typeId, section.fields.slice(at, at + DETAIL_COLUMNS), {
              filter: only,
              title: label(section.title),
            }),
          );
        }
        return out;
      });
    }
    case 'text': {
      const s = z.object({ text: asIs }).parse(settings);
      return [checked(screenText, { text: s.text })];
    }
    case 'tabs': {
      const s = tabsSource.parse(settings);
      const slots = block.slots ?? {};
      return s.tabs.flatMap((tab) => {
        const heading = label(tab.label);
        const content = Object.hasOwn(slots, tab.id) ? mapAll(slots[tab.id], mapping) : [];
        return heading ? [textNode(heading, 'heading'), ...content] : content;
      });
    }
    default:
      return null;
  }
}

/** A screen block and then what is inside it, in document order. */
function mapBlock(block: BlockNode, mapping: Mapping): BlockNode[] {
  const before = mapping.notPart.length;
  let own: BlockNode[] | null;
  try {
    own = paperOf(block, mapping);
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    // What was counted inside the block's own parts goes with it.
    mapping.notPart.length = before;
    own = null;
  }
  // A block with no paper form may keep blocks in slots; the known ones show their children only.
  const inside = [
    ...(block.children ?? []),
    ...(own === null ? Object.values(block.slots ?? {}).flat() : []),
  ];
  const out = [...(own ?? [leftOut(mapping, String(block.type))]), ...mapAll(inside, mapping)];
  // A condition of the screen holds for the block and everything inside it.
  if (!block.visibleWhen || out.length === 0) return out;
  return [{ ...node('stack', {}), visibleWhen: block.visibleWhen, children: out }];
}

const mapAll = (blocks: readonly BlockNode[] | undefined, mapping: Mapping): BlockNode[] =>
  (blocks ?? []).flatMap((b) => mapBlock(b, mapping));

const isWide = (block: BlockNode): boolean =>
  (block.type === listSettingsDef.type &&
    (block.settings as unknown as { columns: string[] }).columns.length > PORTRAIT_COLUMNS) ||
  (block.children ?? []).some(isWide);

/**
 * The report page of `screen`, titled `o.title` (the screen's own title is not printed), and the
 * types of the parts that are not in it, one for each line that says so. With `exportOnly` its last
 * line says that records the sender may not export are neither in it nor counted.
 */
export function screenPage(
  screen: ScreenTree,
  o: { title: string; lang: string; exportOnly?: boolean },
): { page: ResolvedPage; notPart: string[] } {
  const mapping: Mapping = { lang: o.lang, notPart: [] };
  const children = mapBlock(screen.root, mapping);
  if (children.some(isWide)) {
    children.unshift(checked(exportSettingsDef, { formats: ['pdf'], orientation: 'landscape' }));
  }
  if (o.exportOnly) {
    children.push(textNode({ en: printText('reports:screen.exportOnly', o.lang) }, 'muted'));
  }
  const page: ResolvedPage = {
    id: newId(),
    key: 'shared_screen',
    title: { en: o.title },
    params: [],
    vars: [],
    root: { ...node('stack', {}), children },
  };
  return { page, notPart: mapping.notPart };
}
