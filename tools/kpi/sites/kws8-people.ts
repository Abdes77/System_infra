// KWS8 (./kws8.mjs): the people who send, over HTTP as their browsers do. With script it is the
// page's own (`doorClient`, used as packages/site/src/parts/form/client.ts does); without, a browser
// that posts the form of the page, reads the page that answers, and presses its button.
//
// "Sent" is what the sender was told and nothing else: `{ state: 'sent' }` for the script, the way
// to the thanks for a browser. A line that broke, a 5xx and the page that says so are no answer, and
// the same words go out again the same way until there is one.
import { request as httpRequest } from 'node:http';
import { DomUtils, parseDocument } from 'htmlparser2';
import { doorClient } from '../../../packages/site/src/client/ticket.ts';
import type { Sent, Words } from './kws8-judge.ts';
import type { PlannedSending } from './kws8-plan.ts';
import { VISITOR_HEADER } from './kws8-visitors.ts';

/** Older than the two seconds the door wants. */
const AGE_MS = 5_000;
/** Presses before a sender gives up; a process that is killed is back long before. */
const PRESSES = 12;
/** Until the button is pressed again after no answer. */
const AGAIN_MS = 20;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

type Typed = Record<string, string>;
/** The form of a page: where it sends to and what it sends of itself; undefined without one. */
function formOf(html: string): { action: string | undefined; fields: Typed } | undefined {
  const [form] = DomUtils.getElementsByTagName('form', parseDocument(html).children);
  if (form === undefined) return undefined;
  const fields: Typed = {};
  for (const input of DomUtils.getElementsByTagName('input', form.children)) {
    const { name, value = '' } = input.attribs;
    if (name !== undefined) fields[name] = value;
  }
  return { action: form.attribs.action, fields };
}

/** What a person reads on a page. */
const readable = (html: string): string =>
  DomUtils.getElementsByTagName('main', parseDocument(html).children)
    .map((main) => DomUtils.textContent(main))
    .join(' ');

/** The line broke, or the answer never arrived. */
class Lost extends Error {}

interface Answer {
  status: number;
  headers: Headers;
  text: string;
}
export interface Website {
  host: string;
  /** The page with the form, as every visitor has it from one keeper. */
  page: string;
  path: string;
  /** The port of the process of the websites; waits while there is none. */
  port(): Promise<number>;
  /** A request is under way from here until what it gives is called; `sends`: with somebody's words. */
  busy(sends: boolean): () => void;
}

let addresses = 0;
/** An address of its own for each sending: the limits of the door are not measured here. */
const newAddress = (): string => {
  addresses += 1;
  return `40.${(addresses >> 16) & 255}.${(addresses >> 8) & 255}.${addresses & 255}`;
};

/** One request. `cutMs`: the sender's line breaks so long after the words have gone out. */
export async function ask(
  site: Pick<Website, 'host' | 'port' | 'busy'>,
  path: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    cutMs?: number;
  } = {},
): Promise<Answer> {
  const port = await site.port();
  const done = site.busy(options.method === 'POST');
  const { method = 'GET', headers = {}, body, cutMs } = options;
  try {
    return await new Promise<Answer>((resolve, reject) => {
      const lost = (error?: Error) => reject(new Lost(error?.message ?? 'cut'));
      const request = httpRequest(
        {
          host: '127.0.0.1',
          port,
          path,
          method,
          agent: false,
          headers: {
            ...headers,
            host: site.host,
            'x-forwarded-proto': 'https',
            ...(body === undefined
              ? {}
              : {
                  'content-type': 'application/x-www-form-urlencoded',
                  'content-length': String(Buffer.byteLength(body)),
                }),
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('error', lost);
          response.on('end', () => {
            const sent = new Headers();
            for (const [name, value] of Object.entries(response.headers)) {
              for (const one of [value ?? []].flat()) sent.append(name, one);
            }
            resolve({
              status: response.statusCode ?? 0,
              headers: sent,
              text: Buffer.concat(chunks).toString('utf8'),
            });
          });
        },
      );
      request.on('error', lost);
      request.end(body, () => {
        if (cutMs !== undefined) {
          setTimeout(() => {
            request.destroy();
            lost();
          }, cutMs);
        }
      });
    });
  } finally {
    done();
  }
}

/** What goes wrong with the next answer that says something. */
interface Trouble {
  next: 'lost' | 'cut' | null;
  cutMs: number;
}

/** One window of a browser at the page, for one sending and its corrections. */
class Window {
  readonly #address = newAddress();
  readonly #client: ReturnType<typeof doorClient>;
  readonly #hidden: Typed;
  /** The button of the page without script: where it leads, what it sends and when, on its clock. */
  #form: { action: string; fields: Typed; referer: string; clock: number };
  #plain: boolean;

  constructor(
    readonly site: Website,
    readonly visitor: string | null,
    script: boolean,
    readonly trouble: Trouble,
    readonly went: { plain: boolean },
  ) {
    this.#plain = !script;
    const form = formOf(site.page);
    if (!form?.action) throw new Error('the page has no form');
    this.#hidden = form.fields;
    this.#form = { action: form.action, fields: form.fields, referer: site.path, clock: 0 };
    const { _version, _page, _section } = form.fields as Record<string, string>;
    this.#client = doorClient({
      action: form.action,
      door: 'form',
      place: {
        versionId: _version as string,
        pageKey: _page as string,
        sectionId: _section as string,
      },
      wait: async () => {},
      fetch: (input, init) => this.#fetch(String(input), init),
    });
  }

  #headers(referer: string): Record<string, string> {
    return {
      origin: `https://${this.site.host}`,
      referer: `https://${this.site.host}${referer}`,
      'x-forwarded-for': this.#address,
      ...(this.visitor === null ? {} : { [VISITOR_HEADER]: this.visitor }),
    };
  }
  /** The one request that matters; its trouble is used up by it. */
  async #post(path: string, body: string, headers: Record<string, string>): Promise<Answer> {
    const { next, cutMs } = this.trouble;
    const answer = await ask(this.site, path, {
      method: 'POST',
      headers,
      body,
      ...(next === 'cut' ? { cutMs } : {}),
    }).finally(() => {
      if (next === 'cut') this.trouble.next = null;
    });
    // Only an answer that says "sent" is worth losing.
    if (next === 'lost' && (answer.status === 303 || /"state":"sent"/.test(answer.text))) {
      this.trouble.next = null;
      throw new Lost('lost on the way');
    }
    return answer;
  }
  async #fetch(input: string, init: RequestInit = {}): Promise<Response> {
    const headers = { ...this.#headers(this.site.path), accept: 'application/json' };
    const answer =
      init.method === 'POST'
        ? await this.#post(input, String(init.body), headers)
        : await ask(this.site, input, {
            headers: { ...headers, 'x-kws8-clock': String(-AGE_MS) },
          });
    return new Response(answer.text, { status: answer.status, headers: answer.headers });
  }

  /** Presses the button once; null: no answer. */
  async press(words: Words): Promise<'sent' | 'refused' | null> {
    try {
      return await (this.#plain ? this.#pressPlain(words) : this.#pressScript(words));
    } catch (error) {
      if (error instanceof Lost) return this.#none(error.message);
      throw error;
    }
  }
  /** Why there was no answer, for whoever reads that somebody gave up. */
  readonly none: string[] = [];
  #none(why: string): null {
    this.none.push(`${Math.round(performance.now())} ${why.slice(0, 120)}`);
    return null;
  }

  async #pressScript(words: Words): Promise<'sent' | 'refused' | null> {
    const values = new URLSearchParams();
    for (const [name, value] of Object.entries({ ...this.#hidden, ...typed(words) })) {
      values.append(name, value);
    }
    const answer = await this.#client.send(values);
    if (answer.state === 'plain') {
      this.#plain = true;
      return this.#pressPlain(words);
    }
    if (answer.state === 'refused') return 'refused';
    const { response } = answer;
    const text = await response.text();
    if (response.status >= 500) return this.#none(`${response.status} ${text}`);
    if (response.status === 200 && /"state":"sent"/.test(text)) return 'sent';
    if (response.status === 429) return 'refused';
    throw new Error(`the script was answered ${response.status} ${text.slice(0, 200)}`);
  }

  async #pressPlain(words: Words): Promise<'sent' | 'refused' | null> {
    this.went.plain = true;
    let page = '';
    // The form, the question, and the question once more for other words or a ticket used before.
    for (let pages = 0; pages < 5; pages++) {
      const { action, fields, referer, clock } = this.#form;
      const body = new URLSearchParams(
        Object.entries({ ...fields, ...typed(words) }).map(([name, value]) => [name, value]),
      );
      const answer = await this.#post(action, body.toString(), {
        ...this.#headers(referer),
        accept: ACCEPT,
        'x-kws8-clock': String(clock),
      });
      if (answer.status === 303) {
        const to = answer.headers.get('location') ?? '';
        if (!to.includes('/_s/form/sent')) throw new Error(`sent on to ${to}`);
        return 'sent';
      }
      if (answer.status >= 500) return this.#none(`${answer.status} ${readable(answer.text)}`);
      if (answer.status === 429) return 'refused';
      const form = formOf(answer.text);
      if (answer.status !== 200 || !form?.fields._ticket) {
        throw new Error(`a browser was answered ${answer.status} ${answer.text.slice(0, 200)}`);
      }
      this.#form = {
        action: form.action ?? action,
        fields: form.fields,
        referer: action,
        // Somebody reads the page before the button is pressed, each time.
        clock: clock + AGE_MS,
      };
      page = answer.text;
    }
    throw new Error(`the page asked five times: ${readable(page)}`);
  }
  /** Goes to the page that asks, without pressing its button. */
  async toTheQuestion(words: Words): Promise<void> {
    while (this.#form.clock === 0) {
      const { action, fields, referer } = this.#form;
      const body = new URLSearchParams(Object.entries({ ...fields, ...typed(words) }));
      const answer = await ask(this.site, action, {
        method: 'POST',
        headers: { ...this.#headers(referer), accept: ACCEPT },
        body: body.toString(),
      }).catch((error: unknown) => {
        if (error instanceof Lost) return null;
        throw error;
      });
      if (answer === null || answer.status >= 500) {
        await pause(AGAIN_MS);
        continue;
      }
      const form = formOf(answer.text);
      if (!form?.fields._ticket) throw new Error(`no question: ${answer.status}`);
      this.#form = {
        action: form.action ?? action,
        fields: form.fields,
        referer: action,
        clock: AGE_MS,
      };
    }
  }
}

const typed = ({ name, email, phone, message }: Words): Typed => ({
  name,
  email: email ?? '',
  phone: phone ?? '',
  message,
});

type Told = Pick<Sent, 'words' | 'said'>;

/**
 * Sends what is planned, until an answer says what became of it. `all`: every set of words that went
 * out, with what its sender was told; `plain`: some of it went without the script.
 */
export async function send(
  site: Website,
  planned: PlannedSending,
  who: { visitor: string | null; message: string },
): Promise<{ all: Told[]; plain: boolean }> {
  const { name, email, phone, manner, script, cutMs } = planned;
  const first: Words = { name, email, phone, message: who.message };
  const trouble: Trouble = {
    next: manner === 'cut' ? 'cut' : manner === 'lost' || manner === 'corrected' ? 'lost' : null,
    cutMs,
  };
  const went = { plain: false };
  const window = new Window(site, who.visitor, script, trouble, went);
  const all: Told[] = [];
  const told = (words: Words, said: Told['said']) => {
    all.push({ words, said });
    return { all, plain: went.plain };
  };

  if (manner === 'twice') {
    await window.toTheQuestion(first);
    const both = await Promise.all([window.press(first), window.press(first)]);
    // Who sees the thanks presses no more.
    const said = both.includes('sent') ? 'sent' : both.find((one) => one !== null);
    if (said) return told(first, said);
  }
  let words = first;
  for (let press = 0; press < PRESSES; press++) {
    const said = await window.press(words);
    if (said !== null) return told(words, said);
    await pause(AGAIN_MS);
    if (manner === 'corrected' && words === first) {
      // Nobody was told what became of the first ones; they may be stored, once.
      told(first, 'unknown');
      words = { ...first, message: `${first.message} (corrected)` };
    }
  }
  throw new Error(`no answer after ${PRESSES} presses:\n${window.none.join('\n')}`);
}
