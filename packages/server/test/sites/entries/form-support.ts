// What the tests that send a form (track TWS8) share: a browser without script and the page's script,
// over the real app of the websites, and what such a browser reads on the page that answers.
import { getTenantDb } from '@erp/db';
import { DomUtils, parseDocument } from 'htmlparser2';
import type { TicketPlace } from '../../../src/sites/door/index.ts';
import type { StoredAnswers } from '../../../src/sites/entries/answers.ts';
import { env, ticketOf } from '../door/support.ts';
import { ask, type Online } from '../serve-support.ts';
import { entriesOf, type Entry as StoredEntry } from './lead-support.ts';

export type Typed = Record<string, string>;

export const BROWSER = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
export const SCRIPT = 'application/json';
export interface Way {
  accept?: string;
  referer?: string | null;
  query?: string;
  headers?: Record<string, string>;
}

/** Where the form of the example `consultancy` stands. */
export const CONTACT = { pageKey: 'contact', sectionId: 'contact-form' };
export const placeOf = (at: Online, over: Partial<TicketPlace> = {}): TicketPlace => ({
  versionId: at.versionId,
  ...CONTACT,
  ...over,
});
/** The hidden fields of a place, as the page has them. */
export const placed = ({ versionId, pageKey, sectionId }: TicketPlace): Typed => ({
  _version: versionId,
  _page: pageKey,
  _section: sectionId,
  _more: '',
});
/** A ticket the page's script fetched a while ago. */
export const ticket = (at: Online, place = placeOf(at)): string =>
  ticketOf(
    { tenantId: at.t.tenantId, siteId: at.siteId, host: at.host },
    { name: 'form' },
    { env },
    5_000,
    place,
  );

export interface Page {
  html: string;
  /** What a person reads in `<main>`. */
  text: string;
  h1: string[];
  links: string[];
  /** Where the form sends to, and its fields as the browser would send them; null without a form. */
  form: { action: string | undefined; fields: Typed } | null;
  wrong: Typed;
}
/** Reads a page as a browser does. */
export function read(html: string): Page {
  const root = parseDocument(html);
  const all = (name: string, from = root.children) => DomUtils.getElementsByTagName(name, from);
  const main = all('main');
  const [form] = all('form');
  const inputs = form ? ['input', 'textarea', 'select'].flatMap((name) => all(name, [form])) : [];
  const typedIn = (e: (typeof inputs)[number]) => {
    if (e.name === 'textarea') return DomUtils.textContent(e).replace(/^\n/, '');
    if (e.name !== 'select') return e.attribs.value ?? '';
    const options = all('option', [e]);
    return (options.find((one) => 'selected' in one.attribs) ?? options[0])?.attribs.value ?? '';
  };
  const byId = (id = '') => all('p').find((e) => e.attribs.id === id);
  return {
    html,
    text: main.map((e) => DomUtils.textContent(e)).join(' '),
    h1: all('h1').map((e) => DomUtils.textContent(e)),
    links: all('a').map((e) => e.attribs.href ?? ''),
    form: form
      ? {
          action: form.attribs.action,
          fields: Object.fromEntries(inputs.map((e) => [e.attribs.name ?? '', typedIn(e)])),
        }
      : null,
    wrong: Object.fromEntries(
      inputs
        .filter((e) => e.attribs['aria-invalid'] === 'true')
        .map((e) => [
          e.attribs.name ?? '',
          DomUtils.textContent(byId(e.attribs['aria-describedby']) ?? []),
        ]),
    ),
  };
}
export const pageOf = async (answer: Response): Promise<Page> => read(await answer.text());

/**
 * Sends to the app `app` gives at that moment; each sending comes from another address below `net`
 * (two numbers), for the counters of the door are those of the database in some files.
 */
export function formSender(app: () => Parameters<typeof ask>[0], net = '10.1') {
  let addresses = 0;
  /** Sends a form as a browser does: a line of a text ends with CRLF. */
  const post = (at: Online, fields: Typed, way: Way = {}): Promise<Response> => {
    const { accept = BROWSER, referer = `https://${at.host}/contact`, query = '', headers } = way;
    addresses += 1;
    const body = new URLSearchParams(
      Object.entries(fields).map(([name, value]) => [name, value.replace(/\r?\n/g, '\r\n')]),
    );
    return ask(app(), `https://${at.host}/_s/form${query}`, {
      method: 'POST',
      headers: {
        accept,
        origin: `https://${at.host}`,
        'content-type': 'application/x-www-form-urlencoded',
        'x-forwarded-for': `${net}.${addresses >> 8}.${addresses & 255}`,
        ...(referer === null ? {} : { referer }),
        ...headers,
      },
      body: body.toString(),
    });
  };
  /** Presses the button of a page that answered, as its browser does. */
  const press = (at: Online, page: Page, over: Typed = {}, way: Way = {}): Promise<Response> => {
    if (!page.form) throw new Error(`no form to press in: ${page.text}`);
    const { action = '', fields } = page.form;
    const address = new URL(action, `https://${at.host}`);
    return post(
      at,
      { ...fields, ...over },
      { referer: `https://${at.host}/_s/form${address.search}`, query: address.search, ...way },
    );
  };
  return { post, press };
}

export type Entry = Omit<StoredEntry, 'answers'> & { answers: StoredAnswers; suspect: boolean };
/** The entries of this site, the oldest first; none of these tests empties one. */
export const siteEntriesOf = async (at: Online): Promise<Entry[]> =>
  (await entriesOf({ db: getTenantDb(at.t.tenantId) })).filter(
    (entry) => entry.site_id === at.siteId,
  ) as Entry[];
