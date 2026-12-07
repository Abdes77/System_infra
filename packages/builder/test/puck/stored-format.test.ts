// The test that stands in for a review (R57): what the visual editor would store is the platform's
// own page format and nothing of Puck's. For every page of the fixtures and of the CRM template,
// and for the result of each scripted editor session (move, insert, delete, settings change, slot
// change, undo), the page passes the strict page schema of `@erp/config` (unknown keys refused)
// and holds none of the keys `zones`, `root`, `content`, `props`, `readOnly` outside block
// settings (the page's own `root` and the top of a display condition excepted); the `DraftOp`s the
// editor sends are checked the same way.
import type { BlockNode, DraftOp, PageBody } from '@erp/config';
import { afterEach, describe, expect, it } from 'vitest';
import { fromPuck, type PuckItem, toPuck } from '../../src/puck/convert.ts';
import { allPages, editorKeys, storedProblems, strictIssues } from './pages.ts';
import { openSession, PAGE_ID, registry, type Session } from './session.tsx';

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const text = (n: number, more: Partial<BlockNode> = {}): BlockNode => ({
  id: id(n),
  type: 'text',
  v: 1,
  settings: { text: { en: `t${n}` } },
  ...more,
});
const sample: PageBody = {
  title: { en: 'Sample' },
  params: [],
  vars: [],
  root: text(100, {
    children: [
      text(101, { on: { click: { do: 'openPage', pageId: id(50) } } as never }),
      text(102),
      {
        id: id(103),
        type: 'tabs',
        v: 1,
        settings: {
          tabs: [
            { id: 'one', label: { en: 'One' } },
            { id: 'two', label: { en: 'Two' } },
          ],
          variable: 'tab',
        },
        slots: { one: [text(104)], two: [] },
      },
    ],
  }),
};

/** Every problem of one stored page and of the operations that carried it. */
function problems(session: Session): string[] {
  const out = [
    ...storedProblems(session.store().pages.find((p) => p.id === PAGE_ID)?.body as PageBody),
  ];
  for (const ops of session.source.calls) {
    for (const op of ops) {
      if (op.op !== 'update') out.push(`unexpected op ${op.op}`);
      const body = (op as Extract<DraftOp, { op: 'update' }>).body as PageBody;
      out.push(...storedProblems(body));
      out.push(
        ...Object.keys(op)
          .filter((k) => !['op', 'id', 'body'].includes(k))
          .map((k) => `op key ${k}`),
      );
    }
  }
  return out;
}

describe('the checks themselves', () => {
  it('refuse Puck keys and unknown keys', () => {
    const page = structuredClone(sample) as unknown as Record<string, unknown>;
    expect(storedProblems(page as unknown as PageBody)).toEqual([]);
    (page.root as Record<string, unknown>).zones = {};
    expect(editorKeys(page, '', true)).toEqual(['root.zones']);
    expect(strictIssues(page as unknown as PageBody)).not.toEqual([]);
    const puck = { ...sample, content: [], props: {} } as unknown as PageBody;
    expect(storedProblems(puck).length).toBeGreaterThan(0);
  });
});

describe('every page of the fixtures and of the CRM template', () => {
  it.each(allPages().map((p) => [p.name, p.body] as const))(
    '%s: stored as Puck gave it back',
    (_n, body) => {
      expect(storedProblems(body)).toEqual([]);
      const back = fromPuck(toPuck(body, registry), body);
      expect(back).toEqual(body);
      expect(storedProblems(back)).toEqual([]);
    },
  );
});

let session: Session | undefined;
afterEach(() => {
  session?.close();
  session = undefined;
});

const kids = (item: PuckItem) => item.props.children as PuckItem[];

describe('scripted editor sessions', () => {
  it('move, insert, delete, settings change, slot change and undo', async () => {
    session = await openSession(sample);
    const s = session;
    const order = () => s.source.stored().root.children?.map((c) => c.id);

    // Move the first block to the end.
    await s.edit((d) => {
      const list = kids(d.content[0] as PuckItem);
      list.push(list.shift() as PuckItem);
    });
    expect(order()).toEqual([id(102), id(103), id(101)]);
    expect(problems(s)).toEqual([]);

    // Insert a block Puck gave an id of its own.
    await s.edit((d) => {
      kids(d.content[0] as PuckItem).unshift({
        type: 'text',
        props: { id: 'text-4f1e', v: 1, settings: { text: { en: 'new' } }, children: [] },
      });
    });
    const inserted = s.source.stored().root.children?.[0] as BlockNode;
    expect(inserted.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(inserted.settings).toEqual({ text: { en: 'new' } });
    expect(problems(s)).toEqual([]);

    // Change the settings of a block (valid ones).
    await s.edit((d) => {
      (kids(d.content[0] as PuckItem)[1] as PuckItem).props.settings = { text: { en: 'changed' } };
    });
    expect(s.source.stored().root.children?.[1]?.settings).toEqual({ text: { en: 'changed' } });
    expect(problems(s)).toEqual([]);

    // Change a slot: move a block into the second tab, and one out of the first.
    await s.edit((d) => {
      const list = kids(d.content[0] as PuckItem);
      const tabs = list.find((i) => i.type === 'tabs') as PuckItem;
      (tabs.props.s_two as PuckItem[]).push(list.splice(1, 1)[0] as PuckItem);
      (tabs.props.s_one as PuckItem[]).length = 0;
    });
    const tabs = s.source.stored().root.children?.find((c) => c.type === 'tabs') as BlockNode;
    expect(tabs.slots?.two).toHaveLength(1);
    expect(tabs.slots?.one).toEqual([]);
    expect(problems(s)).toEqual([]);

    // Delete a block.
    await s.edit((d) => {
      kids(d.content[0] as PuckItem).pop();
    });
    expect(problems(s)).toEqual([]);

    // Undo the delete and the slot change.
    const before = structuredClone(s.source.stored());
    await s.undo();
    await s.undo();
    expect(s.source.stored()).not.toEqual(before);
    expect(
      s.source.stored().root.children?.find((c) => c.type === 'tabs')?.slots?.one,
    ).toHaveLength(1);
    expect(problems(s)).toEqual([]);
    expect(s.source.calls.length).toBeGreaterThanOrEqual(6);
  });

  it.each(
    allPages()
      .filter((p) => p.body.root.type)
      .map((p) => [p.name, p.body] as const),
  )('%s: insert, move, delete and undo give pages in the stored format', async (_n, body) => {
    // The page goes into the session as the tenant's own page.
    session = await openSession(body);
    const s = session;
    // Insert at the top of the first container, or at the top level.
    await s.edit((d) => {
      const root = d.content[0] as PuckItem;
      const slot = Object.keys(root.props).find((k) => k === 'children' || k.startsWith('s_')) as
        | string
        | undefined;
      const item: PuckItem = {
        type: 'text',
        props: { id: 'text-new', v: 1, settings: { text: { en: 'inserted' } }, children: [] },
      };
      if (slot) (root.props[slot] as PuckItem[]).unshift(item);
      else d.content.unshift(item);
    });
    expect(problems(s)).toEqual([]);
    // Move the first block of the first non-empty list to the end of it, then delete the last.
    await s.edit((d) => {
      const root = d.content.length === 1 ? (d.content[0] as PuckItem) : (d.content[1] as PuckItem);
      const slot = Object.keys(root.props).find(
        (k) => (k === 'children' || k.startsWith('s_')) && (root.props[k] as PuckItem[]).length > 1,
      );
      if (slot)
        (root.props[slot] as PuckItem[]).push((root.props[slot] as PuckItem[]).shift() as PuckItem);
    });
    await s.edit((d) => {
      const root = d.content.length === 1 ? (d.content[0] as PuckItem) : (d.content[1] as PuckItem);
      const slot = Object.keys(root.props).find(
        (k) => (k === 'children' || k.startsWith('s_')) && (root.props[k] as PuckItem[]).length > 0,
      );
      if (slot) (root.props[slot] as PuckItem[]).pop();
    });
    expect(problems(s)).toEqual([]);
    await s.undo();
    await s.undo();
    expect(problems(s)).toEqual([]);
    expect(s.source.calls.length).toBeGreaterThan(0);
  });
});
