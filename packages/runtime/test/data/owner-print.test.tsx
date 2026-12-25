// Two people of one workspace in one browser, for the printing of the data layer (step TUI10S06d,
// review; `owner.test.tsx` has the records): the keys of `print.*` name the tenant alone, so once
// `me.get` names somebody else, nothing the first was given may be held or shown: the document, the
// e-mail, the template titles, a made file. An answer or a download link that comes late is dropped,
// and a refusal of the first is not the second's.
import { useEmailTemplates, useOutputs, usePrint } from '@erp/blocks';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import {
  deferred,
  FakeApiError,
  fakeApi,
  fakePrintApi,
  flush,
  meOf,
  printOutput,
} from './helpers.tsx';

const FEATURES = ['core', 'print.templates', 'print.emails', 'reports.export'];
const meAs = (user: string) => ({ ...meOf({ user }), features: FEATURES });

type Print = NonNullable<ReturnType<typeof usePrint>>;
type Outputs = NonNullable<ReturnType<typeof useOutputs>>;
let shown = '';
let codes: (string | undefined)[] = [];
let outputs: Outputs;
function Reader() {
  const print = usePrint() as Print;
  outputs = useOutputs() as Outputs;
  const doc = print.usePreview({ pageId: 'sheet', recordId: 'r1' });
  const mail = useEmailTemplates()?.useEmailPreview({ pageId: 'mail', recordId: 'r1' });
  const { templates } = print.useTemplates('deal');
  const file = outputs.useOutput('o1');
  shown = JSON.stringify([doc.doc, mail?.email, templates, file.output]);
  codes = [doc.error?.code, mail?.error?.code, file.error?.code];
  return null;
}

let root: Root;

let cache = createRuntimeQueryClient();
beforeEach(() => {
  vi.useFakeTimers();
  cache = createRuntimeQueryClient();
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const print = fakePrintApi;
type Fake = ReturnType<typeof print>;
const READS = ['preview', 'emailPreview', 'templates', 'outputGet'] as const;
/** What each of the four reads answers `who`. */
const answerOf = (read: (typeof READS)[number], who: string): unknown =>
  ({
    preview: { title: `Sheet of ${who}`, html: '<p>x</p>' },
    emailPreview: { subject: `Mail of ${who}`, html: '<p>x</p>', text: 'x' },
    templates: { templates: [{ pageId: 'sheet', title: `Template of ${who}` }] },
    outputGet: { ...printOutput('o1', 'done'), title: `File of ${who}` },
  })[read];
const answers = (fake: Fake, answer: (read: (typeof READS)[number]) => Promise<unknown>) => {
  for (const read of READS) {
    (fake[read] as ReturnType<typeof vi.fn>).mockImplementation(() => answer(read));
  }
};

async function mount(fake: Fake, node: ReactNode = <Reader />) {
  const base = fakeApi();
  base.me.mockImplementation(async () => meAs('u1'));
  const api = {
    ...base.api,
    print: fake.print,
    reports: { export: vi.fn() },
  } as unknown as RuntimeApi;
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={cache}>
        {node}
      </RuntimeDataProvider>,
    );
  });
  await flush();
  /** The second is signed in now, and the page learns it. */
  return async () => {
    base.me.mockImplementation(async () => meAs('u2'));
    await act(async () => cache.setQueryData(['me'], meAs('u2')));
    await flush();
  };
}
const held = () =>
  JSON.stringify(
    cache
      .getQueryCache()
      .getAll()
      .map((q) => q.state.data ?? null),
  );
const WORDS = ['Sheet of', 'Mail of', 'Template of', 'File of'];

describe('another user on the same browser', () => {
  it('is shown nothing of what the first was given, while their own answers are on the way', async () => {
    const fake = print();
    answers(fake, async (read) => answerOf(read, 'first'));
    const second = await mount(fake);
    for (const word of WORDS) expect(shown).toContain(`${word} first`);
    answers(fake, () => new Promise(() => {}));
    await second();
    expect(shown).toBe('[null,null,[],null]');
    expect(held()).not.toContain('first');
  });

  it('gets no answer to the first that comes late', async () => {
    const fake = print();
    const late = Object.fromEntries(READS.map((read) => [read, deferred<unknown>()]));
    answers(fake, (read) => late[read]?.promise as Promise<unknown>);
    const second = await mount(fake);
    answers(fake, async (read) => answerOf(read, 'second'));
    await second();
    await act(async () => {
      for (const read of READS) late[read]?.resolve(answerOf(read, 'first'));
    });
    await flush();
    for (const word of WORDS) expect(shown).toContain(`${word} second`);
    expect(shown + held()).not.toContain('first');
  });

  it('is told their own failure, not the refusal of the first', async () => {
    const fake = print();
    answers(fake, async (read) => answerOf(read, 'first'));
    const second = await mount(fake);
    answers(fake, async () => {
      throw new FakeApiError('FORBIDDEN');
    });
    await act(async () => void cache.invalidateQueries({ queryKey: ['print'] }));
    await flush();
    expect(codes).toEqual(['FORBIDDEN', 'FORBIDDEN', 'FORBIDDEN']);
    answers(fake, async () => {
      throw new FakeApiError('INTERNAL_SERVER_ERROR');
    });
    await second();
    expect(codes).toEqual(Array(3).fill('INTERNAL_SERVER_ERROR'));
    expect(shown).toBe('[null,null,[],null]');
  });
});

describe('a download of the first', () => {
  it('does not start once the second is known, though its link was asked for before', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const fake = print();
    const link = deferred<{ url: string; expiresAt: string }>();
    fake.outputDownload.mockImplementation(() => link.promise);
    const second = await mount(fake);
    const ended = outputs.download('o1').catch((error: unknown) => error);
    await second();
    link.resolve({ url: 'https://files.example.test/o1.pdf', expiresAt: '2026-01-01T00:01:00Z' });
    expect(await ended).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(assign).not.toHaveBeenCalled();
  });

  it('is not asked for in the name of the second, who downloads their own', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const fake = print();
    const second = await mount(fake);
    const { download } = outputs;
    await second();
    await expect(download('o1')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(fake.outputDownload).not.toHaveBeenCalled();
    await outputs.download('o2');
    expect(assign.mock.calls).toEqual([['https://files.example.test/o2.pdf']]);
  });
});
