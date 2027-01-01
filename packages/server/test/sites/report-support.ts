// A visitor who reports a website with the page's own forms, as a browser without script does: what a
// page holds is read by a parser that is not the renderer's, and a form is sent with all its fields.
import { withConn } from '@erp/db/testing';
import { DomUtils, parseDocument } from 'htmlparser2';
import { ask } from './serve-support.ts';

type App = Parameters<typeof ask>[0];
type Element = ReturnType<typeof DomUtils.getElementsByTagName>[number];

export interface SeenForm {
  action: string;
  /** What is sent when nothing is changed, the names with a value only. */
  fields: Record<string, string>;
}
export interface SeenPage {
  status: number;
  headers: Headers;
  html: string;
  /** The text a person reads, hidden fields and the style left out. */
  text: string;
  title: string;
  lang: string;
  dir: string;
  forms: SeenForm[];
  links: string[];
  /** The id of the field that has the focus when the page opens. */
  focus: string | null;
  byId(id: string): Element | undefined;
}

export async function readPage(answer: Response): Promise<SeenPage> {
  const html = await answer.text();
  const dom = parseDocument(html);
  const all = (name: string, root: Parameters<typeof DomUtils.getElementsByTagName>[1] = dom) =>
    DomUtils.getElementsByTagName(name, root);
  const forms = all('form').map((form) => {
    const fields: Record<string, string> = {};
    for (const field of [...all('input', form), ...all('textarea', form)]) {
      const { name = '', type, value = '', checked } = field.attribs;
      if (type === 'radio' && checked === undefined) continue;
      fields[name] = field.name === 'textarea' ? DomUtils.textContent(field) : value;
    }
    return { action: form.attribs.action ?? '', fields };
  });
  const [page] = all('html');
  return {
    status: answer.status,
    headers: answer.headers,
    html,
    text: all('body')
      .map((body) => DomUtils.textContent(body))
      .join(' '),
    title: all('title').map(DomUtils.textContent).join(),
    lang: page?.attribs.lang ?? '',
    dir: page?.attribs.dir ?? '',
    forms,
    links: all('a').map((a) => a.attribs.href ?? ''),
    focus: all('*').find(({ attribs }) => attribs.autofocus !== undefined)?.attribs.id ?? null,
    byId: (id) => all('*').find(({ attribs }) => attribs.id === id),
  };
}

export interface Visitor {
  open(address: string, headers?: Record<string, string>): Promise<SeenPage>;
  /** Sends one form of a page, with `typed` over what stands in it. */
  press(
    page: SeenPage,
    typed?: Record<string, string>,
    opts?: { form?: number; headers?: Record<string, string> },
  ): Promise<SeenPage>;
}

/** A visitor of `host` at the address `ip`. */
export function visitor(app: App, host: string, ip: string): Visitor {
  const from = { 'x-forwarded-for': ip, 'user-agent': 'made-up-browser/1.0' };
  return {
    open: async (address, headers = {}) =>
      readPage(await ask(app, `https://${host}${address}`, { headers: { ...from, ...headers } })),
    async press(page, typed = {}, { form = 0, headers = {} } = {}) {
      const found = page.forms[form];
      if (found === undefined) throw new Error(`the page has no form ${form}: ${page.text}`);
      const body = new URLSearchParams({ ...found.fields, ...typed });
      const sent = { ...from, origin: `https://${host}`, ...headers };
      return readPage(
        await ask(app, `https://${host}${found.action}`, { method: 'POST', body, headers: sent }),
      );
    },
  };
}

export interface StoredReport extends Record<string, unknown> {
  version_id: string;
  private: boolean;
  page: string;
  reason: string;
  text: string;
  email: string | null;
  suspect: boolean;
  new_sender: boolean;
}

export const reportsOf = (tenantId: string): Promise<StoredReport[]> =>
  withConn('migrator', 'platform', (c) =>
    c.query<StoredReport>(
      'select * from platform.site_reports where tenant_id = $1::uuid order by at, id',
      [tenantId],
    ),
  );
export const removeReports = (tenantId: string): Promise<unknown> =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.site_reports where tenant_id = $1::uuid', [tenantId]),
  );
