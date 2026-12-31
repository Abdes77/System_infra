// What stands on the screen after a refusal (step TUI10S06d, point 7). `NOT_FOUND` and `FORBIDDEN`
// say that the person may not read the record or template now, so what an earlier read brought is
// hidden until a read succeeds: a read that fails otherwise after it (the server is away, no
// network) shows it to nobody. Any other failure keeps what stands. Through the real provider, for
// the four reads of `data/print.ts`: the document, the e-mail (`BlockRuntime.emails`, and the member
// of `print`, which gives no error), the template titles and a made file; and through the two
// components that draw the first two.
import { type BlockDataError, useEmailTemplates, useOutputs, usePrint } from '@erp/blocks';
import { DocumentPreview, EmailPreview } from '@erp/blocks/document';
import { I18nextProvider, initI18n } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../src/index.ts';
import { FakeApiError, fakeApi, fakePrintApi, flush, meOf, printOutput } from './data/helpers.tsx';

const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => ({}) }),
});

// The members of `print` are loaded when something first uses one (`data/print.ts`), which takes the
// machine's time and not the test's clock: they are here before the first test begins.
await import('../src/data/print/access.ts');

/** The word of every answer, by the id it is about. */
const wordOf = (id: string) => `Secret of ${id}`;
type Fake = ReturnType<typeof fakePrintApi>;
interface Shown {
  status: string;
  /** What the hook gives of an answer, as JSON. */
  given: string;
  error?: BlockDataError | null;
}
interface Way {
  /** The call of the API it reads with. */
  call(fake: Fake): ReturnType<typeof vi.fn>;
  answer(id: string): unknown;
  /** The hook, asked for `id`: a record, a record type or a made file. */
  use(id: string): Shown;
  /** What it gives when nothing may be shown. */
  nothing: string;
  /** False where the hook's shape has no error (its status tells). */
  tells: boolean;
}

const none = () => {
  throw new Error('no member');
};
const mail = (id: string) => ({ subject: wordOf(id), html: '<p>x</p>', text: 'x' });
const WAYS: Record<string, Way> = {
  usePreview: {
    call: (fake) => fake.preview,
    answer: (id) => ({ title: wordOf(id), html: '<p>x</p>' }),
    use(id) {
      const { status, doc, error } = (usePrint() ?? none()).usePreview({
        pageId: 'sheet',
        recordId: id,
      });
      return { status, given: JSON.stringify(doc), error };
    },
    nothing: 'null',
    tells: true,
  },
  'useEmailPreview of emails': {
    call: (fake) => fake.emailPreview,
    answer: mail,
    use(id) {
      const { status, email, error } = (useEmailTemplates() ?? none()).useEmailPreview({
        pageId: 'mail',
        recordId: id,
      });
      return { status, given: JSON.stringify(email), error };
    },
    nothing: 'null',
    tells: true,
  },
  'useEmailPreview of print': {
    call: (fake) => fake.emailPreview,
    answer: mail,
    use(id) {
      const { useEmailPreview = none } = usePrint() ?? none();
      const { status, email } = useEmailPreview({ pageId: 'mail', recordId: id });
      return { status, given: JSON.stringify(email) };
    },
    nothing: 'null',
    tells: false,
  },
  useTemplates: {
    call: (fake) => fake.templates,
    answer: (id) => ({ templates: [{ pageId: 'sheet', title: wordOf(id) }] }),
    use(id) {
      const { status, templates } = (usePrint() ?? none()).useTemplates(id);
      return { status, given: JSON.stringify(templates) };
    },
    nothing: '[]',
    tells: false,
  },
  useOutput: {
    call: (fake) => fake.outputGet,
    answer: (id) => ({ ...printOutput(id, 'done'), title: wordOf(id) }),
    use(id) {
      const { status, output, error } = (useOutputs() ?? none()).useOutput(id);
      return { status, given: JSON.stringify(output), error };
    },
    nothing: 'null',
    tells: true,
  },
};

let unmount: (() => Promise<void>) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.useRealTimers();
});

async function mount(node: ReactNode) {
  const fake = fakePrintApi();
  const base = fakeApi();
  base.me.mockImplementation(async () => ({
    ...meOf(),
    features: ['core', 'print.templates', 'print.emails'],
  }));
  const client: QueryClient = createRuntimeQueryClient();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const show = async () => {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RuntimeDataProvider
            api={{ ...base.api, print: fake.print } as RuntimeApi}
            queryClient={client}
          >
            {node}
          </RuntimeDataProvider>
        </I18nextProvider>,
      );
    });
    await flush();
  };
  unmount = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  /** Every read again, as after the window came back. */
  const again = async () => {
    await act(async () => {
      void client.invalidateQueries({ queryKey: ['print'] });
    });
    await flush();
  };
  return { fake, host, show, again };
}

type Outcome = 'ok' | 'NOT_FOUND' | 'FORBIDDEN' | 'server' | 'network' | 'waits';
const REFUSALS = ['NOT_FOUND', 'FORBIDDEN'] as const;
const FAULTS = ['server', 'network'] as const;
const fail = (outcome: Outcome) => {
  if (outcome === 'network') throw new TypeError('Failed to fetch');
  throw new FakeApiError(outcome === 'server' ? 'INTERNAL_SERVER_ERROR' : outcome);
};

/** The hook `name` shown for the records `a` and `b`; `next` says how each of them is answered. */
async function follow(name: string) {
  const way = WAYS[name] as Way;
  const last: Record<string, Shown> = {};
  const outcome: Record<string, Outcome> = { a: 'ok', b: 'ok' };
  function Probe({ id }: { id: string }) {
    last[id] = way.use(id);
    return null;
  }
  const { fake, show, again } = await mount(
    <>
      <Probe id="a" />
      <Probe id="b" />
    </>,
  );
  way.call(fake).mockImplementation(async (input: Record<string, string>) => {
    const id = (input.recordId ?? input.typeId ?? input.outputId) as string;
    const how = outcome[id] as Outcome;
    if (how === 'waits') return new Promise(() => {});
    return how === 'ok' ? way.answer(id) : fail(how);
  });
  const shows = (id: string) => expect(last[id]?.given, id).toContain(wordOf(id));
  const hides = (id: string, code: string) => {
    expect(last[id]?.given, id).toBe(way.nothing);
    expect(last[id]?.status, id).toBe('error');
    if (way.tells) expect(last[id]?.error?.code, id).toBe(code);
  };
  return {
    shows,
    hides,
    codeOf: (id: string) => last[id]?.error?.code,
    async first(a: Outcome) {
      outcome.a = a;
      await show();
    },
    async next(a: Outcome) {
      outcome.a = a;
      await again();
    },
  };
}

describe.each(Object.keys(WAYS))('%s', (name) => {
  for (const refusal of REFUSALS) {
    for (const fault of FAULTS) {
      it(`stays hidden after ${refusal} when the next read fails (${fault}), and is there again after a success`, async () => {
        const seen = await follow(name);
        await seen.first('ok');
        seen.shows('a');
        await seen.next(refusal);
        seen.hides('a', refusal);
        // However often it fails.
        for (let i = 0; i < 3; i++) {
          await seen.next(fault);
          seen.hides('a', refusal);
          // The refusal of one is not the other's.
          seen.shows('b');
        }
        await seen.next('ok');
        seen.shows('a');
        // The refusal is over: a failure keeps what stands.
        await seen.next(fault);
        seen.shows('a');
      });
    }
  }

  it.each(FAULTS)('keeps what stands when a read fails (%s)', async (fault) => {
    const seen = await follow(name);
    await seen.first('ok');
    await seen.next(fault);
    seen.shows('a');
    if (WAYS[name]?.tells) {
      expect(seen.codeOf('a')).toBe(fault === 'server' ? 'INTERNAL_SERVER_ERROR' : 'UNKNOWN');
    }
    // One refusal after another: the later one is told.
    await seen.next('NOT_FOUND');
    seen.hides('a', 'NOT_FOUND');
    await seen.next('FORBIDDEN');
    seen.hides('a', 'FORBIDDEN');
  });

  it('stays hidden after a refusal while it is read again', async () => {
    const seen = await follow(name);
    await seen.first('ok');
    await seen.next('NOT_FOUND');
    await seen.next('waits');
    seen.hides('a', 'NOT_FOUND');
    seen.shows('b');
  });

  it.each(REFUSALS)('shows nothing after a first read refused with %s', async (refusal) => {
    const seen = await follow(name);
    await seen.first(refusal);
    seen.hides('a', refusal);
    seen.shows('b');
    await seen.next('server');
    // The refusal stands until a read succeeds, as after an answer (`followRefusals`).
    seen.hides('a', refusal);
    seen.shows('b');
    await seen.next('ok');
    seen.shows('a');
  });
});

describe('on the screen', () => {
  const doc = {
    html: '<!doctype html><html><head></head><body><p>Sheet of the record</p></body></html>',
    headerHtml: null,
    footerHtml: null,
    paper: {
      widthMm: 210,
      heightMm: 297,
      landscape: false,
      marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
    },
    dir: 'ltr',
    title: 'Sheet',
    notices: [],
    strictProblems: [],
  };
  const letter = {
    subject: 'Subject of the record',
    html: '<!doctype html><html><head></head><body><p>Mail of the record</p></body></html>',
    text: 'Mail of the record',
  };
  it.each([
    ['DocumentPreview', 'preview', doc, 'Sheet of the record'],
    ['EmailPreview', 'emailPreview', letter, 'Subject of the record'],
  ] as const)('%s does not bring back what was refused', async (name, member, answer, word) => {
    const { fake, host, show, again } = await mount(
      name === 'DocumentPreview' ? (
        <DocumentPreview pageId="sheet" typeId="deal" recordId="a" actions={false} />
      ) : (
        <EmailPreview pageId="mail" recordId="a" />
      ),
    );
    const call = fake[member] as unknown as ReturnType<typeof vi.fn>;
    /** The words on the page, those of its frames too. */
    const page = () =>
      [host.textContent, ...[...host.querySelectorAll('iframe')].map((f) => f.srcdoc)].join('\n');
    call.mockImplementation(async () => answer);
    await show();
    expect(page()).toContain(word);
    call.mockImplementation(async () => fail('NOT_FOUND'));
    await again();
    expect(page()).not.toContain(word);
    const refused = page();
    call.mockImplementation(async () => fail('server'));
    await again();
    expect(page()).toBe(refused);
    call.mockImplementation(async () => answer);
    await again();
    expect(page()).toContain(word);
    call.mockImplementation(async () => fail('network'));
    await again();
    expect(page()).toContain(word);
  });
});
