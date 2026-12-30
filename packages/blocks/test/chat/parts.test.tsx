// The record and the table of an answer (step TUI16S06): one read, the answer's order, what does
// not come back or may not be seen is counted and never named, and a value is said in words.
import type { ResolvedRecordType } from '@erp/config';
import { FIELD_TYPES } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AskPart, type BlockRuntime, BlockRuntimeContext, type RecordsQuery } from '../../src';
import { AnswerParts } from '../../src/blocks/chat/AnswerParts.tsx';
import { PlainValue } from '../../src/blocks/chat/parts/PlainValue.tsx';
import { useValueWords, type ValueWords } from '../../src/blocks/chat/parts/value-words.ts';
import { formatDateTime, type WidgetField } from '../../src/fields/format.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, itemType, QTY, row, SECRET, TITLE, TYPE } from '../list/helpers.tsx';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const OTHER = '0190a2c4-0000-7000-8000-0000000000fe';

let page: Mounted;
beforeEach(() => {
  page = mount();
});
afterEach(() => {
  page.unmount();
  vi.restoreAllMocks();
});

interface Fake {
  runtime: BlockRuntime;
  reads: RecordsQuery[];
  opened: [string, string][];
}

interface Options {
  /** The records the person may read. */
  rows?: ReturnType<typeof row>[];
  type?: ResolvedRecordType;
  status?: 'pending' | 'success' | 'error';
  opener?: boolean;
  labels?: Record<string, string>;
}

function fake(options: Options = {}): Fake {
  const unused = (): never => {
    throw new Error('not used by this test');
  };
  const rows = options.rows ?? Array.from({ length: 30 }, (_, i) => row(i + 1));
  const labels = options.labels ?? Object.fromEntries(rows.map((r) => [r.id, r.values[TITLE]]));
  const out: Fake = {
    reads: [],
    opened: [],
    runtime: {
      features: ['core', 'ai.chat'],
      recordTypes: [options.type ?? itemType()],
      useRecords(query) {
        const asked = query as RecordsQuery;
        out.reads.push(asked);
        const root = asked.filter?.root as { right: { value: string }[] };
        const wanted = new Set(root.right.map((r) => r.value));
        const status = options.status ?? 'success';
        return {
          status,
          rows: status === 'success' ? rows.filter((r) => wanted.has(r.id)) : [],
          error: null,
          hasMore: false,
          loadMore: () => {},
          refetch: () => {},
        };
      },
      useLabels: (_typeId, ids) => ({
        status: 'success',
        labels: Object.fromEntries(
          ids.flatMap((id) => (labels[id] ? [[id, String(labels[id])]] : [])),
        ),
      }),
      useRecord: unused,
      useTotals: unused,
      useAction: unused,
      usePageScope: unused,
      ...(options.opener === false
        ? {}
        : {
            useRecordOpener: () => ({
              hrefOf: (typeId: string, id: string) => `/r/${typeId}/${id}`,
              open: (typeId: string, id: string) => {
                out.opened.push([typeId, id]);
              },
            }),
          }),
    },
  };
  return out;
}

async function show(parts: AskPart[], f: Fake = fake()) {
  await page.render(
    <BlockRuntimeContext.Provider value={f.runtime}>
      <AnswerParts
        message={{
          key: 'm',
          seq: 2,
          role: 'assistant',
          parts,
          stopped: 'done',
          withheld: false,
        }}
        question="q"
        decisions={null}
      />
    </BlockRuntimeContext.Provider>,
  );
  return f;
}

const id = (n: number) => row(n).id;
const ids = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => id(from + i));
const table = (wanted: string[], fieldIds = [TITLE, QTY]): AskPart => ({
  kind: 'table',
  typeId: TYPE,
  ids: wanted,
  fieldIds,
});
/** What a screen reader says by itself; the block has one such region, and it is not here. */
const LIVE = '[role="status"], [role="alert"], [aria-live]';
const bodyRows = () => [...page.host.querySelectorAll('tbody tr')];
const button = (name: string) =>
  [...page.host.querySelectorAll('button')].find((b) => b.textContent === name);

/** What a person or a screen reader gets: texts, names and every attribute but the addresses. */
function everythingSaid(): string {
  const out = [page.host.textContent ?? ''];
  for (const el of page.host.querySelectorAll('*')) {
    for (const a of el.attributes) if (a.name !== 'href') out.push(a.value);
  }
  return out.join(' ');
}

describe('the parts of an answer', () => {
  it('one read for a table of 20 rows', async () => {
    const f = await show([table(ids(1, 20))]);
    expect(new Set(f.reads.map((q) => JSON.stringify(q))).size).toBe(1);
    expect(f.reads[0]).toEqual({
      typeId: TYPE,
      filter: {
        v: 1,
        root: { op: 'in', left: { field: 'id' }, right: ids(1, 20).map((value) => ({ value })) },
      },
      limit: 20,
    });
    expect(bodyRows()).toHaveLength(10);
    expect(page.host.textContent).toContain('Showing 10 of 20 rows.');
    expect(page.host.textContent).toContain('A table holds at most 20 records; there may be more.');
    await click(button('Show all 20'));
    expect(bodyRows()).toHaveLength(20);
    expect(page.host.textContent).not.toContain('Showing');
    expect(button('Show all 20')).toBeUndefined();
    expect(page.host.querySelector('caption')?.textContent).toBe('Items');
    const region = page.host.querySelector('section');
    expect(region?.getAttribute('tabindex')).toBe('0');
    expect(region?.getAttribute('aria-label')).toBe('Table: Items');
  });

  it('keeps the order of the answer', async () => {
    await show([
      { kind: 'record', typeId: TYPE, id: id(2) },
      table([id(3), id(1), id(3)]),
      { kind: 'record', typeId: TYPE, id: id(4) },
    ]);
    expect(
      bodyRows().map((r) => r.querySelector('td')?.textContent),
      'rows stand as the answer chose them, a double id once',
    ).toEqual(['Item 3', 'Item 1']);
    const drawn = [...page.host.querySelectorAll('[data-slot]')]
      .map((el) => el.getAttribute('data-slot'))
      .filter((s) => s === 'record-chip' || s === 'part-table');
    expect(drawn).toEqual(['record-chip', 'part-table', 'record-chip']);
    expect([...page.host.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual([
      'Title',
      'Quantity',
    ]);
  });

  it('a record that does not come back', async () => {
    await show([table([id(1), OTHER, id(2)]), { kind: 'record', typeId: TYPE, id: OTHER }], fake());
    expect(bodyRows()).toHaveLength(3);
    const gone = bodyRows()[1]?.querySelector('td');
    expect(gone?.getAttribute('colspan')).toBe('2');
    expect(gone?.textContent).toBe('Not available');
    expect(page.host.textContent).toContain('1 record is not available.');
    expect(page.host.querySelector('[data-slot="record-chip"]')?.textContent).toBe('Not available');
    expect(everythingSaid()).not.toMatch(UUID);

    await show([table([OTHER, id(99)])]);
    expect(page.host.querySelector('table')).toBeNull();
    expect(page.host.textContent).toContain('2 records are not available.');

    // No row is drawn, so none is said to be shown.
    await show([table(ids(101, 112))]);
    expect(page.host.querySelector('table, button')).toBeNull();
    expect(page.host.textContent).toBe('Items12 records are not available.');
  });

  it('says that the table loads, and that it failed with a way to try again', async () => {
    await show([table([id(1)])], fake({ status: 'pending' }));
    expect(page.host.textContent).toBe('Loading the table…');
    expect(page.host.querySelector(LIVE)).toBeNull();
    const f = fake({ status: 'error' });
    const refetch = vi.fn();
    const read = f.runtime.useRecords;
    f.runtime.useRecords = (q) => ({ ...read(q), refetch });
    await show([table([id(1)])], f);
    expect(page.host.textContent).toContain('The table could not be loaded.');
    expect(page.host.querySelector(LIVE)).toBeNull();
    await click(button('Try again'));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('keeps the focus when "Show all" and "Try again" take their button away', async () => {
    const frame = () => page.host.querySelector('section[aria-label="Table: Items"]');
    await show([table(ids(1, 12))]);
    button('Show all 12')?.focus();
    await click(button('Show all 12'));
    expect(bodyRows()).toHaveLength(12);
    expect(document.activeElement).toBe(frame());

    const wanted = [table([id(1)])];
    await show(wanted, fake({ status: 'error' }));
    button('Try again')?.focus();
    await show(wanted, fake({ status: 'pending' }));
    expect(document.activeElement).toBe(page.host.querySelector('[data-slot="part-table"]'));
    // Failed again: the way to try is where the focus is, with the reason as its description.
    await show(wanted, fake({ status: 'error' }));
    const again = button('Try again');
    expect(document.activeElement).toBe(again);
    expect(
      document.getElementById(again?.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('The table could not be loaded.');
    await show(wanted, fake({ status: 'pending' }));
    await show(wanted);
    expect(document.activeElement).toBe(frame());
  });

  it('keeps the focus when a refresh fails under a reader', async () => {
    const wanted = [table([id(1)])];
    await show(wanted);
    button('Item 1')?.focus();
    expect(document.activeElement).toBe(button('Item 1'));
    await show(wanted, fake({ status: 'error' }));
    expect(document.activeElement).toBe(button('Try again'));
    await show(wanted);
    expect(document.activeElement).toBe(page.host.querySelector('section'));
    // None of its records is left: there is no table, and the part itself keeps the focus.
    await show(wanted, fake({ rows: [] }));
    expect(page.host.querySelector('section')).toBeNull();
    expect(document.activeElement).toBe(page.host.querySelector('[data-slot="part-table"]'));
  });

  it('a table that arrives takes no focus from elsewhere', async () => {
    const input = document.body.appendChild(document.createElement('input'));
    input.focus();
    await show([table([id(1)])], fake({ status: 'pending' }));
    await show([table([id(1)])]);
    expect(bodyRows()).toHaveLength(1);
    expect(document.activeElement).toBe(input);
    input.remove();
  });

  it('names no field the person does not have', async () => {
    await show([table([id(1)], [TITLE, SECRET])]);
    expect([...page.host.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual([
      'Title',
    ]);
    expect(page.host.textContent).toContain('1 column is not available.');
    expect(everythingSaid()).not.toMatch(UUID);

    await show([table([id(1)], [SECRET, OTHER])]);
    expect(page.host.textContent).toContain('2 columns are not available.');
    expect(bodyRows()[0]?.textContent).toBe('Item 1');
    expect(everythingSaid()).not.toMatch(UUID);

    // A type the person does not have: nothing is read and nothing is named.
    const f = await show([
      { kind: 'table', typeId: OTHER, ids: [id(1)], fieldIds: [TITLE] },
      { kind: 'record', typeId: OTHER, id: id(1) },
    ]);
    expect(f.reads).toEqual([]);
    expect(page.host.textContent).toBe('Not availableNot available');
    expect(everythingSaid()).not.toMatch(UUID);
  });

  it('opens the record beside the conversation', async () => {
    const f = await show([{ kind: 'record', typeId: TYPE, id: id(1) }, table([id(2)])]);
    const chip = page.host.querySelector('a');
    // Its name is what it shows (WCAG 2.5.3): a name of its own would have to hold these words.
    expect(chip?.getAttribute('aria-label')).toBeNull();
    expect(chip?.textContent).toBe('Item 1 Item');
    expect(chip?.getAttribute('href')).toBe(`/r/${TYPE}/${id(1)}`);
    const press = (init: MouseEventInit) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
      act(() => {
        chip?.dispatchEvent(event);
      });
      return event.defaultPrevented;
    };
    for (const init of [{ ctrlKey: true }, { shiftKey: true }, { button: 1 }]) {
      expect(press(init)).toBe(false);
    }
    expect(f.opened).toEqual([]);
    expect(press({})).toBe(true);
    const cell = page.host.querySelector('tbody button');
    expect(cell?.getAttribute('aria-label')).toBe('Open Item 2 (Item)');
    await click(cell);
    expect(f.opened).toEqual([
      [TYPE, id(1)],
      [TYPE, id(2)],
    ]);

    await show(
      [{ kind: 'record', typeId: TYPE, id: id(1) }, table([id(2)])],
      fake({ opener: false }),
    );
    expect(page.host.querySelector('a, button')).toBeNull();
    expect(page.host.textContent).not.toContain('Open');
    expect(page.host.querySelector('[data-slot="record-chip"]')?.textContent).toContain('Item 1');
  });

  it('has the button of a row only once its name is there', async () => {
    const link: ResolvedRecordType['fields'][number] = {
      id: '0190a2c4-0000-7000-8000-000000000021',
      key: 'x_link',
      typeId: TYPE,
      type: 'reference',
      targetTypeId: TYPE,
      name: { en: 'Link' },
      order: 50,
      readonly: false,
    };
    const type = { ...itemType(), fields: [...itemType().fields, link] };
    const record = row(1);
    Object.assign(record.values, { [link.id]: id(2) });
    const f = fake({ type, rows: [record], labels: { [id(2)]: 'Second' } });
    const ready = f.runtime.useLabels;
    f.runtime.useLabels = () => ({ status: 'pending', labels: {} });
    await show([table([id(1)], [link.id])], f);
    expect(page.host.querySelector('tbody button')).toBeNull();
    expect(page.host.querySelector('tbody [data-slot="skeleton"]')).not.toBeNull();
    expect(page.host.textContent).not.toContain('Not available');

    f.runtime = { ...f.runtime, useLabels: ready };
    await show([table([id(1)], [link.id])], f);
    expect(page.host.querySelector('tbody button')?.getAttribute('aria-label')).toBe(
      'Open Second (Item)',
    );
  });

  it('an unknown part', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await show([
      { kind: 'screen' } as unknown as AskPart,
      // A broken part: its box says so and the rest stands.
      { kind: 'table', typeId: TYPE, ids: null, fieldIds: [] } as unknown as AskPart,
      { kind: 'record', typeId: TYPE, id: id(1) },
    ]);
    expect([...page.host.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'This part cannot be shown.',
      'This part cannot be shown.',
    ]);
    expect(page.host.textContent).toContain('Item 1');
    error.mockRestore();
  });

  it('has a url, an email and a phone as text, never a link elsewhere', async () => {
    const extra = (['url', 'email', 'phone'] as const).map((type, i) => ({
      id: `0190a2c4-0000-7000-8000-00000000002${i}`,
      key: `x_${type}`,
      typeId: TYPE,
      type,
      name: { en: type },
      order: 50 + i,
      readonly: false,
    }));
    const type = { ...itemType(), fields: [...itemType().fields, ...extra] };
    const record = row(1);
    Object.assign(record.values, {
      [extra[0]?.id ?? '']: 'https://evil.example/a',
      [extra[1]?.id ?? '']: 'a@evil.example',
      [extra[2]?.id ?? '']: '+1 555 0100',
    });
    await show(
      [table([record.id], [TITLE, ...extra.map((f) => f.id)])],
      fake({ type, rows: [record] }),
    );
    expect(page.host.textContent).toContain('https://evil.example/a');
    expect(page.host.textContent).toContain('a@evil.example');
    expect(page.host.textContent).toContain('+1 555 0100');
    expect(page.host.querySelectorAll('a')).toHaveLength(0);
  });
});

const field = (type: WidgetField['type'], more: Partial<WidgetField> = {}): WidgetField => ({
  id: 'f',
  key: 'x_f',
  type,
  ...more,
});

const OPTIONS = [
  { id: 'a', label: { en: 'Alpha' } },
  { id: 'b', label: { en: 'Beta' } },
];
const ONE = '0190a2c4-0000-7000-8000-000000000101';
const TWO = '0190a2c4-0000-7000-8000-000000000102';
const GONE = '0190a2c4-0000-7000-8000-000000000103';
const WHEN = '2030-01-02T12:00:00.000Z';
const to = { targetTypeId: TYPE };
const ok = (text: string | null, exact = true): ValueWords => ({ status: 'ready', text, exact });
const no = ok(null, false);

const atSecond = (iso: string) =>
  new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(iso));

type Case = [WidgetField, unknown, ValueWords];
const CASES: Record<string, Case[]> = {
  text: [
    [field('text'), 'Hello', ok('Hello')],
    [field('text'), '', ok('Empty')],
  ],
  longText: [[field('longText'), 'Two\nlines', ok('Two\nlines')]],
  email: [[field('email'), 'a@b.example', ok('a@b.example')]],
  phone: [[field('phone'), '+1 555', ok('+1 555')]],
  url: [[field('url'), 'https://b.example', ok('https://b.example')]],
  number: [[field('number'), 1234.5, ok('1,234.5')]],
  money: [[field('money'), { amount: 1234, currency: 'EUR' }, ok('€12.34')]],
  date: [[field('date'), '2030-01-02', ok('Jan 2, 2030')]],
  dateTime: [
    [field('dateTime'), WHEN, ok(formatDateTime(WHEN, 'en'))],
    // Two instants of one minute do not read alike.
    [field('dateTime'), '2030-01-02T12:00:07.000Z', ok(atSecond('2030-01-02T12:00:07.000Z'))],
    // It stands there as it was given, and that says no time.
    [field('dateTime'), 'not a date', ok('not a date', false)],
  ],
  boolean: [
    [field('boolean'), true, ok('Yes')],
    [field('boolean'), false, ok('No')],
  ],
  choice: [
    [field('choice', { options: OPTIONS }), 'a', ok('Alpha')],
    [field('choice', { options: OPTIONS }), 'gone', no],
  ],
  multiChoice: [
    [field('multiChoice', { options: OPTIONS }), ['a', 'b'], ok('Alpha, Beta')],
    [field('multiChoice', { options: OPTIONS }), ['a', 'gone'], no],
    [field('multiChoice', { options: OPTIONS }), [], ok('Empty')],
  ],
  reference: [
    [field('reference', to), ONE, ok('First')],
    // An unreadable reference.
    [field('reference', to), GONE, no],
    [field('reference'), ONE, no],
  ],
  multiReference: [
    [field('multiReference', to), [ONE, TWO], ok('First, Second')],
    [field('multiReference', to), [ONE, GONE], ok('First, Not available', false)],
    [field('multiReference', to), [GONE], no],
  ],
  user: [
    [field('user'), ONE, ok('Ada')],
    [field('user'), TWO, no],
    [field('user'), GONE, no],
  ],
  attachment: [
    [field('attachment'), [ONE, TWO], ok('2 files', false)],
    [field('attachment'), [ONE], ok('1 file', false)],
    [field('attachment'), null, ok('Empty')],
  ],
  orgUnit: [[field('orgUnit'), ONE, no]],
  legalEntity: [
    [field('legalEntity'), ONE, ok('Fjord AS')],
    [field('legalEntity'), GONE, no],
  ],
};

describe('a value in words', () => {
  function wordsRuntime(money: boolean): BlockRuntime {
    const f = fake({ labels: { [ONE]: 'First', [TWO]: 'Second' } }).runtime;
    return {
      ...f,
      people: {
        usePeople: () => ({ status: 'success', people: [] }),
        useNames: (asked) =>
          Object.fromEntries(
            asked.flatMap((i) => (i === ONE ? [[i, 'Ada']] : i === TWO ? [[i, '']] : [])),
          ),
      },
      ...(money
        ? {
            useMoney: () => ({
              status: 'ready' as const,
              context: {
                entities: [{ id: ONE, name: 'Fjord AS' }] as never,
                defaultEntityId: null,
                baseCurrency: 'EUR',
                currencies: ['EUR'],
              },
              rates: null,
            }),
          }
        : {}),
    };
  }

  async function wordsOf(f: WidgetField, value: unknown, money = true) {
    let got: ValueWords | undefined;
    function Probe() {
      got = useValueWords(f, value as never);
      return <PlainValue field={f} value={value as never} />;
    }
    await page.render(
      <BlockRuntimeContext.Provider value={wordsRuntime(money)}>
        <Probe key={JSON.stringify([f, value])} />
      </BlockRuntimeContext.Provider>,
    );
    return got;
  }

  it('every field type in words and never an id', async () => {
    expect(Object.keys(CASES).sort()).toEqual(Object.keys(FIELD_TYPES).sort());
    for (const [type, cases] of Object.entries(CASES)) {
      for (const [f, value, expected] of cases) {
        const got = await wordsOf(f, value);
        expect(got, `${type} ${JSON.stringify(value)}`).toEqual(expected);
        expect(page.host.textContent).toBe(expected.text ?? 'Not available');
        expect(everythingSaid()).not.toMatch(UUID);
        expect(page.host.querySelector('a')).toBeNull();
      }
    }
  });

  it('has no name of a company without the money context', async () => {
    expect(await wordsOf(field('legalEntity'), ONE, false)).toEqual(no);
  });
});
