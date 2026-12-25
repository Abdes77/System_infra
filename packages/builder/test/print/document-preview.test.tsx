// "Document preview" of the page editor (QU10.7): the draft of a print or e-mail template with a
// record, read through the preview client alone. The preview client stands for the one whose
// requests carry `x-config-preview: 1` (the app makes it, apps/client/src/api.ts), so what is held
// here is that every request of the panel goes through it and that none of them is a change.

import type { ConfigObject, PageBody, ResolvedConfig } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDocument } from '../../../print/src/html/index.ts';
import { headerFooter } from '../../../print/test/fixtures/samples.ts';
import { Builder, type BuilderApi, type PreviewApi } from '../../src/index.tsx';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  AMOUNT,
  byText,
  DEAL,
  EMPTY_TYPE,
  emailPage,
  id,
  memorySource,
  pageObject,
  registry,
  selectPage,
  settle,
  waitFor,
} from '../starters/helpers.tsx';

const RECORD = id(500);

const printPage = (settings: Record<string, unknown> = {}): PageBody => ({
  title: { en: 'Invoice' },
  params: [{ name: 'id', type: 'id', required: true }],
  vars: [],
  feature: 'print.templates',
  root: {
    id: id(920),
    type: 'print.document',
    v: 1,
    settings: { typeId: DEAL, ...settings },
    slots: { header: [], body: [], footer: [] },
  },
});
const INVOICE = id(31);
const MAIL = id(32);

const WRITES = ['records.create', 'records.update', 'records.remove', 'print.render'];

interface Options {
  features?: readonly string[];
  pages?: ConfigObject[];
  /** What `print.preview` does; by default it draws a sheet that names the draft's read. */
  preview?: (read: number) => unknown;
  email?: () => unknown;
  noClient?: boolean;
  /** Refuses the reads of the draft's configuration up to this one. */
  refusedReads?: number;
}

const built = buildDocument(headerFooter);
const sheet = (body: string, more: Record<string, unknown> = {}) => ({
  ...built,
  html: built.html.replace('<body>', () => `<body><p>${body}</p>`),
  title: 'Invoice',
  notices: [],
  strictProblems: [],
  ...more,
});

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  document.body.innerHTML = '';
});

async function open(options: Options = {}) {
  const features = options.features ?? ['core', 'builder', 'print.templates', 'print.emails'];
  const source = memorySource(
    options.pages ?? [
      pageObject(INVOICE, 'invoice', printPage()),
      pageObject(MAIL, 'mail', emailPage()),
    ],
  );
  const calls: string[] = [];
  let previews = 0;
  let reads = 0;
  const log =
    <A extends unknown[], R>(name: string, answer: (...args: A) => R) =>
    async (...args: A): Promise<R> => {
      calls.push(name);
      return answer(...args);
    };
  // The resolved configuration of the draft, as the server answers a preview.
  const resolved = (): ResolvedConfig => {
    const live = source.live();
    return {
      recordTypes: [
        {
          id: DEAL,
          key: 'deal',
          name: { en: 'Deal' },
          pluralName: { en: 'Deals' },
          labelFieldId: id(21),
          fields: [],
        },
        {
          id: EMPTY_TYPE,
          key: 'empty',
          name: { en: 'Empty' },
          pluralName: { en: 'Empties' },
          labelFieldId: id(21),
          fields: [],
        },
      ],
      navigation: [],
      pages: live.flatMap((o) =>
        o.kind === 'page' ? [{ id: o.id, key: o.key, ...(o.body as PageBody) }] : [],
      ),
      roles: [],
      heldRoleIds: [],
      grants: {},
    } as unknown as ResolvedConfig;
  };
  const previewApi = {
    me: {
      get: log('me.get', () => ({
        user: { id: 'u', email: 'a@b.c', name: 'A' },
        tenant: { id: 't', name: 'T', subdomain: 't' },
        roles: [],
        grants: {},
        features,
        permissionsVersion: 1,
        configVersion: 1,
        billingAlert: null,
        locked: false,
        support: null,
      })),
    },
    config: {
      resolved: log('config.resolved', () => {
        reads += 1;
        if (reads <= (options.refusedReads ?? 0)) throw new Error('secret server text');
        return { version: 1, config: resolved() };
      }),
    },
    records: {
      list: log('records.list', () => ({
        rows: [{ id: RECORD, typeId: DEAL, version: 1, values: {} }],
        nextCursor: null,
      })),
      get: log('records.get', () => null),
      labels: log('records.labels', () => ({ [RECORD]: 'Big deal' })),
      create: log('records.create', () => null),
      update: log('records.update', () => null),
      remove: log('records.remove', () => null),
    },
    print: {
      templates: log('print.templates', () => ({ templates: [] })),
      preview: log('print.preview', () => {
        previews += 1;
        return (options.preview ?? ((n: number) => sheet(`Draft sheet ${n}`)))(previews);
      }),
      emailPreview: log(
        'print.emailPreview',
        options.email ?? (() => ({ subject: 'About Big deal', html: '<p>x</p>', text: 'Hello' })),
      ),
      render: log('print.render', () => ({ outputId: id(1) })),
      outputGet: log('print.outputGet', () => null),
      outputDownload: log('print.outputDownload', () => null),
    },
  } as unknown as PreviewApi;
  const ownCalls: string[] = [];
  const api = {
    me: { get: async () => ({ features }) },
    builder: {},
    print: new Proxy({}, { get: (_, key) => () => ownCalls.push(`print.${String(key)}`) }),
  } as unknown as BuilderApi;
  view = mount();
  await view.render(
    <Builder
      api={api}
      registry={registry}
      source={source}
      {...(options.noClient ? {} : { previewApi })}
    />,
  );
  await settle();
  return { host: view.host, source, calls, ownCalls };
}

const panel = (host: HTMLElement) =>
  host.querySelector<HTMLElement>('[data-slot="document-preview-panel"]');
const toggle = (host: HTMLElement) =>
  panel(host)?.querySelector<HTMLButtonElement>(':scope > button');
const frames = (host: HTMLElement) =>
  [...(panel(host)?.querySelectorAll('iframe') ?? [])].map((f) => f.getAttribute('srcdoc') ?? '');
const has = (host: HTMLElement, text: string) => panel(host)?.textContent?.includes(text) === true;

async function show(host: HTMLElement, title = 'Invoice') {
  await selectPage(host, title);
  await waitFor(() => panel(host) !== null);
  await click(toggle(host));
  await settle();
}

const search = (host: HTMLElement) =>
  panel(host)?.querySelector<HTMLInputElement>('input[role="combobox"]');

async function pick(host: HTMLElement) {
  await waitFor(() => !!search(host));
  await click(search(host));
  await waitFor(() => !!panel(host)?.querySelector('[role="option"]'));
  await click(panel(host)?.querySelector('[role="option"]'));
  await settle();
}

describe('"Document preview"', () => {
  it('is closed at first and asks nothing', async () => {
    const { host, calls } = await open();
    await selectPage(host, 'Invoice');
    await waitFor(() => panel(host) !== null);
    expect(toggle(host)?.textContent).toBe('Show the document');
    expect(toggle(host)?.getAttribute('aria-expanded')).toBe('false');
    expect(calls).toEqual([]);
  });

  it('is not there for a page that is no template', async () => {
    const { host } = await open();
    await selectPage(host, 'Home');
    await settle(200);
    expect(panel(host)).toBeNull();
  });

  it('draws the draft, not the published page, with the chosen record', async () => {
    const { host, calls, ownCalls } = await open();
    await show(host);
    await waitFor(() => !!search(host));
    expect(has(host, 'Choose a record')).toBe(true);
    await pick(host);
    await waitFor(() => frames(host).some((f) => f.includes('Draft sheet 1')));
    expect(has(host, 'A PDF is made from the published page.')).toBe(true);
    expect(byText(panel(host) as HTMLElement, 'button', 'Download PDF')).toBeUndefined();
    // Through the preview client alone, and no change among the requests.
    expect(calls).toContain('config.resolved');
    expect(calls).toContain('print.preview');
    expect(calls.filter((c) => WRITES.includes(c))).toEqual([]);
    expect(ownCalls).toEqual([]);
  });

  it('reads again after an edit, keeping the sheet until the new one is there', async () => {
    let release: (() => void) | undefined;
    const { host, source, calls } = await open({
      preview: (n) =>
        n === 1
          ? sheet('First sheet')
          : new Promise((done) => {
              release = () => done(sheet('Second sheet'));
            }),
    });
    await show(host);
    await pick(host);
    await waitFor(() => frames(host).some((f) => f.includes('First sheet')));
    const reads = calls.filter((c) => c === 'config.resolved').length;
    // The title of the page is an edit of the draft like any other.
    const title = [...host.querySelectorAll<HTMLInputElement>('[data-slot="page-settings"] input')];
    await setValue(title[0], 'Invoice 2');
    await waitFor(() => source.calls.length > 0 && release !== undefined);
    expect(calls.filter((c) => c === 'config.resolved').length).toBeGreaterThan(reads);
    expect(frames(host).some((f) => f.includes('First sheet'))).toBe(true);
    await act(async () => release?.());
    await waitFor(() => frames(host).some((f) => f.includes('Second sheet')));
  });

  it('says that a record which is not theirs cannot be shown, and hints at nothing', async () => {
    const { host } = await open({
      preview: () => {
        throw Object.assign(new Error('secret server text'), { code: 'NOT_FOUND' });
      },
    });
    await show(host);
    await pick(host);
    await waitFor(() => has(host, 'not available'));
    expect(has(host, 'secret server text')).toBe(false);
    expect(frames(host)).toEqual([]);
  });

  it('offers another try for a preview that was refused', async () => {
    const { host } = await open({
      preview: (n) => {
        if (n === 1) throw Object.assign(new Error('secret'), { code: 'UNKNOWN' });
        return sheet('Second try');
      },
    });
    await show(host);
    await pick(host);
    await waitFor(() => !!byText(panel(host) as HTMLElement, 'button', 'Try again'));
    expect(has(host, 'secret')).toBe(false);
    await click(byText(panel(host) as HTMLElement, 'button', 'Try again'));
    await waitFor(() => frames(host).some((f) => f.includes('Second try')));
  });

  it('offers another try when the draft could not be read, and keeps the focus', async () => {
    const { host } = await open({ refusedReads: 1 });
    await show(host);
    await waitFor(() => has(host, 'The draft could not be read.'));
    expect(has(host, 'secret server text')).toBe(false);
    const again = byText(panel(host) as HTMLElement, 'button', 'Try again');
    again?.focus();
    await click(again);
    await waitFor(() => !!search(host));
    expect(panel(host)?.contains(document.activeElement)).toBe(true);
  });

  it('asks nothing for a page whose settings are not valid', async () => {
    const broken = printPage({ paper: 'nonsense' });
    const { host, calls } = await open({ pages: [pageObject(INVOICE, 'invoice', broken)] });
    await show(host);
    expect(has(host, 'The draft has settings that are not valid.')).toBe(true);
    expect(calls).toEqual([]);
  });

  it('asks nothing while a block in the page has settings that are not valid', async () => {
    const page = printPage();
    page.root.slots = {
      header: [],
      body: [{ id: id(921), type: 'text', v: 1, settings: { text: 5 } }],
      footer: [],
    };
    const { host, calls } = await open({ pages: [pageObject(INVOICE, 'invoice', page)] });
    await show(host);
    expect(has(host, 'The draft has settings that are not valid.')).toBe(true);
    expect(calls).toEqual([]);
  });

  it('keeps the chosen record while an edit is not valid for a moment', async () => {
    const { host, calls } = await open();
    await show(host);
    await pick(host);
    await waitFor(() => frames(host).some((f) => f.includes('Draft sheet')));
    const title = () =>
      host.querySelector<HTMLInputElement>('[data-slot="page-settings"] input') as HTMLInputElement;
    await setValue(title(), '');
    await waitFor(() => has(host, 'The draft has settings that are not valid.'));
    const previews = calls.filter((c) => c === 'print.preview').length;
    await setValue(title(), 'Invoice 3');
    await waitFor(() => frames(host).some((f) => f.includes('Draft sheet')));
    expect(calls.filter((c) => c === 'print.preview').length).toBeGreaterThan(previews);
    expect(search(host)?.value).toBe('Big deal');
  });

  it('forgets the chosen record when the template gets another record type', async () => {
    const { host, source, calls } = await open();
    await show(host);
    await pick(host);
    await waitFor(() => frames(host).length > 0);
    const previews = calls.filter((c) => c === 'print.preview').length;
    const type = [...host.querySelectorAll('select')].find((select) =>
      select.querySelector(`option[value="${EMPTY_TYPE}"]`),
    );
    await setValue(type, EMPTY_TYPE);
    await waitFor(() => source.calls.length > 0 && has(host, 'Choose a record'));
    expect(search(host)?.value).toBe('');
    expect(frames(host)).toEqual([]);
    expect(calls.filter((c) => c === 'print.preview')).toHaveLength(previews);
  });

  it('never keeps a first sheet that was asked for before an edit', async () => {
    let answerFirst: (() => void) | undefined;
    const { host, source } = await open({
      preview: (n) =>
        n === 1
          ? new Promise((done) => {
              answerFirst = () => done(sheet('Before the edit'));
            })
          : sheet('After the edit'),
    });
    await show(host);
    await pick(host);
    await waitFor(() => answerFirst !== undefined);
    const title = host.querySelector<HTMLInputElement>('[data-slot="page-settings"] input');
    await setValue(title, 'Invoice 2');
    await waitFor(() => source.calls.length > 0);
    await settle(200);
    await act(async () => answerFirst?.());
    await waitFor(() => frames(host).some((f) => f.includes('After the edit')));
    expect(frames(host).some((f) => f.includes('Before the edit'))).toBe(false);
  });

  it('asks nothing without a preview client', async () => {
    const { host, calls } = await open({ noClient: true });
    await show(host);
    expect(has(host, 'There is no preview here.')).toBe(true);
    expect(calls).toEqual([]);
  });

  it.each([
    ['their names', [AMOUNT, id(23)], 'would be refused: Amount, Field 3'],
    ['their number', [AMOUNT, id(999)], 'would be refused: 2 fields'],
  ])('names the fields hidden from a legal document by %s', async (_, hidden, said) => {
    const { host, calls } = await open({
      pages: [pageObject(INVOICE, 'invoice', printPage({ legal: true }))],
      preview: () => sheet('Legal', { strictProblems: hidden }),
    });
    await show(host);
    await pick(host);
    await waitFor(() => has(host, said));
    // The same read as the sheet's.
    expect(calls.filter((c) => c === 'print.preview')).toHaveLength(1);
  });

  it('is not offered for a print template without print.templates', async () => {
    const { host, calls } = await open({ features: ['core', 'builder', 'print.emails'] });
    await selectPage(host, 'Invoice');
    await settle(200);
    expect(panel(host)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('draws the e-mail of a template without a record type at once', async () => {
    const page = emailPage();
    const { typeId: _, ...settings } = page.root.settings as Record<string, unknown>;
    const untyped: PageBody = {
      ...page,
      params: [],
      root: { ...page.root, settings: settings as PageBody['root']['settings'] },
    };
    const { host, calls } = await open({
      features: ['core', 'builder', 'print.emails'],
      pages: [pageObject(MAIL, 'mail', untyped)],
    });
    await show(host, 'Mail');
    await waitFor(() => has(host, 'About Big deal'));
    expect(search(host)).toBeNull();
    expect(has(host, 'A PDF is made')).toBe(false);
    expect(calls).not.toContain('print.preview');
    expect(calls.filter((c) => WRITES.includes(c))).toEqual([]);
  });

  it('stands under the visual editor too', async () => {
    const { host } = await open({
      features: ['core', 'builder', 'print.templates', 'editor.visual'],
    });
    await selectPage(host, 'Invoice');
    await click(host.querySelector('[data-mode="visual"]'));
    await waitFor(
      () => !!host.querySelector('[data-slot="visual-editor"]') && panel(host) !== null,
    );
    expect(host.querySelectorAll('[data-slot="document-preview-panel"]')).toHaveLength(1);
  });
});
