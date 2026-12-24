// Which standard blocks are only layout, and which are nothing but the way their event leads
// (`packages/config/src/page-rest.ts`, configuration.md §5.6 at its end, step TUI10S06b), is data in
// `@erp/config`, which cannot import the blocks. By it `resolveConfig` drops a page of which nothing
// to see is left and a button to a page the person does not get. Here every registered block is
// decided by hand: a new one makes this red until somebody decides what it is.
import { describe, expect, it } from 'vitest';
import { isLayout, LAYOUT_BLOCKS, ONE_WAY_BLOCKS } from '../../config/src/page-rest.ts';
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
  detail: 'content',
  'email.document': 'content',
  // Its number stands above the blocks under it.
  figure: 'content',
  form: 'content',
  list: 'content',
  'print.button': 'content',
  'print.document': 'content',
  tabs: 'layout',
  text: 'layout',
};
/** Per block with events: the event it is nothing without, or null when it shows something else. */
const ONE_WAY: Record<string, string | null> = {
  board: null,
  button: 'click',
  calendar: null,
  detail: null,
  form: null,
  list: null,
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
