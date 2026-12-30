// The page editor on a memory source that applies the operations with the real `applyOps`:
// every edit reaches the draft as `DraftOp`s, a template page becomes an override, the blocks on
// offer follow the tenant's features, and publish and discard go to the source.

import { readFileSync } from 'node:fs';
import { createRegistry, defineBlock, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type BlockNode,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  type DraftOp,
  effectiveConfig,
  type PageBody,
} from '@erp/config';
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
} from '../../src/index.tsx';
import { AddBlock } from '../../src/page-editor/AddBlock.tsx';
import type { PreviewApi } from '../../src/preview/Preview.tsx';
import { chooseRole, click, type Mounted, mount, pickerOf, setValue } from '../forms/helpers.tsx';

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PAGE = id(1);
const OTHER_PAGE = id(2);
const ROLE = id(3);
const TEMPLATE = id(9);

const text = (nodeId: string, en: string, more: Partial<BlockNode> = {}): BlockNode => ({
  id: nodeId,
  type: 'text',
  v: 1,
  settings: { text: { en } },
  ...more,
});
const figure = (nodeId: string): BlockNode => ({
  id: nodeId,
  type: 'list',
  v: 1,
  settings: {},
});

const dashboard: PageBody = {
  title: { en: 'Dashboard' },
  params: [],
  vars: [],
  root: text(id(100), 'Intro', {
    children: [
      figure(id(101)),
      figure(id(102)),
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
        slots: { one: [], two: [] },
      },
    ],
  }),
};
const single: PageBody = {
  title: { en: 'Single' },
  params: [],
  vars: [],
  // The template limits the block to the sales role.
  root: { ...figure(id(110)), roles: [ROLE] },
};

const layer: ConfigLayer = {
  templateId: TEMPLATE,
  version: 1,
  doc: {
    schemaVersion: 1,
    objects: [
      { id: PAGE, kind: 'page', key: 'dashboard', rev: 1, body: dashboard },
      { id: OTHER_PAGE, kind: 'page', key: 'single', rev: 1, body: single },
      {
        id: ROLE,
        kind: 'role',
        key: 'sales',
        rev: 1,
        body: { name: { en: 'Sales' }, grants: {}, rules: {} },
      },
    ],
  } satisfies ConfigDoc,
};

/** A source that keeps the draft in memory and applies operations as the store of S031 does. */
function memorySource(published = 1, from = layer) {
  let state: DraftState = {
    open: false,
    baseVersion: published,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [from],
    issues: [],
    grants: allGrants(),
  };
  const calls: DraftOp[][] = [];
  const source: DraftSource & { calls: DraftOp[][]; state(): DraftState } = {
    calls,
    state: () => state,
    load: vi.fn(async () => structuredClone(state)),
    async apply(now, ops) {
      if (now.rev !== state.rev) throw new Error('stale rev');
      calls.push(ops);
      const doc = applyOps(
        {
          owner: 'tenant',
          layers: [from],
          base: { schemaVersion: 1, objects: [] },
          doc: state.doc,
        },
        ops,
      );
      state = { ...state, open: true, rev: state.rev + 1, doc };
      return structuredClone(state);
    },
    discard: vi.fn(async () => {
      state = { ...state, open: false, rev: state.rev + 1, doc: { schemaVersion: 1, objects: [] } };
      return structuredClone(state);
    }),
    publish: vi.fn(async () => {
      state = { ...state, open: false, rev: state.rev + 1 };
    }),
  };
  return source;
}

const registry = createRegistry();
registerStandardBlocks(registry);
registry.register(
  defineBlock({
    type: 'secret',
    version: 1,
    feature: 'builder',
    settings: z.object({}),
    migrate: () => ({}),
    component: async () => ({ default: () => null }),
  }),
);

const me = (features: string[]) =>
  ({
    me: { get: vi.fn(async () => ({ features })) },
    builder: {},
  }) as unknown as BuilderApi;

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const settle = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

async function open(source = memorySource(), features = ['core', 'builder'], extra = {}) {
  view = mount();
  await view.render(<Builder api={me(features)} registry={registry} source={source} {...extra} />);
  await settle();
  return { host: view.host, source };
}

const buttonNamed = (host: HTMLElement, name: string, within?: Element | null) =>
  [...(within ?? host).querySelectorAll('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  ) as HTMLElement | undefined;

const selectPage = async (host: HTMLElement, title: string) => {
  const b = [...host.querySelectorAll('[data-slot="page-list"] button')].find(
    (x) => x.textContent === title,
  );
  await click(b);
  await settle();
};
const selectedActions = (host: HTMLElement) =>
  host.querySelector('[data-selected="true"] > div > [data-slot="block-actions"]');
const rows = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-slot="block-row"]')].map((r) =>
    r.getAttribute('data-block-type'),
  );

/** The page as the draft now has it. */
function pageNow(source: ReturnType<typeof memorySource>, pageId = PAGE): PageBody {
  const { objects } = effectiveConfig({ layers: [layer], doc: source.state().doc });
  const found = objects.find((o) => o.id === pageId);
  return found?.body as PageBody;
}

const addBlock = async (host: HTMLElement, type: string) => {
  const select = host.querySelector('[data-slot="add-block"] select') as HTMLSelectElement;
  await setValue(select, type);
  await click(buttonNamed(host, 'Add block'));
  await settle();
};

describe('page list and tree', () => {
  it('lists the pages of the stack and shows the blocks of the chosen one', async () => {
    const { host } = await open();
    const list = [...host.querySelectorAll('[data-slot="page-list"] button')].map(
      (b) => b.textContent,
    );
    expect(list).toEqual(['Dashboard', 'Single']);
    await selectPage(host, 'Dashboard');
    expect(rows(host)).toEqual(['text', 'list', 'list', 'tabs']);
  });
});

describe('editing becomes draft operations', () => {
  it('adds a text block, moves it to the top and writes an override of the template page', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Dashboard');
    await addBlock(host, 'text');

    expect(source.calls).toHaveLength(1);
    const [op] = source.calls[0] as DraftOp[];
    expect(op).toMatchObject({ op: 'update', id: PAGE });
    const entry = source.state().doc.objects[0];
    expect(entry).toMatchObject({ id: PAGE, kind: 'page', base: { layer: TEMPLATE, rev: 1 } });
    expect(pageNow(source).root.children?.map((c) => c.type)).toEqual([
      'list',
      'list',
      'tabs',
      'text',
    ]);

    for (let i = 0; i < 3; i++) {
      await click(buttonNamed(host, 'Move up', selectedActions(host)));
      await settle();
    }
    const children = pageNow(source).root.children as BlockNode[];
    expect(children.map((c) => c.type)).toEqual(['text', 'list', 'list', 'tabs']);
    expect(children[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    // The template page is untouched; the tenant's draft holds the override.
    const own = (layer.doc as ConfigDoc).objects[0];
    expect((own?.kind === 'page' ? own.body : undefined)?.root.children).toHaveLength(3);
  });

  it('moves down, out of a container and into a slot of tabs', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Dashboard');
    await click(host.querySelectorAll('[data-slot="block-select"]')[1]);
    await click(buttonNamed(host, 'Move down', selectedActions(host)));
    await settle();
    expect(pageNow(source).root.children?.map((c) => c.id)).toEqual([id(102), id(101), id(103)]);

    const into = selectedActions(host)?.querySelector('select') as HTMLSelectElement;
    const options = [...into.options].map((o) => o.textContent);
    expect(options.some((o) => o?.includes('Slot two'))).toBe(true);
    const two = [...into.options].find((o) => o.textContent?.includes('Slot two'));
    await setValue(into, two?.value ?? '');
    await settle();
    const tabs = pageNow(source).root.children?.find((c) => c.type === 'tabs');
    expect(tabs?.slots?.two?.map((c) => c.id)).toEqual([id(101)]);
    expect(pageNow(source).root.children?.map((c) => c.id)).toEqual([id(102), id(103)]);

    await click(buttonNamed(host, 'Move out', selectedActions(host)));
    await settle();
    expect(pageNow(source).root.children?.map((c) => c.id)).toEqual([id(102), id(103), id(101)]);
  });

  it('adds into the slot of a selected tabs block, duplicates and removes', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Dashboard');
    await click(host.querySelectorAll('[data-slot="block-select"]')[3]);
    const slot = [
      ...host.querySelectorAll('[data-slot="add-block"] select'),
    ][1] as HTMLSelectElement;
    await setValue(slot, 'two');
    await addBlock(host, 'figure');
    const tabs = pageNow(source).root.children?.find((c) => c.type === 'tabs');
    expect(tabs?.slots?.two?.map((c) => c.type)).toEqual(['figure']);

    await click(buttonNamed(host, 'Duplicate', selectedActions(host)));
    await settle();
    expect(pageNow(source).root.children?.find((c) => c.type === 'tabs')?.slots?.two).toHaveLength(
      2,
    );
    await click(buttonNamed(host, 'Remove', selectedActions(host)));
    await settle();
    expect(pageNow(source).root.children?.find((c) => c.type === 'tabs')?.slots?.two).toHaveLength(
      1,
    );
  });

  it('puts a text block around a page whose top block holds no other blocks', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Single');
    await addBlock(host, 'text');
    const root = pageNow(source, OTHER_PAGE).root;
    expect(root.type).toBe('text');
    expect(root.children?.map((c) => c.type)).toEqual(['list', 'text']);
  });

  it('the button of an event has its visible text as its name (QU05.38)', async () => {
    const { host } = await open();
    await selectPage(host, 'Dashboard');
    await click(host.querySelectorAll('[data-slot="block-select"]')[1]);
    const buttons = [...host.querySelectorAll('[data-slot="block-events"] button')];
    expect(buttons.map((b) => b.textContent)).toContain('Add an action: On rowClick');
    for (const b of buttons) {
      expect(b.getAttribute('aria-label') ?? b.textContent).toContain(b.textContent);
    }
  });

  it('sends edits of the settings form after a pause, as one write', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Dashboard');
    await click(host.querySelectorAll('[data-slot="block-select"]')[0]);
    const area = host.querySelector('[data-slot="block-panel"] textarea') as HTMLTextAreaElement;
    await setValue(area, 'Hello');
    await setValue(area, 'Hello world');
    expect(source.calls).toHaveLength(0);
    await settle(400);
    expect(source.calls).toHaveLength(1);
    expect(pageNow(source).root.settings).toEqual({ text: { en: 'Hello world' } });
  });

  it('an emptied record id of a form in edit mode holds the page back until it is given', async () => {
    const TYPE = id(20);
    const RECORD = id(21);
    const at = (layer.doc as ConfigDoc).objects.findIndex((o) => o.id === OTHER_PAGE);
    const before = (layer.doc as ConfigDoc).objects[at] as ConfigDoc['objects'][number];
    const form: BlockNode = {
      id: id(120),
      type: 'form',
      v: 1,
      settings: {
        typeId: TYPE,
        mode: 'edit',
        recordId: { value: RECORD },
        sections: [{ fields: [id(22)] }],
      },
    };
    (layer.doc as ConfigDoc).objects[at] = {
      ...before,
      body: { ...single, root: form },
    } as typeof before;
    try {
      const { host, source } = await open();
      await selectPage(host, 'Single');
      const input = () =>
        host.querySelector('[data-slot="block-panel"] input[aria-label="Record id"]');
      await setValue(input(), '');
      await settle(400);
      expect(source.calls).toHaveLength(0);
      expect(host.textContent).toContain('Some settings are not valid yet.');
      expect(host.textContent).toContain('a form in edit mode names the record id');
      expect((buttonNamed(host, 'Publish') as HTMLButtonElement).disabled).toBe(true);
      await setValue(input(), id(23));
      await settle(400);
      expect(source.calls).toHaveLength(1);
      expect(pageNow(source, OTHER_PAGE).root.settings).toMatchObject({
        recordId: { value: id(23) },
      });
      expect(host.textContent).not.toContain('Some settings are not valid yet.');
    } finally {
      (layer.doc as ConfigDoc).objects[at] = before;
    }
  });

  it('never sends settings the block schema refuses, and holds the page back until they are valid', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Dashboard');
    await click(host.querySelectorAll('[data-slot="block-select"]')[0]);
    const area = () =>
      host.querySelector('[data-slot="block-panel"] textarea') as HTMLTextAreaElement;
    // The text block allows at most 20000 characters per language.
    await setValue(area(), 'x'.repeat(20001));
    await settle(400);
    expect(source.calls).toHaveLength(0);
    expect(host.querySelector('[role="status"]')?.textContent).toContain('not valid');
    expect((buttonNamed(host, 'Publish') as HTMLButtonElement).disabled).toBe(true);

    // A structural edit of the same page shows at once but waits: the page body would carry the
    // refused settings.
    await click(host.querySelectorAll('[data-slot="block-select"]')[1]);
    await click(buttonNamed(host, 'Move down', selectedActions(host)));
    await settle(400);
    expect(source.calls).toHaveLength(0);
    expect(
      [...host.querySelectorAll('[data-slot="block-row"]')].map((r) =>
        r.getAttribute('data-block-id'),
      ),
    ).toEqual([id(100), id(102), id(101), id(103)]);

    // Valid again: the page goes out once, with both edits.
    await click(host.querySelectorAll('[data-slot="block-select"]')[0]);
    await setValue(area(), 'Fixed');
    await settle(400);
    expect(source.calls).toHaveLength(1);
    expect(pageNow(source).root.settings).toEqual({ text: { en: 'Fixed' } });
    expect(pageNow(source).root.children?.map((c) => c.id)).toEqual([id(102), id(101), id(103)]);
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it('changes the page title and does not send a name that is not valid', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Dashboard');
    const meta = host.querySelector('[data-slot="page-meta"]') as HTMLElement;
    await setValue(meta.querySelector('input'), 'Home');
    await settle(400);
    expect(pageNow(source).title).toEqual({ en: 'Home' });

    await click(buttonNamed(host, 'Add a parameter'));
    await settle(400);
    expect(pageNow(source).params).toEqual([{ name: 'param1', type: 'text' }]);
    const writes = source.calls.length;
    const name = host.querySelector('[data-slot="page-param"] input') as HTMLInputElement;
    await setValue(name, '1bad');
    await settle(400);
    expect(source.calls).toHaveLength(writes);
    expect(host.querySelector('[role="status"]')?.textContent).toContain('not valid');
    await setValue(name, 'item');
    await settle(400);
    expect(pageNow(source).params).toEqual([{ name: 'item', type: 'text' }]);

    await chooseRole(pickerOf(meta, 'Only for these roles'), 'sal', 'sales');
    await settle(400);
    expect(pageNow(source).roles).toEqual([ROLE]);
  });
});

describe('the roles of a block', () => {
  const withApps = ['core', 'builder', 'builder.role_apps'];
  const nodeNow = (source: ReturnType<typeof memorySource>, nodeId: string) => {
    const found = (n: BlockNode): BlockNode | undefined =>
      n.id === nodeId
        ? n
        : [...(n.children ?? []), ...Object.values(n.slots ?? {}).flat()]
            .map(found)
            .find((x) => x !== undefined);
    return found(pageNow(source).root);
  };

  it('writes the roles of the selected block and drops the member when none is left', async () => {
    const { host, source } = await open(memorySource(), withApps);
    await selectPage(host, 'Dashboard');
    await click(host.querySelectorAll('[data-slot="block-select"]')[1]);
    // One settings form for the selected block (the panel's parts have keys of their own).
    expect(host.querySelectorAll('[data-slot="settings-form"]')).toHaveLength(1);
    const panel = host.querySelector('[data-slot="block-roles"]') as HTMLElement;
    expect(panel.hasAttribute('data-read-only')).toBe(false);
    expect(nodeNow(source, id(101))?.roles).toBeUndefined();
    await chooseRole(pickerOf(panel, 'Visible to roles'), 'sal', 'sales');
    await settle();
    expect(nodeNow(source, id(101))?.roles).toEqual([ROLE]);
    expect(nodeNow(source, id(102))?.roles).toBeUndefined();

    await click(buttonNamed(panel, 'Remove Sales'));
    await settle();
    const node = nodeNow(source, id(101));
    expect(node).toBeDefined();
    expect(node && 'roles' in node).toBe(false);
  });

  it('shows the roles a template set, read-only, without the feature `builder.role_apps`', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Single');
    const panel = host.querySelector('[data-slot="block-roles"]') as HTMLElement;
    expect(panel.getAttribute('data-read-only')).toBe('true');
    expect(panel.textContent).toContain('Sales');
    expect(panel.textContent).toContain('Your plan does not include blocks per role');
    expect(panel.querySelector('input, button')).toBeNull();
    expect(source.calls).toHaveLength(0);
  });
});

describe('the block type chosen to add', () => {
  const typeSelect = (host: HTMLElement) =>
    host.querySelector('[data-slot="add-block"] select') as HTMLSelectElement;

  /** The first moment `ready` holds after a change of the page: before React runs its effects. */
  const asSoonAs = (host: HTMLElement, ready: () => boolean, then: () => void) =>
    new Promise<void>((resolve) => {
      const seen = new MutationObserver(() => {
        if (!ready()) return;
        seen.disconnect();
        then();
        resolve();
      });
      seen.observe(host, { childList: true, subtree: true });
    });

  it('keeps a type chosen the moment the types appear, and adds it', async () => {
    let answer = (_: { features: string[] }) => {};
    const api = {
      me: { get: () => new Promise<{ features: string[] }>((r) => (answer = r)) },
      builder: {},
    } as unknown as BuilderApi;
    const source = memorySource();
    view = mount();
    const { host } = view;
    await view.render(<Builder api={api} registry={registry} source={source} />);
    await settle();
    await selectPage(host, 'Dashboard');
    expect(typeSelect(host).options).toHaveLength(0);

    // Outside `act`, so that React schedules its effects as in a browser: a person (or a browser
    // test) can choose between the types' first appearance and the effects of that render.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      const chosen = asSoonAs(
        host,
        () => typeSelect(host).options.length > 0,
        () => {
          typeSelect(host).value = 'text';
          typeSelect(host).dispatchEvent(new Event('change', { bubbles: true }));
        },
      );
      answer({ features: ['core', 'builder'] });
      await chosen;
      await new Promise((r) => setTimeout(r, 50));
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true;
    }
    expect(typeSelect(host).options[0]?.value).not.toBe('text');
    expect(typeSelect(host).value).toBe('text');
    await click(buttonNamed(host, 'Add block'));
    await settle();
    expect(pageNow(source).root.children?.at(-1)?.type).toBe('text');
  });

  it('offers the blocks of the inbox and of the meetings on any page, with their features', async () => {
    const offered = async (features: string[]) => {
      const { host } = await open(memorySource(), ['core', 'builder', ...features]);
      await selectPage(host, 'Dashboard');
      const types = [...typeSelect(host).options].map((o) => o.value);
      view?.unmount();
      return types.filter((t) => ['inboxConversation', 'inboxLeads', 'meetings'].includes(t));
    };
    expect((await offered(['inbox.core', 'schedule.core'])).sort()).toEqual([
      'inboxConversation',
      'inboxLeads',
      'meetings',
    ]);
    expect(await offered(['schedule.core'])).toEqual(['meetings']);
    expect(await offered([])).toEqual([]);
  });

  it.each([
    ['Inbox', null],
    ['Conversation', 'subject'],
    ['Meetings', 'children'],
    ['Meeting', null],
  ] as const)(
    'opens the template’s page %s, adds a block and keeps the rest',
    async (title, slot) => {
      const objects = ['pages', 'navigation', 'roles', 'schedule_booking'].flatMap(
        (file) =>
          (
            JSON.parse(readFileSync(`templates/crm/objects/${file}.json`, 'utf8')) as {
              objects: ConfigObject[];
            }
          ).objects,
      );
      const crm: ConfigLayer = { ...layer, doc: { schemaVersion: 1, objects } };
      const page = objects.find(
        (o) => o.kind === 'page' && (o.body as PageBody).title.en === title,
      ) as ConfigObject;
      const { host, source } = await open(memorySource(1, crm), [
        'core',
        'builder',
        'inbox.core',
        'schedule.core',
        'calendar.view',
      ]);
      await selectPage(host, title);
      expect(host.querySelectorAll('[role="alert"]')).toHaveLength(0);
      const types = typeSelect(host);
      await act(async () => setValue(types, 'text'));
      await click(buttonNamed(host, 'Add block'));
      await settle();
      const { objects: now } = effectiveConfig({
        layers: [crm],
        doc: source.state().doc,
      });
      const before = page.body as PageBody;
      const { root, ...rest } = (now.find((o) => o.id === page.id) as ConfigObject)
        .body as PageBody;
      const { root: old, ...oldRest } = before;
      expect(rest).toEqual(oldRest);
      const added = { type: 'text' };
      if (slot === 'children') {
        expect(root).toMatchObject({ ...old, children: [...(old.children ?? []), added] });
      } else if (slot) {
        expect(root).toMatchObject({ ...old, slots: { [slot]: [added] } });
      } else {
        // A block that holds no others stays whole, with its action, inside a text block.
        expect(root.type).toBe('text');
        expect(root.children).toHaveLength(2);
        expect(root.children?.[0]).toEqual(old);
      }
    },
  );

  it('adds what the select shows while the chosen type is not offered, and keeps the choice', async () => {
    const added: string[] = [];
    const defs = registry.list();
    function Harness({ offered }: { offered: typeof defs }) {
      const [type, setType] = useState('');
      return (
        <AddBlock
          defs={offered}
          type={type}
          onType={setType}
          target={{ id: 'root', name: 'Page', slots: ['children'] }}
          blocked={false}
          wraps={false}
          onAdd={(d) => added.push(d.type)}
        />
      );
    }
    view = mount();
    const { host } = view;
    const press = async () => {
      const shown = typeSelect(host).value;
      await click(buttonNamed(host, 'Add block'));
      expect(added.at(-1)).toBe(shown);
      return shown;
    };
    await view.render(<Harness offered={defs} />);
    await setValue(typeSelect(host), 'text');
    expect(await press()).toBe('text');
    await view.render(<Harness offered={defs.filter((d) => d.type !== 'text')} />);
    expect(await press()).toBe(defs[0]?.type);
    await view.render(<Harness offered={[...defs]} />);
    expect(await press()).toBe('text');
  });

  it('keeps the choice when the editor is left and mounted again', async () => {
    const { host, source } = await open();
    await selectPage(host, 'Dashboard');
    await setValue(typeSelect(host), 'text');
    await click(buttonNamed(host, 'Navigation'));
    expect(host.querySelector('[data-slot="page-editor"]')).toBeNull();
    await click(buttonNamed(host, 'Pages'));
    await settle();
    expect(typeSelect(host).value).toBe('text');
    await click(buttonNamed(host, 'Add block'));
    await settle();
    expect(pageNow(source).root.children?.at(-1)?.type).toBe('text');
  });
});

describe('the blocks on offer', () => {
  it('leaves out a block whose feature the tenant does not have', async () => {
    const without = await open(memorySource(), ['core']);
    await selectPage(without.host, 'Dashboard');
    const offered = (h: HTMLElement) =>
      [...(h.querySelector('[data-slot="add-block"] select') as HTMLSelectElement).options].map(
        (o) => o.value,
      );
    expect(offered(without.host)).toContain('list');
    expect(offered(without.host)).not.toContain('secret');
    view?.unmount();
    const withIt = await open(memorySource(), ['core', 'builder']);
    await selectPage(withIt.host, 'Dashboard');
    expect(offered(withIt.host)).toContain('secret');
  });
});

describe('publish and discard', () => {
  it('publishes only an open draft, then discards through the source', async () => {
    const { host, source } = await open();
    const publish = buttonNamed(host, 'Publish') as HTMLButtonElement;
    const discard = buttonNamed(host, 'Discard draft') as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    expect(discard.disabled).toBe(true);

    await selectPage(host, 'Dashboard');
    await addBlock(host, 'text');
    expect(publish.disabled).toBe(false);
    await click(publish);
    await settle();
    expect(source.publish).toHaveBeenCalledTimes(1);
    expect(vi.mocked(source.publish).mock.calls[0]?.[0]).toMatchObject({ baseVersion: 1, rev: 1 });
    expect(source.load).toHaveBeenCalledTimes(2);

    await addBlock(host, 'text');
    await click(buttonNamed(host, 'Discard draft'));
    await settle();
    expect(source.discard).toHaveBeenCalledTimes(1);
    expect(pageNow(source).root.children).toHaveLength(3);
  });

  it('shows what the server refused and the draft as it is', async () => {
    const source = memorySource();
    source.apply = async () => {
      throw Object.assign(new Error('refused'), {
        data: { issues: [{ path: 'ops.0', code: 'too_large' }] },
      });
    };
    const { host } = await open(source);
    await selectPage(host, 'Dashboard');
    await addBlock(host, 'text');
    expect(host.querySelector('[data-slot="builder-error"]')?.textContent).toContain(
      'ops.0: too_large',
    );
    expect(rows(host)).toEqual(['text', 'list', 'list', 'tabs']);
  });
});

describe('preview', () => {
  it('draws the page from the resolved configuration of the preview client, with a banner', async () => {
    const config = {
      recordTypes: [],
      navigation: [{ id: id(50), key: 'dash', label: { en: 'Dash' }, pageId: PAGE, children: [] }],
      pages: [
        {
          id: PAGE,
          key: 'dashboard',
          title: { en: 'Dashboard' },
          params: [],
          vars: [],
          root: text(id(100), 'Draft intro'),
        },
      ],
      roles: [],
      heldRoleIds: [],
      grants: {},
    };
    const previewApi = {
      me: {
        get: vi.fn(async () => ({
          user: { id: 'u', email: 'a@b.c', name: 'A' },
          tenant: { id: 't', name: 'T', subdomain: 't' },
          roles: [],
          grants: {},
          features: ['core', 'builder'],
          permissionsVersion: 1,
          configVersion: 1,
          billingAlert: null,
          locked: false,
          support: null,
        })),
      },
      records: {},
      config: { resolved: vi.fn(async () => ({ version: 1, config })) },
    } as unknown as PreviewApi;
    const { host, source } = await open(memorySource(), ['core', 'builder'], { previewApi });
    await selectPage(host, 'Dashboard');
    await addBlock(host, 'text');
    await click(buttonNamed(host, 'Preview'));
    // The text block's code is loaded lazily: how long that takes is the machine's business.
    await vi.waitFor(
      async () => {
        await settle();
        expect(host.textContent).toContain('Draft intro');
      },
      { timeout: 4000 },
    );
    expect(host.querySelector('[data-slot="preview-banner"]')?.textContent).toContain('Preview');
    expect(previewApi.config.resolved).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-slot="preview-page"]')?.getAttribute('data-preview-rev')).toBe(
      String(source.state().rev),
    );
    expect(host.querySelector('[data-slot="page-editor"]')).toBeNull();

    await click(buttonNamed(host, 'Back to the editor'));
    expect(host.querySelector('[data-slot="page-editor"]')).not.toBeNull();
  });
});

describe('a table of outside data', () => {
  const SOURCE = id(200);
  const withSource = () => {
    const source = memorySource();
    source.state().doc.objects.push({
      id: SOURCE,
      kind: 'data_source',
      key: 'x_orders',
      rev: 1,
      body: {
        name: { en: 'Orders' },
        kind: 'connector',
        connectionKey: 'shop',
        operation: 'get',
        input: {},
        params: [{ name: 'city', type: 'text', required: true }],
        rows: { format: 'csv' },
        columns: [{ key: 'name', name: { en: 'Name' }, type: 'text', from: 'n' }],
      },
    });
    return source;
  };
  const FEATURES = ['core', 'builder', 'datasources.core'];

  it('has a name in the "Add block" list of a workspace with the feature only', async () => {
    const names = (host: HTMLElement) =>
      [...(host.querySelector('[data-slot="add-block"] select') as HTMLSelectElement).options].map(
        (o) => o.textContent,
      );
    const without = await open();
    await selectPage(without.host, 'Dashboard');
    expect(names(without.host)).not.toContain('Table of outside data');
    view?.unmount();
    const { host } = await open(memorySource(), FEATURES);
    await selectPage(host, 'Dashboard');
    expect(names(host)).toContain('Table of outside data');
    expect(names(host).join()).not.toContain('datasource.table');
  });

  it('reaches the draft without a source, then with the one picked and its parameters', async () => {
    const { host, source } = await open(withSource(), FEATURES);
    await selectPage(host, 'Dashboard');
    await addBlock(host, 'datasource.table');
    const added = () => pageNow(source).root.children?.at(-1);
    expect(added()).toMatchObject({ settings: { dataSourceId: '' } });
    const panel = host.querySelector('[data-slot="block-panel"]') as HTMLElement;
    await setValue(panel.querySelector(`option[value="${SOURCE}"]`)?.closest('select'), SOURCE);
    await settle(400);
    expect(added()).toMatchObject({
      type: 'datasource.table',
      v: 1,
      settings: { dataSourceId: SOURCE, params: {}, pageSize: 25 },
    });
    const kind = panel.querySelector('[data-param="city"] select');
    await setValue(kind, 'var');
    await setValue(panel.querySelector('[data-param="city"] input'), 'page.city');
    await settle(400);
    expect(added()?.settings).toMatchObject({ params: { city: { var: 'page.city' } } });
  });
});
