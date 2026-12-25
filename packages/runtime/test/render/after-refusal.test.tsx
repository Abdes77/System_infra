// What the standard blocks draw after the server refused what they read before (keeper's repairs 7,
// order 528), with offline use off: nothing of the last answer, also after a later fault of the
// server; a read that merely failed keeps it. The real blocks, provider and cache; only the API is a
// stand-in. The reads are repeated as a user does it, by coming back to the window.
import { readFileSync } from 'node:fs';
import type { ScreenDoc } from '@erp/api-contract/screen';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import { FakeApiError, meOf } from '../data/helpers.tsx';
import { config, type MountedApp, mountApp, nav, page, settle } from './helpers.tsx';

const fixture = JSON.parse(
  readFileSync('packages/server/test/assistant/fixtures/screens/every-block.json', 'utf8'),
) as { recordTypes: ResolvedRecordType[]; screens: ScreenDoc[] };
const JOB = fixture.recordTypes.find((t) => t.key === 'job') as ResolvedRecordType;
const field = (key: string) => JOB.fields.find((f) => f.key === key) as (typeof JOB.fields)[number];
const RECORD = '01a2a0eb-d988-7487-a30c-f8ad4a428266';
const BIKE = '01a2a0eb-d988-7487-a30c-f8ad4a428267';

const TITLE = 'Hidden title';
const LABEL = 'Hidden bike';
const NAME = 'Hidden Ann';
const TOTAL = '7.7K';

function jobRow(): RecordRow {
  const now = Date.now();
  return {
    id: RECORD,
    typeId: JOB.id,
    ownerId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'u1',
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'u1',
    version: 3,
    values: {
      [field('title').id]: TITLE,
      [field('state').id]: field('state').options?.[0]?.id as string,
      [field('due').id]: new Date(now).toISOString().slice(0, 10),
      [field('starts_at').id]: new Date(now).toISOString(),
      [field('ends_at').id]: new Date(now + 60_000).toISOString(),
      [field('bike').id]: BIKE,
      [field('mechanic').id]: 'u2',
    },
  };
}

/** Set to an error's maker, it is what the server says to every read of the names it gives. */
let refusal: ((name: string) => Error | null) | null;
function standIn(): RuntimeApi {
  const answer = (name: string, value: () => unknown) => async () => {
    const error = refusal?.(name);
    if (error) throw error;
    return value();
  };
  return {
    me: { get: async () => ({ ...meOf(), features: ['core', 'calendar.view'] }) },
    records: {
      list: answer('list', () => ({ rows: [jobRow()], nextCursor: null })),
      get: answer('get', jobRow),
      totals: answer('totals', () => ({
        groups: [{ key: null, values: [7654, 7654, 7654, 7654] }],
        truncated: false,
      })),
      labels: answer('labels', () => ({ [BIKE]: LABEL })),
    },
    people: { list: answer('people', () => ({ people: [{ id: 'u2', name: NAME }] })) },
  } as unknown as RuntimeApi;
}

let app: MountedApp | undefined;
beforeEach(() => {
  refusal = null;
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

/** Draws the block and waits until all of `draws` is there (its code is loaded on demand). */
async function draw(
  type: string,
  change: Record<string, unknown> | undefined,
  draws: string[],
): Promise<void> {
  const found = fixture.screens.find((s) => s.root.type === type)?.root as BlockNode;
  const root = { ...found, settings: { ...found.settings, ...change } } as BlockNode;
  const registry = createRegistry();
  registerStandardBlocks(registry);
  app = await mountApp(
    {
      ...config([page('home', 'Home', root)], [nav('n1', 'Home', 'home')]),
      recordTypes: fixture.recordTypes,
    },
    '/p/home',
    { api: standIn(), registry },
  );
  await vi.waitFor(async () => {
    await settle();
    for (const word of draws) expect(text()).toContain(word);
  });
}
const text = () => document.body.textContent ?? '';

/** The person comes back to the window: every read on screen is repeated. */
async function comeBack(): Promise<void> {
  await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
  await settle();
}

const COLUMNS = ['title', 'bike', 'mechanic'].map((key) => ({ field: field(key).id }));
const CASES: { type: string; change?: Record<string, unknown>; draws: string[] }[] = [
  { type: 'list', change: { columns: COLUMNS }, draws: [TITLE, LABEL, NAME] },
  { type: 'board', change: { cardFieldIds: [field('bike').id] }, draws: [TITLE, LABEL] },
  { type: 'calendar', draws: [TITLE] },
  {
    type: 'detail',
    change: { sections: [{ title: { en: 'Work' }, fields: COLUMNS.map((c) => c.field) }] },
    draws: [TITLE, LABEL, NAME],
  },
  { type: 'figure', draws: [TOTAL] },
];

describe.each(CASES)('the block $type', ({ type, change, draws }) => {
  it.each(['FORBIDDEN', 'NOT_FOUND'])(
    'draws nothing of the last answer after %s, nor when the server fails after it',
    async (code) => {
      await draw(type, change, draws);
      refusal = () => new FakeApiError(code);
      await comeBack();
      for (const word of draws) expect(text()).not.toContain(word);
      refusal = () => new FakeApiError('INTERNAL_SERVER_ERROR');
      await comeBack();
      for (const word of draws) expect(text()).not.toContain(word);
    },
  );
});

it.each(CASES.filter((c) => c.type === 'list' || c.type === 'board' || c.type === 'calendar'))(
  'the block $type keeps the last answer when the network fails',
  async ({ type, change, draws }) => {
    await draw(type, change, draws);
    refusal = () => new TypeError('Failed to fetch');
    await comeBack();
    for (const word of draws) expect(text()).toContain(word);
  },
);

it('a refused label goes from the rows that stay', async () => {
  await draw('list', { columns: COLUMNS }, [TITLE, LABEL, NAME]);
  refusal = (name) => (name === 'labels' ? new FakeApiError('FORBIDDEN') : null);
  await comeBack();
  expect(text()).toContain(TITLE);
  expect(text()).not.toContain(LABEL);
});
