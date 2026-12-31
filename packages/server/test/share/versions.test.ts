// A shared screen and the two versions of the list, the board, the chart and the figure (the join of
// TAS5, which shares screens, with TUI05, which raised the four to version 2 with a saved view and
// still reads version 1). Through the API and the real jobs: a link opened by the sender and by a
// member who never sees an amount, and the copy that is mailed, hold the same for a block of either
// version, and never what the reader may not see: a column, a sum, a condition and a chart of the
// amount, or of the field computed from it. A stored block with a saved view, which no share can
// make, is in neither.
import { type ScreenDoc, screenSchema } from '@erp/api-contract/screen';
import type { BlockNode } from '@erp/config';
import type { Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { resetJobs } from '@erp/jobs/testing';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { SCREEN_OLDER_VERSIONS } from '../../src/assistant/screen-versions.ts';
import { registerServerJobs } from '../../src/index.ts';
import { createShare } from '../../src/share/store.ts';
import { testApp } from '../../src/testing.ts';
import { versionOf as versionOfBlock } from '../assistant/screens-support.ts';
import {
  accessOf,
  dealField,
  grantFeatures,
  type PrintWorkspace,
  printWorkspace,
} from '../print/support.ts';
import { AMOUNT, DEAL, NAME, reportEnv, STAGE } from '../reports/support.ts';
import {
  closeSend,
  deal,
  mailEnv,
  outsider,
  rowOf,
  runQueue,
  settleJobs,
  shareCopy,
} from './send-support.ts';
import { newShare, personActor, screenBlock, screenTree } from './support.ts';

/** Twice the amount (a formula multiplies no money): who does not see the amount does not see it either. */
const DOUBLE = newId();
const double = dealField(DOUBLE, 'x_share_double', {
  type: 'money',
  computed: { formula: 'amount + amount' },
});
/** What the documents and answers may hold of the amounts 1,234 and 2,468 (doubled), in no form. */
const AMOUNTS = /1,234|2,468|123400|246800/;
const MARK = `Versions${newId().slice(-8)}`;

const stubEnv = reportEnv();
let ws: PrintWorkspace;
const app = testApp({
  roles: createRoleCache({ ttlMs: 0 }),
  attributes: createAttributeCache({ ttlMs: 0 }),
});

beforeAll(async () => {
  stubEnv();
  mailEnv();
  ws = await printWorkspace([double]);
  await grantFeatures(ws.tenantId, [
    'assistant.share',
    'assistant.screens',
    'records.csv',
    'records.formulas',
    'money.currencies',
  ]);
  resetJobs();
  registerServerJobs();
  await settleJobs(ws);
  await deal(ws, MARK, 'north', 'won', 123400);
  await settleJobs(ws);
}, 240_000);
beforeEach(() => {
  stubEnv();
  mailEnv();
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => closeSend(ws), 60_000);

// ---------- screens ----------

/** An option of a field everybody sees: a condition a link keeps for a colleague. */
const won = { op: 'eq', left: { field: STAGE }, right: { value: 'won' } };
const filter = { v: 1, root: won };
/** A condition on the computed field: that a deal is counted would tell the amount. */
const byDouble = {
  v: 1,
  root: {
    op: 'and',
    args: [
      won,
      { op: 'gt', left: { field: DOUBLE }, right: { value: { amount: 246799, currency: 'EUR' } } },
    ],
  },
};
const sum = (field: string) => ({ fn: 'sum', field });

/** The four blocks as anybody sees them, and as only those who see the amount do. */
const open: [string, object][] = [
  [
    'list',
    {
      typeId: DEAL,
      filter,
      columns: [{ field: NAME }],
      createLabel: { en: 'Words on the button' },
      convertMoney: true,
    },
  ],
  ['board', { typeId: DEAL, filter, columnFieldId: STAGE, titleFieldId: NAME, convertMoney: true }],
  ['chart', { typeId: DEAL, filter, groupBy: { field: STAGE }, measure: { fn: 'count' } }],
  ['figure', { typeId: DEAL, filter, measure: { fn: 'count' }, convertMoney: true }],
];
const closed: [string, object][] = [
  [
    'list',
    { typeId: DEAL, filter, columns: [{ field: NAME }], sort: [{ field: DOUBLE, dir: 'asc' }] },
  ],
  ['list', { typeId: DEAL, filter: byDouble, columns: [{ field: NAME }] }],
  [
    'board',
    {
      typeId: DEAL,
      filter,
      columnFieldId: STAGE,
      titleFieldId: NAME,
      sumFieldId: AMOUNT,
      convertMoney: true,
    },
  ],
  [
    'chart',
    { typeId: DEAL, filter, groupBy: { field: STAGE }, measure: sum(AMOUNT), convertMoney: true },
  ],
  ['figure', { typeId: DEAL, filter, measure: sum(AMOUNT), convertMoney: true }],
  ['figure', { typeId: DEAL, filter: byDouble, measure: { fn: 'count' } }],
];
/** A list that loses two of its columns and stays. */
const columns: [string, object] = [
  'list',
  {
    typeId: DEAL,
    filter,
    columns: [{ field: NAME }, { field: AMOUNT, total: 'sum' }, { field: DOUBLE }],
    convertMoney: true,
  },
];

type Version = 'older' | 'today';
const versionAt = (type: string, version: Version): number =>
  (version === 'older' ? SCREEN_OLDER_VERSIONS[type as 'list']?.[0] : versionOfBlock(type)) ?? 0;
const nodes = (version: Version, blocks: readonly [string, object][]): BlockNode[] =>
  blocks.map(([type, settings]) =>
    screenBlock(type, structuredClone(settings), { v: versionAt(type, version) }),
  );
const screenOf = (blocks: BlockNode[]): ScreenDoc =>
  screenSchema.parse({ format: 1, ...screenTree(blocks) });
const all = (version: Version) => screenOf(nodes(version, [...open, columns, ...closed]));
const bare = (screen: ScreenDoc | null) =>
  screen?.root.children?.map(({ type, v, settings }) => ({ type, v, settings }));

// ---------- calls ----------

interface Session {
  session: { cookie: string };
}
async function call<T>(as: Session, path: string, input: unknown) {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${path.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: as.session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, text, data: (JSON.parse(text) as { json: T }).json };
}
async function press(as: Session, input: Record<string, unknown>): Promise<string> {
  const { status, text, data } = await call<{ id: string }>(as, 'screens.share', {
    kind: 'link',
    to: 'link',
    commandId: newId(),
    ...input,
  });
  expect(status, text).toBe(200);
  return data.id;
}
interface Opened {
  mine: boolean;
  screen: ScreenDoc | null;
  removed: number;
}
async function opened(as: Session, id: string) {
  const got = await call<Opened>(as, 'screens.sharedGet', { id });
  expect(got.status, got.text).toBe(200);
  return { ...got.data, text: got.text };
}
/** Runs the queue; the paper of the one copy that was waiting, without the ids of its nodes. */
async function paperOf(id: string): Promise<string> {
  const before = readFakePdfs().length;
  expect(await runQueue(ws)).toEqual(['done']);
  expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
  const made = readFakePdfs().slice(before);
  expect(made).toHaveLength(1);
  return (made[0]?.html ?? '').replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g, 'id');
}
/** A link as it stands in the table, whatever it holds. */
const written = async (screen: ScreenDoc) =>
  (
    await createShare(
      ws.db,
      personActor(ws.members.admin.userId),
      newShare({ screen: screen as unknown as Json }),
    )
  ).id;

const VERSIONS: Version[] = ['older', 'today'];

describe('a shared screen with blocks of either version', () => {
  it('is about two versions of each of the four', () => {
    for (const [type] of [...open, ...closed]) {
      expect(versionAt(type, 'older')).toBeGreaterThan(0);
      expect(versionAt(type, 'older')).toBeLessThan(versionAt(type, 'today'));
    }
  });

  it.each(VERSIONS)('%s: the sender gets it whole, with its versions', async (version) => {
    const { admin } = ws.members;
    const screen = all(version);
    const got = await opened(admin, await press(admin, { screen }));
    expect(got).toMatchObject({ mine: true, removed: 0 });
    expect(bare(got.screen)).toEqual(bare(screen));
  });

  it.each(VERSIONS)('%s: a member without the amount gets nothing of it', async (version) => {
    const { admin, limited } = ws.members;
    const got = await opened(limited, await press(admin, { screen: all(version) }));
    const kept = nodes(version, [...open, columns]).map(({ type, v, settings }) => {
      const { createLabel: _words, ...rest } = settings;
      return { type, v, settings: rest };
    });
    (kept.at(-1) as (typeof kept)[number]).settings.columns = [{ field: NAME }];
    expect(bare(got.screen)).toEqual(kept);
    // The words at the top, two columns, and each block that would tell the amount.
    expect(got.removed).toBe(1 + 2 + closed.length);
    for (const no of [AMOUNT, DOUBLE, '246799', 'Words on the button']) {
      expect(got.text).not.toContain(no);
    }
  });

  it.each(VERSIONS)('%s: that member cannot share the amount', async (version) => {
    for (const block of [columns, ...closed]) {
      for (const kind of ['link', 'copy']) {
        const got = await call(ws.members.limited, 'screens.share', {
          screen: screenOf(nodes(version, [block])),
          kind,
          ...(kind === 'copy' ? { to: 'email', emails: [outsider()] } : { to: 'link' }),
          commandId: newId(),
        });
        expect(got.status, JSON.stringify(block)).toBe(422);
        expect(got.text).toContain('not_available');
      }
    }
  });

  it('is the same on the paper of the copy, which holds the amounts for who sees them', async () => {
    const papers: string[] = [];
    for (const version of VERSIONS) {
      const guest = outsider();
      const id = await press(ws.members.admin, {
        screen: all(version),
        kind: 'copy',
        to: 'email',
        emails: [guest],
      });
      papers.push(await paperOf(id));
    }
    expect(papers[0]).toContain(`${MARK} north`);
    expect(papers[0]).toContain('€1,234.00');
    expect(papers[0]).toContain('€2,468.00');
    expect(papers[0]).toContain('Amounts in this copy stand in their own currencies.');
    expect(papers[0]).not.toContain('is not in this copy');
    expect(papers[1]).toBe(papers[0]);
  });

  it.each(VERSIONS)('%s: a copy is cut for a sender who sees no amount', async (version) => {
    // As it stands when the sender's right went after the check: the row still holds everything.
    const over = { screen: all(version) as unknown as Json };
    const id = await shareCopy(ws, MARK, [outsider()], over, ws.members.limited.userId);
    const paper = await paperOf(id);
    expect(paper).toContain(`${MARK} north`);
    expect(paper).not.toMatch(AMOUNTS);
    expect(paper).not.toContain('x_share_double');
  });
});

describe('a block a screen cannot hold', () => {
  const strange: [string, (node: BlockNode) => BlockNode][] = [
    ['a saved view', (n) => ({ ...n, settings: { ...n.settings, viewId: newId() } })],
    ['a version of tomorrow', (n) => ({ ...n, v: versionOfBlock(n.type) + 1 })],
  ];
  it.each(strange)('%s: is not shared, and is cut from a stored link and copy', async (_, make) => {
    const { admin } = ws.members;
    const whole = nodes('today', open);
    for (const version of VERSIONS) {
      const bad = nodes(version, [...open, columns]).map(make);
      for (const block of bad) {
        const input = { screen: screenOf([block]), kind: 'link', to: 'link', commandId: newId() };
        const got = await call(admin, 'screens.share', input);
        expect(got.status, block.type).toBe(422);
      }
      const screen = screenOf([...bad, ...whole]);
      const got = await opened(admin, await written(screen));
      expect(got.removed).toBe(bad.length);
      expect(bare(got.screen)).toEqual(bare(screenOf(whole)));

      const over = { screen: screen as unknown as Json };
      const id = await shareCopy(ws, MARK, [outsider()], over, admin.userId);
      expect(await paperOf(id)).not.toMatch(AMOUNTS);
    }
  });

  it('is not one without what a saved view would bring', async () => {
    const lacking: [string, object][] = [
      ['list', { typeId: DEAL }],
      ['chart', { typeId: DEAL, groupBy: { field: STAGE } }],
      ['chart', { typeId: DEAL, measure: { fn: 'count' } }],
      ['figure', { typeId: DEAL }],
    ];
    const { admin } = ws.members;
    for (const version of VERSIONS) {
      const got = await opened(admin, await written(screenOf(nodes(version, lacking))));
      expect(got.removed).toBe(lacking.length);
      expect(bare(got.screen) ?? []).toEqual([]);
    }
  });
});

it('the world holds what the cases rest on: the computed field, seen by one and not the other', async () => {
  const [admin, limited] = await Promise.all(
    [ws.members.admin, ws.members.limited].map((m) => accessOf(ws, m.userId)),
  );
  const rowsOf = async (access: typeof admin) =>
    (await access?.store.list({ typeId: DEAL, filter: filter as never }))?.rows ?? [];
  expect((await rowsOf(admin))[0]?.values[DOUBLE]).toEqual({ amount: 246800, currency: 'EUR' });
  const [seen] = await rowsOf(limited);
  expect(seen?.values[NAME]).toBe(`${MARK} north`);
  expect(Object.keys(seen?.values ?? {})).not.toContain(DOUBLE);
});
