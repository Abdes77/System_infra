// The script of the form (src/parts/form/client.ts) on the page the renderer draws, against a
// stand-in of the door: every state of `DoorAnswer`, what is shown for it, and what never happens.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ar from '../../locales/ar.json' with { type: 'json' };
import en from '../../locales/en.json' with { type: 'json' };
import sv from '../../locales/sv.json' with { type: 'json' };
import { form } from '../../src/parts/form/client.ts';
import type { FormAnswer } from '../../src/parts/form/index.tsx';
import { formPage } from '../support/form-page.ts';

const CATALOGS = { en, sv, ar };
type Language = keyof typeof CATALOGS;

interface Sent {
  url: string;
  body: URLSearchParams;
}
const sent: Sent[] = [];
const asked: string[] = [];
let tickets = 0;
/** What the door answers to a sending, one after the other; the last one stays. */
let answers: (() => Response)[] = [];

const json =
  (status: number, value: object, headers: Record<string, string> = {}) =>
  () =>
    Response.json(value, { status, headers });
const door = (status: number, code: string, more: object = {}) =>
  json(status, { code, ...more }, { 'x-door': code });

beforeEach(() => {
  vi.useFakeTimers();
  sent.length = 0;
  asked.length = 0;
  tickets = 0;
  answers = [json(200, { state: 'sent' })];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') {
      asked.push(String(url));
      tickets += 1;
      return Response.json({ ticket: `ticket-${tickets}` });
    }
    sent.push({ url: String(url), body: new URLSearchParams(String(init.body)) });
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    return (answer as () => Response)();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceWith(document.createElement('body'));
});

/** Without the style sheet and the script, which nothing here would load. */
const parse = (html: string) =>
  new DOMParser().parseFromString(
    html.replace(/<(?:link\b[^>]*|script\b[^>]*><\/script)>/g, ''),
    'text/html',
  );

function load(language: Language = 'en', given: { answer?: FormAnswer; preview?: boolean } = {}) {
  const parsed = parse(formPage(language, given));
  document.documentElement.dir = parsed.documentElement.dir;
  document.body.replaceWith(document.importNode(parsed.body, true));
  const section = document.querySelector('section.part-form') as HTMLElement;
  form(section);
  return section;
}
const q = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const control = (name: string) => q<HTMLInputElement>(`[name="${name}"]`);
const button = () => q<HTMLButtonElement>('form button');
function fill(values: Record<string, string> = {}) {
  const typed = { name: 'Maja', email: 'maja@a.example.test', q1: 'Street 1', ...values };
  for (const [name, value] of Object.entries(typed)) control(name).value = value;
}
/** Presses the button and lets everything that waits come to its end. */
async function press() {
  q('form').dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.advanceTimersByTimeAsync(10_000);
}
/** What a person sees of the notes and the errors. */
const shown = () =>
  [...document.querySelectorAll<HTMLElement>('[data-note], .wrong [data-code]')]
    .filter((one) => !one.hidden && !one.parentElement?.hidden)
    .map((one) => one.textContent);
const words = () => ({ name: control('name').value, q1: control('q1').value });

describe('before anything happens', () => {
  it('changes nothing of the page and asks nothing', () => {
    const before = parse(formPage('en'));
    const section = load();
    expect(section.innerHTML).toBe(before.querySelector('section.part-form')?.innerHTML);
    expect([asked, sent, shown()]).toEqual([[], [], []]);
  });

  it('frees a button the browser left disabled from the visit before', () => {
    const section = load();
    button().disabled = true;
    form(section);
    expect(button().disabled).toBe(false);
  });

  it('asks for a ticket at the first focus of a field, once', async () => {
    load();
    control('name').focus();
    control('email').focus();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(['/_s/ticket?for=form&version=v1&page=home&section=s1']);
  });
});

describe('`answered` with 200', () => {
  it.each(['en', 'sv', 'ar'] as const)(
    'thanks in the place of the form, in %s, and takes no second press',
    async (language) => {
      load(language);
      fill({ q3: '2', q4: 'yes', q5: '2027-02-03', message: 'One\nTwo' });
      await press();
      const thanks = q('.thanks');
      expect([q('form').hidden, thanks.hidden]).toEqual([true, false]);
      expect(document.activeElement).toBe(thanks);
      expect(thanks.getAttribute('role')).toBe('status');
      expect(button().disabled).toBe(true);
      await press();
      expect(sent).toHaveLength(1);
      expect(sent[0]?.url).toBe('/_s/form');
      expect(Object.fromEntries(sent[0]?.body ?? [])).toMatchObject({
        name: 'Maja',
        q1: 'Street 1',
        q3: '2',
        q4: 'yes',
        q5: '2027-02-03',
        message: 'One\nTwo',
        _more: '',
        _version: 'v1',
        _page: 'home',
        _section: 's1',
        _ticket: 'ticket-1',
      });
    },
  );

  it('sends once for two presses at once', async () => {
    load();
    fill();
    q('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await press();
    expect(sent).toHaveLength(1);
  });

  it('keeps nothing, sets no style and writes no text of its own', async () => {
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    load();
    fill();
    const text = document.body.textContent;
    await press();
    expect(stored).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
    expect(document.querySelector('[style]')).toBeNull();
    expect(document.body.textContent).toBe(text);
  });
});

describe('422', () => {
  it.each(['en', 'sv', 'ar'] as const)(
    'shows each error beside its field with the words of the page, in %s',
    async (language) => {
      const catalog = CATALOGS[language];
      answers = [
        json(422, {
          state: 'errors',
          errors: [
            { field: 'email', code: 'bad_email' },
            { field: 'q3', code: 'bad_choice' },
            { field: 'q5', code: 'bad_date' },
            { field: 'message', code: 'too_long' },
          ],
        }),
      ];
      load(language);
      fill();
      await press();
      expect(shown()).toEqual([
        catalog['form.error.email'],
        catalog['form.error.choice'],
        catalog['form.error.date'],
        catalog['form.error.tooLong'].replace('{max}', '5000'),
      ]);
      for (const name of ['email', 'q3', 'q5', 'message']) {
        expect(control(name).getAttribute('aria-invalid')).toBe('true');
        const id = control(name).getAttribute('aria-describedby') as string;
        expect(document.getElementById(id)?.hidden).toBe(false);
        expect(document.getElementById(id)?.parentElement).toBe(control(name).parentElement);
      }
      expect(control('name').hasAttribute('aria-invalid')).toBe(false);
      expect(document.activeElement).toBe(control('email'));
      expect(button().disabled).toBe(false);
      expect(words()).toEqual({ name: 'Maja', q1: 'Street 1' });

      // The next sending takes the errors away and goes with another ticket.
      answers = [json(200, { state: 'sent' })];
      await press();
      expect(shown()).toEqual([]);
      expect(document.querySelector('[aria-invalid], [aria-describedby]')).toBeNull();
      expect(sent.map((one) => one.body.get('_ticket'))).toEqual(['ticket-1', 'ticket-2']);
    },
  );

  it('has words waiting for every code the server can give a field', () => {
    load();
    const codes = (name: string) =>
      [...(control(name).parentElement?.querySelectorAll<HTMLElement>('[data-code]') ?? [])]
        .map((one) => one.dataset.code)
        .sort();
    expect(codes('name')).toEqual(['bad_text', 'required', 'too_long']);
    expect(codes('email')).toEqual(['bad_email', 'bad_text', 'one_of_two', 'too_long']);
    expect(codes('phone')).toEqual(['bad_phone', 'bad_text', 'too_long']);
    expect(codes('q1')).toEqual(['bad_text', 'required', 'too_long']);
    expect(codes('q2')).toEqual(['bad_text', 'too_long']);
    expect(codes('q3')).toEqual(['bad_choice', 'required']);
    expect(codes('q4')).toEqual(['bad_choice']);
    expect(codes('q5')).toEqual(['bad_date']);
  });

  it('with nothing it can show says that it did not go', async () => {
    answers = [json(422, { state: 'errors', errors: [{ field: 'q8', code: '"]<x' }] })];
    load();
    fill();
    await press();
    expect(shown()).toEqual([en['form.failed']]);
  });
});

describe('refused', () => {
  it.each([
    ['the door, too many', door(429, 'too_many'), 'form.wait'],
    ['the door, a ticket too big', door(413, 'too_large'), 'form.failed'],
    ['the door, another origin', door(403, 'wrong_origin'), 'form.failed'],
    [
      'the route’s limit, no header of the door',
      () => new Response('x', { status: 429 }),
      'form.wait',
    ],
    ['a site only looked at', json(403, { code: 'site_presentation_only' }), 'form.closed'],
    ['another 403', json(403, { code: 'other' }), 'form.failed'],
    ['a plain 404', () => new Response('Not Found', { status: 404 }), 'form.failed'],
    ['a server that fails', () => new Response('x', { status: 503 }), 'form.noAnswer'],
    ['a 403 that is no JSON', () => new Response('<html>', { status: 403 }), 'form.noAnswer'],
  ] as const)('%s: its sentence, the words stay', async (_name, answer, sentence) => {
    answers = [answer];
    load();
    fill();
    await press();
    expect(shown()).toEqual([en[sentence]]);
    expect(document.activeElement?.textContent).toBe(en[sentence]);
    expect(words()).toEqual({ name: 'Maja', q1: 'Street 1' });
    expect(button().disabled).toBe(false);
    expect(q('form').hidden).toBe(false);
  });

  it.each(['sv', 'ar'] as const)('says it in %s', async (language) => {
    answers = [door(429, 'too_many')];
    load(language);
    fill();
    await press();
    expect(shown()).toEqual([CATALOGS[language]['form.wait']]);
  });
});

describe('no answer', () => {
  it('says so, and the same words go with the same ticket', async () => {
    answers = [
      () => {
        throw new TypeError('the line is gone');
      },
      json(200, { state: 'sent' }),
    ];
    load();
    fill();
    await press();
    expect(shown()).toEqual([en['form.noAnswer']]);
    expect(button().disabled).toBe(false);
    await press();
    expect(sent.map((one) => one.body.get('_ticket'))).toEqual(['ticket-1', 'ticket-1']);
    expect(q('.thanks').hidden).toBe(false);
  });

  it('then the route’s limit, then taken: the same words with the same ticket all three times', async () => {
    answers = [
      () => {
        throw new TypeError('the line is gone');
      },
      () => new Response('429', { status: 429 }),
      json(200, { state: 'sent' }),
    ];
    load();
    fill();
    for (const sentence of ['form.noAnswer', 'form.wait'] as const) {
      await press();
      expect(shown()).toEqual([en[sentence]]);
      expect(button().disabled).toBe(false);
    }
    await press();
    expect(sent.map((one) => one.body.get('_ticket'))).toEqual(Array(3).fill('ticket-1'));
    expect(q('.thanks').hidden).toBe(false);
  });
});

describe('`plain`', () => {
  it('sends the ordinary way, without asking the script again', async () => {
    // Asked a second time for the same: the door's client gives up.
    answers = [door(200, 'confirm', { ticket: 'other' })];
    load();
    const submit = vi.spyOn(q<HTMLFormElement>('form'), 'submit').mockImplementation(() => {});
    fill();
    await press();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual([]);
  });

  it('is what a browser without the means for a ticket gets', async () => {
    vi.stubGlobal('crypto', {});
    load();
    const submit = vi.spyOn(q<HTMLFormElement>('form'), 'submit').mockImplementation(() => {});
    fill();
    await press();
    expect([submit.mock.calls.length, sent.length]).toEqual([1, 0]);
  });
});

describe('where the script does nothing', () => {
  it.each([
    ['the page that asks once more', { answer: { state: 'confirm', ticket: 't' } as const }],
    ['the page with errors', { answer: { state: 'errors', ticket: 't' } as const }],
    ['a preview', { preview: true }],
    ['the thanks', { answer: { state: 'sent' } as const }],
    ['too many', { answer: { state: 'too_many' } as const }],
    ['no answer of ours', { answer: { state: 'no_answer' } as const }],
  ])('%s', async (_name, given) => {
    load('en', given);
    const element = document.querySelector('form');
    const event = new Event('submit', { cancelable: true });
    element?.dispatchEvent(event);
    document.querySelector<HTMLElement>('input:not([type=hidden])')?.focus();
    await vi.advanceTimersByTimeAsync(10_000);
    expect([event.defaultPrevented, asked, sent]).toEqual([false, [], []]);
  });
});
