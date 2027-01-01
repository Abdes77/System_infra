// What somebody without the right, with an address typed by hand or with a bad connection gets from
// the pages and blocks of the CRM (step TUI09S17, QU09.22), on the real runtime: the timeline while
// its record, a comment or a field goes away under it, two tabs at once, calls that end without an
// answer, addresses with an id that is missing, malformed or another workspace's, the focus between
// the calendar and the drawer, and that nothing is asked once a block is gone.
import { readdirSync, readFileSync } from 'node:fs';
import {
  BlockBoundary,
  createRegistry,
  type HistoryEntry,
  loadBlock,
  type PageScope,
  registerStandardBlocks,
  type TimelineEntry,
} from '@erp/blocks';
import {
  CONFIG_SCHEMA_VERSION,
  parseConfigDoc,
  type ResolvedField,
  type ResolvedRecordType,
  resolveConfig,
} from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createORPCClient } from '../../../apps/client/node_modules/@orpc/client/dist/index.mjs';
import { i18n } from '../../blocks/test/contract/helpers.tsx';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../src/index.ts';
import {
  comment,
  FakeApiError,
  fakeApi,
  fakeComments,
  fakeHistory,
  flush,
  meOf,
  printOutput,
  tick,
  version,
} from './data/helpers.tsx';
import { type MountedApp, mountApp } from './render/helpers.tsx';

// The members of `print` are loaded when something first uses one (`data/print.ts`), which takes the
// machine's time and not the test's clock: they are here before the first test begins.
await import('../src/data/print/access.ts');
await import('../src/data/timeline/writes.ts');

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const RECORD = '0190a2c4-0000-7000-8000-000000000007';
const SALARY = '0190a2c4-0000-7000-8000-000000000011';
const TITLE = '0190a2c4-0000-7000-8000-000000000012';
const TEMPLATE = '0190a2c4-0000-7000-8000-000000000021';
const FEATURES = ['core', 'records.comments', 'records.history', 'print.templates'];

/** The blocks of the pages, loaded before the first case. */
const BLOCKS = 'timeline print.button calendar detail form list tabs text'.split(' ');
const registry = createRegistry();
registerStandardBlocks(registry);
beforeAll(async () => {
  for (const type of BLOCKS) {
    const definition = registry.get(type);
    if (!definition) throw new Error(`no block ${type}`);
    await loadBlock(definition);
  }
});

const q = <E extends Element = HTMLElement>(selector: string, within: ParentNode = document) =>
  within.querySelector<E>(selector);
const entry = (id: string, within?: ParentNode) => q(`[data-entry-id="${id}"]`, within);
const alerts = (within: ParentNode = document) =>
  [...within.querySelectorAll('[role="alert"]')].map((a) => a.textContent).filter(Boolean);
const button = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].findLast((b) => b.textContent === text);

const textField = (id: string, name: string) =>
  ({
    id,
    key: `x_${name.toLowerCase()}`,
    typeId: TYPE,
    type: 'text',
    name: { en: name },
    order: 1,
    readonly: false,
  }) as unknown as ResolvedField;
const typeWith = (fields: ResolvedField[]) =>
  ({
    id: TYPE,
    key: 'x_item',
    name: { en: 'Item' },
    pluralName: { en: 'Items' },
    storage: 'json',
    fields,
    access: {
      read: { allow: true },
      create: { allow: true },
      update: { allow: true },
      delete: { allow: true },
    },
  }) as unknown as ResolvedRecordType;

/** The server both tabs of a test speak to. */
function server(entries: TimelineEntry[], history: HistoryEntry[] = []) {
  const { comments } = fakeComments(entries);
  let made = 0;
  const served: Record<string, (input: never) => Promise<unknown>> = {
    'comments.list': comments.list,
    'comments.create': comments.create,
    'comments.edit': comments.edit,
    'comments.remove': comments.remove,
    'records.history': fakeHistory(history),
    'print.templates': async () => ({ templates: [{ pageId: TEMPLATE, title: 'Offer' }] }),
    'print.render': async () => ({ outputId: `o${++made}` }),
    'print.outputGet': async (input: { outputId: string }) => printOutput(input.outputId, 'queued'),
  };
  const sent: [string, unknown][] = [];
  return {
    entries,
    sent,
    calls: (name: string) => sent.filter(([path]) => path === name).map(([, input]) => input),
    /**
     * What happens to the next calls of a name: `before` it reaches the server (nothing is stored)
     * or `after` (it is stored and the answer is lost), or the error the server answers with.
     */
    faults: {} as Record<string, 'before' | 'after' | FakeApiError | undefined>,
    async call(name: string, input: unknown) {
      sent.push([name, input]);
      const fault = this.faults[name];
      if (fault instanceof FakeApiError) throw fault;
      if (fault === 'before') throw new TypeError('Failed to fetch');
      const serve = served[name];
      if (!serve) throw new FakeApiError('NOT_FOUND');
      const answer = await serve(input as never);
      if (fault === 'after') throw new TypeError('Failed to fetch');
      return answer;
    },
  };
}
type Server = ReturnType<typeof server>;

interface Tab {
  host: HTMLElement;
  /** Draws the page again with these fields of the type. */
  draw(fields: ResolvedField[]): Promise<void>;
  close(): Promise<void>;
}
let tabs: Tab[] = [];

/** Opens a tab with one block on `srv`, through the real client over a link that can fail. */
async function openTab(
  srv: Server,
  type: 'timeline' | 'print.button' = 'timeline',
  fields: ResolvedField[] = [],
): Promise<Tab> {
  const client = createORPCClient({
    call: (path: readonly string[], input: unknown) => srv.call(path.join('.'), input),
  }) as unknown as { comments: unknown; print: unknown; records: { history: unknown } };
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features: FEATURES }));
  const api = {
    ...fake.api,
    comments: client.comments,
    print: client.print,
    records: { ...fake.api.records, history: client.records.history },
  } as unknown as RuntimeApi;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const queryClient = createRuntimeQueryClient();
  let shown = fields;
  const extension = {
    usePageScope: (): PageScope => ({
      pageId: '0190a2c4-0000-7000-8000-0000000000aa',
      scope: {
        user: { id: 'u1' },
        now: '2026-12-11T00:00:00.000Z',
        page: { item: RECORD },
        vars: {},
      },
      recordTypes: [typeWith(shown)],
      setVariable: () => {},
    }),
  };
  const draw = async (next: ResolvedField[]) => {
    shown = next;
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RuntimeDataProvider api={api} queryClient={queryClient} extension={{ ...extension }}>
            <BlockBoundary
              node={{
                id: '0190a2c4-0000-7000-8000-0000000000b9',
                type,
                v: 1,
                settings: { typeId: TYPE, recordId: { var: 'page.item' } },
              }}
              registry={registry}
              emit={() => {}}
            />
          </RuntimeDataProvider>
        </I18nextProvider>,
      );
    });
    for (let i = 0; i < 5; i++) await flush();
  };
  const tab = {
    host,
    draw,
    async close() {
      await act(async () => root.unmount());
      host.remove();
    },
  };
  tabs.push(tab);
  await draw(fields);
  return tab;
}

async function press(target: HTMLElement | null | undefined) {
  if (!target) throw new Error('press: no button');
  await act(async () => {
    target.focus();
    target.click();
  });
  await flush();
}
async function key(name: string, on: Element | null) {
  await act(async () => {
    on?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  });
  await flush();
}
/** Opens the menu of a comment by keyboard and chooses. */
async function choose(tab: Tab, id: string, item: 'Edit' | 'Delete') {
  const menu = q(`[data-slot="timeline-menu"][data-comment="${id}"]`, tab.host);
  act(() => menu?.focus());
  await key('Enter', menu);
  const target = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (i) => i.textContent === item,
  );
  act(() => target?.focus());
  await key('Enter', target ?? null);
}
const composer = (tab: Tab) => q<HTMLTextAreaElement>('[data-compose] textarea', tab.host);
async function write(area: HTMLTextAreaElement | null, value: string) {
  if (!area) throw new Error('write: no field');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const at = (hour: number) => `2026-12-10T0${hour}:00:00.000000Z`;
const mine = { mine: true, author: { id: 'u1', name: 'A' } };
const feed = (): TimelineEntry[] => [comment('mine', at(9), mine), comment('theirs', at(8))];

describe('the timeline', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(async () => {
    for (const tab of tabs) await tab.close();
    tabs = [];
    vi.useRealTimers();
  });

  it('a history entry of a field hidden since shows no trace of it, before anything is read anew', async () => {
    const fields = [textField(SALARY, 'Salary'), textField(TITLE, 'Title')];
    const srv = server(
      [],
      [
        version(3, { changes: { [SALARY]: ['4200', '5100'] } }),
        version(2, { changes: { [SALARY]: ['3900', '4200'], [TITLE]: ['Old', 'New'] } }),
      ],
    );
    const tab = await openTab(srv, 'timeline', fields);
    expect(tab.host.textContent).toContain('changed Salary');
    expect(tab.host.textContent).toContain('5100');
    const asked = srv.sent.length;
    await tab.draw(fields.slice(1));
    expect(srv.sent).toHaveLength(asked);
    const html = tab.host.innerHTML;
    for (const trace of ['Salary', SALARY, 'x_salary', '3900', '4200', '5100']) {
      expect(html).not.toContain(trace);
    }
    // The other field of the same change stays, and the entry of the hidden one names no field.
    expect(entry('version-2', tab.host)?.textContent).toContain('changed Title');
    expect(entry('version-3', tab.host)?.textContent).toContain('changed the record');
  });

  it('two tabs delete the same comment: the second says it is gone, and neither shows it', async () => {
    const srv = server(feed());
    const first = await openTab(srv);
    const second = await openTab(srv);
    await choose(second, 'mine', 'Delete');
    await choose(first, 'mine', 'Delete');
    // The dialogs stand one after the other in the page: the last one is of the first tab.
    await press(button('Delete'));
    expect(srv.entries.map((e) => e.id)).toEqual(['theirs']);
    await press(button('Delete'));
    await flush();
    expect(q('[role="dialog"]')).toBeNull();
    expect(srv.calls('comments.remove')).toEqual([{ id: 'mine' }, { id: 'mine' }]);
    for (const tab of [first, second]) {
      expect(entry('mine', tab.host)).toBeNull();
      expect(entry('theirs', tab.host)).not.toBeNull();
    }
    const said = [first, second].map((t) => q('[data-slot="timeline-said"]', t.host)?.textContent);
    expect(said).toEqual(['Comment deleted', 'This comment no longer exists.']);
  });

  it('the record is deleted while its timeline is open: the short notice, and nothing of it stays', async () => {
    const srv = server(feed(), [version(1)]);
    const tab = await openTab(srv);
    await write(composer(tab), 'Half a thought');
    expect(entry('mine', tab.host)).not.toBeNull();
    for (const name of ['comments.list', 'records.history', 'comments.create']) {
      srv.faults[name] = new FakeApiError('NOT_FOUND');
    }
    await tick(31_000);
    const notice = 'This record does not exist or you may not see it.';
    expect(tab.host.textContent).toBe(notice);
    // It comes back (it was the right to see it that went): what was typed is still there.
    srv.faults = {};
    await tick(31_000);
    expect(composer(tab)?.value).toBe('Half a thought');
    expect(entry('mine', tab.host)).not.toBeNull();
  });

  it('a comment sent as the record is deleted is refused, and nothing is stored', async () => {
    const srv = server(feed());
    const tab = await openTab(srv);
    await write(composer(tab), 'Too late');
    srv.faults['comments.create'] = new FakeApiError('NOT_FOUND');
    await press(button('Comment'));
    expect(alerts(tab.host)).toEqual(['The comment could not be saved.']);
    expect(composer(tab)?.value).toBe('Too late');
    expect(srv.entries).toHaveLength(2);
  });

  it('the connection is lost during a post: sent again under one command id, then the text is kept', async () => {
    const srv = server(feed());
    const tab = await openTab(srv);
    await write(composer(tab), 'Hello');
    srv.faults['comments.create'] = 'before';
    await press(button('Comment'));
    await tick(10_000);
    const sent = srv.calls('comments.create') as { commandId: string; body: string }[];
    expect(sent.length).toBeGreaterThan(1);
    expect(new Set(sent.map((s) => s.commandId)).size).toBe(1);
    expect(alerts(tab.host)).toEqual(['The comment could not be saved.']);
    expect(composer(tab)?.value).toBe('Hello');
    expect(entry('mine', tab.host)).not.toBeNull();
    expect(tab.host.querySelectorAll('[data-entry-id]')).toHaveLength(2);
    // The connection is back: the same text goes with the next press.
    srv.faults = {};
    await press(button('Comment'));
    expect(composer(tab)?.value).toBe('');
    expect(srv.entries[0]).toMatchObject({ body: 'Hello' });
  });

  it('the connection is lost during an edit: the editor keeps the text, the list the old one', async () => {
    const srv = server(feed());
    const tab = await openTab(srv);
    await choose(tab, 'mine', 'Edit');
    const editor = () => q<HTMLTextAreaElement>('[data-slot="timeline-editor"] textarea');
    await write(editor(), 'Better words');
    srv.faults['comments.edit'] = 'before';
    await press(button('Save'));
    await tick(10_000);
    expect(srv.calls('comments.edit')).toHaveLength(1);
    expect(editor()?.value).toBe('Better words');
    expect(alerts()).toEqual(['The comment could not be saved.']);
    expect(srv.entries[0]).toMatchObject({ body: 'Body mine' });
  });

  it('the answer to a delete is lost: the dialog stays and says so, and a second try ends it', async () => {
    const srv = server(feed());
    const tab = await openTab(srv);
    await choose(tab, 'mine', 'Delete');
    srv.faults['comments.remove'] = 'after';
    await press(button('Delete'));
    await tick(10_000);
    expect(srv.calls('comments.remove')).toHaveLength(1);
    expect(alerts()).toEqual(['The comment could not be deleted.']);
    srv.faults = {};
    await press(button('Delete'));
    await flush();
    expect(q('[role="dialog"]')).toBeNull();
    expect(entry('mine', tab.host)).toBeNull();
    expect(q('[data-slot="timeline-said"]')?.textContent).toBe('This comment no longer exists.');
  });

  it('a support session that comments reads the refusal and keeps the text', async () => {
    const srv = server(feed());
    const tab = await openTab(srv);
    await write(composer(tab), 'From support');
    srv.faults['comments.create'] = new FakeApiError('FORBIDDEN');
    await press(button('Comment'));
    expect(alerts(tab.host)).toEqual(['You cannot comment here.']);
    expect(composer(tab)?.value).toBe('From support');
    expect(srv.calls('comments.create')).toHaveLength(1);
    expect(srv.entries).toHaveLength(2);
  });
});

describe('the print button', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(async () => {
    for (const tab of tabs) await tab.close();
    tabs = [];
    vi.useRealTimers();
  });
  const trigger = (tab: Tab) => q('[data-slot="print-button-block"] button', tab.host);

  it('the connection is lost during the request: the dialog says so, one more press makes one file', async () => {
    const srv = server([]);
    const tab = await openTab(srv, 'print.button');
    srv.faults['print.render'] = 'before';
    await press(trigger(tab));
    await tick(10_000);
    expect(alerts()).toEqual(['The document could not be made. Try again.']);
    expect(document.body.textContent).not.toContain('Failed to fetch');
    const before = srv.calls('print.render').length;
    srv.faults = {};
    await press(button('Try again'));
    expect(srv.calls('print.render')).toHaveLength(before + 1);
    expect(alerts()).toEqual([]);
  });
});

describe('once a block is gone', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    tabs = [];
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** The listeners on the window and the document that were added and not taken away again. */
  function listeners() {
    const held = new Map<EventTarget, Map<unknown, Set<string>>>();
    const watch = (target: EventTarget) => {
      const mine = new Map<unknown, Set<string>>();
      held.set(target, mine);
      const [add, remove] = [target.addEventListener, target.removeEventListener];
      const nameOf = (type: string, o: unknown) =>
        `${type}:${typeof o === 'boolean' ? o : Boolean((o as { capture?: boolean })?.capture)}`;
      vi.spyOn(target, 'addEventListener').mockImplementation((type, fn, options) => {
        const names = mine.get(fn) ?? new Set();
        mine.set(fn, names.add(nameOf(type, options)));
        add.call(target, type, fn, options);
      });
      vi.spyOn(target, 'removeEventListener').mockImplementation((type, fn, options) => {
        mine.get(fn)?.delete(nameOf(type, options));
        remove.call(target, type, fn, options);
      });
    };
    watch(window);
    watch(document);
    return () => [...held.values()].flatMap((m) => [...m.values()].flatMap((names) => [...names]));
  }

  it.each([
    ['timeline', 'an open editor and a list of people'],
    ['print.button', 'a file that is being made'],
  ] as const)('%s with %s: nothing is asked and nothing listens', async (type, _state) => {
    const srv = server(feed(), [version(1)]);
    // A first round loads what stays for the whole page (React's own listeners, the catalog's).
    const warm = await openTab(srv, type);
    await warm.close();
    const left = listeners();
    const tab = await openTab(srv, type);
    if (type === 'timeline') {
      await choose(tab, 'mine', 'Edit');
      await write(q<HTMLTextAreaElement>('[data-slot="timeline-editor"] textarea'), 'x @a');
    } else {
      await press(q('[data-slot="print-button-block"] button', tab.host));
      await tick(5_000);
      expect(srv.calls('print.outputGet').length).toBeGreaterThan(1);
    }
    await tick(31_000);
    const asked = srv.sent.length;
    expect(asked).toBeGreaterThan(2);
    await tab.close();
    await tick(600_000);
    expect(srv.sent).toHaveLength(asked);
    expect(left()).toEqual([]);
  });
});

// ---------- the pages of the CRM by their address ----------

const CRM = 'templates/crm';
const jsonOf = (file: string) => JSON.parse(readFileSync(`${CRM}/${file}`, 'utf8'));
const crm = jsonOf('template.json') as { id: string };
const doc = parseConfigDoc({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  objects: readdirSync(`${CRM}/objects`).flatMap((file) => jsonOf(`objects/${file}`).objects),
});
const idOf = (kind: string, name: string) => {
  const found = doc.objects.find((o) => o.kind === kind && o.key === name);
  if (!found) throw new Error(`crm has no ${kind} ${name}`);
  return found.id;
};
const WITH = [...FEATURES, 'calendar.view'];
const configFor = (role: string) =>
  resolveConfig(
    {
      layers: [{ templateId: crm.id, version: 1, doc }],
      doc: { schemaVersion: doc.schemaVersion, objects: [] },
      features: WITH,
    },
    [idOf('role', role)],
    { id: 'u1' },
  );

describe('pages opened by an address typed by hand', () => {
  let app: MountedApp | undefined;
  afterEach(async () => {
    await app?.unmount();
    app = undefined;
  });

  /** Opens a page of the CRM on a server that has none of the records; gives what was asked. */
  async function open(name: string, params: Record<string, string>, rows: RecordRow[] = []) {
    const asked: string[] = [];
    const fake = fakeApi(rows);
    fake.me.mockImplementation(async () => ({ ...meOf(), features: WITH }));
    fake.list.mockImplementation(async () => ({ rows: [], nextCursor: null }));
    const none = async () => {
      throw new FakeApiError('NOT_FOUND');
    };
    const api = {
      ...fake.api,
      comments: { list: none, create: none, edit: none, remove: none },
      print: { templates: async () => ({ templates: [] }) },
      records: { ...fake.api.records, history: none },
    } as unknown as Record<string, Record<string, (input: unknown) => Promise<unknown>>>;
    const watched = Object.fromEntries(
      Object.entries(api).map(([group, members]) => [
        group,
        Object.fromEntries(
          Object.entries(members).map(([member, call]) => [
            member,
            (input: unknown) => {
              if (group !== 'me') asked.push(`${group}.${member} ${JSON.stringify(input)}`);
              return call(input);
            },
          ]),
        ),
      ]),
    ) as unknown as RuntimeApi;
    const href = `/p/${idOf('page', name)}?${new URLSearchParams(params)}`;
    app = await mountApp(configFor('sales'), href, { api: watched, registry });
    return { asked, text: app.host.textContent ?? '' };
  }

  const NOTHING_CHOSEN = 'No record is chosen.';
  const NOT_THERE = 'This record does not exist or you may not see it.';
  const FOREIGN = '018f3c00-0000-7000-8000-00000000f001';
  const RECORD_PAGES = [
    'company_detail',
    'contact_detail',
    'deal_detail',
    'interaction_detail',
    'interaction_form',
    'quote_detail',
    'quote_form',
    'quote_line_detail',
    'quote_line_form',
    'tasks_meetings_entry',
  ];
  const rest = (name: string): Record<string, string> =>
    name === 'tasks_meetings_entry'
      ? { type: idOf('record_type', 'interaction') }
      : name === 'quote_line_form'
        ? { quote: FOREIGN }
        : {};

  it.each(RECORD_PAGES)(
    '%s: an id that is missing or malformed gives the notice and is sent nowhere',
    async (name) => {
      for (const item of [
        undefined,
        '',
        'not-an-id',
        `${FOREIGN}'`,
        '../../admin',
        '<img src=x>',
      ]) {
        const { asked, text } = await open(name, {
          ...rest(name),
          ...(item === undefined ? {} : { item }),
        });
        expect(text, String(item)).toContain(NOTHING_CHOSEN);
        // The one question that stays is which print templates the type has: it names no record.
        expect(asked.filter((a) => !a.startsWith('print.templates '))).toEqual([]);
        if (item) expect(asked.join()).not.toContain(JSON.stringify(item).slice(1, -1));
        expect(app?.host.querySelector('img')).toBeNull();
        await app?.unmount();
      }
      app = undefined;
    },
  );

  it.each(RECORD_PAGES)('%s: the id of another workspace gives the notice', async (name) => {
    const { asked, text } = await open(name, { ...rest(name), item: FOREIGN });
    expect(text).toContain(NOT_THERE);
    expect(asked.some((a) => a.startsWith('records.get') && a.includes(FOREIGN))).toBe(true);
    expect(app?.host.querySelector('form')).toBeNull();
    expect(app?.host.querySelector('textarea')).toBeNull();
  });

  it('quote_line_new without a quote, or with a malformed one: the notice, no form, nothing sent', async () => {
    for (const quote of [undefined, 'not-an-id', `${FOREIGN} or 1=1`]) {
      const { asked, text } = await open('quote_line_new', quote === undefined ? {} : { quote });
      expect(text, String(quote)).toContain(NOTHING_CHOSEN);
      expect(app?.host.querySelector('form')).toBeNull();
      expect(asked).toEqual([]);
      await app?.unmount();
    }
    app = undefined;
  });

  it('interaction_new with a hostile kind and date: an ordinary form, and nothing hostile in it', async () => {
    const kind = '<img src=x onerror=alert(1)>';
    const { asked, text } = await open('interaction_new', { kind, date: "2027-02-30' or 1=1" });
    expect(app?.host.querySelectorAll('form')).toHaveLength(1);
    expect(app?.host.querySelector('img')).toBeNull();
    const values = [...(app?.host.querySelectorAll<HTMLInputElement>('input, select') ?? [])].map(
      (i) => i.value,
    );
    expect(`${text} ${values.join(' ')} ${asked.join(' ')}`).not.toMatch(/onerror|1=1|2027/);
  });
});

describe('the calendar and the drawer', () => {
  let app: MountedApp | undefined;
  afterEach(async () => {
    await app?.unmount();
    app = undefined;
  });
  const settled = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  const strike = async (name: string, on: Element | null = document.activeElement) => {
    await act(async () => {
      on?.dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
      );
    });
    await settled();
  };

  it('closing the drawer of an entry and "Move to…" both leave the focus on the entry', async () => {
    const TASK = idOf('record_type', 'task');
    const field = (name: string) => {
      const found = doc.objects.find(
        (o) =>
          o.kind === 'field' && o.key === name && (o.body as { typeId: string }).typeId === TASK,
      );
      if (!found) throw new Error(`no field ${name}`);
      return found.id;
    };
    const today = new Date();
    const day = (n: number) =>
      `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(n).padStart(2, '0')}`;
    let task = {
      id: '018f3c00-0000-7000-8000-00000000f101',
      typeId: TASK,
      ownerId: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: 'u1',
      updatedAt: '2026-01-01T00:00:00.000Z',
      updatedBy: 'u1',
      version: 1,
      values: { [field('title')]: 'Call back', [field('due')]: day(10) },
    } as RecordRow;
    const fake = fakeApi();
    fake.me.mockImplementation(async () => ({ ...meOf(), features: WITH }));
    fake.list.mockImplementation(async (input: { typeId: string }) => ({
      rows: input.typeId === TASK ? [task] : [],
      nextCursor: null,
    }));
    fake.get.mockImplementation(async () => task);
    fake.update.mockImplementation(async (input) => {
      const { values } = input as unknown as { values: RecordRow['values'] };
      task = { ...task, version: task.version + 1, values: { ...task.values, ...values } };
      return task;
    });
    const calendar = `/p/${idOf('page', 'calendar')}`;
    app = await mountApp(configFor('sales'), calendar, { api: fake.api, registry });
    const entryOf = () => q('[data-entry-key]', app?.host);
    const drawer = () => q('[data-slot="sheet-content"]');

    // Enter, "Open": the drawer; closed, the focus is on the entry again.
    act(() => entryOf()?.focus());
    await strike('Enter');
    await strike('Enter', q('[data-slot="calendar-menu-open"]'));
    if (!drawer()) await act(async () => q('[data-slot="calendar-menu-open"]')?.click());
    await settled();
    expect(drawer()?.textContent).toContain('Call back');
    await strike('Escape');
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(entryOf());

    // Then "Move to…": the focus goes along to the new day, and the drawer's return does not take it.
    await strike('Enter');
    await act(async () => q('[data-slot="calendar-menu-move"]')?.click());
    await settled();
    const input = q<HTMLInputElement>('[data-slot="calendar-move-input"]');
    await act(async () => {
      if (!input) throw new Error('no dialog');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        day(20),
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input
        ?.closest('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settled();
    expect(task.values[field('due')]).toBe(day(20));
    expect(document.activeElement).toBe(entryOf());
    expect(entryOf()?.closest('[data-day]')?.getAttribute('data-day')).toBe(day(20));

    // And the drawer once more, from the new place.
    await strike('Enter');
    await act(async () => q('[data-slot="calendar-menu-open"]')?.click());
    await settled();
    expect(drawer()).not.toBeNull();
    await strike('Escape');
    expect(document.activeElement).toBe(entryOf());
  });
});
