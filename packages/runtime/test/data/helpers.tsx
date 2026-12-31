import type { BlockRuntime, HistoryEntry, TimelineEntry } from '@erp/blocks';
import { useAction, useLabels, useRecord, useRecords, useTotals } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import type { QueryClient } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const row = (id: string, values: RecordRow['values'] = {}, version = 1): RecordRow => ({
  id,
  typeId: 'task',
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'u1',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'u1',
  version,
  values,
});

export function meOf(over: { tenant?: string; version?: number; user?: string } = {}) {
  return {
    user: { id: over.user ?? 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: over.tenant ?? 't1', name: 'T', subdomain: 't' },
    roles: [],
    grants: {},
    features: ['core'],
    permissionsVersion: over.version ?? 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
  };
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** An API error as oRPC delivers it: a `code`, a message and `data`. */
export class FakeApiError extends Error {
  constructor(
    readonly code: string,
    readonly data?: unknown,
  ) {
    super(code);
  }
}

// biome-ignore lint/suspicious/noExplicitAny: a fake is loosely typed
export type Fn = ReturnType<typeof vi.fn<(...args: any[]) => any>>;
export interface FakeApi {
  api: RuntimeApi;
  me: Fn;
  list: Fn;
  get: Fn;
  totals: Fn;
  labels: Fn;
  create: Fn;
  update: Fn;
  remove: Fn;
}

export function fakeApi(rows: RecordRow[] = [row('a', { title: 'A' }), row('b', { title: 'B' })]) {
  const me = vi.fn(async () => meOf());
  // biome-ignore lint/suspicious/noExplicitAny: a fake is loosely typed
  const list = vi.fn<(input?: any) => Promise<{ rows: RecordRow[]; nextCursor: string | null }>>(
    async () => ({ rows, nextCursor: null }),
  );
  const get = vi.fn(async (input: { id: string }) => rows.find((r) => r.id === input.id) ?? null);
  const totals = vi.fn(async () => ({
    groups: [{ key: null, values: [rows.length] }],
    truncated: false,
  }));
  const labels = vi.fn(async () => ({}));
  const create = vi.fn(
    async (input: { id: string; typeId: string; values: RecordRow['values'] }) => ({
      ...row(input.id, input.values),
      typeId: input.typeId,
    }),
  );
  const update = vi.fn(async (input: { id: string }) => row(input.id, {}, 2));
  const remove = vi.fn(async (input: { id: string }) => ({ id: input.id }));
  const api = {
    me: { get: me },
    records: { list, get, totals, labels, create, update, remove },
  } as unknown as RuntimeApi;
  return { api, me, list, get, totals, labels, create, update, remove } satisfies FakeApi;
}

export const flush = () => tick(1);
export const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

export interface Mounted {
  client: QueryClient;
  unmount(): Promise<void>;
}

/** Mounts `node` inside the provider; fake timers must be on. */
export async function mountRuntime(api: RuntimeApi, node: ReactNode): Promise<Mounted> {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const client = createRuntimeQueryClient();
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={client} fallback={<p>loading me</p>}>
        {node}
      </RuntimeDataProvider>,
    );
  });
  await flush();
  return {
    client,
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

/** What the probe component last saw. */
export const seen: {
  records?: ReturnType<typeof useRecords>;
  record?: ReturnType<typeof useRecord>;
  totals?: ReturnType<typeof useTotals>;
  labels?: ReturnType<typeof useLabels>;
  action?: ReturnType<typeof useAction>;
  runtime?: BlockRuntime;
} = {};

export function Probe({
  recordId = null,
  sort,
}: {
  recordId?: string | null;
  sort?: { field: string; dir: 'asc' | 'desc' }[];
}) {
  seen.records = useRecords({ typeId: 'task', ...(sort ? { sort } : {}) });
  seen.record = useRecord('task', recordId);
  seen.action = useAction();
  return (
    <ul>
      {seen.records.rows.map((r) => (
        <li key={r.id}>{String(r.values.title ?? '')}</li>
      ))}
    </ul>
  );
}

export function TotalsProbe() {
  seen.totals = useTotals({ typeId: 'task', measures: [{ fn: 'count' }] });
  seen.labels = useLabels('task', ['a']);
  return null;
}

/** The action runner the probe saw; fails the test when there is none. */
export function actions(): ReturnType<typeof useAction> {
  if (!seen.action) throw new Error('the probe has not rendered');
  return seen.action;
}

export const titles = () => [...document.querySelectorAll('li')].map((li) => li.textContent);

/** A comment of a timeline. */
export type CommentEntry = Extract<TimelineEntry, { k: 'comment' }>;

/** A comment entry of a timeline, as `comments.list` gives it. */
export const comment = (
  id: string,
  at: string,
  over: Partial<Omit<CommentEntry, 'k'>> = {},
): CommentEntry => ({
  k: 'comment',
  id,
  at,
  author: { id: 'u2', name: 'Bea' },
  body: `Body ${id}`,
  mentions: [],
  parentId: null,
  editedAt: null,
  deleted: false,
  mine: false,
  ...over,
});

/**
 * A fake of `comments.*` over one record's entries (newest first): `list` pages them with the
 * index of the next entry as the cursor; `create`, `edit` and `remove` change them and answer as
 * the server does.
 */
export function fakeComments(entries: TimelineEntry[] = []) {
  const list = vi.fn(async (input: { cursor?: string; limit?: number }) => {
    const from = input.cursor ? Number(input.cursor) : 0;
    const limit = input.limit ?? 25;
    const page = entries.slice(from, from + limit);
    const next = from + limit < entries.length ? String(from + limit) : null;
    return { entries: page, nextCursor: next };
  });
  const create = vi.fn(async (input: { body: string; parentId?: string; commandId?: string }) => {
    const entry = comment(`c-${create.mock.calls.length}`, '2026-12-10T10:00:00.000000Z', {
      author: { id: 'u1', name: 'A' },
      body: input.body,
      parentId: input.parentId ?? null,
      mine: true,
    });
    entries.unshift(entry);
    return { entry };
  });
  const edit = vi.fn(
    async (input: { id: string; body: string }): Promise<{ entry: CommentEntry }> => {
      const found = entries.find((e) => e.id === input.id);
      if (found?.k !== 'comment') throw new FakeApiError('NOT_FOUND');
      const entry: CommentEntry = {
        ...found,
        body: input.body,
        editedAt: '2026-12-10T11:00:00.000000Z',
      };
      entries.splice(entries.indexOf(found), 1, entry);
      return { entry };
    },
  );
  const remove = vi.fn(async (input: { id: string }) => {
    const at = entries.findIndex((e) => e.id === input.id);
    if (at < 0) throw new FakeApiError('NOT_FOUND');
    const found = entries[at] as TimelineEntry;
    const replied = entries.some((e) => e.k === 'comment' && e.parentId === input.id);
    if (replied && found.k === 'comment') {
      entries.splice(at, 1, { ...found, body: '', mentions: [], deleted: true });
    } else entries.splice(at, 1);
    return { ok: true as const };
  });
  return { comments: { list, create, edit, remove }, list, create, edit, remove };
}

/** One version of a record, as `records.history` gives it: `title` changed. */
export const version = (n: number, over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  version: n,
  at: new Date(Date.parse('2026-12-01T12:00:00.000Z') + n * 60_000).toISOString(),
  action: n === 1 ? 'create' : 'update',
  actor: { userId: 'u2', staff: false, system: false },
  changes: { title: [n === 1 ? null : `Title ${n - 1}`, `Title ${n}`] },
  ...over,
});

/**
 * A fake of `records.history` over one record's versions (newest first): pages with the index of
 * the next entry as the cursor, and no `nextCursor` on the last page, as the server does.
 */
export function fakeHistory(entries: HistoryEntry[]) {
  return vi.fn(
    async (input: {
      typeId: string;
      id: string;
      cursor?: string;
      limit?: number;
    }): Promise<{
      entries: HistoryEntry[];
      nextCursor?: string;
    }> => {
      const from = input.cursor ? Number(input.cursor) : 0;
      const to = from + (input.limit ?? 25);
      return {
        entries: entries.slice(from, to),
        ...(to < entries.length ? { nextCursor: String(to) } : {}),
      };
    },
  );
}

/** A built document as `print.preview` answers it. */
export const previewDoc = (title = 'Invoice A') => ({
  html: `<h1>${title}</h1>`,
  headerHtml: null,
  footerHtml: '<p>1</p>',
  paper: {
    widthMm: 210,
    heightMm: 297,
    marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
    landscape: false,
  },
  dir: 'ltr' as const,
  title,
  notices: [],
  strictProblems: [],
});

/** One file as `print.outputGet` answers it, in `state`. */
export const printOutput = (
  id: string,
  state: 'queued' | 'running' | 'done' | 'failed' | 'expired',
) => ({
  id,
  source: 'print' as const,
  format: 'pdf' as const,
  state,
  title: 'Invoice',
  createdAt: '2026-01-01T00:00:00.000Z',
  finishedAt: state === 'done' || state === 'failed' ? '2026-01-01T00:00:05.000Z' : null,
  expiresAt: '2026-01-08T00:00:00.000Z',
  size: state === 'done' ? 1234 : null,
  error: state === 'failed' ? 'renderer_failed' : null,
  notices: [],
  attached: false,
});

/** The `print.*` part of a fake client; each call answers as a working server would. */
export function fakePrintApi() {
  const templates = vi.fn(async (_input: { typeId: string }) => ({
    templates: [{ pageId: 'invoice', title: 'Invoice' }],
  }));
  const preview = vi.fn(async (_input: { pageId: string; recordId: string }) => previewDoc());
  const render = vi.fn(async (_input: { pageId: string; recordId: string }) => ({
    outputId: 'o1',
  }));
  const outputGet = vi.fn(async (input: { outputId: string }) =>
    printOutput(input.outputId, 'done'),
  );
  const outputDownload = vi.fn(async (input: { outputId: string }) => ({
    url: `https://files.example.test/${input.outputId}.pdf`,
    expiresAt: '2026-01-01T00:01:00.000Z',
  }));
  const emailPreview = vi.fn(async (_input: { pageId: string; recordId?: string }) => ({
    subject: 'Your invoice',
    html: '<p>Hello</p>',
    text: 'Hello',
  }));
  const print = { templates, preview, render, outputGet, outputDownload, emailPreview };
  return { print, templates, preview, render, outputGet, outputDownload, emailPreview };
}
