// Settings a block's schema refuses, typed in the visual editor, stay on screen and hold the
// whole page back: no `DraftOp` of the page is sent until they are valid, then the page goes out.
// The editor writes only through the draft store (`editPage` with `setInvalid`), never to the API.
import type { BlockNode, PageBody } from '@erp/config';
import { afterEach, describe, expect, it } from 'vitest';
import type { PuckItem } from '../../src/puck/convert.ts';
import { storedProblems } from './pages.ts';
import { openSession, PAGE_ID, type Session } from './session.tsx';

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const text = (n: number, more: Partial<BlockNode> = {}): BlockNode => ({
  id: id(n),
  type: 'text',
  v: 1,
  settings: { text: { en: `t${n}` } },
  ...more,
});
const page: PageBody = {
  title: { en: 'Held' },
  params: [],
  vars: [],
  root: text(1, { children: [text(2), text(3)] }),
};

let session: Session | undefined;
afterEach(() => {
  session?.close();
  session = undefined;
});

const second = (d: { content: PuckItem[] }) =>
  ((d.content[0] as PuckItem).props.children as PuckItem[])[1] as PuckItem;

describe('invalid settings in the visual editor', () => {
  it('hold the page back until they are valid, then the page goes out', async () => {
    session = await openSession(page);
    const s = session;
    // A valid change goes out at once.
    await s.edit((d) => {
      second(d).props.settings = { text: { en: 'fine' } };
    });
    expect(s.source.calls).toHaveLength(1);

    // Settings the block's schema refuses (the text must be a language map).
    await s.edit((d) => {
      second(d).props.settings = { text: 'not a language map' };
    });
    expect(s.store().held.has(PAGE_ID)).toBe(true);
    expect(s.store().invalid.has(`settings:${id(3)}`)).toBe(true);
    // Another change of the same page, in the meantime, is held too.
    await s.edit((d) => {
      (d.content[0] as PuckItem).props.children = (
        (d.content[0] as PuckItem).props.children as PuckItem[]
      )
        .slice()
        .reverse();
    });
    await s.settle();
    expect(s.source.calls).toHaveLength(1);
    expect(s.store().dirty).toBe(true);
    // The page on screen has the refused settings; the draft does not.
    expect(s.store().pages[0]?.body.root.children?.[0]?.settings).toEqual({
      text: 'not a language map',
    });
    expect(s.source.stored().root.children?.[1]?.settings).toEqual({ text: { en: 'fine' } });

    // Valid again: the page goes out, once, with every change since.
    await s.edit((d) => {
      const kids = (d.content[0] as PuckItem).props.children as PuckItem[];
      (kids[0] as PuckItem).props.settings = { text: { en: 'valid again' } };
    });
    await s.settle();
    await s.store().flush();
    await s.settle();
    expect(s.store().held.size).toBe(0);
    expect(s.source.calls).toHaveLength(2);
    const stored = s.source.stored();
    expect(stored.root.children?.map((c) => c.id)).toEqual([id(3), id(2)]);
    expect(stored.root.children?.[0]?.settings).toEqual({ text: { en: 'valid again' } });
    expect(storedProblems(stored)).toEqual([]);
  });

  it('are let go when the block with them is deleted', async () => {
    session = await openSession(page);
    const s = session;
    await s.edit((d) => {
      second(d).props.settings = { text: 5 };
    });
    expect(s.store().held.has(PAGE_ID)).toBe(true);
    expect(s.source.calls).toHaveLength(0);
    await s.edit((d) => {
      ((d.content[0] as PuckItem).props.children as PuckItem[]).pop();
    });
    await s.settle();
    await s.store().flush();
    await s.settle();
    expect(s.store().held.size).toBe(0);
    expect(s.source.calls).toHaveLength(1);
    expect(s.source.stored().root.children?.map((c) => c.id)).toEqual([id(2)]);
  });
});
