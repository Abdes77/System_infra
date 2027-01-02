// A page with one section and what `show` of `test/support/part-page.ts` leaves out: the values of
// the loaders, the legal details of the site and any language.
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import {
  renderPage,
  type SiteBase,
  type SiteData,
  type SiteDoc,
  type SiteLegal,
} from '../../src/index.ts';
import { byClass, type Element, one, read, testBase } from '../render/read.ts';
import { both } from '../support/part-page.ts';

export const FULL_LEGAL: SiteLegal = {
  companyName: 'Timber Example AB',
  address: 'Some Street 1\n123 45 Town',
  email: 'hello@timber.example.com',
  phone: '+46 31 390 06 12',
  registerName: 'Bolagsverket',
  registerNumber: '559999-0001',
  vatNumber: 'SE559999000101',
  supervisor: 'The Board of Joiners',
};

interface Given {
  /** The value of the loader `profile.current`. */
  current?: unknown;
  legal?: SiteLegal;
  language?: string;
  visits?: SiteBase['visits'];
}

export function pageWith(
  part: string,
  variant: string,
  content: unknown,
  { current, legal = FULL_LEGAL, language = 'en', visits = null }: Given = {},
): { html: string; section: Element } {
  const [example] = EXAMPLE_SITES;
  if (example === undefined) throw new Error('no example');
  const doc: SiteDoc = {
    ...example.doc,
    languages: ['en', 'ar', 'sv', 'fa'],
    legal,
    nav: [],
    footer: [],
    pages: [
      {
        key: 'home',
        path: '/',
        title: both('A page', 'صفحة'),
        description: both('Of a site', 'من موقع'),
        noindex: false,
        sections: [{ id: 's1', part, variant, content, facts: [] }],
      },
    ],
  };
  const data: SiteData = current === undefined ? {} : { s1: { 'profile.current': current } };
  const html = renderPage({ doc, pageKey: 'home', language, data, base: testBase({ visits }) });
  const [section] = byClass(`part-${part}`, one('main', read(html)));
  if (section === undefined) throw new Error('the section is not in the page');
  return { html, section };
}
