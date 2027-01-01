// The import dialog of the list block (step TUI06S08): the check, the direct run and the job with
// its progress and cancel, every refusal, the reasons of an import that failed as a whole, and
// what the toolbar says of a running import and of an export.
import type { BlockNode } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  type CsvImportJob,
  type CsvImportJobs,
  type CsvImportRequest,
  type CsvImportResult,
  type CsvTransfer,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { listBlock } from '../../src/blocks/list/definition.ts';
import { formatDateTime } from '../../src/fields/format.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, itemType, listRuntime, QTY, setValue, TITLE, TYPE, wait } from './helpers.tsx';

const node = (filter?: object): BlockNode =>
  ({
    id: '0190a2c4-0000-7000-8000-0000000000b1',
    type: 'list',
    v: 1,
    settings: {
      typeId: TYPE,
      columns: [{ field: TITLE }],
      pageSize: 10,
      ...(filter ? { filter } : {}),
    },
  }) as unknown as BlockNode;

const check = (rows: number, over: Partial<CsvImportResult> = {}): CsvImportResult => ({
  dryRun: true,
  rows,
  created: rows,
  updated: 0,
  failed: 0,
  errors: [],
  ...over,
});
const refused = (code: string, issues?: { path: string; code: string }[]) =>
  Object.assign(new Error('SERVER TEXT'), { code, ...(issues ? { issues } : {}) });
const invalid = (code: string, path = 'csv') => refused('VALIDATION', [{ path, code }]);

interface Deferred<T> {
  promise: Promise<T>;
  resolve(v: T): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const jobOf = (over: Partial<CsvImportJob> = {}): CsvImportJob => ({
  importId: 'i1',
  typeId: TYPE,
  status: 'queued',
  rows: 1000,
  done: 0,
  created: 0,
  updated: 0,
  failed: 0,
  errors: [],
  ...over,
});

/** A `CsvImportJobs` the test drives: `set` is what a read of the server would do. */
function fakeJobs() {
  let job: CsvImportJob | null = null;
  const listeners = new Set<() => void>();
  const set = (next: CsvImportJob | null) => {
    job = next;
    for (const listener of listeners) listener();
  };
  const jobs = {
    start: vi.fn<CsvImportJobs['start']>(async () => {
      set(jobOf());
      return jobOf();
    }),
    cancel: vi.fn<CsvImportJobs['cancel']>(async () => {}),
    dismiss: vi.fn<CsvImportJobs['dismiss']>(() => set(null)),
    current: () => job,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } satisfies CsvImportJobs;
  return { jobs, set: (next: CsvImportJob | null) => act(async () => set(next)) };
}

let view: Mounted;
let registry: BlockRegistry;
let fake: ReturnType<typeof fakeJobs>;
const imports = vi.fn<CsvTransfer['importCsv']>();
const exported = vi.fn<CsvTransfer['exportCsv']>();

beforeAll(async () => {
  await listBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  fake = fakeJobs();
  imports.mockReset();
  imports.mockImplementation(async (r: CsvImportRequest) => check(3, { dryRun: r.dryRun }));
  exported.mockReset();
  Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
});
afterEach(() => {
  view.unmount();
});

const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const dialog = () => q('[data-slot="csv-import"]');
const text = () => dialog()?.textContent ?? '';
const opener = () => q('[data-slot="csv-import-open"]') as HTMLButtonElement;
const alerts = () => all('[data-slot="csv-import"] [role="alert"]').map((a) => a.textContent);
const announced = () => q('[data-slot="csv-announce"]')?.textContent;
const button = (name: string) =>
  all('[data-slot="csv-import"] button').find((b) => b.textContent === name) ?? null;

async function show({ jobs = true, filter }: { jobs?: boolean; filter?: object } = {}) {
  const rt = listRuntime({ type: itemType() });
  rt.runtime.csv = {
    exportCsv: exported,
    importCsv: imports,
    ...(jobs ? { jobs: fake.jobs } : {}),
  };
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node(filter)} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="list-block"]'); i++) await wait(10);
}
async function open(options?: Parameters<typeof show>[0]) {
  await show(options);
  await click(opener());
}
async function choose(content = 'x_title\r\nA\r\n') {
  const input = q('[data-slot="csv-file"]') as HTMLInputElement;
  const file = new File([content], 'in.csv', { type: 'text/csv' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await wait(10);
}
const confirm = async () => {
  await click(q('[data-slot="csv-confirm"]'));
  await wait(10);
};
const runs = () => imports.mock.calls.filter(([r]) => !r.dryRun);
/** Opens the dialog with a job already there. */
async function openJob(over: Partial<CsvImportJob>) {
  await show();
  await fake.set(jobOf(over));
  await click(opener());
}

describe('import dialog: file and check', () => {
  it('says how columns are matched, then shows counts, notices and errors in words', async () => {
    imports.mockResolvedValue(
      check(5, {
        created: 2,
        failed: 3,
        notices: [{ field: 'x_total', code: 'computed' }],
        errors: [
          { row: 2, field: 'x_quantity', message: 'invalid_type' },
          { row: 3, field: null, message: 'ambiguous_match' },
          { row: 4, field: null, message: 'something_new' },
        ],
      }),
    );
    await open();
    expect(text()).toContain('Columns are matched by field key.');
    expect(q('[data-slot="csv-confirm"]')).toBeNull();
    await choose();
    expect(q('[data-slot="csv-counts"]')?.textContent).toBe(
      '5 rows: 2 to create, 0 to update, 3 with problems.',
    );
    expect(q('[data-slot="csv-notice"]')?.textContent).toBe(
      'This column is calculated and was left out: x_total',
    );
    expect(q('tr[data-row="2"]')?.textContent).toContain('This value has the wrong kind.');
    expect(q('tr[data-row="3"]')?.textContent).toContain('More than one record has this value.');
    expect(q('tr[data-row="4"]')?.textContent).toContain('This row could not be saved.');
    expect(text()).not.toContain('something_new');
  });

  it('checks again for a new mode and drops the answer of the older check', async () => {
    const first = deferred<CsvImportResult>();
    imports.mockReturnValueOnce(first.promise).mockResolvedValue(check(7));
    await open();
    await choose();
    expect(text()).toContain('Checking the file…');
    await setValue(q('[data-slot="csv-mode"]'), 'upsert');
    await wait(10);
    expect(imports.mock.calls.map(([r]) => r.mode)).toEqual(['create', 'upsert']);
    await act(async () => first.resolve(check(999)));
    expect(q('[data-slot="csv-counts"]')?.textContent).toContain('7 rows');
    expect(text()).not.toContain('999');
  });

  it('checks with the mode chosen while the file was still being read', async () => {
    await open();
    const input = q('[data-slot="csv-file"]') as HTMLInputElement;
    const read = deferred<string>();
    const file = Object.assign(new File(['x'], 'in.csv'), { text: () => read.promise });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await setValue(q('[data-slot="csv-mode"]'), 'upsert');
    await act(async () => read.resolve('x'));
    await wait(10);
    expect(imports.mock.calls.map(([r]) => r.mode)).toEqual(['upsert']);
  });

  it('takes the same file again once it was corrected', async () => {
    await open();
    await choose();
    const input = q('[data-slot="csv-file"]') as HTMLInputElement;
    // A browser tells of a chosen file only when it differs from the value the input holds.
    const values: string[] = [];
    Object.defineProperty(input, 'value', {
      set: (v: string) => values.push(v),
      get: () => 'C:\\fakepath\\in.csv',
      configurable: true,
    });
    await click(input);
    expect(values).toEqual(['']);
    expect(q('[data-slot="csv-counts"]')).not.toBeNull();
    await choose('x_title\r\nB\r\n');
    expect(imports.mock.calls.map(([r]) => r.csv)).toEqual([
      'x_title\r\nA\r\n',
      'x_title\r\nB\r\n',
    ]);
  });

  it('says that a file too large for one request cannot be sent, and offers nothing', async () => {
    imports.mockRejectedValue(refused('PAYLOAD_TOO_LARGE'));
    await open();
    await choose();
    expect(alerts()).toEqual(['This file is too large to be sent. Split it into smaller files.']);
    expect(q('[data-slot="csv-retry"]')).toBeNull();
    expect(q('[data-slot="csv-unchecked"]')).toBeNull();
  });

  it('offers to try again after a refused check, keeping the file and the mode', async () => {
    imports.mockRejectedValueOnce(refused('UNKNOWN'));
    await open();
    await setValue(q('[data-slot="csv-mode"]'), 'upsert');
    await choose();
    expect(alerts()[0]).toContain('The file could not be processed.');
    expect(text()).not.toContain('SERVER TEXT');
    await click(q('[data-slot="csv-retry"]'));
    await wait(10);
    expect(imports.mock.calls[1]?.[0]).toMatchObject({ mode: 'upsert', dryRun: true });
    expect(q('[data-slot="csv-counts"]')).not.toBeNull();
  });
});

describe('import dialog: which run', () => {
  it('writes 200 rows by the request itself', async () => {
    imports.mockImplementation(async (r) => check(200, { dryRun: r.dryRun }));
    await open();
    await choose();
    await confirm();
    expect(runs()).toHaveLength(1);
    expect(fake.jobs.start).not.toHaveBeenCalled();
    expect(q('[data-slot="csv-report"]')?.getAttribute('data-dry-run')).toBe('false');
    expect(q('[data-slot="csv-counts"]')?.textContent).toBe(
      '200 rows: 200 created, 0 updated, 0 with problems.',
    );
    await click(q('[data-slot="csv-another"]'));
    expect(q('[data-slot="csv-report"]')).toBeNull();
    expect(q('[data-slot="csv-file"]')).not.toBeNull();
  });

  it('starts a job for 201 rows', async () => {
    imports.mockResolvedValue(check(201));
    await open();
    await choose('x');
    await confirm();
    expect(runs()).toHaveLength(0);
    expect(fake.jobs.start).toHaveBeenCalledWith({ typeId: TYPE, mode: 'create', csv: 'x' });
    expect(q('[data-slot="csv-job"]')?.getAttribute('data-status')).toBe('queued');
  });

  it('goes on as a job when the direct run answers use_import_start', async () => {
    imports.mockImplementation(async (r) => {
      if (!r.dryRun) throw invalid('use_import_start');
      return check(150);
    });
    await open();
    await choose();
    await confirm();
    expect(runs()).toHaveLength(1);
    expect(fake.jobs.start).toHaveBeenCalledTimes(1);
    expect(q('[data-slot="csv-job"]')).not.toBeNull();
    expect(alerts()).toEqual([]);
  });

  it('works without jobs whatever the size, and says when the request refuses it', async () => {
    imports.mockImplementation(async (r) => check(4000, { dryRun: r.dryRun }));
    await open({ jobs: false });
    await choose();
    await confirm();
    expect(runs()).toHaveLength(1);
    imports.mockImplementation(async (r) => {
      if (!r.dryRun) throw invalid('use_import_start');
      return check(4000);
    });
    await setValue(q('[data-slot="csv-mode"]'), 'upsert');
    await wait(10);
    await confirm();
    expect(alerts()[0]).toContain('too many rows to be imported here');
  });

  it('stays open, and ignores changes, while the rows are sent', async () => {
    const run = deferred<CsvImportResult>();
    imports.mockImplementation((r) => (r.dryRun ? Promise.resolve(check(3)) : run.promise));
    await open();
    await choose();
    await click(q('[data-slot="csv-confirm"]'));
    await click(q('[data-slot="csv-confirm"]'));
    await click(button('Close'));
    await setValue(q('[data-slot="csv-mode"]'), 'upsert');
    expect(dialog()).not.toBeNull();
    expect(q('[data-slot="csv-confirm"]')?.getAttribute('aria-disabled')).toBe('true');
    expect(q('[data-slot="csv-confirm"]')?.hasAttribute('disabled')).toBe(false);
    expect(runs()).toHaveLength(1);
    expect(imports).toHaveBeenCalledTimes(2);
    await act(async () => run.resolve(check(3, { dryRun: false })));
    await click(button('Close'));
    expect(dialog()).toBeNull();
  });

  it.each(['too_many_rows', 'too_large'])(
    'offers a file the check refuses with %s without a check',
    async (code) => {
      imports.mockRejectedValue(invalid(code));
      await open();
      await choose();
      expect(alerts()).toEqual(['This file is too large to be checked first.']);
      expect(text()).toContain('wrong rows are only listed afterwards');
      expect(q('[data-slot="csv-retry"]')).toBeNull();
      await click(q('[data-slot="csv-unchecked"]'));
      await wait(10);
      expect(fake.jobs.start).toHaveBeenCalledTimes(1);
      expect(runs()).toHaveLength(0);
    },
  );

  it.each([
    ['too_large', 'The file is larger than 5 MB.'],
    ['too_many_rows', 'This workspace allows fewer rows in one import than the file has.'],
  ])('takes %s at the start as final', async (code, sentence) => {
    imports.mockRejectedValue(invalid('too_many_rows'));
    fake.jobs.start.mockRejectedValue(invalid(code));
    await open();
    await choose();
    await click(q('[data-slot="csv-unchecked"]'));
    await wait(10);
    expect(alerts()).toEqual([sentence]);
    expect(q('[data-slot="csv-unchecked"]')).toBeNull();
  });

  it('an import that was not started can be tried again with the same file, unasked', async () => {
    imports.mockResolvedValue(check(300));
    fake.jobs.start.mockRejectedValueOnce(refused('IMPORT_NOT_STARTED'));
    await open();
    await choose();
    await confirm();
    expect(alerts()).toEqual(['The import was not started. Try again.']);
    await confirm();
    expect(fake.jobs.start).toHaveBeenCalledTimes(2);
    expect(fake.jobs.start.mock.calls[1]).toEqual(fake.jobs.start.mock.calls[0]);
    expect(q('[data-slot="csv-job"]')).not.toBeNull();
  });

  it('keeps the offer after a start that may succeed later, and has none without jobs', async () => {
    imports.mockRejectedValue(invalid('too_many_rows'));
    fake.jobs.start.mockRejectedValueOnce(refused('RATE_LIMITED'));
    await open();
    await choose();
    await click(q('[data-slot="csv-unchecked"]'));
    await wait(10);
    expect(q('[data-slot="csv-unchecked"]')).not.toBeNull();
    view.unmount();
    view = mount();
    await open({ jobs: false });
    await choose();
    expect(alerts()).toEqual(['This file is too large to be checked first.']);
    expect(q('[data-slot="csv-unchecked"]')).toBeNull();
  });
});

describe('import dialog: an import without a clear answer', () => {
  const UNKNOWN =
    'No clear answer arrived, so it is not known whether rows were written. Look at the list before you import this file again.';
  /** The check answers `rows`; the import itself fails with `error`. */
  const failing = (error: unknown, rows = 3) =>
    imports.mockImplementation(async (r) => {
      if (!r.dryRun) throw error;
      return check(rows);
    });

  it('says so, and asks once before it sends the same file again', async () => {
    failing(refused('UNKNOWN'));
    await open();
    await choose();
    await confirm();
    expect(alerts()).toEqual([UNKNOWN]);
    expect(text()).not.toContain('nothing is saved yet');
    expect(runs()).toHaveLength(1);

    await confirm();
    expect(runs()).toHaveLength(1);
    expect(q('[data-slot="csv-again-ask"]')?.textContent).toContain('twice');
    expect(document.activeElement).toBe(button('Cancel'));
    await click(button('Cancel'));
    expect(q('[data-slot="csv-again-ask"]')).toBeNull();
    expect(document.activeElement).toBe(q('[data-slot="csv-confirm"]'));
    expect(runs()).toHaveLength(1);

    imports.mockImplementation(async (r) => check(3, { dryRun: r.dryRun }));
    await confirm();
    await click(q('[data-slot="csv-again-yes"]'));
    await wait(10);
    expect(runs()).toHaveLength(2);
    expect(q('[data-slot="csv-report"]')?.getAttribute('data-dry-run')).toBe('false');
    expect(alerts()).toEqual([]);
  });

  it('still asks after a change of the mode and for the same file chosen again, not for another', async () => {
    failing(refused('UNKNOWN'));
    await open();
    await choose('same');
    await confirm();
    await setValue(q('[data-slot="csv-mode"]'), 'upsert');
    await wait(10);
    await confirm();
    expect(q('[data-slot="csv-again-ask"]')).not.toBeNull();
    await choose('same');
    expect(q('[data-slot="csv-again-ask"]')).toBeNull();
    await confirm();
    expect(q('[data-slot="csv-again-ask"]')).not.toBeNull();
    expect(runs()).toHaveLength(1);
    await choose('another');
    await confirm();
    expect(runs()).toHaveLength(2);
  });

  it.each(['INTERNAL_SERVER_ERROR', 'SERVICE_UNAVAILABLE', 'TENANT_BUSY', 'GATEWAY_TIMEOUT'])(
    'holds for %s too: rows are written one by one',
    async (code) => {
      failing(refused(code));
      await open();
      await choose();
      await confirm();
      expect(alerts()).toEqual([UNKNOWN]);
      await confirm();
      expect(runs()).toHaveLength(1);
    },
  );

  it('sends again at once after a refusal, which is an answer', async () => {
    failing(refused('RATE_LIMITED'));
    await open();
    await choose();
    await confirm();
    expect(alerts()).toEqual(['Too many requests: try again in a few seconds.']);
    await confirm();
    expect(q('[data-slot="csv-again-ask"]')).toBeNull();
    expect(runs()).toHaveLength(2);
  });

  it('takes a refused start of a job as an answer: it writes all or nothing', async () => {
    imports.mockRejectedValue(invalid('too_many_rows'));
    fake.jobs.start.mockRejectedValue(refused('TENANT_BUSY'));
    await open();
    await choose();
    await click(q('[data-slot="csv-unchecked"]'));
    await wait(10);
    expect(alerts()).not.toContain(UNKNOWN);
    await click(q('[data-slot="csv-unchecked"]'));
    expect(fake.jobs.start).toHaveBeenCalledTimes(2);
  });

  it('asks also when the start of a job had no answer', async () => {
    imports.mockRejectedValue(invalid('too_many_rows'));
    fake.jobs.start.mockRejectedValue(refused('UNKNOWN'));
    await open();
    await choose();
    await click(q('[data-slot="csv-unchecked"]'));
    await wait(10);
    expect(alerts()).toEqual([UNKNOWN]);
    await click(q('[data-slot="csv-unchecked"]'));
    expect(fake.jobs.start).toHaveBeenCalledTimes(1);
    await click(q('[data-slot="csv-again-yes"]'));
    expect(fake.jobs.start).toHaveBeenCalledTimes(2);
  });
});

it('says for "Update or create by id" that an empty cell clears the stored value', async () => {
  const HELP = 'An empty cell clears the stored value.';
  await open();
  const mode = q('[data-slot="csv-mode"]') as HTMLSelectElement;
  expect(text()).not.toContain(HELP);
  expect(mode.getAttribute('aria-describedby')).toBeNull();
  await setValue(mode, 'upsert');
  const described = document.getElementById(mode.getAttribute('aria-describedby') ?? '');
  expect(described?.textContent).toContain(HELP);
});

describe('import dialog: refusals of the start', () => {
  it.each([
    [invalid('duplicate_column', 'csv.header.x_title'), 'The column x_title is listed twice.'],
    [invalid('unknown_column', 'csv.header.nope'), 'The column nope is not known.'],
    [
      refused('VALIDATION', [
        { path: 'csv.header.x_title', code: 'duplicate_column' },
        { path: 'csv.header.x_title', code: 'duplicate_column' },
      ]),
      'The column x_title is listed twice.',
    ],
    [
      refused('PAYLOAD_TOO_LARGE'),
      'This file is too large to be sent. Split it into smaller files.',
    ],
    [refused('QUOTA_EXCEEDED'), 'This workspace has reached its record limit.'],
    [refused('FORBIDDEN'), 'You may not import into this list.'],
    [refused('RATE_LIMITED'), 'Too many requests: try again in a few seconds.'],
    [refused('IMPORT_RUNNING'), 'An import into this list is already running.'],
    [refused('IMPORT_NOT_STARTED'), 'The import was not started. Try again.'],
    [refused('INTERNAL_SERVER_ERROR'), 'The file could not be processed.'],
    [invalid('brand_new'), 'The file could not be processed.'],
  ])('says %o', async (error, sentence) => {
    imports.mockResolvedValue(check(300));
    fake.jobs.start.mockRejectedValue(error);
    await open();
    await setValue(q('[data-slot="csv-mode"]'), 'upsert');
    await choose();
    await confirm();
    expect(alerts()).toEqual([sentence]);
    expect((q('[data-slot="csv-mode"]') as HTMLSelectElement).value).toBe('upsert');
    expect(q('[data-slot="csv-counts"]')).not.toBeNull();
    expect(q('[data-slot="csv-confirm"]')).not.toBeNull();
  });
});

describe('import dialog: a job', () => {
  it('shows only the rows done and failed until it is done', async () => {
    await openJob({ status: 'queued' });
    expect(text()).toContain('Waiting to start');
    expect(q('[data-slot="progress-text"]')?.textContent).toBe('0 of 1,000 rows');
    expect(text()).toContain('You can close this window. The import goes on');
    await fake.set(jobOf({ status: 'running', done: 412, failed: 3, created: 409 }));
    expect(q('[data-slot="progress-text"]')?.textContent).toBe('412 of 1,000 rows');
    expect(q('[data-slot="progress-track"]')?.getAttribute('aria-valuetext')).toBe(
      '412 of 1,000 rows',
    );
    expect(q('[data-slot="csv-failed"]')?.textContent).toBe('3 with problems');
    expect(text()).not.toMatch(/created|updated|409|Waiting/);
    expect(q('[data-slot="csv-unreachable"]')).toBeNull();
    const bar = q('[data-slot="progress-track"]');
    expect(bar?.getAttribute('role')).toBe('progressbar');
    expect(bar?.getAttribute('aria-valuenow')).toBe('412');
    await fake.set(jobOf({ status: 'running', done: 412, unreachable: true }));
    expect(q('[data-slot="csv-unreachable"]')?.textContent).toBe(
      'The progress cannot be read at the moment. The import goes on.',
    );
  });

  it('announces the progress at 25, 50, 75 % and at the end, not at every read', async () => {
    await openJob({ status: 'running' });
    const region = q('[data-slot="csv-announce"]') as HTMLElement;
    expect(region.getAttribute('role')).toBe('status');
    const heard: string[] = [];
    for (const done of [0, 100, 249, 250, 300, 499, 500, 760, 990, 1000]) {
      await fake.set(jobOf({ status: 'running', done }));
      heard.push(announced() as string);
    }
    expect([...new Set(heard)]).toEqual([
      '',
      'Import 25 % done.',
      'Import 50 % done.',
      'Import 75 % done.',
    ]);
    await fake.set(jobOf({ status: 'done', done: 1000, created: 998, failed: 2 }));
    expect(announced()).toBe('Import finished.');
    expect(q('[data-slot="csv-announce"]')).toBe(region);
  });

  it('shows the result of a done job with its errors, and starts over', async () => {
    await openJob({
      status: 'done',
      done: 1000,
      created: 990,
      updated: 8,
      failed: 2,
      errors: [{ row: 17, field: 'x_quantity', message: 'invalid_type' }],
    });
    expect(q('[data-slot="csv-report"]')?.getAttribute('data-dry-run')).toBe('false');
    expect(q('[data-slot="csv-counts"]')?.textContent).toBe(
      '1,000 rows: 990 created, 8 updated, 2 with problems.',
    );
    expect(q('[data-slot="progress-text"]')?.textContent).toBe('1,000 of 1,000 rows');
    expect(q('tr[data-row="17"]')).not.toBeNull();
    expect(q('[data-slot="csv-cancel"]')).toBeNull();
    await click(q('[data-slot="csv-another"]'));
    expect(fake.jobs.dismiss).toHaveBeenCalledWith(TYPE);
    expect(q('[data-slot="csv-job"]')).toBeNull();
    expect(q('[data-slot="csv-file"]')).not.toBeNull();
  });

  it('asks once before it cancels, names no number of written rows, and gives back focus', async () => {
    await openJob({ status: 'running', done: 412 });
    await click(q('[data-slot="csv-cancel"]'));
    expect(q('[data-slot="csv-cancel-ask"]')?.textContent).toContain('Rows already written stay.');
    expect(q('[data-slot="csv-cancel-ask"]')?.textContent).not.toMatch(/\d/);
    expect(document.activeElement).toBe(button('Keep importing'));
    await click(button('Keep importing'));
    expect(fake.jobs.cancel).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(q('[data-slot="csv-cancel"]'));
    const answer = deferred<void>();
    fake.jobs.cancel.mockReturnValue(answer.promise);
    await click(q('[data-slot="csv-cancel"]'));
    await click(q('[data-slot="csv-cancel-yes"]'));
    await click(q('[data-slot="csv-cancel-yes"]'));
    expect(fake.jobs.cancel).toHaveBeenCalledTimes(1);
    expect(q('[data-slot="csv-cancel-yes"]')?.getAttribute('aria-disabled')).toBe('true');
    await act(async () => answer.resolve());
    await fake.set(jobOf({ status: 'cancelled', done: 500, failed: 1, created: 499 }));
    expect(text()).toContain('The import was cancelled. Rows already written stay.');
    expect(q('[data-slot="progress-text"]')?.textContent).toBe('500 of 1,000 rows');
    expect(q('[data-slot="csv-failed"]')?.textContent).toBe('1 with problems');
    expect(text()).not.toMatch(/created|updated|499/);
    expect(announced()).toBe('The import was cancelled. Rows already written stay.');
    expect(q('[data-slot="csv-report"]')).toBeNull();
  });

  it('says when the cancel was refused', async () => {
    fake.jobs.cancel.mockRejectedValue(refused('RATE_LIMITED'));
    await openJob({ status: 'running' });
    await click(q('[data-slot="csv-cancel"]'));
    await click(q('[data-slot="csv-cancel-yes"]'));
    await wait(10);
    expect(alerts()[0]).toContain('The import could not be cancelled.');
    expect(alerts()[0]).toContain('Too many requests');
    expect(q('[data-slot="csv-cancel"]')).not.toBeNull();
  });

  it.each([
    ['no_access', 0, null, 'You no longer have access to this list.'],
    ['quota_exceeded', 702, null, 'The rows taken until then stay; the others were not imported.'],
    ['not_found', 1, null, 'This list no longer exists.'],
    ['not_found', 0, null, 'This list no longer exists.'],
    ['forbidden', 1, null, 'You may no longer import into this list.'],
    ['match_unavailable', 1, null, 'records cannot be found by the match field'],
    ['rows_missing', 702, null, 'The remaining rows of the file are no longer stored.'],
    ['match_unusable', 1, null, 'The match field cannot be used.'],
    ['match_not_indexed', 1, null, 'because it is not indexed'],
    ['duplicate_column', 1, 'x_title', 'The column x_title is listed twice.'],
    ['unknown_column', 1, 'gone', 'The column gone is not known.'],
    // The server names no column that the importer may not see any more.
    ['duplicate_column', 1, null, 'A column of the file is listed twice.'],
    ['unknown_column', 1, null, 'A column of the file is not known, or you may no longer see it.'],
  ])(
    'shows %s (row %i) as the reason of the whole import',
    async (message, row, field, sentence) => {
      await openJob({
        status: 'failed',
        done: 40,
        failed: 2,
        errors: [
          { row: 12, field: 'x_quantity', message: 'invalid_type' },
          { row, field, message },
        ],
      });
      expect(alerts()).toHaveLength(1);
      expect(alerts()[0]).toContain(sentence);
      expect(alerts()[0]).not.toContain(String(row));
      expect(all('[data-slot="csv-errors"] tr[data-row]').map((tr) => tr.dataset.row)).toEqual([
        '12',
      ]);
      expect(text()).toContain('The import failed.');
      expect(text()).not.toMatch(/created|updated/);
    },
  );

  it('names every refused column of the whole import, each once', async () => {
    const twice = { row: 1, field: 'x_title', message: 'duplicate_column' };
    const errors = [twice, twice, { row: 1, field: 'gone', message: 'unknown_column' }];
    await openJob({ status: 'failed', failed: 1, errors });
    expect(all('[data-slot="csv-job"] [role="alert"] p').map((p) => p.textContent)).toEqual([
      'The column x_title is listed twice.',
      'The column gone is not known.',
    ]);
    expect(q('[data-slot="csv-errors"]')).toBeNull();
  });

  it('keeps not_found and forbidden of a row in the table, and has a general reason', async () => {
    await openJob({
      status: 'failed',
      errors: [
        { row: 2, field: null, message: 'not_found' },
        { row: 3, field: null, message: 'forbidden' },
      ],
    });
    expect(alerts()).toEqual(['The import did not finish.']);
    expect(all('[data-slot="csv-errors"] tr[data-row]')).toHaveLength(2);
    // The box that scrolls is a named region that takes the focus.
    const region = q('[data-slot="csv-errors"]')?.closest('section');
    expect(region?.getAttribute('aria-label')).toBe('Rows with problems');
    expect(region?.getAttribute('tabindex')).toBe('0');
  });
});

describe('import dialog and the toolbar button', () => {
  it('goes on when closed, and the button tells how far it is', async () => {
    await show();
    expect(opener().textContent).toBe('Import');
    opener().focus();
    await click(opener());
    expect(dialog()).not.toBeNull();
    await fake.set(jobOf({ status: 'running', done: 412 }));
    await click(button('Close'));
    await wait(10);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener());
    expect(fake.jobs.dismiss).not.toHaveBeenCalled();
    expect(fake.jobs.cancel).not.toHaveBeenCalled();
    expect(opener().textContent).toBe('Import running, 41 %');
    await click(opener());
    expect(q('[data-slot="progress-text"]')?.textContent).toBe('412 of 1,000 rows');
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    await wait(10);
    expect(dialog()).toBeNull();
    await fake.set(jobOf({ status: 'done', done: 1000, created: 1000 }));
    expect(opener().textContent).toBe('Import finished');
    await click(opener());
    expect(opener().textContent).toBe('Import');
    await click(button('Close'));
    await wait(10);
    expect(fake.jobs.dismiss).toHaveBeenCalledWith(TYPE);
    expect(opener().textContent).toBe('Import');
    expect(document.activeElement).toBe(opener());
    await click(opener());
    expect(q('[data-slot="csv-file"]')).not.toBeNull();
  });
});

describe('export: what the toolbar says of the file', () => {
  const said = () => q('[data-slot="csv-exported"]')?.textContent;
  const exportNow = async () => {
    await click(q('[data-slot="csv-export"]'));
    await wait(10);
  };
  const filtered = (value: number) => ({
    v: 1,
    root: { op: 'gt', left: { field: QTY }, right: { value } },
  });

  it('says the rows, the time of the data and that more exist, until the next export', async () => {
    const asOf = '2030-05-04T10:30:00.000Z';
    exported.mockResolvedValue({ csv: 'id\r\n', rows: 50000, truncated: true, asOf });
    await show();
    expect(said()).toBe('');
    await exportNow();
    expect(said()).toContain('50,000 rows');
    expect(said()).toContain(`Data as of ${formatDateTime(asOf, 'en')}`);
    expect(said()).toContain('The file holds only the first rows.');
    exported.mockResolvedValue({ csv: 'id\r\n', rows: 1, truncated: false });
    await exportNow();
    expect(said()).toBe('1 row');
  });

  it('forgets it when the filter changes, also for an export still under way', async () => {
    exported.mockResolvedValue({ csv: 'id\r\n', rows: 3, truncated: false });
    await show({ filter: filtered(1) });
    await exportNow();
    expect(said()).toBe('3 rows');
    await show({ filter: filtered(2) });
    expect(said()).toBe('');
    await show({ filter: filtered(1) });
    expect(said()).toBe('');
    const slow = deferred<{ csv: string; rows: number; truncated: boolean }>();
    exported.mockReturnValue(slow.promise);
    await exportNow();
    await show({ filter: filtered(2) });
    await act(async () => slow.resolve({ csv: 'id\r\n', rows: 3, truncated: false }));
    expect(said()).toBe('');
  });

  it.each([
    ['FORBIDDEN', 'You may not export this list.'],
    ['RATE_LIMITED', 'Too many requests: try again in a few seconds.'],
    ['UNKNOWN', 'The export could not be made.'],
  ])('says why an export was refused: %s', async (code, sentence) => {
    exported.mockRejectedValue(refused(code));
    await show();
    await exportNow();
    expect(q('[role="alert"]')?.textContent).toBe(sentence);
    expect(said()).toBe('');
  });
});
