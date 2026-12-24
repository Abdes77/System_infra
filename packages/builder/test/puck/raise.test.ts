// Raising a block's version when its settings are edited: `raiseNode`, and what the visual editor
// stores (`saveVisual` into the real draft store). Only the list (version 2) and the text block
// (version 1) of the registry are used, so the versions of other blocks do not matter here.
import {
  type AnyBlockDefinition,
  createRegistry,
  migrateNode,
  settingsJsonSchema,
} from '@erp/blocks';
import type { BlockNode, JsonObject, PageBody, ResolvedView } from '@erp/config';
import { afterEach, describe, expect, it } from 'vitest';
import { emptySettings } from '../../src/forms/index.ts';
import { raiseNode } from '../../src/page-editor/raise.ts';
import type { PuckData, PuckItem } from '../../src/puck/convert.ts';
import { designRuntime } from '../../src/puck/env.tsx';
import { allPages } from './pages.ts';
import { openSession, PAGE_ID, registry, type Session } from './session.tsx';

const listDef = registry.get('list') as AnyBlockDefinition;
const textDef = registry.get('text') as AnyBlockDefinition;
const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(900);
const FIELD = id(901);
const VIEW = id(902);
const listSettings = { typeId: TYPE, columns: [{ field: FIELD }] };
const list = (n: number, settings: JsonObject = listSettings): BlockNode => ({
  id: id(n),
  type: 'list',
  v: 1,
  settings,
});
const page: PageBody = {
  title: { en: 'Sample' },
  params: [],
  vars: [],
  root: {
    id: id(1),
    type: 'text',
    v: 1,
    settings: { text: { en: 'Top' } },
    children: [
      list(2),
      list(3),
      { id: id(4), type: 'text', v: 1, settings: { text: { en: 'End' } } },
    ],
  },
};

let session: Session | undefined;
afterEach(() => {
  session?.close();
  session = undefined;
});

const open = async () => {
  session = await openSession(page);
  return session;
};

const items = (data: PuckData): PuckItem[] => data.content[0]?.props.children as PuckItem[];
const item = (data: PuckData, n: number) =>
  items(data).find((i) => i.props.id === id(n)) as PuckItem;
const patch = (data: PuckData, n: number, more: JsonObject) => {
  const props = item(data, n).props;
  props.settings = { ...(props.settings as JsonObject), ...more };
};
const stored = (s: Session) => s.source.stored().root.children as BlockNode[];
const node = (s: Session, n: number) => stored(s).find((c) => c.id === id(n)) as BlockNode;
const ops = (s: Session) => s.source.calls.flat().length;

describe('raiseNode', () => {
  const def = (version: number, migrate: AnyBlockDefinition['migrate']): AnyBlockDefinition => ({
    ...textDef,
    version,
    migrate,
  });
  const old: BlockNode = {
    id: id(1),
    type: 'text',
    v: 1,
    settings: { a: { b: 1 } },
    roles: [VIEW],
  };

  it('QU05.49: brings the node to the current version with the migrated settings', () => {
    const before = structuredClone(old);
    let from: number | undefined;
    const raised = raiseNode(
      def(3, (settings, v) => {
        from = v;
        (settings as { a: { b: number } }).a.b = 2;
        return settings as never;
      }),
      old,
    );
    expect(raised).toEqual({ ...before, v: 3, settings: { a: { b: 2 } } });
    expect(from).toBe(1);
    // `migrate` got a copy.
    expect(old).toEqual(before);
  });

  it('QU05.49: leaves the node when there is nothing newer or `migrate` throws', () => {
    const never = () => {
      throw new Error('not called');
    };
    expect(raiseNode(def(1, never), old)).toBe(old);
    const newer = { ...old, v: 5 };
    expect(raiseNode(def(3, never), newer)).toBe(newer);
    expect(raiseNode(def(2, never), old)).toBe(old);
  });

  it('QU05.49: a client that knows the list only in version 1 refuses the raised node', () => {
    const raised = raiseNode(listDef, list(2, { ...listSettings, viewId: VIEW }));
    expect(raised.v).toBe(2);
    expect(() => migrateNode({ ...listDef, version: 1 }, raised)).toThrow(/version 2/);
  });
});

describe('the visual editor', () => {
  it('QU05.49: a page that is only opened, saved or rearranged raises nothing', async () => {
    const s = await open();
    expect((await s.edit(() => {})).status).toBe('same');
    expect(ops(s)).toBe(0);
    await s.edit((d) => items(d).reverse());
    expect(ops(s)).toBe(1);
    expect(stored(s).map((c) => [c.id, c.v])).toEqual([
      [id(4), 1],
      [id(3), 1],
      [id(2), 1],
    ]);
    expect(node(s, 2).settings).toEqual(listSettings);
  });

  it('QU05.49: edited settings are stored in version 2 by one operation, and only those', async () => {
    const s = await open();
    await s.edit((d) => patch(d, 2, { viewId: VIEW }));
    expect(ops(s)).toBe(1);
    expect(node(s, 2).v).toBe(2);
    expect(node(s, 2).settings).toMatchObject({ ...listSettings, viewId: VIEW });
    expect(node(s, 3)).toEqual(list(3));
    // Puck still holds the block at version 1: the same data, and the Save button, write nothing.
    expect(item(s.data, 2).props.v).toBe(1);
    expect((await s.edit(() => {})).status).toBe('same');
    expect(ops(s)).toBe(1);
    // A later move keeps the block at version 2.
    await s.edit((d) => items(d).reverse());
    expect(ops(s)).toBe(2);
    expect(node(s, 2).v).toBe(2);
  });

  it('QU05.49: a block with every default written out is saved once, and not lowered again', async () => {
    const full = { ...listSettings, sort: [], pageSize: 25, userFilter: true };
    session = await openSession({ ...page, root: { ...page.root, children: [list(2, full)] } });
    const s = session;
    await s.edit((d) => patch(d, 2, { pageSize: 10 }));
    const edited = { ...list(2, { ...full, pageSize: 10 }), v: 2 };
    expect(node(s, 2)).toEqual(edited);
    expect((await s.edit(() => {})).status).toBe('same');
    expect(ops(s)).toBe(1);
    await s.edit((d) => patch(d, 2, { pageSize: 25 }));
    expect(node(s, 2)).toEqual({ ...edited, settings: full });
  });

  it('QU05.49: a block type without a newer version keeps its version', async () => {
    const s = await open();
    await s.edit((d) => patch(d, 4, { text: { en: 'Changed' } }));
    expect(node(s, 4)).toMatchObject({ v: 1, settings: { text: { en: 'Changed' } } });
    expect(node(s, 2)).toEqual(list(2));
  });

  it('QU05.49: a copy of an edited block is stored in version 2 as well', async () => {
    const s = await open();
    await s.edit((d) => patch(d, 2, { viewId: VIEW }));
    await s.edit((d) => {
      const copy = structuredClone(item(d, 2));
      copy.props.id = 'list-copy';
      items(d).push(copy);
    });
    expect(stored(s)).toHaveLength(4);
    expect(stored(s)[3]).toMatchObject({ v: 2, settings: { viewId: VIEW } });
  });

  it('QU05.49: an edit undone stays readable by the newest version only, never half of it', async () => {
    const s = await open();
    await s.edit((d) => patch(d, 2, { pageSize: 10 }));
    await s.undo();
    expect(node(s, 2)).toMatchObject({ v: 2, settings: { ...listSettings, pageSize: 25 } });
  });

  it('QU05.49: settings not yet valid are held back, then stored in version 2', async () => {
    const s = await open();
    await s.edit((d) => patch(d, 2, { viewId: 'half' }));
    expect(ops(s)).toBe(0);
    expect(s.store().pages.find((p) => p.id === PAGE_ID)?.body.root.children?.[0]?.v).toBe(1);
    await s.edit((d) => patch(d, 2, { viewId: VIEW }));
    expect(ops(s)).toBe(1);
    expect(node(s, 2).v).toBe(2);
  });

  it("QU05.49: the canvas runtime has the draft's views only when they are given", () => {
    const view: ResolvedView = { id: VIEW, key: 'v', name: { en: 'V' }, typeId: TYPE };
    expect(designRuntime([], PAGE_ID, [view]).views).toEqual([view]);
    expect('views' in designRuntime([], PAGE_ID)).toBe(false);
  });

  const copyOf = (d: PuckData, n: number, name: string) => {
    const copy = structuredClone(item(d, n));
    copy.props.id = name;
    items(d).push(copy);
  };

  it('QU05.49: a copy of a block nobody edited keeps its version, as in the tree editor', async () => {
    const s = await open();
    await s.edit((d) => copyOf(d, 2, 'list-copy'));
    expect(stored(s)).toHaveLength(4);
    expect(stored(s)[3]).toMatchObject({ v: 1 });
    expect(stored(s)[3]?.settings).toEqual(listSettings);
    // The copy is a block like any other: its own edit raises it, and only it.
    await s.edit((d) => {
      const copy = items(d)[3] as PuckItem;
      copy.props.settings = { ...listSettings, pageSize: 10 };
    });
    expect(stored(s)[3]).toMatchObject({ v: 2, settings: { pageSize: 10 } });
    expect(node(s, 2)).toEqual(list(2));
  });

  it('QU05.49: a block removed and brought back by an undo is the stored block again', async () => {
    const s = await open();
    // Both lists: nothing left on the page says the same as the ones that come back.
    await s.edit((d) => {
      items(d).splice(0, 2);
    });
    expect(stored(s)).toHaveLength(1);
    await s.edit((d) => patch(d, 4, { text: { en: 'Later' } }));
    await s.undo();
    await s.undo();
    expect(JSON.stringify(s.source.stored())).toBe(JSON.stringify(page));
    // An edited one comes back in version 2, with the edit.
    await s.edit((d) => patch(d, 2, { viewId: VIEW }));
    const edited = node(s, 2);
    await s.edit((d) => {
      items(d).shift();
    });
    await s.undo();
    expect(edited.v).toBe(2);
    expect(node(s, 2)).toEqual(edited);
  });

  it('QU05.49: two blocks edited one after the other are both raised, a change of events raises none', async () => {
    const s = await open();
    await s.edit((d) => {
      item(d, 3).props.on = { rowClick: { do: 'openPage', pageId: PAGE_ID } };
    });
    expect(node(s, 3)).toMatchObject({ v: 1, settings: listSettings });
    await s.edit((d) => patch(d, 2, { pageSize: 10 }));
    await s.edit((d) => patch(d, 3, { pageSize: 11 }));
    expect([node(s, 2), node(s, 3)]).toMatchObject([
      { v: 2, settings: { pageSize: 10 } },
      { v: 2, settings: { pageSize: 11 }, on: { rowClick: { do: 'openPage' } } },
    ]);
  });

  it('QU05.49: a list in a tab: moved between tabs it stays, edited it is raised there', async () => {
    const tab = (key: string) => ({ id: key, label: { en: key } });
    const tabs: BlockNode = {
      id: id(20),
      type: 'tabs',
      v: 1,
      settings: { tabs: [tab('one'), tab('two')] },
      slots: { one: [list(21), list(22)], two: [] },
    };
    session = await openSession({ ...page, root: { ...page.root, children: [tabs] } });
    const s = session;
    const slot = (d: PuckData, name: string) => item(d, 20).props[`s_${name}`] as PuckItem[];
    await s.edit((d) => {
      slot(d, 'two').push(slot(d, 'one').shift() as PuckItem);
    });
    expect(node(s, 20)).toEqual({ ...tabs, slots: { one: [list(22)], two: [list(21)] } });
    await s.edit((d) => {
      (slot(d, 'two')[0] as PuckItem).props.settings = { ...listSettings, pageSize: 10 };
    });
    expect(node(s, 20).slots?.two?.[0]).toMatchObject({ v: 2, settings: { pageSize: 10 } });
    expect(node(s, 20).slots?.one).toEqual([list(22)]);
    expect(node(s, 20).v).toBe(1);
  });

  it('QU05.49: a page somebody else changed meanwhile is not overwritten and not raised', async () => {
    const s = await open();
    const theirs = { ...page, title: { en: 'Theirs' } };
    const now = await s.source.load();
    await s.source.apply(now, [{ op: 'update', id: PAGE_ID, body: theirs }]);
    await s.edit((d) => patch(d, 2, { viewId: VIEW }));
    expect(s.source.stored()).toEqual(theirs);
    expect(s.store().pages.find((p) => p.id === PAGE_ID)?.body).toEqual(theirs);
    expect(s.store().error).toMatch(/stale/);
  });
});

it('QU05.49: a copy of an older block is judged as it is read, migrated, and holds nothing back', async () => {
  const renamed = createRegistry();
  renamed.register({
    ...textDef,
    version: 2,
    migrate: (old) => textDef.settings.parse({ text: (old as { label?: unknown }).label }),
  });
  const block: BlockNode = { id: id(2), type: 'text', v: 1, settings: { label: { en: 'Old' } } };
  const root = { ...page.root, settings: { label: { en: 'Top' } }, children: [block] };
  session = await openSession({ ...page, root }, renamed);
  const s = session;
  await s.edit((d) => {
    const copy = structuredClone(item(d, 2));
    copy.props.id = 'text-copy';
    items(d).push(copy);
  });
  expect(s.store().held.size).toBe(0);
  expect(stored(s)[1]).toMatchObject({ v: 1, settings: { label: { en: 'Old' } } });
});

/** Every standard block, one version further than today: its older versions are the known ones. */
const further = createRegistry();
for (const def of registry.list()) further.register({ ...def, version: def.version + 1 });

/** One block of every type in every version from 1 to one that is newer than `reg` knows. */
function everyBlock(reg: typeof registry): PageBody {
  let n = 100;
  const children = reg.list().flatMap((def) =>
    Array.from(
      { length: def.version + 1 },
      (_, i): BlockNode => ({
        id: id(n++),
        type: def.type,
        v: i + 1,
        settings: {
          ...(emptySettings(settingsJsonSchema(def)) as JsonObject),
          // A newer version may hold what this one does not know.
          ...(i + 1 > def.version ? { later: { a: 1 } } : {}),
        },
      }),
    ),
  );
  return { ...page, root: { ...page.root, children } };
}

describe.each([
  ['the blocks of today', registry],
  ['every block one version further', further],
])('a block of every type and version, %s', (_name, reg) => {
  it('QU05.49: opened, moved, copied, removed and brought back it is stored as it was', async () => {
    const all = everyBlock(reg);
    const before = all.root.children as BlockNode[];
    session = await openSession(all, reg);
    const s = session;
    expect((await s.edit(() => {})).status).toBe('same');
    expect(ops(s)).toBe(0);
    await s.edit((d) => items(d).reverse());
    expect(stored(s)).toEqual([...before].reverse());
    await s.undo();
    expect(JSON.stringify(s.source.stored())).toBe(JSON.stringify(all));
    // The blocks of a version this client does not know hold nothing back when they are copied.
    const newer = before.filter((b) => b.v > (reg.get(b.type)?.version ?? 0));
    expect(newer).toHaveLength(reg.list().length);
    await s.edit((d) => {
      for (const b of newer) {
        const copy = structuredClone(items(d).find((i) => i.props.id === b.id) as PuckItem);
        copy.props.id = `${b.type}-copy`;
        items(d).push(copy);
      }
    });
    expect(s.store().held.size).toBe(0);
    const bare = ({ id: _, ...rest }: BlockNode) => rest;
    expect(stored(s).slice(before.length).map(bare)).toEqual(newer.map(bare));
  });

  it('QU05.49: every older block of the templates means the same once it is raised', () => {
    const seen = new Set<string>();
    const visit = (n: BlockNode): void => {
      const def = reg.get(n.type);
      if (def && n.v < def.version) {
        const raised = raiseNode(def, n);
        // A fixture whose settings the block refuses draws the placeholder: it stays as it is.
        if (!def.settings.safeParse(n.settings).success) {
          expect(raised).toBe(n);
          return;
        }
        seen.add(n.type);
        expect(raised.v).toBe(def.version);
        // What the block draws from, and what it asks the server for.
        const [a, b] = [migrateNode(def, n).settings, migrateNode(def, raised).settings];
        expect(b).toEqual(a);
        const scope = { user: { id: null }, now: '2026-12-24T00:00:00.000Z', page: {}, vars: {} };
        expect(def.data?.(b, scope)).toEqual(def.data?.(a, scope));
        // Nothing the person wrote is lost.
        expect(raised.settings).toMatchObject(n.settings);
        // Raising twice changes nothing more.
        expect(raiseNode(def, { ...raised, v: 1 }).settings).toEqual(raised.settings);
      }
      for (const c of [...(n.children ?? []), ...Object.values(n.slots ?? {}).flat()]) visit(c);
    };
    for (const p of allPages()) visit(p.body.root);
    expect(seen.has('list')).toBe(true);
  });
});
