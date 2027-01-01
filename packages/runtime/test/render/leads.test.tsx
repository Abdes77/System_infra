// What `BlockTree` tells a block about its events (`leads`): bound is what the node's own `on`
// names. A page with the real blocks draws the controls that lead somewhere and no other, and a
// screen of the assistant, whose nodes have no events, offers what it offered.
import { readFileSync } from 'node:fs';
import type { ScreenDoc } from '@erp/api-contract/screen';
import {
  type AnyBlockDefinition,
  type BlockProps,
  type BlockRegistry,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
} from '@erp/blocks';
import type { BlockNode, ResolvedConfig, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { Suspense } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AnswerScreen, type RuntimeApi } from '../../src/index.ts';
import { meOf } from '../data/helpers.tsx';
import { click, config, type MountedApp, mountApp, nav, node, page, settle } from './helpers.tsx';

type On = NonNullable<BlockNode['on']>;
const drawer = { do: 'openDrawer', pageId: 'other' } as const;

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  window.history.replaceState(null, '', '/');
});

// ---------- a block that says what it was told ----------

const ASKED = ['one', 'two', 'constructor', 'toString', 'hasOwnProperty', '__proto__'];
const none = z.object({});
const probe = {
  type: 'probe',
  version: 1,
  feature: 'core',
  settings: none,
  migrate: (s: unknown) => none.parse(s),
  component: async () => ({
    default: ({ leads, emit }: BlockProps<object>) => (
      <div>
        <output>{leads ? ASKED.filter((event) => leads(event)).join(' ') : 'absent'}</output>
        {ASKED.map((event) => (
          <button key={event} type="button" onClick={() => emit(event)}>
            {event}
          </button>
        ))}
      </div>
    ),
  }),
} as unknown as AnyBlockDefinition;

async function told(on: On | undefined): Promise<string | null | undefined> {
  const registry = createRegistry();
  registry.register(probe);
  const root = node('probe', {}, on ? { on } : {});
  const pages = [page('home', 'Home', root), page('other', 'Other', node('probe'))];
  app = await mountApp(config(pages, [nav('n1', 'Home', 'home')]), '/p/home', { registry });
  return app.host.querySelector('output')?.textContent;
}

describe('BlockTree', () => {
  it('says no for every event of a node without `on`', async () => {
    expect(await told(undefined)).toBe('');
  });
  it('says no for every event of a node with an empty `on`', async () => {
    expect(await told({})).toBe('');
  });
  it('says yes for each event that is bound', async () => {
    expect(await told({ one: drawer, two: drawer })).toBe('one two');
  });
  it('says yes for the one event of two that is bound', async () => {
    expect(await told({ two: drawer })).toBe('two');
  });
  it('reads own members only: an event named like a member of `Object.prototype`', async () => {
    expect(await told({ one: drawer })).toBe('one');
    await app?.unmount();
    expect(await told({ constructor: drawer } as unknown as On)).toBe('constructor');
  });
  it('runs what it says is bound, and nothing else', async () => {
    await told({ one: drawer });
    for (const button of app?.host.querySelectorAll('button') ?? []) {
      if (button.textContent !== 'one') await click(button);
    }
    expect(app?.navigate).not.toHaveBeenCalled();
    await click(app?.host.querySelector('button'));
    expect(app?.navigate).toHaveBeenCalledTimes(1);
  });
});

// ---------- the real blocks ----------

const fixture = JSON.parse(
  readFileSync('packages/server/test/assistant/fixtures/screens/every-block.json', 'utf8'),
) as { recordTypes: ResolvedRecordType[]; screens: ScreenDoc[] };
const JOB = fixture.recordTypes.find((t) => t.key === 'job') as ResolvedRecordType;
const field = (key: string) => JOB.fields.find((f) => f.key === key);
const now = new Date();
const job: RecordRow = {
  id: '01a2a0eb-d988-7487-a30c-f8ad4a428266',
  typeId: JOB.id,
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'u1',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'u1',
  version: 3,
  values: {
    [field('title')?.id as string]: 'Fix the brake',
    [field('state')?.id as string]: field('state')?.options?.[0]?.id as string,
    [field('due')?.id as string]: now.toISOString().slice(0, 10),
    [field('starts_at')?.id as string]: now.toISOString(),
    [field('ends_at')?.id as string]: new Date(now.getTime() + 60_000).toISOString(),
  },
};
const api = {
  me: { get: async () => ({ ...meOf(), features: ['core', 'calendar.view'] }) },
  records: {
    list: async () => ({ rows: [job], nextCursor: null }),
    get: async () => job,
    totals: async () => ({ groups: [{ key: null, values: [1, 1, 1, 1] }], truncated: false }),
    labels: async () => ({}),
  },
  people: { list: async () => ({ people: [] }) },
} as unknown as RuntimeApi;

let registry: BlockRegistry;
beforeAll(async () => {
  registry = createRegistry();
  registerStandardBlocks(registry);
  await import('../../src/render/AnswerScreen.tsx');
  await Promise.all(registry.list().map(loadBlock));
}, 60_000);

const CHANGE: Record<string, Record<string, unknown>> = {
  list: { userFilter: true },
  calendar: { view: 'month', allowMove: false },
};
const screenFor = (type: string): ScreenDoc => {
  const found = fixture.screens.find((s) => s.root.type === type);
  if (!found) throw new Error(`no screen of type ${type}`);
  const settings = { ...found.root.settings, ...CHANGE[type] } as BlockNode['settings'];
  return { ...found, root: { ...found.root, settings } };
};
/** Who may do everything, or who may change nothing: then a card does not move either. */
const cfg = (root: BlockNode, may = true): ResolvedConfig => {
  const deny = { create: { allow: false }, update: { allow: false }, delete: { allow: false } };
  return {
    ...config(
      [page('home', 'Home', root), page('other', 'Other', node('text', { text: { en: 'x' } }))],
      [nav('n1', 'Home', 'home')],
    ),
    recordTypes: fixture.recordTypes.map((t) =>
      may ? t : ({ ...t, access: { ...t.access, ...deny } } as ResolvedRecordType),
    ),
  };
};
const buttons = () =>
  [...(app?.host.querySelectorAll('button') ?? [])]
    .map((b) => b.textContent ?? '')
    .filter((w) => /New record|New job|Edit|Filter/.test(w));
/** The rows, cards, entries and what else of the block a click would open. */
const opens = () => ({
  rows: app?.host.querySelectorAll('tbody tr[tabindex="0"]').length,
  cards: app?.host.querySelectorAll('[data-slot="board-card"][role="button"]').length,
  entries: app?.host.querySelectorAll('button[data-slot="calendar-entry"]').length,
});
async function drawPage(type: string, on: On | undefined, may = true) {
  const { root } = screenFor(type);
  const bound = { ...root, ...(on ? { on } : {}) };
  app = await mountApp(cfg(bound, may), '/p/home', { api, registry });
  await settle();
  expect(app.host.querySelectorAll(`[data-slot="${type}-block"]`)).toHaveLength(1);
}

describe('a page with the standard blocks', () => {
  it('draws the controls of a list that its node binds', async () => {
    await drawPage('list', { rowClick: drawer, create: drawer });
    expect(buttons()).toEqual(['Filter', 'New job']);
    expect(opens().rows).toBe(1);
    await app?.unmount();
    await drawPage('list', { rowClick: drawer });
    expect(buttons()).toEqual(['Filter']);
    expect(opens().rows).toBe(1);
    await app?.unmount();
    await drawPage('list', { create: drawer });
    expect(buttons()).toEqual(['Filter', 'New job']);
    expect(opens().rows).toBe(0);
    await app?.unmount();
    await drawPage('list', undefined);
    expect(buttons()).toEqual(['Filter']);
    expect(opens().rows).toBe(0);
    expect(app?.host.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('draws the controls of a detail view, a board and a calendar that their nodes bind', async () => {
    await drawPage('detail', { edit: drawer });
    expect(buttons()).toEqual(['Edit']);
    await app?.unmount();
    await drawPage('detail', undefined);
    expect(buttons()).toEqual([]);
    await app?.unmount();
    await drawPage('board', { cardClick: drawer }, false);
    expect(opens().cards).toBe(1);
    await app?.unmount();
    await drawPage('board', undefined, false);
    expect(opens().cards).toBe(0);
    expect(app?.host.querySelectorAll('[data-slot="board-card"]')).toHaveLength(1);
    await app?.unmount();
    await drawPage('calendar', { open: drawer });
    const entries = opens().entries as number;
    expect(entries).toBeGreaterThan(0);
    await app?.unmount();
    await drawPage('calendar', { create: drawer });
    expect(opens().entries).toBe(0);
    expect(app?.host.querySelectorAll('[data-slot="calendar-entry"]')).toHaveLength(entries);
  });
});

describe('AnswerScreen', () => {
  // Read before this rule: a screen allows no change, so there was no button to create or edit.
  it.each([
    ['list', ['Filter']],
    ['detail', []],
    ['board', []],
    ['calendar', []],
  ])('offers in a %s what it offered, and draws nothing that seems to open', async (type, is) => {
    const { root, ...rest } = screenFor(type);
    // Events smuggled into the document are no events of the node that is drawn.
    const on: On = {
      rowClick: drawer,
      create: drawer,
      edit: drawer,
      cardClick: drawer,
      open: drawer,
    };
    app = await mountApp(cfg(node('text', { text: { en: 'Home' } })), '/p/home', {
      api,
      registry,
      children: (
        <Suspense fallback={<p>loading</p>}>
          <AnswerScreen screen={{ ...rest, root: { ...root, on } } as ScreenDoc} />
        </Suspense>
      ),
    });
    await settle();
    expect(app.host.querySelectorAll(`[data-slot="${type}-block"]`)).toHaveLength(1);
    expect(app.host.textContent).toContain('Fix the brake');
    expect(buttons()).toEqual(is);
    expect(opens()).toEqual({ rows: 0, cards: 0, entries: 0 });
  });
});
