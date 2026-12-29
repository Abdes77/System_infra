// The proposal as a person reads it: the list of changes worked out from the operations, the
// problems, and the builder locked beside it. The builder is mounted whole, on the app's real oRPC
// client with only its link faked, and the way to the view is the person's own: describe, propose.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { applyOps, type ConfigDoc, type ConfigLayer, type DraftOp } from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allGrants, Builder, type BuilderApi, type PreviewApi, tenantSource } from '../../src';
import { i18n as english } from '../forms/helpers.tsx';

const loads = vi.hoisted(() => ({ view: 0, fail: false }));
vi.mock('../../src/assist/ProposalView.tsx', async (original) => {
  loads.view += 1;
  if (loads.fail) throw new Error('no chunk');
  return original();
});

const arabic = await initI18n({
  lang: 'ar-XB',
  fetcher: async () => ({
    ok: true,
    json: async () => JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8')),
  }),
});
type I18n = typeof english;

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [PAGE, NAV, SALES, ADMINS, TYPE] = [id(1), id(2), id(91), id(92), id(4)];
const [ROOT, HELLO, BYE, MORE, TABLE] = [id(20), id(21), id(22), id(23), id(24)];
const words = (nodeId: string, value: string, more: object = {}) => ({
  id: nodeId,
  type: 'text',
  v: 1,
  settings: { text: { en: value } },
  ...more,
});
const root = (...children: object[]) => ({
  id: ROOT,
  type: 'tabs',
  v: 1,
  settings: { tabs: [{ id: 'a', label: { en: 'A' } }] },
  slots: { a: children },
});
const body = {
  title: { en: 'Deals' },
  params: [],
  vars: [],
  roles: [SALES],
  root: root(words(HELLO, 'Hello'), words(BYE, 'Bye', { roles: [SALES] })),
};
const object = (objectId: string, kind: string, key: string, of: object) => ({
  id: objectId,
  kind,
  key,
  rev: 1,
  body: of,
});
const role = (roleId: string, key: string, name: string) =>
  object(roleId, 'role', key, { name: { en: name }, grants: {}, rules: {} });
const layer = {
  templateId: id(9),
  version: 1,
  doc: {
    schemaVersion: 1,
    objects: [
      object(PAGE, 'page', 'deals', body),
      object(NAV, 'nav_item', 'menu', { label: { en: 'Menu' }, order: 1, roles: [SALES] }),
      role(SALES, 'sales', 'Sales people'),
      role(ADMINS, 'admins', 'Office'),
    ],
  },
} as unknown as ConfigLayer;
const registry = createRegistry();
registerStandardBlocks(registry);

interface Answer {
  ops: unknown[];
  summary: string;
  issues: unknown[];
  doc: ConfigDoc;
}
const empty: ConfigDoc = { schemaVersion: 1, objects: [] };
/** What the server answers: the operations and the draft after them. */
const answerOf = (ops: unknown[], more: Partial<Answer> = {}): Answer => ({
  ops,
  summary: 'I did it.',
  issues: [],
  doc: applyOps({ owner: 'tenant', layers: [layer], base: empty, doc: empty }, ops as DraftOp[]),
  ...more,
});
const retitle = (title: string, more: object = {}) => ({
  op: 'update',
  id: PAGE,
  body: { ...body, title: { en: title }, ...more },
});

interface Given {
  lang?: I18n;
  previewApi?: PreviewApi;
  /** `me.get` fails from the start; the source then says its features itself. */
  meDown?: boolean;
}
type Question = {
  input: Record<string, unknown>;
  answer(value: Answer): Promise<void>;
};

let cleanup: (() => void) | undefined;
/** Every `draftApply` of every test: a proposal is only read in this build. */
const sent: unknown[] = [];
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  loads.fail = false;
  expect(sent).toEqual([]);
});

const settle = async (ms = 0) => {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
  }
};

async function open(given: Given = {}) {
  const me = { id: 'user-a', down: given.meDown === true };
  const questions: Question[] = [];
  const called: string[] = [];
  const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
  const { createORPCClient } = app('@orpc/client') as {
    createORPCClient(link: { call(path: readonly string[], input: unknown): Promise<unknown> }): {
      me: unknown;
    };
  };
  const api = createORPCClient({
    async call(path, input) {
      const name = path.join('.');
      called.push(name);
      if (name === 'me.get') {
        if (me.down) throw new TypeError('Failed to fetch');
        return {
          features: ['core', 'builder', 'ai.builder', 'workflows.core'],
          grants: allGrants(),
          user: { id: me.id, name: me.id, email: `${me.id}@example.test` },
        };
      }
      // An open draft: without a proposal "Discard draft" and "Publish" are usable.
      if (name === 'builder.draftGet') {
        const draft = { open: true, baseVersion: 1, rev: 1, doc: empty, issues: [] };
        return { draft, layers: [layer] };
      }
      if (name === 'builder.draftApply') sent.push(input);
      if (name === 'aiBuilder.propose') {
        return new Promise((resolve) => {
          questions.push({
            input: input as Record<string, unknown>,
            async answer(value) {
              resolve(value);
              // The drawer gives the focus back after a timeout, and the view's chunk is loaded.
              await settle(5);
            },
          });
        });
      }
      throw new Error(`unexpected call ${name}`);
    },
  });

  const lang = given.lang ?? english;
  const host = document.createElement('div');
  document.body.append(host);
  const rootNode = createRoot(host);
  await act(async () => {
    rootNode.render(
      <I18nextProvider i18n={lang}>
        <Builder
          api={api as unknown as BuilderApi}
          registry={registry}
          {...(given.previewApi ? { previewApi: given.previewApi } : {})}
          {...(given.meDown
            ? {
                source: tenantSource(api as unknown as BuilderApi, {
                  features: ['ai.builder'],
                  grants: allGrants(),
                }),
              }
            : {})}
        />
      </I18nextProvider>,
    );
  });
  cleanup = () => {
    act(() => rootNode.unmount());
    host.remove();
    document.body.replaceChildren();
  };
  await settle();
  const fixed = lang.getFixedT(null, 'builder');
  const t = (key: string, values: object = {}): string =>
    String(fixed(key, values as Record<string, string | number>));
  const common = (key: string) => String(lang.getFixedT(null, 'common')(key));
  return { host, t, common, me, questions, called };
}
type Opened = Awaited<ReturnType<typeof open>>;

// --- a `getByRole`: the role and the accessible name of an element.

function roleOf(el: Element): string {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit;
  if (el.tagName === 'BUTTON') return 'button';
  if (el.tagName === 'SELECT') return 'combobox';
  if (el.tagName === 'TEXTAREA') return 'textbox';
  if (el.tagName === 'H2') return 'heading';
  if (el.tagName === 'SUMMARY') return 'summary';
  return '';
}
function nameOf(el: Element): string {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    return labelledBy
      .split(' ')
      .map((x) => document.getElementById(x)?.textContent ?? '')
      .join(' ')
      .trim();
  }
  const label = el.getAttribute('aria-label');
  if (label) return label;
  const forIt = el.id ? document.querySelector(`label[for="${el.id}"]`) : null;
  if (forIt) return (forIt.textContent ?? '').trim();
  return ['BUTTON', 'H2', 'SUMMARY'].includes(el.tagName) ? (el.textContent ?? '').trim() : '';
}
const all = (role: string, name: string) =>
  [...document.body.querySelectorAll('button, select, textarea, summary, h2, [role]')].filter(
    (el) => roleOf(el) === role && nameOf(el) === name,
  ) as HTMLElement[];
function get(role: string, name: string): HTMLElement {
  const found = all(role, name);
  if (found.length !== 1) throw new Error(`${found.length} of ${role} "${name}"`);
  return found[0] as HTMLElement;
}

const slot = (name: string) =>
  document.querySelector(`[data-slot="${name}"]`) as HTMLElement | null;
const view = () => slot('assist-proposal') as HTMLElement;
const panel = () => slot('assist-panel');
/** Whether the editor of the open section can be seen and used: behind a proposal it is kept hidden. */
const editorShown = () => {
  const editor = document.querySelector('[data-page-key="deals"]');
  expect(editor).not.toBeNull();
  return editor?.closest('[inert]') === null;
};
const write = async (el: HTMLElement, value: string) => {
  await act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const press = async (el: HTMLElement) => {
  await act(async () => el.click());
  await settle(5);
};
const textbox = ({ t }: Opened) => get('textbox', t('assist.description')) as HTMLTextAreaElement;

async function describeIt(o: Opened) {
  await press(get('button', o.t('assist.open')));
  await vi.waitFor(async () => {
    await settle();
    expect(panel()).not.toBeNull();
  });
}
/** In the open drawer: types `said`, presses "Propose" and gives the answer. */
async function send(o: Opened, said: string, answer: Answer) {
  const before = o.questions.length;
  await write(textbox(o), said);
  await press(get('button', o.t('assist.propose')));
  await vi.waitFor(() => expect(o.questions.length).toBe(before + 1));
  await (o.questions[before] as Question).answer(answer);
}
async function proposed(o: Opened, answer: Answer) {
  await describeIt(o);
  await send(o, 'Make it', answer);
  await vi.waitFor(async () => {
    await settle();
    expect(view()).not.toBeNull();
  });
}

/** The changes as they are read: a line with its operation and kind, and the lines under it. */
const lines = () =>
  [...(slot('assist-changes') as HTMLElement).querySelectorAll(':scope > li')].map((li) => ({
    op: li.getAttribute('data-op'),
    kind: li.getAttribute('data-kind'),
    said: li.querySelector(':scope > span')?.textContent,
    ...(li.querySelector('[data-slot="assist-old-name"]')
      ? { was: li.querySelector('[data-slot="assist-old-name"]')?.textContent }
      : {}),
    parts: [...li.querySelectorAll('[data-slot="assist-parts"] > li')].map((p) => p.textContent),
  }));
const problems = () =>
  Object.fromEntries(
    [...view().querySelectorAll('[data-slot="assist-issues"] [data-group]')].map((g) => [
      g.getAttribute('data-group'),
      [...g.querySelectorAll('li')].map((li) => {
        // The line without its technical detail.
        const said = li.cloneNode(true) as HTMLElement;
        said.querySelector('details')?.remove();
        return said.textContent;
      }),
    ]),
  );
const sections = (o: Opened) =>
  [
    ...(document.querySelector(`nav[aria-label="${o.t('sections.label')}"]`)?.children ?? []),
  ] as HTMLButtonElement[];
const header = (o: Opened) =>
  ['preview', 'discard', 'publish'].map((k) => get('button', o.t(k)) as HTMLButtonElement);

describe('the proposal view', () => {
  it('QU05.77 the view is not loaded with the builder or the drawer', async () => {
    const o = await open();
    await describeIt(o);
    expect(loads.view).toBe(0);
  });

  // Before every test that shows a proposal: it needs the view's chunk not loaded yet.
  it('QU05.77 QU05.80 a view that cannot be loaded says so and can be dropped; the next answer loads it anew', async () => {
    loads.fail = true;
    const o = await open({ previewApi: {} as PreviewApi });
    await describeIt(o);
    await send(o, 'Make it', answerOf([retitle('Sales')]));
    await vi.waitFor(async () => {
      await settle();
      expect(slot('assist-not-loaded')).not.toBeNull();
    });
    expect(
      header(o)
        .slice(1)
        .map((b) => b.disabled),
    ).toEqual([true, true]);
    // The drawer that had the focus is gone: it is on the only thing left to press.
    expect(document.activeElement).toBe(get('button', o.t('assist.proposal.discard')));
    await press(get('button', o.t('assist.proposal.discard')));
    expect(slot('assist-not-loaded')).toBeNull();
    expect(editorShown()).toBe(true);
    loads.fail = false;
    await proposed(o, answerOf([retitle('Sales')]));
    expect(slot('assist-not-loaded')).toBeNull();
  });

  it('QU05.77 an answer with operations takes the place of the open section, and its view takes the focus', async () => {
    const o = await open();
    expect(editorShown()).toBe(true);
    await describeIt(o);
    await send(o, 'Rename it', answerOf([retitle('Sales')]));
    await vi.waitFor(() => expect(view()).not.toBeNull());
    expect(panel()).toBeNull();
    expect(editorShown()).toBe(false);
    expect(view().closest('[inert]')).toBeNull();
    const heading = get('heading', o.t('assist.proposal.title'));
    expect(document.activeElement).toBe(heading);
    expect(view().getAttribute('aria-labelledby')).toBe(heading.id);
    expect(view().querySelector('[data-variant="signal"]')?.textContent).toBe(o.t('assist.badge'));
    expect(slot('assist-summary')?.textContent).toBe('I did it.');
    expect(slot('assist-summary')?.getAttribute('dir')).toBe('auto');
    // The sentences of the catalog follow the language of the screen, not their first letter.
    expect(view().querySelectorAll('[dir="auto"]')).toHaveLength(1);
    expect(view().textContent).toContain(o.t('assist.proposal.changes'));
    expect(get('button', o.t('assist.proposal.discard'))).toBeTruthy();
    expect(get('button', o.t('assist.proposal.edit'))).toBeTruthy();
    // "Apply" is offered (apply.test.tsx), and no problems: no heading for them.
    expect(all('button', o.t('assist.proposal.apply'))).toHaveLength(1);
    expect(slot('assist-issues')).toBeNull();
  });

  it('QU05.77 "Change the request" keeps the proposal until another one arrives', async () => {
    const o = await open();
    await proposed(o, answerOf([retitle('Sales')], { summary: 'First' }));
    await press(get('button', o.t('assist.proposal.edit')));
    expect(textbox(o).value).toBe('Make it');
    expect(slot('assist-summary')?.textContent).toBe('First');
    // Nothing proposed: said in the drawer, the proposal stays.
    await send(o, 'Other words', { ops: [], summary: 'No idea', issues: [], doc: empty });
    expect(slot('assist-nothing')).not.toBeNull();
    expect(slot('assist-summary')?.textContent).toBe('First');
    await send(o, 'Third words', answerOf([retitle('Offers')], { summary: 'Second' }));
    expect(panel()).toBeNull();
    expect(slot('assist-summary')?.textContent).toBe('Second');
    expect(lines().map((l) => l.said)).toEqual([
      o.t('assist.op.update', { kind: o.t('assist.kind.page'), name: 'Offers' }),
    ]);
    expect(document.activeElement).toBe(get('heading', o.t('assist.proposal.title')));
  });

  it('QU05.77 "Discard" closes it, sends nothing, keeps the words and gives the focus to "Describe it"', async () => {
    const o = await open({ previewApi: {} as PreviewApi });
    await proposed(o, answerOf([retitle('Sales')]));
    const calls = o.called.length;
    await press(get('button', o.t('assist.proposal.discard')));
    expect(view()).toBeNull();
    expect(o.called.slice(calls)).toEqual([]);
    expect(editorShown()).toBe(true);
    expect(document.activeElement).toBe(get('button', o.t('assist.open')));
    expect(
      header(o)
        .slice(1)
        .map((b) => b.disabled),
    ).toEqual([false, false]);
    await describeIt(o);
    expect(textbox(o).value).toBe('Make it');
    // Closed without a question: the focus is the button's again.
    await press(get('button', o.t('assist.cancel')));
    expect(document.activeElement).toBe(get('button', o.t('assist.open')));
  });

  it('QU05.77 the proposal of one person is not shown to the next one signed in', async () => {
    const o = await open();
    await proposed(o, answerOf([retitle('Sales')], { summary: 'For A' }));
    o.me.id = 'user-b';
    await press(get('button', o.t('assist.proposal.edit')));
    expect(view()).toBeNull();
    expect(textbox(o).value).toBe('');
    expect(document.body.textContent).not.toContain('For A');
  });

  it('QU05.77 another person comes back to the tab: the proposal and its words are gone at once', async () => {
    const o = await open();
    await proposed(o, answerOf([retitle('Sales')], { summary: 'For A' }));
    const back = async () => {
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();
    };
    await back();
    expect(slot('assist-summary')?.textContent).toBe('For A');
    o.me.id = 'user-b';
    await back();
    expect(view()).toBeNull();
    expect(editorShown()).toBe(true);
    await describeIt(o);
    expect(textbox(o).value).toBe('');
  });

  it('QU05.77 a proposal that came while it was not known who is signed in goes once it is', async () => {
    const o = await open({ meDown: true });
    await proposed(o, answerOf([retitle('Sales')], { summary: 'For A' }));
    o.me.down = false;
    o.me.id = 'user-b';
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(view()).toBeNull();
    await describeIt(o);
    expect(textbox(o).value).toBe('');
  });

  it('QU05.80 what is half typed in a form of the section is there again after "Discard"', async () => {
    const o = await open();
    await press(get('button', o.t('sections.navigation')));
    const typed = () =>
      document.querySelector('[data-slot="nav-add"] input:not([type])') as HTMLInputElement;
    await write(typed(), 'Half typed');
    await proposed(o, answerOf([retitle('Sales')]));
    expect(typed().closest('[inert]')).not.toBeNull();
    await press(get('button', o.t('assist.proposal.discard')));
    expect(typed().closest('[inert]')).toBeNull();
    expect(typed().value).toBe('Half typed');
  });

  it('QU05.78 a change the summary does not mention is in the list', async () => {
    const o = await open();
    await proposed(
      o,
      answerOf([retitle('Sales'), { op: 'remove', id: NAV }], { summary: 'I renamed the page.' }),
    );
    expect(lines()).toEqual([
      {
        op: 'update',
        kind: 'page',
        said: o.t('assist.op.update', { kind: o.t('assist.kind.page'), name: 'Sales' }),
        was: o.t('assist.op.oldName', { name: 'Deals' }),
        parts: [o.t('assist.parts.changed', { names: o.t('assist.part.name') })],
      },
      {
        op: 'remove',
        kind: 'nav_item',
        said: o.t('assist.op.remove', { kind: o.t('assist.kind.nav_item'), name: 'Menu' }),
        parts: [],
      },
    ]);
  });

  it('QU05.78 a "bring back" that takes the draft\'s changes away reads as a change, with its parts', async () => {
    const o = await open();
    const ops = [retitle('Sales'), { op: 'restore', id: PAGE }];
    await proposed(o, { ops, summary: '', issues: [], doc: empty });
    expect(lines()[1]).toEqual({
      op: 'update',
      kind: 'page',
      // "Its name now" is the draft's, not the one an operation before it would give.
      said: o.t('assist.op.update', { kind: o.t('assist.kind.page'), name: 'Deals' }),
      parts: [o.t('assist.parts.changed', { names: o.t('assist.part.name') })],
    });
  });

  it('QU05.78 an update names what it adds, changes and removes, blocks by the name of their type', async () => {
    const o = await open();
    const next = {
      title: { en: 'Deals' },
      params: [],
      vars: [],
      feature: 'builder',
      root: root(words(HELLO, 'Changed'), {
        id: TABLE,
        type: 'list',
        v: 2,
        settings: { typeId: TYPE, columns: [{ fieldId: id(50) }] },
      }),
    };
    await proposed(o, answerOf([{ op: 'update', id: PAGE, body: next }]));
    const block = (type: string) => o.t('assist.part.block', { type: o.t(`pages.block.${type}`) });
    expect(lines()[0]?.parts).toEqual([
      o.t('assist.parts.added', {
        names: [o.t('assist.part.other'), block('list')].join(', '),
      }),
      o.t('assist.parts.changed', { names: block('text') }),
      o.t('assist.parts.removed', {
        names: [o.t('assist.part.roles'), block('text')].join(', '),
      }),
    ]);
  });

  it('QU05.78 many blocks of one type are one name with their number', async () => {
    const o = await open();
    const more = Array.from({ length: 30 }, (_, i) => words(id(100 + i), 'x'));
    const all = [words(HELLO, 'Hello'), words(BYE, 'Bye', { roles: [SALES] }), ...more];
    await proposed(o, answerOf([retitle('Deals', { root: root(...all) })]));
    const block = o.t('assist.part.block', { type: o.t('pages.block.text') });
    expect(lines()[0]?.parts).toEqual([o.t('assist.parts.added', { names: `${block} ×30` })]);
  });

  it('QU05.78 what this build does not know is named in general words', async () => {
    const o = await open();
    const odd = { id: MORE, type: 'hologram', v: 1, settings: {} };
    const ops = [
      retitle('Deals', {
        root: root(words(HELLO, 'Hello'), words(BYE, 'Bye', { roles: [SALES] }), odd),
      }),
      { op: 'rename', id: id(70) },
      { op: 'add', object: object(id(71), 'report', '', { name: 7 }) },
    ];
    await proposed(o, { ops, summary: '', issues: [], doc: answerOf([ops[0]]).doc });
    const unknown = o.t('assist.unknownType');
    const item = o.t('assist.kind.other');
    const untitled = o.t('pages.untitled');
    expect(lines().map((l) => l.said)).toEqual([
      o.t('assist.op.update', { kind: o.t('assist.kind.page'), name: 'Deals' }),
      o.t('assist.op.update', { kind: item, name: untitled }),
      o.t('assist.op.add', { kind: item, name: untitled }),
    ]);
    expect(lines()[0]?.parts).toEqual([
      o.t('assist.parts.added', { names: o.t('assist.part.block', { type: unknown }) }),
    ]);
    expect(view().textContent).not.toContain('hologram');
    expect(view().textContent).not.toContain('report');
    // No summary: no empty paragraph for it.
    expect(slot('assist-summary')).toBeNull();
  });

  it('QU05.78 a name that changes in another language only claims no other name now, and a change of nothing lists nothing', async () => {
    const o = await open();
    const ops = [
      { op: 'update', id: PAGE, body: { ...body, title: { en: 'Deals', nl: 'Kansen' } } },
      { op: 'update', id: NAV, body: { label: { en: 'Menu' }, order: 1, roles: [SALES] } },
    ];
    await proposed(o, answerOf(ops));
    expect(lines().map(({ was, parts }) => ({ was, parts }))).toEqual([
      {
        was: undefined,
        parts: [o.t('assist.parts.changed', { names: o.t('assist.part.name') })],
      },
      { was: undefined, parts: [] },
    ]);
    expect(view().querySelectorAll('[data-slot="assist-parts"]')).toHaveLength(1);
  });

  const HOSTILE = [
    '<img src=x onerror=alert(1)>',
    '[x](javascript:alert(1))',
    '**b**',
    '<a href="javascript:alert(1)">a</a>\n# Title `code` $t(common:close) {{name}} https://x.test',
  ].join(' ');

  it('QU05.79 HTML, Markdown and links in the summary, names and messages stay text', async () => {
    const o = await open();
    const ops = [
      retitle(HOSTILE),
      { op: 'update', id: NAV, body: { label: { en: HOSTILE }, order: 1, roles: [SALES, ADMINS] } },
    ];
    const answer = answerOf(ops, {
      summary: HOSTILE,
      issues: [{ path: `objects.${PAGE}`, code: HOSTILE, message: HOSTILE }],
    });
    await proposed(o, answer);
    expect(view().querySelectorAll('img, a, strong, b, em, code, script, h1')).toHaveLength(0);
    expect(slot('assist-summary')?.textContent).toBe(HOSTILE);
    expect(slot('assist-summary')?.className).toContain('whitespace-pre-wrap');
    expect(lines()[0]?.said).toContain(HOSTILE);
    expect(lines()[1]?.said).toContain(HOSTILE);
    const message = view().querySelector('details p[lang="en"][dir="ltr"]');
    expect(message?.textContent).toBe(HOSTILE);
    expect(problems().draft?.[0]).toContain(HOSTILE);
  });

  it('QU05.80 the sections, "Preview", "Discard draft" and "Publish" are not usable, and nothing is sent', async () => {
    const o = await open({ previewApi: {} as PreviewApi });
    expect(header(o).map((b) => b.disabled)).toEqual([false, false, false]);
    expect(sections(o).length).toBeGreaterThan(1);
    await proposed(o, answerOf([retitle('Sales')]));
    expect(header(o).map((b) => b.disabled)).toEqual([true, true, true]);
    expect(sections(o).map((b) => b.disabled)).toEqual(sections(o).map(() => true));
    // No editor of a section can be seen or used: nothing of the draft can be typed over.
    expect(editorShown()).toBe(false);
    const calls = o.called.length;
    for (const b of [...header(o), ...sections(o)]) await press(b);
    expect(o.called.slice(calls)).toEqual([]);
    expect(view()).not.toBeNull();
    await press(get('button', o.t('assist.proposal.discard')));
    expect(header(o).map((b) => b.disabled)).toEqual([false, false, false]);
    expect(sections(o).map((b) => b.disabled)).toEqual(sections(o).map(() => false));
  });

  it('QU05.81 a removed condition, a field made again and a changed role are read before applying', async () => {
    const o = await open();
    const ops = [
      {
        op: 'update',
        id: SALES,
        body: { name: { en: 'Sales people' }, grants: { 'config.publish': true }, rules: {} },
      },
    ];
    await proposed(
      o,
      answerOf(ops, {
        issues: [
          { path: `objects.${PAGE}`, code: 'condition_removed' },
          { path: `objects.${NAV}`, code: 'field_remade' },
        ],
      }),
    );
    expect(problems()).toEqual({
      confirm: [
        o.t('assist.issue.condition_removed', { name: 'Deals' }),
        o.t('assist.issue.field_remade', { name: 'Menu' }),
        o.t('assist.issue.role_changed', { name: 'Sales people' }),
      ],
    });
  });

  it('QU05.79 each name stands in an element of its own, without marks that turn the text around it', async () => {
    const o = await open();
    const name = 'עמוד "A" \u202Eevil';
    const shown = 'עמוד "A" evil';
    const nav = { label: { en: name }, order: 1, roles: [SALES, ADMINS] };
    await proposed(o, answerOf([retitle(name), { op: 'update', id: NAV, body: nav }]));
    const isolated = (el: Element | null | undefined) =>
      [...(el?.querySelectorAll('bdi') ?? [])].map((b) => b.textContent);
    const list = slot('assist-changes') as HTMLElement;
    expect(isolated(list.querySelector(':scope > li > span'))).toContain(shown);
    expect(isolated(slot('assist-old-name'))).toEqual(['Deals']);
    expect(isolated(slot('assist-issues'))).toEqual([shown, 'Office']);
    expect(view().textContent).not.toContain('\u202E');
  });

  it('QU05.81 each problem is said with the name of its object, in four groups', async () => {
    const o = await open();
    const table = { id: TABLE, type: 'list', v: 2, settings: {} };
    const ops = [
      retitle('Deals', {
        roles: undefined,
        root: root(words(HELLO, 'Hello'), words(BYE, 'Bye'), table),
      }),
      { op: 'update', id: NAV, body: { label: { en: 'Menu' }, order: 1, roles: [SALES, ADMINS] } },
    ];
    await proposed(
      o,
      answerOf(JSON.parse(JSON.stringify(ops)), {
        issues: [
          { path: 'ops.2', code: 'kind_not_allowed' },
          { path: `objects.${PAGE}`, code: 'something_new' },
        ],
      }),
    );
    const inBlock = `Deals · ${o.t('assist.part.block', { type: o.t('pages.block.text') })}`;
    expect(problems()).toEqual({
      // Found in the browser: a list needs columns or a saved view.
      stops: [
        o.t('assist.issue.block_settings', { name: 'Deals', block: o.t('pages.block.list') }),
      ],
      // What the proposal uncovers, the roles by their names.
      confirm: [
        o.t('assist.issue.roles_widened', { name: 'Menu', roles: 'Office' }),
        o.t('assist.issue.roles_removed', { name: 'Deals' }),
        o.t('assist.issue.roles_removed', { name: inBlock }),
      ],
      left: [o.t('assist.issue.kind_not_allowed')],
      draft: [o.t('assist.issue.other', { name: 'Deals', code: 'something_new' })],
    });
    expect(view().textContent).toContain(o.t('assist.group.confirm'));
    expect(view().textContent).not.toContain(SALES);
    expect(view().textContent).not.toContain(ADMINS);
  });
});

describe('QU05.81 problems the server gives by the place of an operation', () => {
  it('are said with the name of the object, counted in the list the AI wrote', async () => {
    const o = await open();
    const nav = { label: { en: 'Menu' }, order: 2, roles: [SALES] };
    const mine = { name: { en: 'My view' }, typeId: TYPE };
    const added = { id: MORE, kind: 'view', key: 'x_mine', body: mine };
    const ops = [
      retitle('Sales'),
      { op: 'update', id: NAV, body: nav },
      { op: 'add', object: added },
    ];
    await proposed(o, {
      ops,
      summary: '',
      doc: answerOf(ops).doc,
      // The AI wrote five operations; the first and the fourth were left out.
      issues: [
        { path: 'ops.0', code: 'kind_not_allowed' },
        { path: 'ops.3', code: 'invalid_id' },
        { path: 'ops.1', code: 'feature_off' },
        { path: 'ops.2', code: 'tags_removed', message: 'the field loses it' },
        { path: 'ops.4', code: 'feature_off' },
        { path: 'ops.9', code: 'tags_removed' },
      ],
    });
    expect(problems()).toEqual({
      stops: [
        o.t('assist.issue.feature_off', { name: 'Sales' }),
        o.t('assist.issue.feature_off', { name: 'My view' }),
      ],
      confirm: [
        o.t('assist.issue.tags_removed', { name: 'Menu' }),
        o.t('assist.issue.tags_removed', { name: o.t('assist.kind.other') }),
      ],
      left: [o.t('assist.issue.kind_not_allowed'), o.t('assist.issue.invalid_id')],
    });
  });
});

describe.each([
  ['en', english],
  ['ar-XB', arabic],
])('QU05.95 the proposal by keyboard alone, by role and name, in %s', (code, lang) => {
  /** What the keyboard reaches in the view, in order; only native controls, so Enter works. */
  const order = () =>
    [
      ...view().querySelectorAll<HTMLElement>(
        'button, summary, a, input, select, textarea, [tabindex]',
      ),
    ]
      .filter((el) => el.tagName === 'SUMMARY' || el.tabIndex >= 0)
      .map((el) => `${roleOf(el)} ${nameOf(el)}`);

  it('from the drawer to the heading, to each control, back to the drawer and out', async () => {
    const o = await open({ lang: lang as I18n });
    if (code === 'ar-XB') {
      expect(o.t('assist.proposal.title')).not.toBe('Proposed changes');
      expect(o.t('assist.unknownType')).not.toBe('unknown type');
    }
    get('button', o.t('assist.open')).focus();
    await proposed(
      o,
      answerOf([retitle('Sales')], {
        issues: [{ path: `objects.${PAGE}`, code: 'x', message: 'why' }],
      }),
    );
    expect(document.activeElement).toBe(get('heading', o.t('assist.proposal.title')));
    expect(order()).toEqual([
      `button ${o.t('assist.proposal.discard')}`,
      `button ${o.t('assist.proposal.edit')}`,
      `button ${o.t('assist.proposal.apply')}`,
      `summary ${o.t('assist.proposal.detail')}`,
    ]);

    await press(get('button', o.t('assist.proposal.edit')));
    expect(get('dialog', o.t('assist.title'))).toBe(panel());
    expect(document.activeElement).toBe(textbox(o));
    await act(async () => {
      textbox(o).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await settle(5);
    expect(panel()).toBeNull();
    expect(view()).not.toBeNull();
    expect(document.activeElement).toBe(get('button', o.t('assist.open')));

    await press(get('button', o.t('assist.proposal.discard')));
    expect(view()).toBeNull();
    expect(document.activeElement).toBe(get('button', o.t('assist.open')));
  });
});
