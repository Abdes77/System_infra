// A made-up page that ships with the app, with a drawer and a dialog, over a company that has pages
// of its own, and the address of a route around them. `things()` makes a new file with new ids.
import { readFileSync } from 'node:fs';
import {
  type AnyBlockDefinition,
  type BlockDefinition,
  type BlockRegistry,
  useBlockRuntime,
  useRecordOpener,
} from '@erp/blocks';
import type { BlockNode, ResolvedConfig, ResolvedRecordType } from '@erp/config';
import { newId } from '@erp/db/id';
import { I18nextProvider, initI18n, text, useTranslation } from '@erp/i18n';
import { act, Suspense } from 'react';
import { z } from 'zod';
import { useRuntime } from '../../src/index.ts';
import {
  StandardPage,
  type StandardPageProps,
  type StandardPages,
} from '../../src/standard/index.ts';
import {
  config,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  testRegistry,
} from '../render/helpers.tsx';

// ---------- the catalog ----------

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as Record<
  string,
  Record<string, unknown>
>;
/** `thing` is a namespace the app does not load at its start. */
const WORDS = {
  en: {
    title: 'Things',
    intro: 'All your things',
    side: { title: 'One thing' },
    ask: { title: 'Really?' },
  },
  de: {
    title: 'Dinge',
    intro: 'Alle deine Dinge',
    side: { title: 'Ein Ding' },
    ask: { title: 'Wirklich?' },
  },
};

/** A catalog in English and German that writes down what is asked of it; `gone`: without these. */
export async function catalog(lang = 'en', gone: string[] = []) {
  const asked: string[] = [];
  const state = { gone };
  const i18n = await initI18n({
    lang,
    fetcher: async (url) => {
      asked.push(url);
      const language = url.includes('/de.json') ? 'de' : 'en';
      if (state.gone.includes(language)) return { ok: false, json: async () => ({}) };
      const common = {
        ...(en.common as object),
        ...(language === 'de' ? { loading: 'Lädt' } : {}),
      };
      return { ok: true, json: async () => ({ ...en, common, thing: WORDS[language] }) };
    },
  });
  return { i18n, asked, state };
}
export type TestCatalog = Awaited<ReturnType<typeof catalog>>;

// ---------- the blocks ----------

const wordsSettings = z.object({ text: z.record(z.string(), z.string()) });
function Words({ id, settings }: { id: string; settings: z.infer<typeof wordsSettings> }) {
  const { i18n } = useTranslation();
  return <p data-testid={`words-${id}`}>{text(settings.text, i18n.language)}</p>;
}
const wordsBlock: BlockDefinition<z.infer<typeof wordsSettings>> = {
  type: 'words',
  version: 1,
  feature: 'core',
  settings: wordsSettings,
  migrate: (s) => wordsSettings.parse(s),
  component: async () => ({ default: Words }),
};

const named = z.object({ name: z.string() });
/** Says what the tree it stands in is: `ours`, and the features its blocks are drawn by. */
function Says({ settings: { name } }: { settings: z.infer<typeof named> }) {
  const { ours } = useRuntime('Says');
  const { features } = useBlockRuntime('Says');
  return <output data-testid={`says-${name}`}>{JSON.stringify({ ours, features })}</output>;
}
const saysBlock: BlockDefinition<z.infer<typeof named>> = {
  type: 'says',
  version: 1,
  feature: 'core',
  settings: named,
  migrate: (s) => named.parse(s),
  component: async () => ({ default: Says }),
};

/** As a general block: behind `blocks.general`, with a list it reads first. */
const generalBlock: BlockDefinition<z.infer<typeof named>> = {
  type: 'general',
  version: 1,
  feature: 'blocks.general',
  settings: named,
  migrate: (s) => named.parse(s),
  data: () => [{ source: 'records', kind: 'list', typeId: DEAL }],
  component: async () => ({
    default: ({ settings }) => <p data-testid={`general-${settings.name}`}>{settings.name}</p>,
  }),
};
/** Behind a key of its own. */
const soldBlock: BlockDefinition<z.infer<typeof named>> = {
  ...generalBlock,
  type: 'sold',
  feature: 'inbox.core',
};

export const DEAL = '0190f200-0000-7000-8000-000000000101';
export const RECORD = '0190f200-0000-7000-8000-000000000201';
function Opener() {
  const opener = useRecordOpener();
  return (
    <button type="button" onClick={() => opener?.open(DEAL, RECORD)}>
      Open the deal
    </button>
  );
}
const openerBlock: BlockDefinition<Record<string, never>> = {
  type: 'opener',
  version: 1,
  feature: 'core',
  settings: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  migrate: () => ({}),
  component: async () => ({ default: Opener }),
};
const detailSettings = z.object({ typeId: z.string(), recordId: z.object({ var: z.string() }) });
const detailBlock: BlockDefinition<z.infer<typeof detailSettings>> = {
  type: 'detail',
  version: 1,
  feature: 'core',
  settings: detailSettings,
  migrate: (s) => detailSettings.parse(s),
  component: async () => ({ default: () => <p data-testid="detail">detail</p> }),
};

export function registry(): BlockRegistry {
  const all = testRegistry();
  // Its own objects: a test may change them, and loads their code anew.
  for (const def of [
    wordsBlock,
    saysBlock,
    generalBlock,
    soldBlock,
    openerBlock,
    detailBlock,
  ] as AnyBlockDefinition[])
    all.register({ ...def });
  return all;
}

// ---------- the file ----------

const key = (path: string) => ({ key: `thing:${path}` });
/** A node with an id as the format wants it. */
export const block = (
  type: string,
  settings: Record<string, unknown> = {},
  more: Partial<BlockNode> = {},
): BlockNode => node(type, settings, { id: newId(), ...more });
const press = (action: Record<string, unknown>) =>
  ({ on: { press: action } }) as unknown as Partial<BlockNode>;

/** The file `things`: the page, its drawer `side` and its dialog `ask`. */
export function things(name = 'things') {
  const ids = { page: newId(), side: newId(), ask: newId(), intro: newId(), scope: newId() };
  const sheet = (id: string, title: string, children: BlockNode[]) => ({
    id,
    key: title,
    title: key(`${title}.title`),
    params: [{ name: 'item', type: 'text' }],
    vars: [],
    root: block('stack', { testId: title }, { children }),
  });
  const file = {
    name,
    pages: [
      {
        id: ids.page,
        key: 'things',
        title: key('title'),
        params: [
          { name: 'module', type: 'text' },
          { name: 'tab', type: 'text' },
        ],
        vars: [{ name: 'open', type: 'boolean', initial: false }],
        root: block(
          'stack',
          { testId: 'page' },
          {
            children: [
              block('words', { text: key('intro') }, { id: ids.intro }),
              block('scope', {}, { id: ids.scope }),
              block('says', { name: 'page' }),
              block('general', { name: 'page' }),
              block('sold', { name: 'sold' }),
              block('opener'),
              block(
                'button',
                { label: 'Mark' },
                press({ do: 'setVariable', name: 'open', value: { value: true } }),
              ),
              block(
                'button',
                { label: 'Show one', payload: { item: 'a' } },
                press({
                  do: 'openDrawer',
                  pageId: ids.side,
                  params: { item: { value: 'a' } },
                }),
              ),
            ],
          },
        ),
      },
      sheet(ids.side, 'side', [
        block('says', { name: 'side' }),
        block('general', { name: 'side' }),
        block('button', { label: 'Ask' }, press({ do: 'openModal', pageId: ids.ask })),
      ]),
      sheet(ids.ask, 'ask', [block('says', { name: 'ask' })]),
    ],
  };
  return { ids, file };
}
export type ThingsFile = ReturnType<typeof things>['file'];

/** The list of an app with one file, whose import is written down and can fail. */
export function listOf(file: unknown, name = 'things') {
  const state = { loads: 0, error: null as Error | null, file };
  const pages: StandardPages = {
    [name]: async () => {
      state.loads += 1;
      if (state.error) throw state.error;
      return { default: structuredClone(state.file) };
    },
  };
  return { pages, state };
}

// ---------- the company ----------

/** Pages of the company: a drawer and a dialog of its own, and the page of a deal. */
export const company = (more: ResolvedConfig['pages'] = []): ResolvedConfig => {
  const pages = [
    page('home', 'Home', node('text', { text: 'home' })),
    page('c-side', 'Company drawer', node('says', { name: 'c-side' })),
    page('c-ask', 'Company dialog', node('says', { name: 'c-ask' })),
    page('deal', 'Deal', node('detail', { typeId: DEAL, recordId: { var: 'page.item' } }), {
      params: [{ name: 'item', type: 'id' }],
    }),
    ...more,
  ];
  return {
    ...config(
      pages,
      pages.map((p) => nav(`n-${p.id}`, p.id, p.id)),
    ),
    recordTypes: [{ id: DEAL, fields: [] }] as unknown as ResolvedRecordType[],
  };
};

/** The page at `href` as a route draws it: with a pending view around it. */
export async function mountPage(
  { i18n }: TestCatalog,
  href: string,
  props: Omit<StandardPageProps, 'name'> & { name?: string },
  options: Omit<NonNullable<Parameters<typeof mountApp>[2]>, 'children'> & {
    config?: ResolvedConfig;
  } = {},
): Promise<MountedApp> {
  const { config: cfg = company(), ...rest } = options;
  return mountApp(cfg, href, {
    registry: registry(),
    ...rest,
    children: (
      <Suspense fallback={<p data-testid="pending">the route waits</p>}>
        <StandardPage name="things" {...props} />
      </Suspense>
    ),
    around: (app) => <I18nextProvider i18n={i18n}>{app}</I18nextProvider>,
  });
}

// ---------- looking ----------

export { accessProblems } from '../../../../apps/client/test/access-problems.ts';

export const at = (id: string) =>
  document.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
export const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
export const drawers = () => all('[data-slot="sheet-content"]');
export const dialogs = () => all('[data-modal-host]');
/** What `Says` says, once for each time it is drawn. */
export const says = (name: string): { ours?: true; features: string[] }[] =>
  all(`[data-testid="says-${name}"]`).map((el) => JSON.parse(el.textContent ?? ''));

/** The focus is given back a task after the closing. */
export const quiet = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
export async function pressEscape(): Promise<void> {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await quiet();
}
