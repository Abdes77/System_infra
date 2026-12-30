// "Describe it": the button and the drawer. The builder is mounted whole, on the app's real oRPC
// client with only its link faked, and without a source of its own, so every question goes the
// way it goes in the app (`tenantSource`). Controls are found by role and name.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  type GrantKey,
  type Grants,
  type PageBody,
} from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactElement, type ReactNode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AssistTexts,
  allGrants,
  Builder,
  type BuilderApi,
  type BuilderSection,
  type DraftSource,
  type DraftState,
  noGrants,
  type PreviewApi,
  tenantSource,
  useBuilder,
} from '../../src';
import { useAssist } from '../../src/assist/entry.tsx';
import { BuilderProvider } from '../../src/context.tsx';
import { i18n as english } from '../forms/helpers.tsx';

const loads = vi.hoisted(() => ({ panel: 0 }));
vi.mock('../../src/assist/AssistPanel.tsx', async (original) => {
  loads.panel += 1;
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

const PAGE = '0190f200-0000-7000-8000-0000000000a1';
const ROLE = '0190f200-0000-7000-8000-0000000000b1';
const body: PageBody = {
  title: { en: 'Deals' },
  params: [],
  vars: [],
  root: {
    id: '0190f200-0000-7000-8000-0000000000d1',
    type: 'text',
    v: 1,
    settings: { text: { en: 'Hello' } },
  },
};
const layer: ConfigLayer = {
  templateId: '0190f200-0000-7000-8000-0000000000a9',
  version: 1,
  doc: {
    schemaVersion: 1,
    objects: [
      { id: PAGE, kind: 'page', key: 'deals', rev: 1, body },
      {
        id: ROLE,
        kind: 'role',
        key: 'sales',
        rev: 1,
        body: { name: { en: 'Sales team' }, grants: {}, rules: {} },
      },
    ],
  },
};
const registry = createRegistry();
registerStandardBlocks(registry);

const only = (...keys: GrantKey[]): Grants => ({
  ...noGrants(),
  ...Object.fromEntries(keys.map((k) => [k, true])),
});
const ON = ['core', 'builder', 'ai.builder', 'workflows.core'];

const answerOf = (more: Record<string, unknown> = {}) => ({
  ops: [] as unknown[],
  summary: 'I looked at it.',
  issues: [] as unknown[],
  doc: { schemaVersion: 1, objects: [] },
  ...more,
});
const PROPOSAL = answerOf({
  ops: [{ op: 'update', id: PAGE, body: { ...body, title: { en: 'Proposed' } } }],
});

interface Given {
  features?: string[];
  grants?: Grants;
  lang?: I18n;
  texts?: Partial<AssistTexts>;
  previewApi?: PreviewApi;
  sections?: readonly BuilderSection[];
  /** Whether `me.get` fails from the start; the source then says its features itself. */
  meDown?: boolean;
  /** A save of the draft waits for it. */
  saveHold?: Promise<void>;
}

type Question = {
  input: Record<string, unknown>;
  answer(value: unknown): Promise<void>;
  fail(error: unknown): Promise<void>;
};

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

const settle = async (ms = 0) => {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
  }
};

async function open(given: Given = {}) {
  // `hold`: the answer waits for it.
  const me: { id: string; down: boolean; hold?: Promise<void> | undefined; asked: number } = {
    id: 'user-a',
    down: given.meDown === true,
    asked: 0,
  };
  const sent: DraftOp[][] = [];
  const questions: Question[] = [];
  let doc: ConfigDoc = { schemaVersion: 1, objects: [] };
  let rev = 0;
  const draft = () => ({ open: rev > 0, baseVersion: 1, rev, doc, issues: [] });
  const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
  const { createORPCClient } = app('@orpc/client') as {
    createORPCClient(link: { call(path: readonly string[], input: unknown): Promise<unknown> }): {
      me: unknown;
    };
  };
  const api = createORPCClient({
    async call(path, input) {
      const name = path.join('.');
      if (name === 'me.get') {
        me.asked += 1;
        if (me.hold) await me.hold;
        if (me.down) throw new TypeError('Failed to fetch');
        return {
          features: given.features ?? ON,
          grants: given.grants ?? allGrants(),
          user: { id: me.id, name: me.id, email: `${me.id}@example.test` },
        };
      }
      if (name === 'builder.draftGet') return { draft: draft(), layers: [layer] };
      if (name === 'builder.draftApply') {
        const { ops } = input as { ops: DraftOp[] };
        sent.push(ops);
        if (given.saveHold) await given.saveHold;
        const base = { schemaVersion: 1, objects: [] };
        doc = applyOps({ owner: 'tenant', layers: [layer], base, doc }, ops);
        rev += 1;
        return draft();
      }
      if (name === 'aiBuilder.propose') {
        return new Promise((resolve, reject) => {
          questions.push({
            input: input as Record<string, unknown>,
            async answer(value) {
              resolve(value);
              await settle();
            },
            async fail(error) {
              reject(error);
              await settle();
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
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={lang}>
        <Builder
          api={api as unknown as BuilderApi}
          registry={registry}
          {...(given.meDown
            ? {
                source: tenantSource(api as unknown as BuilderApi, {
                  features: ON,
                  grants: allGrants(),
                }),
              }
            : {})}
          {...(given.texts ? { assistTexts: given.texts } : {})}
          {...(given.previewApi ? { previewApi: given.previewApi } : {})}
          {...(given.sections ? { sections: given.sections } : {})}
        />
      </I18nextProvider>,
    );
  });
  cleanup = () => {
    act(() => root.unmount());
    host.remove();
    document.body.replaceChildren();
  };
  await settle();
  const fixed = lang.getFixedT(null, 'builder');
  const t = (key: string, values: object = {}): string =>
    String(fixed(key, values as Record<string, string | number>));
  const common = (key: string) => String(lang.getFixedT(null, 'common')(key));
  return { host, t, common, me, sent, questions };
}
type Opened = Awaited<ReturnType<typeof open>>;

// --- a `getByRole`: the role and the accessible name of an element.

function roleOf(el: Element): string {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit;
  if (el.tagName === 'BUTTON') return 'button';
  if (el.tagName === 'SELECT') return 'combobox';
  if (el.tagName === 'TEXTAREA') return 'textbox';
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
  return el.tagName === 'BUTTON' ? (el.textContent ?? '').trim() : '';
}
const all = (role: string, name: string) =>
  [...document.body.querySelectorAll('button, select, textarea, [role]')].filter(
    (el) => roleOf(el) === role && nameOf(el) === name,
  ) as HTMLElement[];
function get(role: string, name: string): HTMLElement {
  const found = all(role, name);
  if (found.length !== 1) throw new Error(`${found.length} of ${role} "${name}"`);
  return found[0] as HTMLElement;
}

const panel = () => document.querySelector('[data-slot="assist-panel"]') as HTMLElement | null;
const slot = (name: string) =>
  document.querySelector(`[data-slot="${name}"]`) as HTMLElement | null;
const press = async (el: HTMLElement) => {
  await act(async () => el.click());
  await settle();
};
/** happy-dom does not hand a fieldset's `disabled` down to what is in it; a browser does. */
const locked = (el: HTMLElement) =>
  el.matches(':disabled') || el.closest('fieldset[disabled]') !== null;
const textbox = ({ t }: Opened) => get('textbox', t('assist.description')) as HTMLTextAreaElement;
const propose = ({ t }: Opened) => get('button', t('assist.propose')) as HTMLButtonElement;
const openButton = ({ t }: Opened) => get('button', t('assist.open'));

async function describeIt(o: Opened) {
  await press(openButton(o));
  await vi.waitFor(async () => {
    await settle();
    expect(panel()).not.toBeNull();
  });
}
async function type(o: Opened, value: string) {
  const el = textbox(o);
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** Types `words` and presses "Propose"; resolves once the question is at the server. */
async function ask(o: Opened, words: string): Promise<Question> {
  const before = o.questions.length;
  await type(o, words);
  await press(propose(o));
  await vi.waitFor(() => expect(o.questions.length).toBe(before + 1));
  return o.questions[before] as Question;
}
const openPage = async () =>
  press(document.querySelector('[data-page-key="deals"]') as HTMLElement);
const options = (o: Opened) =>
  [...(get('combobox', o.t('assist.focus.label')) as HTMLSelectElement).options].map(
    (e) => e.value,
  );

/** A section that hands the builder's context out. */
function probe(seen: { value?: ReturnType<typeof useBuilder> }): BuilderSection[] {
  function Probe(): ReactNode {
    const value = useBuilder();
    useEffect(() => {
      seen.value = value;
    });
    return null;
  }
  return [{ key: 'pages', Component: Probe, grant: 'config.edit.pages' }];
}

describe('the button and the drawer', () => {
  it('QU05.70 QU05.71 the builder without a source of its own has the button, and loads the drawer only when it is opened', async () => {
    const o = await open();
    expect(openButton(o).getAttribute('data-slot')).toBe('assist-open');
    expect(loads.panel).toBe(0);
    expect(panel()).toBeNull();
    const asked = o.me.asked;
    await describeIt(o);
    // Who is signed in is known since the builder opened: the drawer does not wait for it.
    expect(o.me.asked).toBe(asked);
    expect(loads.panel).toBe(1);
    expect(get('button', o.t('assist.cancel'))).toBeTruthy();
    expect(o.questions).toHaveLength(0);
  });

  it.each([
    ['without ai.builder', { features: ['core', 'builder'] }],
    ['without an edit grant', { grants: only('config.publish', 'config.edit.roles') }],
    [
      'with only the workflow grant and no workflows',
      { features: ['builder', 'ai.builder'], grants: only('config.edit.workflows') },
    ],
  ])('QU05.70 %s there is no button and no trace', async (_name, given) => {
    const o = await open(given);
    expect(all('button', o.t('assist.open'))).toHaveLength(0);
    expect(o.host.innerHTML).not.toContain('assist');
  });

  it('QU05.70 the button is disabled while the draft is saved', async () => {
    const seen: { value?: ReturnType<typeof useBuilder> } = {};
    let saved = () => {};
    const saveHold = new Promise<void>((r) => {
      saved = r;
    });
    const o = await open({ sections: probe(seen), saveHold });
    act(() => seen.value?.store.editPage(PAGE, (b) => ({ ...b, title: { en: 'Typed' } })));
    await settle(5);
    expect((openButton(o) as HTMLButtonElement).disabled).toBe(true);
    saved();
    await settle(5);
    expect((openButton(o) as HTMLButtonElement).disabled).toBe(false);
  });

  it('QU05.72 the drawer says what it reads, counts from 1800, and sends the focus and the open page', async () => {
    const o = await open();
    await openPage();
    await describeIt(o);
    expect(document.activeElement).toBe(textbox(o));
    expect(textbox(o).maxLength).toBe(2000);
    expect(textbox(o).getAttribute('rows')).toBe('6');
    expect(slot('assist-reads')?.textContent).toBe(o.t('assist.reads'));
    expect(panel()?.querySelector('[data-variant="signal"]')?.textContent).toBe(
      o.t('assist.badge'),
    );
    expect(options(o)).toEqual(['page', 'data', 'workflow', 'any']);
    expect(propose(o).disabled).toBe(true);
    await type(o, '   \n ');
    expect(propose(o).disabled).toBe(true);
    const counter = () => panel()?.textContent ?? '';
    await type(o, 'a'.repeat(1799));
    expect(counter()).not.toContain(o.t('assist.counter', { count: 1799, max: 2000 }));
    await type(o, 'a'.repeat(1800));
    expect(counter()).toContain(o.t('assist.counter', { count: 1800, max: 2000 }));

    const tick = get('checkbox', o.t('assist.onlyPage', { title: 'Deals' }));
    expect(tick.getAttribute('aria-checked')).toBe('true');
    const first = await ask(o, 'A list of deals');
    expect(first.input).toEqual({
      description: 'A list of deals',
      focus: 'page',
      pageId: PAGE,
      draftRev: 0,
    });
    await first.answer(answerOf());

    await press(tick);
    const second = await ask(o, 'Again');
    expect(second.input).toEqual({ description: 'Again', focus: 'page', draftRev: 0 });
    await second.answer(answerOf());

    // No page tick for data; the tick is kept for the focus it belongs to.
    const select = get('combobox', o.t('assist.focus.label')) as HTMLSelectElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(
        select,
        'data',
      );
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(all('checkbox', o.t('assist.onlyPage', { title: 'Deals' }))).toHaveLength(0);
    const third = await ask(o, 'A field');
    expect(third.input).toEqual({ description: 'A field', focus: 'data', draftRev: 0 });
    await press(get('button', o.t('assist.cancel')));
    await describeIt(o);
    const again = get('combobox', o.t('assist.focus.label')) as HTMLSelectElement;
    expect(again.value).toBe('data');
    // The tick is as it was left.
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(
        again,
        'any',
      );
      again.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const kept = get('checkbox', o.t('assist.onlyPage', { title: 'Deals' }));
    expect(kept.getAttribute('aria-checked')).toBe('false');
  });

  it('QU05.72 no page tick while no page is open, and an app may word two texts itself', async () => {
    const o = await open({ texts: { reads: 'This template only.', dailyLimit: '200 used up.' } });
    await describeIt(o);
    expect(document.querySelector('[role="checkbox"]')).toBeNull();
    expect(slot('assist-reads')?.textContent).toBe('This template only.');
    const q = await ask(o, 'x');
    await q.fail({
      code: 'VALIDATION',
      data: { issues: [{ path: 'aiRequests', code: 'daily_limit' }] },
    });
    expect(slot('assist-error')?.textContent).toBe('200 used up.');
    await (await ask(o, 'x')).fail({ code: 'QUOTA_EXCEEDED' });
    expect(slot('assist-error')?.textContent).toBe(o.t('assist.error.quota'));
  });

  it('QU05.96 who may only change data asks about data', async () => {
    const o = await open({ grants: only('config.edit.data') });
    await describeIt(o);
    expect(all('combobox', o.t('assist.focus.label'))).toHaveLength(0);
    expect((await ask(o, 'x')).input.focus).toBe('data');
  });

  it('QU05.96 who may only change pages is offered no data and no workflow focus', async () => {
    const o = await open({ grants: only('config.edit.pages') });
    await describeIt(o);
    // One focus only: the choice is left out and that one is sent.
    expect(all('combobox', o.t('assist.focus.label'))).toHaveLength(0);
    expect((await ask(o, 'x')).input.focus).toBe('page');
  });

  it('QU05.96 pages and data: no workflow focus', async () => {
    const o = await open({ grants: only('config.edit.pages', 'config.edit.data') });
    await describeIt(o);
    expect(options(o)).toEqual(['page', 'data', 'any']);
  });

  it('QU05.73 sends the waiting edit first, then asks on the draft that holds it', async () => {
    const seen: { value?: ReturnType<typeof useBuilder> } = {};
    const o = await open({ sections: probe(seen) });
    act(() =>
      seen.value?.store.editPage(PAGE, (b) => ({ ...b, title: { en: 'Typed' } }), {
        delayMs: 60_000,
      }),
    );
    await describeIt(o);
    expect(o.sent).toHaveLength(0);
    const q = await ask(o, 'x');
    // The person's own edit, and nothing else.
    expect(o.sent).toEqual([
      [{ op: 'update', id: PAGE, body: { ...body, title: { en: 'Typed' } } }],
    ]);
    expect(q.input.draftRev).toBe(1);
  });

  it('QU05.73 is disabled while a setting is held back as invalid, and says why', async () => {
    const seen: { value?: ReturnType<typeof useBuilder> } = {};
    const o = await open({ sections: probe(seen) });
    act(() => seen.value?.store.setInvalid('a-setting', true));
    await describeIt(o);
    await type(o, 'x');
    expect(propose(o).disabled).toBe(true);
    const why = document.getElementById(propose(o).getAttribute('aria-describedby') ?? '');
    expect(why?.textContent).toBe(o.t('assist.invalidFirst'));
    // A disabled button is not reached by Tab: the field says it too.
    expect(textbox(o).getAttribute('aria-describedby')?.split(' ')).toContain(why?.id);
    await act(async () => {
      panel()?.querySelector('form')?.requestSubmit();
    });
    await settle();
    expect(o.questions).toHaveLength(0);
  });

  it('QU05.74 locks the form while waiting, and drops an answer after "Stop waiting", after closing and after a newer question', async () => {
    const o = await open();
    await describeIt(o);
    const first = await ask(o, 'First words');
    const busy = panel()?.querySelector('[aria-busy="true"]');
    expect(busy).toBe(panel()?.querySelector('fieldset'));
    // What is announced does not stand in what is busy: a reader may keep it back.
    expect(busy?.querySelector('[role="status"]')).toBeNull();
    expect(panel()?.querySelector('fieldset')?.disabled).toBe(true);
    expect(locked(textbox(o))).toBe(true);
    expect(panel()?.textContent).toContain(o.t('assist.working'));
    expect(all('button', o.t('assist.propose'))).toHaveLength(0);
    const stop = get('button', o.t('assist.stop'));
    expect(document.activeElement).toBe(stop);
    await press(stop);
    expect(locked(textbox(o))).toBe(false);
    expect(textbox(o).value).toBe('First words');
    expect(document.activeElement).toBe(textbox(o));

    // The answer of the stopped question, while the newer one waits.
    const second = await ask(o, 'Second words');
    await first.answer(answerOf({ summary: 'Late answer' }));
    expect(panel()?.textContent).toContain(o.t('assist.working'));
    expect(document.body.textContent).not.toContain('Late answer');
    await press(get('button', o.t('assist.stop')));
    await second.answer(PROPOSAL);
    expect(panel()).not.toBeNull();
    expect(slot('assist-nothing')).toBeNull();

    // Closed while waiting: nothing shows on the next opening, the words are there.
    const third = await ask(o, 'Third words');
    await press(get('button', o.t('assist.cancel')));
    expect(panel()).toBeNull();
    await third.answer(answerOf({ summary: 'Late answer' }));
    await describeIt(o);
    expect(textbox(o).value).toBe('Third words');
    expect(slot('assist-nothing')).toBeNull();
    expect(document.body.textContent).not.toContain('Late answer');

    // A late refusal too.
    const fourth = await ask(o, 'Fourth words');
    await press(get('button', o.t('assist.stop')));
    await fourth.fail({ code: 'AI_DECLINED' });
    expect(slot('assist-error')).toBeNull();
    expect(o.sent).toHaveLength(0);
  });

  it('QU05.74 the second click of a double click on "Propose" does not stop the question', async () => {
    const o = await open();
    await describeIt(o);
    const q = await ask(o, 'x');
    await act(async () => {
      get('button', o.t('assist.stop')).dispatchEvent(
        new MouseEvent('click', { bubbles: true, detail: 2 }),
      );
    });
    await q.answer(answerOf());
    expect(slot('assist-nothing')).not.toBeNull();
  });

  it('QU05.74 the second click of a double click on "Stop waiting" does not ask again', async () => {
    const o = await open();
    await describeIt(o);
    await ask(o, 'x');
    await press(get('button', o.t('assist.stop')));
    await act(async () => {
      propose(o).dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }),
      );
    });
    await settle();
    expect(o.questions).toHaveLength(1);
    expect(locked(textbox(o))).toBe(false);
  });

  it('QU05.74 two presses of "Propose" in one moment ask once', async () => {
    const o = await open();
    await describeIt(o);
    await type(o, 'x');
    await act(async () => {
      propose(o).click();
      panel()?.querySelector('form')?.requestSubmit();
    });
    await settle();
    expect(o.questions).toHaveLength(1);
    // Nor a third one while it waits.
    await act(async () => {
      panel()?.querySelector('form')?.requestSubmit();
    });
    await settle();
    expect(o.questions).toHaveLength(1);
    await o.questions[0]?.answer(answerOf());
    expect(slot('assist-nothing')).not.toBeNull();
  });

  it('QU05.74 "Stop waiting" and closing before the words have left: they do not leave', async () => {
    const o = await open();
    await describeIt(o);
    for (const way of ['assist.stop', 'assist.cancel']) {
      await type(o, 'x');
      let go = () => {};
      o.me.hold = new Promise((r) => {
        go = r;
      });
      await press(propose(o));
      await press(get('button', o.t(way)));
      go();
      o.me.hold = undefined;
      await settle();
      expect(o.questions, way).toHaveLength(0);
    }
  });

  it.each([
    ['a proposal', async (q: Question) => q.answer(PROPOSAL)],
    ['an answer without operations', async (q: Question) => q.answer(answerOf())],
    ['a refusal', async (q: Question) => q.fail({ code: 'AI_DECLINED' })],
  ])(
    'QU05.74 %s is dropped too when "Stop waiting" comes while it is asked whose it is',
    async (_n, end) => {
      const o = await open();
      await describeIt(o);
      const q = await ask(o, 'x');
      let go = () => {};
      o.me.hold = new Promise((r) => {
        go = r;
      });
      await end(q);
      await press(get('button', o.t('assist.stop')));
      go();
      o.me.hold = undefined;
      await settle();
      expect(panel()).not.toBeNull();
      expect(slot('assist-nothing')).toBeNull();
      expect(slot('assist-error')).toBeNull();
      expect(textbox(o).value).toBe('x');
    },
  );

  it('QU05.74 a proposal for a drawer that was closed does not close the one opened after it', async () => {
    const o = await open();
    await describeIt(o);
    const q = await ask(o, 'First');
    await press(get('button', o.t('assist.cancel')));
    await describeIt(o);
    await type(o, 'Second');
    await q.answer(PROPOSAL);
    expect(textbox(o).value).toBe('Second');
  });

  it('QU05.74 the draft changed by somebody else while the AI works: the words stay, nothing is sent', async () => {
    const o = await open();
    await describeIt(o);
    const q = await ask(o, 'x');
    await q.fail({ code: 'CONFLICT', data: { reason: 'draft_rev' } });
    // Asked once more by the store, on the draft it loaded: still waiting.
    expect(o.questions).toHaveLength(2);
    expect(panel()?.textContent).toContain(o.t('assist.working'));
    await o.questions[1]?.answer(answerOf());
    expect(slot('assist-nothing')).not.toBeNull();
    expect(textbox(o).value).toBe('x');
    expect(o.sent).toHaveLength(0);
  });

  it('QU05.74 an answer with operations closes the drawer, sends nothing to the draft and keeps the words', async () => {
    const o = await open();
    await describeIt(o);
    const q = await ask(o, 'Rename the page');
    await q.answer(PROPOSAL);
    expect(panel()).toBeNull();
    expect(o.sent).toHaveLength(0);
    await describeIt(o);
    expect(textbox(o).value).toBe('Rename the page');
  });

  const REFUSALS: [string, object, string][] = [
    ['NOT_FOUND', { code: 'NOT_FOUND' }, 'off'],
    [
      'builder off',
      { code: 'VALIDATION', data: { issues: [{ path: 'feature', code: 'feature_off' }] } },
      'off',
    ],
    ['FORBIDDEN', { code: 'FORBIDDEN' }, 'forbidden'],
    [
      'focus',
      { code: 'VALIDATION', data: { issues: [{ path: 'focus', code: 'not_allowed' }] } },
      'forbidden',
    ],
    ['locked', { code: 'TENANT_LOCKED' }, 'readOnly'],
    ['workspace busy', { code: 'TENANT_BUSY' }, 'busy'],
    ['no answer', new TypeError('Failed to fetch'), 'tooLong'],
    [
      'page gone',
      { code: 'VALIDATION', data: { issues: [{ path: 'pageId', code: 'not_found' }] } },
      'pageGone',
    ],
    [
      'daily limit',
      { code: 'VALIDATION', data: { issues: [{ path: 'aiRequests', code: 'daily_limit' }] } },
      'dailyLimit',
    ],
    ['quota', { code: 'QUOTA_EXCEEDED' }, 'quota'],
    ['no route', { code: 'AI_UNAVAILABLE', data: { reason: 'route' } }, 'notSetUp'],
    ['provider', { code: 'AI_UNAVAILABLE', data: { reason: 'provider' } }, 'unavailable'],
    ['declined', { code: 'AI_DECLINED' }, 'declined'],
    ['busy', { code: 'RATE_LIMITED' }, 'busy'],
    ['read only', { code: 'TENANT_READ_ONLY' }, 'readOnly'],
    ['changed twice', { code: 'CONFLICT' }, 'changed'],
    ['gateway', { status: 504 }, 'tooLong'],
    ['other', { code: 'INTERNAL_SERVER_ERROR', status: 500, message: 'secret text' }, 'failed'],
  ];

  it('QU05.75 says each refusal in its own words and keeps the description and the draft', async () => {
    const o = await open();
    await describeIt(o);
    for (const [name, error, key] of REFUSALS) {
      const words = `Words for ${name}`;
      const q = await ask(o, words);
      await q.fail(error);
      // A conflict is asked a second time by the store before it is said.
      if (key === 'changed') await o.questions.at(-1)?.fail(error);
      expect(slot('assist-error')?.getAttribute('data-code'), name).toBe(key);
      expect(slot('assist-error')?.getAttribute('role'), name).toBe('alert');
      expect(slot('assist-error')?.textContent, name).toBe(o.t(`assist.error.${key}`));
      expect(textbox(o).value, name).toBe(words);
      expect(locked(textbox(o)), name).toBe(false);
    }
    expect(document.body.textContent).not.toContain('secret text');
    expect(o.sent).toHaveLength(0);
  });

  it('QU05.76 an answer without operations stays: the words of the AI and the problems, as text', async () => {
    const o = await open();
    await describeIt(o);
    const region = panel()?.querySelector('form [role="status"]');
    expect(region).toBeTruthy();
    const q = await ask(o, 'Make it');
    const markup = '<img src=x onerror=alert(1)> [x](javascript:alert(1)) **b**';
    await q.answer(
      answerOf({
        summary: markup,
        issues: [
          { path: `objects.${PAGE}`, code: 'something_new', message: '<b>why</b>' },
          { path: 'ops.0', code: 'kind_not_allowed' },
          { path: `objects.${PAGE}`, code: 'roles_widened', roles: [ROLE, 'gone'] },
        ],
      }),
    );
    const nothing = slot('assist-nothing') as HTMLElement;
    // Said by the region that stood there before it.
    expect(nothing.parentElement).toBe(region);
    expect(nothing.textContent).toContain(o.t('assist.nothing'));
    expect(nothing.textContent).toContain(o.t('assist.says'));
    expect(nothing.textContent).toContain(markup);
    expect(nothing.textContent).toContain(
      o.t('assist.issue.other', { name: 'Deals', code: 'something_new' }),
    );
    expect(nothing.textContent).toContain(o.t('assist.issue.kind_not_allowed'));
    // Roles by their names, not their ids.
    expect(nothing.textContent).toContain(
      o.t('assist.issue.roles_widened', { name: 'Deals', roles: 'Sales team, gone' }),
    );
    expect(nothing.querySelector('details p[lang="en"][dir="ltr"]')?.textContent).toBe(
      '<b>why</b>',
    );
    expect(panel()?.querySelectorAll('img, a, b, strong')).toHaveLength(0);
    expect(textbox(o).value).toBe('Make it');
    expect(locked(textbox(o))).toBe(false);
    expect(o.sent).toHaveLength(0);
  });
});

describe('the words and the answer belong to the person who asked', () => {
  it('another one signed in: what was typed is not shown to them', async () => {
    const o = await open();
    await describeIt(o);
    await type(o, 'Words of A');
    await press(get('button', o.t('assist.cancel')));
    o.me.id = 'user-b';
    await describeIt(o);
    expect(textbox(o).value).toBe('');
  });

  it.each([
    ['an answer', async (q: Question) => q.answer(answerOf({ summary: 'For A' }))],
    ['a proposal', async (q: Question) => q.answer(PROPOSAL)],
    ['a refusal', async (q: Question) => q.fail({ code: 'AI_DECLINED' })],
  ])(
    'another one signed in while waiting: %s is not shown and the words are gone',
    async (_n, end) => {
      const o = await open();
      await describeIt(o);
      const q = await ask(o, 'Words of A');
      o.me.id = 'user-b';
      await end(q);
      expect(panel()).toBeNull();
      expect(document.body.textContent).not.toContain('For A');
      await describeIt(o);
      expect(textbox(o).value).toBe('');
      expect(slot('assist-error')).toBeNull();
    },
  );

  it('another one signed in before "Propose": the words are not sent', async () => {
    const o = await open();
    await describeIt(o);
    await type(o, 'Words of A');
    o.me.id = 'user-b';
    await press(propose(o));
    expect(o.questions).toHaveLength(0);
    expect(panel()).toBeNull();
  });

  it('another one signed in while the drawer is open and idle: it goes when somebody comes back to this tab', async () => {
    const o = await open();
    await describeIt(o);
    await type(o, 'Words of A');
    const back = async (on: EventTarget, name: string) => {
      await act(async () => {
        on.dispatchEvent(new Event(name));
      });
      await settle();
    };
    await back(window, 'focus');
    expect(textbox(o).value).toBe('Words of A');
    o.me.id = 'user-b';
    await back(window, 'focus');
    expect(panel()).toBeNull();
    await describeIt(o);
    expect(textbox(o).value).toBe('');

    await type(o, 'Words of B');
    o.me.id = 'user-a';
    await back(document, 'visibilitychange');
    expect(panel()).toBeNull();
    // Nothing is held any more: nobody is asked.
    const asked = o.me.asked;
    await back(window, 'focus');
    expect(o.me.asked).toBe(asked);
  });

  it('a tab nobody looks at asks nothing', async () => {
    const o = await open();
    await describeIt(o);
    const asked = o.me.asked;
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    state.mockRestore();
    expect(o.me.asked).toBe(asked);
  });

  it('who is signed in is asked at the opening when it was not known by then', async () => {
    const o = await open({ meDown: true });
    o.me.down = false;
    await describeIt(o);
    await type(o, 'Words of A');
    const back = async () => {
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();
    };
    // Known since the opening: the same person coming back keeps the words.
    await back();
    expect(textbox(o).value).toBe('Words of A');
    o.me.id = 'user-b';
    await back();
    expect(panel()).toBeNull();
  });

  it('the answer the builder keeps goes with the person who asked', async () => {
    const me = { id: 'user-a' };
    type Drawn = ReactElement<{ children: ReactElement<{ open: unknown }> }>;
    const seen: { proposal?: Drawn | null } = {};
    /** What the element in place of the section is drawn from. */
    const drawnFrom = () => seen.proposal?.props.children.props.open;
    const state = { layers: [layer], doc: answerOf().doc, grants: allGrants() };
    const proposal = { proposal: PROPOSAL, base: state };
    const api = { me: { get: async () => ({ user: { id: me.id } }) } } as unknown as BuilderApi;
    const source = { propose: async () => PROPOSAL } as unknown as DraftSource;
    const store = { state, pages: [], invalid: new Set(), propose: async () => proposal };
    function Host() {
      const assist = useAssist({
        api,
        source,
        state: state as unknown as DraftState,
        features: ON,
        userId: 'user-a',
        saving: false,
        openPageId: null,
      });
      useEffect(() => {
        seen.proposal = assist.proposal as Drawn | null;
      });
      return (
        <BuilderProvider value={{ store, api, source, features: ON } as never}>
          {assist.button}
          {assist.drawer}
        </BuilderProvider>
      );
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    cleanup = () => {
      act(() => root.unmount());
      document.body.replaceChildren();
    };
    await act(async () =>
      root.render(
        <I18nextProvider i18n={english}>
          <Host />
        </I18nextProvider>,
      ),
    );
    const t = (key: string) => String(english.getFixedT(null, 'builder')(key));
    const o = { t } as Opened;
    await describeIt(o);
    await type(o, 'x');
    await press(propose(o));
    expect(panel()).toBeNull();
    expect(drawnFrom()).toMatchObject({
      proposal: PROPOSAL,
      base: state,
      request: { description: 'x' },
    });
    me.id = 'user-b';
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(seen.proposal).toBeNull();
  });

  it('words typed while it was not known who is signed in are not shown once it is', async () => {
    const o = await open({ meDown: true });
    await describeIt(o);
    await type(o, 'Words of A');
    await press(get('button', o.t('assist.cancel')));
    // Still nobody to ask: they stay.
    await describeIt(o);
    expect(textbox(o).value).toBe('Words of A');
    await press(get('button', o.t('assist.cancel')));
    o.me.down = false;
    o.me.id = 'user-b';
    await describeIt(o);
    expect(textbox(o).value).toBe('');
  });

  it.each([
    ['closed', false],
    ['open', true],
  ])(
    'the same for a drawer that is %s when somebody comes back to this tab',
    async (_name, stays) => {
      const o = await open({ meDown: true });
      await describeIt(o);
      await type(o, 'Words of A');
      if (!stays) await press(get('button', o.t('assist.cancel')));
      o.me.down = false;
      o.me.id = 'user-b';
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();
      expect(panel()).toBeNull();
      await describeIt(o);
      expect(textbox(o).value).toBe('');
    },
  );

  it('who is signed in cannot be asked: the words stay', async () => {
    const o = await open();
    await describeIt(o);
    await type(o, 'Words of A');
    await press(get('button', o.t('assist.cancel')));
    o.me.down = true;
    await describeIt(o);
    expect(textbox(o).value).toBe('Words of A');
  });
});

describe('previewApi in the context', () => {
  it('a part under the provider reads the preview client the builder was given', async () => {
    const seen: { value?: ReturnType<typeof useBuilder> } = {};
    const previewApi = {} as PreviewApi;
    await open({ sections: probe(seen), previewApi });
    expect(seen.value?.previewApi).toBe(previewApi);
  });

  it('and gets undefined without one', async () => {
    const seen: { value?: ReturnType<typeof useBuilder> } = {};
    await open({ sections: probe(seen) });
    expect(seen.value).toBeDefined();
    expect(seen.value?.previewApi).toBeUndefined();
  });
});

describe.each([
  ['en', english],
  ['ar-XB', arabic],
])('QU05.95 by role and name, in %s', (code, lang) => {
  /** What the keyboard reaches in the drawer, in order; only native controls, so Enter works. */
  const order = () =>
    [...(panel() as HTMLElement).querySelectorAll<HTMLElement>('textarea, select, button, summary')]
      .filter((el) => !locked(el))
      .map((el) => `${roleOf(el)} ${nameOf(el)}`);

  it('the drawer empty, filled, waiting and with each refusal, and back to the button', async () => {
    const o = await open({ lang: lang as I18n });
    if (code === 'ar-XB') expect(o.t('assist.title')).not.toBe('Describe what you want');
    await openPage();
    openButton(o).focus();
    await describeIt(o);
    expect(get('dialog', o.t('assist.title'))).toBe(panel());
    const tick = `checkbox ${o.t('assist.onlyPage', { title: 'Deals' })}`;
    const head = [
      `textbox ${o.t('assist.description')}`,
      `combobox ${o.t('assist.focus.label')}`,
      tick,
      `button ${o.t('assist.cancel')}`,
    ];
    const close = `button ${o.common('close')}`;
    expect(order()).toEqual([...head, close]);
    expect(document.activeElement).toBe(textbox(o));
    await type(o, 'x');
    expect(order()).toEqual([...head, `button ${o.t('assist.propose')}`, close]);

    const q = await ask(o, 'x');
    expect(order()).toEqual([
      `button ${o.t('assist.cancel')}`,
      `button ${o.t('assist.stop')}`,
      close,
    ]);
    await q.fail({ code: 'AI_DECLINED' });
    for (const [name, error, key] of REFUSALS_FOR_KEYBOARD) {
      const next = await ask(o, name);
      await next.fail(error);
      expect(slot('assist-error')?.textContent).toBe(o.t(`assist.error.${key}`));
      expect(order()).toEqual([...head, `button ${o.t('assist.propose')}`, close]);
    }

    await act(async () => {
      textbox(o).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await settle(5);
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(openButton(o));
  });
});

const REFUSALS_FOR_KEYBOARD: [string, object, string][] = [
  ['off', { code: 'NOT_FOUND' }, 'off'],
  [
    'daily limit',
    { code: 'VALIDATION', data: { issues: [{ path: 'aiRequests', code: 'daily_limit' }] } },
    'dailyLimit',
  ],
  ['quota', { code: 'QUOTA_EXCEEDED' }, 'quota'],
  ['not set up', { code: 'AI_UNAVAILABLE', data: { reason: 'route' } }, 'notSetUp'],
];
