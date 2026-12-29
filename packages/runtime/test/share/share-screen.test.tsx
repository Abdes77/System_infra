// `<ShareScreen>` in a running app with the real catalog and an API stand-in that notes every call:
// what it sends, when it sends the same command again and when never, where each refusal stands, and
// that it can be used by keyboard alone.
import { readFileSync } from 'node:fs';
import type { ScreenDoc } from '@erp/api-contract';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { onlineManager, type QueryClient, useQueryClient } from '@tanstack/react-query';
import { act, Suspense, useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type RuntimeApi, ShareScreen } from '../../src/index.ts';
import { meOf } from '../data/helpers.tsx';
import { config, type MountedApp, mountApp, nav, node, page, settle } from '../render/helpers.tsx';

const catalogs = Object.fromEntries(
  ['en', 'ar-XB'].map((lang) => [
    lang,
    JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8')),
  ]),
);
const T = catalogs.en.sharing.form as Record<string, string>;
const REFUSED = catalogs.en.records.share.error as Record<string, Record<string, string>>;
const CANCEL: string = catalogs.en.common.cancel;
const CLOSE: string = catalogs.en.common.close;
const i18n = await initI18n({
  fetcher: async (url) => ({
    ok: true,
    json: async () => catalogs[url.includes('ar-XB') ? 'ar-XB' : 'en'],
  }),
});

// ---------- the API stand-in ----------

type Input = Parameters<NonNullable<RuntimeApi['screens']>['share']>[0];
const ID = '01a2a0eb-d988-7462-a296-0a6f2349fdc3';
const LINK = { id: ID, path: `/shared/${ID}`, state: 'ready' };
const MAIL = { id: ID, path: null, state: 'queued' };
let calls: Input[];
/** What the stand-in answers next, in this order; the right answer when nothing is left. */
let answers: (() => Promise<unknown>)[];
const refuse = (error: unknown) => answers.push(() => Promise.reject(error));
const issues = (...list: [path: string, code: string][]) =>
  Object.assign(new Error('Invalid input'), {
    code: 'VALIDATION',
    status: 422,
    data: { issues: list.map(([path, code]) => ({ path, code })) },
  });
const answerOf = (code: string, status: number) => Object.assign(new Error(code), { code, status });
/** Holds the next answer until the function is called. */
function hold(): (error?: unknown) => Promise<void> {
  let go!: (error?: unknown) => void;
  answers.push(
    () =>
      new Promise((resolve, reject) => {
        go = (error) => (error === undefined ? resolve(LINK) : reject(error));
      }),
  );
  return async (error) => {
    await act(async () => go(error));
    await settle();
  };
}

// ---------- the app ----------

const FEATURES = ['core', 'assistant.screens', 'assistant.share'];
const TITLE = 'Margins of the board';
const screenOf = (words = 'Twelve jobs are open.'): ScreenDoc => ({
  format: 1,
  title: TITLE,
  root: {
    id: '01a2a0eb-d988-7487-a30c-f8ad4a428266',
    type: 'text',
    v: 1,
    settings: { text: { en: words } },
  },
});
const SCREEN = screenOf();

let app: MountedApp | undefined;
/** Hands another screen to the form, as its parent would. */
let setScreen: (screen: ScreenDoc) => void;
let outerSubmits: number;
let queries: QueryClient;

async function draw(
  options: { features?: string[]; screens?: boolean; ownSharesHref?: string } = {},
): Promise<void> {
  const { features = FEATURES, screens = true, ownSharesHref } = options;
  const api = {
    me: { get: async () => ({ ...meOf(), features }) },
    records: {},
    ...(screens
      ? {
          screens: {
            share: (input: Input) => {
              calls.push(structuredClone(input));
              const next = answers.shift();
              return next ? next() : Promise.resolve(input.to === 'link' ? LINK : MAIL);
            },
          },
        }
      : {}),
  } as unknown as RuntimeApi;
  function Beside() {
    const [screen, set] = useState(SCREEN);
    setScreen = set;
    queries = useQueryClient();
    return (
      <form
        onSubmit={() => {
          outerSubmits += 1;
        }}
      >
        <Suspense fallback={<p>loading</p>}>
          <ShareScreen screen={screen} {...(ownSharesHref ? { ownSharesHref } : {})} />
        </Suspense>
      </form>
    );
  }
  app = await mountApp(
    config([page('home', 'Home', node('text', { text: 'Home' }))], [nav('n1', 'Home', 'home')]),
    '/p/home',
    {
      api,
      children: <Beside />,
      around: (inner) => <I18nextProvider i18n={i18n}>{inner}</I18nextProvider>,
    },
  );
  await settle();
}

// ---------- hands and eyes ----------

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const inside = <E extends HTMLElement = HTMLElement>(sel: string) => [
  ...(dialog()?.querySelectorAll<E>(sel) ?? []),
];
const named = (name: string, within: ParentNode | null = dialog()) =>
  [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
const trigger = () => named(T.share as string, app?.host ?? null) as HTMLButtonElement;
/** The control a label of this text belongs to. */
function field<E extends HTMLElement = HTMLInputElement>(label: string | undefined): E {
  const found = inside<HTMLLabelElement>('label').find((l) => l.textContent === label);
  const control = found && document.getElementById(found.htmlFor);
  if (!control) throw new Error(`no field ${label}`);
  return control as E;
}
const has = (label: string | undefined) => inside('label').some((l) => l.textContent === label);
const described = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => {
      const found = document.getElementById(id);
      if (!found) throw new Error(`no element ${id}`);
      return found.textContent;
    });
const alerts = () => inside('[role="alert"]').map((el) => el.textContent);
const statuses = () =>
  inside('[role="status"]')
    .map((el) => el.textContent)
    .filter(Boolean);
const group = (label: string | undefined) => {
  const found = inside('[role="radiogroup"]').find(
    (g) => document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent === label,
  );
  if (!found) throw new Error(`no choice ${label}`);
  return found;
};

async function click(el: Element | undefined): Promise<void> {
  if (!el) throw new Error('nothing to click');
  await act(async () => (el as HTMLElement).click());
  await settle();
}
const open = async () => {
  trigger().focus();
  await click(trigger());
};
const share = () => click(named(T.share as string));
const choose = (label: string | undefined) => click(field(label));
async function type(label: string | undefined, value: string): Promise<void> {
  const el = field<HTMLInputElement | HTMLTextAreaElement>(label);
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** Opens the form and chooses to send a link by mail to these addresses. */
async function mailTo(emails: string): Promise<void> {
  await open();
  await choose(T.toEmail);
  await type(T.emails, emails);
}

/** One key on the element that has the focus, with what a browser does then by itself. */
async function key(name: string, shiftKey = false): Promise<void> {
  const el = document.activeElement as HTMLElement;
  await act(async () => {
    const init = { key: name, code: name, shiftKey, bubbles: true, cancelable: true };
    if (!el.dispatchEvent(new KeyboardEvent('keydown', init))) return;
    if (name === 'Enter' && el.tagName === 'BUTTON') el.click();
    else if (name === 'Enter' && el.tagName === 'INPUT') {
      // A browser submits through the form's button, and not at all when that is disabled.
      const { form } = el as HTMLInputElement;
      form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    } else if (name.startsWith('Arrow') && (el as HTMLInputElement).type === 'radio') {
      const { name: of } = el as HTMLInputElement;
      const radios = inside<HTMLInputElement>('input').filter((r) => r.name === of);
      const next = radios[(radios.indexOf(el as HTMLInputElement) + 1) % radios.length];
      next?.focus();
      next?.click();
    } else if (name === 'Tab') {
      const stops = inside('button, input, textarea, a[href]').filter(
        (s) => (s as HTMLInputElement).type !== 'radio' || (s as HTMLInputElement).checked,
      );
      stops[stops.indexOf(el) + (shiftKey ? -1 : 1)]?.focus();
    }
  });
  await settle();
}
async function tabTo(el: () => HTMLElement | undefined): Promise<void> {
  for (let i = 0; i < 12 && document.activeElement !== el(); i++) await key('Tab');
  expect(document.activeElement).toBe(el());
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ids = () => calls.map((c) => c.commandId);

// Its code is a chunk: compiled here, under the limit of a hook, and not in the first test.
beforeAll(async () => {
  await import('../../src/share/ShareScreen.tsx');
});

beforeEach(async () => {
  calls = [];
  answers = [];
  outerSubmits = 0;
  await i18n.changeLanguage('en');
});

afterEach(async () => {
  await app?.unmount();
  app = undefined;
  onlineManager.setOnline(true);
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the share form', () => {
  it('a link: the exact input, without a title, addresses or a note', async () => {
    await draw();
    await open();
    expect(field(T.link).checked).toBe(true);
    expect(field(T.toLink).checked).toBe(true);
    expect(has(T.emails) || has(T.note)).toBe(false);
    await share();
    expect(calls).toEqual([
      {
        screen: SCREEN,
        kind: 'link',
        to: 'link',
        lang: 'en',
        timeZone: zone,
        commandId: expect.stringMatching(UUID),
      },
    ]);
    // A form around "Share" (the box of the assistant, say) is not sent with it.
    expect(outerSubmits).toBe(0);
  });

  it('a mailed link: the addresses, the title and the note', async () => {
    await draw();
    await mailTo('mia@acme.example');
    await type(T.title, ' Jobs of the week ');
    await type(T.note, 'See the third row.\nThanks');
    await share();
    expect(calls).toEqual([
      {
        screen: SCREEN,
        kind: 'link',
        to: 'email',
        emails: ['mia@acme.example'],
        title: 'Jobs of the week',
        note: 'See the third row.\nThanks',
        lang: 'en',
        timeZone: zone,
        commandId: expect.stringMatching(UUID),
      },
    ]);
  });

  it('a copy goes by mail alone and asks no "how"', async () => {
    await draw();
    await open();
    await choose(T.copy);
    expect(has(T.toLink) || has(T.toEmail)).toBe(false);
    await type(T.emails, 'mia@acme.example');
    await share();
    expect(calls).toEqual([
      {
        screen: SCREEN,
        kind: 'copy',
        to: 'email',
        emails: ['mia@acme.example'],
        lang: 'en',
        timeZone: zone,
        commandId: expect.stringMatching(UUID),
      },
    ]);
  });

  it('does not send what was typed in a field that is not shown any more', async () => {
    await draw();
    await mailTo('mia@acme.example');
    await type(T.note, 'Secret');
    await choose(T.toLink);
    await share();
    expect(calls[0]).toMatchObject({ kind: 'link', to: 'link' });
    expect(Object.keys(calls[0] ?? {})).not.toContain('emails');
    expect(Object.keys(calls[0] ?? {})).not.toContain('note');
  });

  it('says what each of the two means, and never puts the title of the screen in', async () => {
    await draw();
    await open();
    expect(described(field(T.link))).toEqual([T.linkHelp]);
    expect(described(field(T.copy))).toEqual([T.copyHelp]);
    expect(field(T.title).value).toBe('');
    expect(described(field(T.title)).join()).toContain('"Shared screen"');
    expect(document.body.innerHTML).not.toContain(TITLE);
    await share();
    expect(calls[0]).not.toHaveProperty('title');
    expect(document.body.innerHTML).not.toContain(TITLE);
  });

  it.each([
    ['without assistant.share', { features: ['core', 'assistant.screens'] }],
    ['without assistant.screens', { features: ['core', 'assistant.share'] }],
    ['with a client that cannot share', { screens: false }],
  ])('draws nothing %s', async (_, options) => {
    await draw(options);
    expect(app?.host.querySelector('form')?.innerHTML).toBe('');
  });

  it('no address, only separators: said at the field, and nothing is sent', async () => {
    await draw();
    await mailTo(' ,;\n ');
    await share();
    expect(calls).toEqual([]);
    const emails = field(T.emails);
    expect(alerts()).toEqual([REFUSED.emails?.required]);
    expect(emails.getAttribute('aria-invalid')).toBe('true');
    expect(described(emails)).toContain(REFUSED.emails?.required);
    expect(document.activeElement).toBe(emails);
    // Over once the field changes.
    await type(T.emails, 'a@b.example');
    expect(alerts()).toEqual([]);
    expect(emails.hasAttribute('aria-invalid')).toBe(false);
  });

  it('five addresses with commas, semicolons and line breaks, each once, and the number left', async () => {
    await draw();
    await mailTo('');
    const left = () => described(field(T.emails))[1];
    expect(left()).toBe('You can add 5 more addresses.');
    await type(T.emails, 'a@x.example, b@x.example;c@x.example\r\nd@x.example,\n');
    expect(left()).toBe('You can add 1 more address.');
    await type(
      T.emails,
      'a@x.example, b@x.example;c@x.example\r\nd@x.example,\n A@X.example\ne@x.example',
    );
    expect(left()).toBe('You can add 0 more addresses.');
    await share();
    expect(calls[0]?.emails).toEqual(['a', 'b', 'c', 'd', 'e'].map((n) => `${n}@x.example`));
  });

  it('a sixth address is said at the field, and nothing is sent', async () => {
    await draw();
    await mailTo(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => `${n}@x.example`).join(', '));
    await share();
    expect(calls).toEqual([]);
    expect(alerts()).toEqual(['Enter at most 5 addresses.']);
    expect(described(field(T.emails))).toContain('Enter at most 5 addresses.');
  });

  it('too long: the title, the note and an address, each at its field, and nothing is sent', async () => {
    await draw();
    const long = `${'a'.repeat(250)}@x.example`;
    await mailTo(`mia@acme.example\n${long}`);
    await type(T.title, 'T'.repeat(121));
    await type(T.note, 'N'.repeat(501));
    await share();
    expect(calls).toEqual([]);
    expect(described(field(T.emails)).at(-1)).toBe(
      `${long} This address is too long: at most 254 characters.`,
    );
    expect(described(field(T.title)).at(-1)).toBe('The title is too long: at most 120 characters.');
    expect(described(field(T.note)).at(-1)).toBe('The note is too long: at most 500 characters.');
    expect(alerts()).toHaveLength(3);
    await type(T.title, 'T'.repeat(120));
    await type(T.note, 'N'.repeat(500));
    await type(T.emails, 'not an address');
    await share();
    // Whether an address is right is the server's to say.
    expect(calls[0]?.emails).toEqual(['not an address']);
  });

  it('a refusal stands at the field it names, with the text of its code', async () => {
    await draw();
    await mailTo('mia@acme.example');
    refuse(issues(['kind', 'invalid'], ['emails', 'not_allowed'], ['note', 'not_allowed']));
    await share();
    expect(described(group(T.what))).toEqual([REFUSED.kind?.invalid]);
    expect(group(T.what).getAttribute('aria-invalid')).toBe('true');
    expect(described(field(T.emails)).at(-1)).toBe(REFUSED.emails?.not_allowed);
    expect(described(field(T.note)).at(-1)).toBe(REFUSED.note?.not_allowed);
    expect(alerts()).toHaveLength(3);
    // The first of them has the focus; what was typed is still there.
    expect(document.activeElement).toBe(field(T.link));
    expect(field(T.emails).value).toBe('mia@acme.example');
  });

  it.each([
    ['screen', 'too_large', REFUSED.screen?.too_large],
    ['screen.root.settings.filter', 'filter', REFUSED.screen?.filter],
    ['screen', 'share_day', REFUSED.screen?.share_day],
    ['timeZone', 'invalid', REFUSED.timeZone?.invalid],
    ['commandId', 'key_reused', REFUSED.commandId?.key_reused],
    ['title', 'too_big', T.failed],
    ['screen', 'never_heard_of', T.failed],
    ['', 'required', T.failed],
  ])('a refusal of "%s" (%s) stands above the buttons', async (path, code, text) => {
    await draw();
    await open();
    refuse(issues([path, code]));
    await share();
    expect(alerts()).toEqual([text]);
    expect(inside('[aria-invalid]')).toEqual([]);
  });

  it('a code of a field without a text gives the general one, at that field', async () => {
    await draw();
    await mailTo('mia@acme.example');
    refuse(issues(['note', 'never_heard_of']));
    await share();
    expect(described(field(T.note)).at(-1)).toBe(T.failed);
    expect(alerts()).toEqual([T.failed]);
  });

  it('the third of four addresses is refused: that one is named and no other', async () => {
    await draw();
    await mailTo('a@x.example, b@x.example\nmia@, d@x.example');
    refuse(issues(['emails.2', 'invalid']));
    await share();
    expect(alerts()).toEqual([`mia@ ${REFUSED.emails?.invalid}`]);
    expect(described(field(T.emails)).at(-1)).toBe(`mia@ ${REFUSED.emails?.invalid}`);
    expect(inside('[role="alert"] [dir="ltr"]').map((e) => e.textContent)).toEqual(['mia@']);
  });

  it.each(['share_no_export', 'share_unavailable'])(
    'after %s a link can be chosen',
    async (code) => {
      await draw();
      await open();
      await choose(T.copy);
      await type(T.emails, 'mia@acme.example');
      refuse(issues(['kind', code]));
      await share();
      expect(described(group(T.what))).toEqual([REFUSED.kind?.[code]]);
      expect(document.activeElement).toBe(field(T.copy));
      await choose(T.link);
      expect(alerts()).toEqual([]);
      await share();
      expect(calls).toHaveLength(2);
      expect(calls[1]).toMatchObject({ kind: 'link', to: 'link' });
      expect(field(T.address).value).toBe(`${window.location.origin}/shared/${ID}`);
    },
  );

  it.each([
    ['FORBIDDEN', 403],
    ['NOT_FOUND', 404],
    ['TENANT_READ_ONLY', 402],
    ['RATE_LIMITED', 429],
  ])('%s: one general text, and what was typed stays', async (code, status) => {
    await draw();
    await mailTo('mia@acme.example');
    refuse(answerOf(code, status));
    await share();
    expect(alerts()).toEqual([T.failed]);
    expect(field(T.emails).value).toBe('mia@acme.example');
  });

  it('two quick presses and Enter give one call; the fields stand still while it is sent', async () => {
    await draw();
    await open();
    const release = hold();
    await act(async () => {
      named(T.share as string)?.click();
      named(T.share as string)?.click();
    });
    expect(statuses()).toEqual([T.sending]);
    expect(named(T.share as string)?.getAttribute('aria-disabled')).toBe('true');
    expect(field(T.title).readOnly).toBe(true);
    field(T.title).focus();
    await key('Enter');
    await share();
    await choose(T.copy);
    expect(field(T.link).checked).toBe(true);
    await release();
    expect(calls).toHaveLength(1);
    expect(field(T.address).value).toContain(ID);
  });

  it('done with a link: its whole address, copied, and said that it was', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await draw();
    await open();
    await share();
    const address = field(T.address);
    expect(address.value).toBe(`${window.location.origin}/shared/${ID}`);
    expect(address.readOnly).toBe(true);
    expect(document.activeElement?.textContent).toBe(T.ready);
    expect(statuses()).toEqual([]);
    await click(named(T.copyAddress as string));
    expect(writeText.mock.calls).toEqual([[address.value]]);
    expect(statuses()).toEqual([T.copied]);
  });

  it('without a clipboard the address is selected, and that is said', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    await draw();
    await open();
    await share();
    await click(named(T.copyAddress as string));
    const address = field(T.address);
    expect(statuses()).toEqual([T.notCopied]);
    expect(document.activeElement).toBe(address);
    expect([address.selectionStart, address.selectionEnd]).toEqual([0, address.value.length]);
  });

  it('done by mail: the mails are being sent, never "sent", and no address', async () => {
    await draw();
    await mailTo('mia@acme.example');
    await share();
    expect(document.activeElement?.textContent).toBe('The mails are being sent.');
    expect(has(T.address)).toBe(false);
    expect(dialog()?.textContent).not.toContain('mia@acme.example');
  });

  it('opened, filled in, sent and closed by keyboard alone; the focus is back on the button', async () => {
    await draw();
    trigger().focus();
    await key('Enter');
    expect(document.activeElement).toBe(field(T.link));
    await tabTo(() => field(T.toLink));
    await key('ArrowDown');
    expect(document.activeElement).toBe(field(T.toEmail));
    await tabTo(() => field(T.emails));
    // A line break in the addresses, not a press of the button.
    await key('Enter');
    expect(calls).toEqual([]);
    await type(T.emails, 'mia@acme.example');
    await tabTo(() => field(T.title));
    await type(T.title, 'Jobs');
    await key('Enter');
    expect(calls).toHaveLength(1);
    expect(document.activeElement?.textContent).toBe(T.mailing);
    await key('Escape');
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it.each(['Escape', CANCEL, CLOSE])('closed with %s and opened again it is empty', async (how) => {
    await draw();
    await mailTo('mia@');
    await type(T.title, 'Jobs');
    await type(T.note, 'Hello');
    refuse(issues(['emails.0', 'invalid']));
    await share();
    if (how === 'Escape') await key('Escape');
    else await click(named(how));
    expect(dialog()).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/mia@|Jobs|Hello/);
    expect(document.activeElement).toBe(trigger());
    await open();
    expect(field(T.toLink).checked).toBe(true);
    expect(field(T.title).value).toBe('');
    expect(alerts()).toEqual([]);
    await choose(T.toEmail);
    expect([field(T.emails).value, field(T.note).value]).toEqual(['', '']);
  });

  it('opened again before the closing animation is over it is empty as well', async () => {
    const styleOf = window.getComputedStyle.bind(window);
    // Styles that animate, which the test's document has none of: the dialog stays until they end.
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (el) =>
        new Proxy(styleOf(el), {
          get: (style, name) => {
            if (name !== 'animationName') return Reflect.get(style, name, style);
            // Read when asked for: a computed style follows its element.
            return (el as HTMLElement).dataset.state === 'open' ? 'enter' : 'exit';
          },
        }),
    );
    await draw();
    await open();
    await type(T.title, 'Jobs');
    await key('Escape');
    expect(dialog()?.dataset.state).toBe('closed');
    await click(trigger());
    expect(dialog()?.dataset.state).toBe('open');
    expect(field(T.title).value).toBe('');
  });

  it('every field has its label and its hints, and every choice its name', async () => {
    await draw();
    await mailTo('');
    expect(dialog()?.getAttribute('aria-labelledby')).toBeTruthy();
    for (const control of inside<HTMLInputElement>('input, textarea')) {
      expect(control.labels?.length, control.outerHTML).toBe(1);
      // No hint that is not there, and nothing the browser keeps for the next time.
      described(control);
      if (control.type !== 'radio') expect(control.getAttribute('autocomplete')).toBe('off');
    }
    expect(described(field(T.emails))[0]).toContain('Up to 5');
    expect(described(field(T.note))[0]).toContain('500');
    expect(group(T.what).querySelectorAll('input')).toHaveLength(2);
    expect(group(T.how).querySelectorAll('input')).toHaveLength(2);
  });

  it('`ownSharesHref`: a link after sharing and when nobody knows, opened by the app', async () => {
    await draw({ ownSharesHref: '/settings/shared' });
    await open();
    expect(inside('a')).toEqual([]);
    refuse(new TypeError('Failed to fetch'));
    await share();
    expect(inside('a').map((a) => a.textContent)).toEqual([T.unknownLook]);
    await share();
    const [link] = inside('a');
    expect(link?.textContent).toBe(T.ownShares);
    expect(link?.getAttribute('href')).toBe('/settings/shared');
    await click(link);
    expect(app?.navigate.mock.calls).toEqual([['/settings/shared']]);
    expect(dialog()).toBeNull();
  });

  it('without `ownSharesHref` there is no link, also when nobody knows', async () => {
    await draw();
    await open();
    refuse(new TypeError('Failed to fetch'));
    await share();
    expect(alerts()).toEqual([`${T.unknown}${T.unknownAgain}`]);
    expect(inside('a')).toEqual([]);
    await share();
    expect(inside('a')).toEqual([]);
  });

  it('nothing of it goes into a log line, the address or the browser, and nothing stays when closed', async () => {
    const written = ['log', 'info', 'warn', 'error', 'debug'].map((name) =>
      vi.spyOn(console, name as 'log').mockImplementation(() => {}),
    );
    const before = window.location.href;
    await draw();
    await mailTo('mia@acme.example');
    await type(T.title, 'Jobs of the week');
    await type(T.note, 'Third row');
    refuse(new TypeError('Failed to fetch'));
    await share();
    refuse(issues(['emails.0', 'invalid']));
    await share();
    await share();
    const lines = JSON.stringify(written.flatMap((spy) => spy.mock.calls.map(String)));
    expect(lines).not.toMatch(/mia@|Jobs of|Third row|Margins|Twelve/);
    expect(window.location.href).toBe(before);
    expect(app?.navigate).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/mia@|Jobs of/);
    // The query client keeps the input of a call for minutes, unless it is told not to.
    await key('Escape');
    expect(queries.getMutationCache().getAll()).toEqual([]);
  });
});

describe('the share form: the command', () => {
  it('is the same after an error with nothing changed, also with an equal screen as a new object', async () => {
    await draw();
    await mailTo('mia@acme.example');
    refuse(answerOf('RATE_LIMITED', 429));
    await share();
    refuse(new TypeError('Failed to fetch'));
    await share();
    // Equal in what it holds; the order of its members is no difference.
    const { root, title, format } = structuredClone(SCREEN);
    await act(async () => setScreen({ root, title, format }));
    expect(alerts()).toEqual([`${T.unknown}${T.unknownAgain}`]);
    await share();
    expect(calls).toHaveLength(3);
    expect(new Set(ids()).size).toBe(1);
  });

  it.each<[string, () => Promise<void>]>([
    ['the title', () => type(T.title, 'Jobs')],
    ['the addresses', () => type(T.emails, 'noor@acme.example')],
    ['the note', () => type(T.note, 'Hello')],
    ['what is shared', () => choose(T.copy)],
    ['how', () => choose(T.toLink)],
    ['the screen', async () => act(async () => setScreen(screenOf('Nine costs.')))],
    ['the language', async () => act(async () => void (await i18n.changeLanguage('ar-XB')))],
  ])(
    'is a new one after a change of %s, and no promise stands there any more',
    async (_, change) => {
      await draw();
      await mailTo('mia@acme.example');
      refuse(new TypeError('Failed to fetch'));
      await share();
      expect(alerts()).toEqual([`${T.unknown}${T.unknownAgain}`]);
      await change();
      await settle();
      const now = catalogs[i18n.language].sharing.form;
      expect(alerts()).toEqual([`${now.unknown}${now.unknownChanged}`]);
      await click(named(now.share));
      expect(calls).toHaveLength(2);
      expect(new Set(ids()).size).toBe(2);
    },
  );

  it('is a new one after a change that was taken back', async () => {
    await draw();
    await open();
    refuse(answerOf('RATE_LIMITED', 429));
    await share();
    await type(T.title, 'J');
    await type(T.title, '');
    await share();
    expect(new Set(ids()).size).toBe(2);
  });

  it('is a new one when the server refused the id itself', async () => {
    await draw();
    await open();
    refuse(issues(['commandId', 'key_reused']));
    await share();
    await share();
    expect(new Set(ids()).size).toBe(2);
  });

  it('is another when the same is shared again in a new opening', async () => {
    await draw();
    for (let i = 0; i < 2; i++) {
      await mailTo('mia@acme.example');
      await share();
      await click(named(CLOSE));
    }
    expect(calls).toHaveLength(2);
    expect(new Set(ids()).size).toBe(2);
    expect({ ...calls[0], commandId: '' }).toEqual({ ...calls[1], commandId: '' });
  });

  it('a screen that changed while it was sent: the promise is not made', async () => {
    await draw();
    await open();
    const release = hold();
    await share();
    await act(async () => setScreen(screenOf('Nine costs.')));
    await release(new TypeError('Failed to fetch'));
    expect(alerts()).toEqual([`${T.unknown}${T.unknownChanged}`]);
    await share();
    expect(new Set(ids()).size).toBe(2);
    expect(calls[1]?.screen).toEqual(screenOf('Nine costs.'));
  });
});

describe('the share form: the network', () => {
  it('without a connection: one call at once, the text for no answer, and none later', async () => {
    await draw();
    await open();
    await act(async () => onlineManager.setOnline(false));
    const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
    refuse(new TypeError('Failed to fetch'));
    await share();
    expect(calls).toHaveLength(1);
    // Where the form is higher than the window, the text comes into view.
    expect(shown.mock.contexts).toEqual([inside('[role="alert"]')[0]]);
    expect(alerts()).toEqual([`${T.unknown}${T.unknownAgain}`]);
    await key('Escape');
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(calls).toHaveLength(1);
  });

  it('a refusal does not say that nobody knows', async () => {
    await draw();
    await open();
    refuse(answerOf('FORBIDDEN', 403));
    await share();
    expect(dialog()?.textContent).not.toContain(T.unknown);
  });

  it.each([
    ['503', () => answerOf('SERVICE_UNAVAILABLE', 503)],
    ['502 of a proxy', () => Object.assign(new Error('Bad Gateway'), { status: 502 })],
    ['an answer that is none', () => new Error('Invalid RPC response')],
  ])('%s: the same text, and the same command at the next press', async (_, error) => {
    await draw();
    await open();
    refuse(error());
    await share();
    expect(alerts()).toEqual([`${T.unknown}${T.unknownAgain}`]);
    await share();
    expect(new Set(ids()).size).toBe(1);
    expect(field(T.address).value).toContain(ID);
  });

  it.each<[string, unknown]>([
    ['the share', undefined],
    ['a refusal', issues(['emails.0', 'invalid'])],
    ['no answer', new TypeError('Failed to fetch')],
  ])(
    '%s that comes after the form was closed changes nothing in the next one',
    async (_, error) => {
      await draw();
      await open();
      const release = hold();
      await share();
      await key('Escape');
      await open();
      await type(T.title, 'The second');
      await release(error);
      expect(field(T.title).value).toBe('The second');
      expect(alerts()).toEqual([]);
      expect(statuses()).toEqual([]);
      await share();
      expect(calls).toHaveLength(2);
      expect(new Set(ids()).size).toBe(2);
    },
  );
});

describe('the share form: right to left', () => {
  it('an address reads from the left, a title and a note as they are written', async () => {
    await i18n.changeLanguage('ar-XB');
    const X = catalogs['ar-XB'].sharing.form as Record<string, string>;
    await draw();
    await click(named(X.share as string, app?.host ?? null));
    await click(field(X.toEmail));
    expect(field(X.emails).dir).toBe('ltr');
    expect(field(X.title).dir).toBe('auto');
    expect(field(X.note).dir).toBe('auto');
    await type(X.emails, 'mia@');
    refuse(issues(['emails.0', 'invalid']));
    await click(named(X.share as string));
    expect(inside('[role="alert"] [dir="ltr"]').map((e) => e.textContent)).toEqual(['mia@']);
    expect(calls[0]?.lang).toBe('ar-XB');
    await click(field(X.toLink));
    await click(named(X.share as string));
    expect(field(X.address).dir).toBe('ltr');
  });
});
