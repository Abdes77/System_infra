// Which standard blocks are only layout, and which are nothing but the way their event leads
// (`packages/config/src/page-rest.ts`, configuration.md §5.6 at its end, step TUI10S06b), is data in
// `@erp/config`, which cannot import the blocks. By it `resolveConfig` drops a page of which nothing
// to see is left and a button to a page the person does not get, a print button to a template too
// (step TUI10S06d). Here every registered block is
// decided by hand: a new one makes this red until somebody decides what it is.
import { describe, expect, it } from 'vitest';
import {
  isLayout,
  LAYOUT_BLOCKS,
  ONE_WAY_BLOCKS,
  PAGE_SETTING_BLOCKS,
} from '../../config/src/page-rest.ts';
import { createRegistry, registerStandardBlocks, settingsJsonSchema } from '../src';

const registry = createRegistry();
registerStandardBlocks(registry);
const blocks = registry.list();

/**
 * Layout: shows nothing of its own (a `text`: when it has no words). Content: shows something of its
 * own without a block under it, or says there is nothing. Every block is listed, since a block whose
 * slots come from its settings (`tabs`) does not say in its definition that it has any.
 */
const SHOWS: Record<string, 'layout' | 'content'> = {
  board: 'content',
  button: 'content',
  calendar: 'content',
  chart: 'content',
  chat: 'content',
  // Its rows come from an outside system, or it says there are none.
  'datasource.table': 'content',
  detail: 'content',
  'email.document': 'content',
  // Its number stands above the blocks under it.
  figure: 'content',
  form: 'content',
  // The inbox and the meetings show their own rows, or say there are none.
  inboxConversation: 'content',
  inboxLeads: 'content',
  list: 'content',
  meetings: 'content',
  // The panels of modules, which no setting of the page names; whether there is one is known only
  // in the browser.
  module_panels: 'content',
  'print.button': 'content',
  'print.document': 'content',
  // Its drawing and figures, or that there are none.
  'report.chart': 'content',
  // Its figure, or that there is none.
  'report.compare': 'content',
  // Its buttons; the fields of its items.
  'report.export': 'content',
  // Its rows, or that there are none.
  'report.list': 'content',
  'report.params': 'content',
  // Its cells, or that there are none.
  'report.pivot': 'content',
  // Its figures, or that there are none.
  'report.table': 'content',
  // The form of a module's settings, or why there is none.
  settings: 'content',
  tabs: 'layout',
  text: 'layout',
  // Its entries, or that there are none.
  timeline: 'content',
};
/** Per block with events: the event it is nothing without, or null when it shows something else. */
const ONE_WAY: Record<string, string | null> = {
  board: null,
  button: 'click',
  calendar: null,
  detail: null,
  form: null,
  // A row or a change of conversation is told to the page; the block shows its own rows without it.
  inboxConversation: null,
  inboxLeads: null,
  list: null,
  // A save is told to the page; the form shows and saves without it.
  settings: null,
  // Its activity; without a way the add buttons go and a related record is plain text.
  timeline: null,
};
/**
 * Per setting that names a page, whatever block has it: whether the block is nothing without that
 * page, so that it goes with it (`PAGE_SETTING_BLOCKS`). One that would show something else, or
 * nothing of the page, is decided `stays` here, with the reason beside it.
 */
const PAGE_SETTINGS: Record<string, 'goes' | 'stays'> = {
  // Offers that one template; without the setting it offers every template of the person.
  'print.button templatePageId': 'goes',
};
const byName = (a: string, b: string) => (a < b ? -1 : 1);

describe('the tables of page-rest.ts and the standard blocks', () => {
  it('every block is decided as layout or content, and the table holds the layout ones', () => {
    expect(blocks.map((b) => b.type).sort(byName)).toEqual(Object.keys(SHOWS).sort(byName));
    const layout = Object.keys(SHOWS).filter((type) => SHOWS[type] === 'layout');
    expect(Object.keys(LAYOUT_BLOCKS).sort(byName)).toEqual(layout.sort(byName));
  });

  it('every block that takes blocks under it is among them, `figure` as content', () => {
    const holders = blocks.filter((b) => b.slots !== undefined).map((b) => b.type);
    expect(holders).toEqual(expect.arrayContaining(['figure', 'text', 'print.document']));
    for (const type of holders) expect(SHOWS, type).toHaveProperty([type]);
    expect(isLayout({ type: 'figure', settings: {} })).toBe(false);
  });

  it('every block with events is decided as a way or not, and the table holds the ways', () => {
    const withEvents = blocks.filter((b) => (b.events ?? []).length > 0);
    expect(withEvents.map((b) => b.type).sort(byName)).toEqual(Object.keys(ONE_WAY).sort(byName));
    const ways = Object.entries(ONE_WAY).filter(([, event]) => event !== null);
    expect(ONE_WAY_BLOCKS).toEqual(Object.fromEntries(ways));
    // A way has that one event and no other, so without it nothing of the block works.
    for (const [type, event] of ways) expect(registry.get(type)?.events, type).toEqual([event]);
  });

  it('every block with a setting that names a page is decided, and the table holds those that go', () => {
    /** The settings of a schema, at any depth, whose widget is `page`, by their place. */
    const pages = (at: unknown, place: string[] = []): string[] => {
      if (typeof at !== 'object' || at === null) return [];
      const { 'x-widget': widget } = at as { 'x-widget'?: unknown };
      const own = widget === 'page' ? [place.join('.')] : [];
      return Object.entries(at)
        .flatMap(([name, value]) =>
          name === 'properties' && typeof value === 'object' && value !== null
            ? Object.entries(value).flatMap(([member, s]) => pages(s, [...place, member]))
            : pages(value, place),
        )
        .concat(own);
    };
    const found = blocks.flatMap((b) =>
      pages(settingsJsonSchema(b)).map((setting) => `${b.type} ${setting}`),
    );
    expect(found.sort(byName)).toEqual(Object.keys(PAGE_SETTINGS).sort(byName));
    const goes = Object.keys(PAGE_SETTINGS).filter((key) => PAGE_SETTINGS[key] === 'goes');
    // One setting per block, and a member of `settings` itself: what `closePages` reads.
    expect(Object.fromEntries(goes.map((key) => key.split(' ')))).toEqual(PAGE_SETTING_BLOCKS);
    for (const [type, setting] of Object.entries(PAGE_SETTING_BLOCKS)) {
      const schema = settingsJsonSchema(registry.get(type) as (typeof blocks)[number]) as {
        required?: string[];
      };
      // Optional: a block stored without it is one of its own right, so it stays.
      expect(schema.required ?? []).not.toContain(setting);
    }
  });

  it('the setting that makes a `text` content is the language map its schema has', () => {
    expect(LAYOUT_BLOCKS.text).toEqual({ unlessWordsIn: 'text' });
    const def = registry.get('text');
    if (def === undefined) throw new Error('no block text');
    const { properties } = settingsJsonSchema(def) as { properties?: Record<string, unknown> };
    expect(Object.keys(properties ?? {})).toEqual(['text']);
    expect(properties?.text).toMatchObject({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
    for (const [text, layout] of [
      [{ en: '', fr: ' ' }, true],
      [{ en: '', fr: 'Bonjour' }, false],
    ] as const) {
      expect(def.settings.safeParse({ text }).success).toBe(true);
      expect(isLayout({ type: 'text', settings: { text } })).toBe(layout);
    }
  });
});
