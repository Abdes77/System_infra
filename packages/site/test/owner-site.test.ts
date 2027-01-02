// @vitest-environment node
// The draft of the owner's own site, `templates/sites/owner.json`. It waits for the address and the
// e-mail of the company, which nobody gave, and it says nothing that only the loader of the plans
// may say: no price, no number, no plan.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  checkSite,
  fieldsOf,
  PARTS,
  renderPage,
  type SiteDoc,
  siteDocSchema,
  type Text,
} from '../src/index.ts';
import { plansCurrentSamples } from '../src/parts/plans/sample.ts';
import { all, hrefs, one, read, testBase, words } from './render/read.ts';

const root = new URL('../../../', import.meta.url);
const draft: SiteDoc = siteDocSchema.parse(
  JSON.parse(readFileSync(new URL('templates/sites/owner.json', root), 'utf8')),
);
const filled: SiteDoc = {
  ...draft,
  legal: { ...draft.legal, address: 'Example Street, Example Town', email: 'us@owner.example.com' },
};
const options = {
  features: ['sites.plans'],
  entitlements: ['staff'],
  imageIds: new Set<string>(),
};
const LANGUAGES = ['en', 'sv'] as const;
const sections = draft.pages.flatMap((page) => page.sections);

/** Every text of the document in `language`, with the place it stands at. */
function textsIn(language: string): [string, string][] {
  const found: [string, Text][] = draft.pages.flatMap(({ key, title, description }) => [
    [`${key} title`, title],
    [`${key} description`, description],
  ]);
  for (const { id, part: key, content } of sections) {
    const part = PARTS.find((one) => one.key === key);
    if (!part) throw new Error(`no part ${key}`);
    for (const { kind, path, value } of fieldsOf(part.schema, content)) {
      if (kind === 'text' || kind === 'markdown') found.push([`${id} ${path}`, value as Text]);
    }
  }
  return found.map(([place, text]) => [place, text[language] ?? '']);
}

const html = (doc: SiteDoc, pageKey: string, language: string, data = {}) =>
  renderPage({ doc, pageKey, language, data, base: testBase() });

describe('the check', () => {
  it('refuses the draft for the address and the e-mail, and for nothing else', () => {
    expect(checkSite(draft, options)).toEqual({
      ok: false,
      problems: [
        { path: 'legal.address', code: 'legal_missing' },
        { path: 'legal.email', code: 'legal_missing' },
      ],
    });
  });

  it('still refuses it when only one of the two is filled in', () => {
    for (const name of ['address', 'email'] as const) {
      const half = { ...filled, legal: { ...filled.legal, [name]: '' } };
      expect(checkSite(half, options)).toEqual({
        ok: false,
        problems: [{ path: `legal.${name}`, code: 'legal_missing' }],
      });
    }
  });

  it('accepts it with both, and has nothing to note', () => {
    expect(checkSite(filled, options)).toEqual({ ok: true, doc: filled, notes: [] });
  });

  it('accepts it only for the owner of the platform', () => {
    const codes = (change: object) => {
      const result = checkSite(filled, { ...options, ...change });
      return result.ok ? [] : result.problems.map(({ code }) => code);
    };
    expect(codes({ features: [] })).toEqual(['feature_missing']);
    expect(codes({ entitlements: [] })).toEqual(['entitlement_missing']);
  });
});

describe('what it holds', () => {
  it('has the six pages, no picture, and shows every public plan', () => {
    expect(draft.languages).toEqual(LANGUAGES);
    expect(draft.pages.map(({ key }) => key)).toEqual([
      'home',
      'plans',
      'questions',
      'contact',
      'legal',
      'privacy',
    ]);
    const plans = sections.filter(({ part }) => part === 'plans');
    expect(plans.map(({ content }) => content)).toEqual([expect.objectContaining({ items: [] })]);
    for (const { id, part: key, content } of sections) {
      const part = PARTS.find((one) => one.key === key);
      const kinds = part ? fieldsOf(part.schema, content).map(({ kind }) => kind) : ['image'];
      expect([id, kinds.includes('image')]).toEqual([id, false]);
    }
  });

  it('names the seller of the prices as the company, and claims no other detail', () => {
    const folder = new URL('packages/db/migrations/platform/', root);
    const sellers = readdirSync(folder)
      .map((file) => readFileSync(new URL(file, folder), 'utf8'))
      .flatMap((sql) => [
        ...sql.matchAll(
          /insert into platform\.sellers \(key, name, country\) values \('\w+', '([^']+)'/g,
        ),
      ])
      .map(([, name]) => name);
    expect(sellers).toEqual([draft.legal.companyName]);
    const { companyName: _, ...others } = draft.legal;
    expect(others).toEqual({
      address: '',
      email: '',
      phone: null,
      registerName: null,
      registerNumber: null,
      vatNumber: null,
      supervisor: null,
    });
  });

  it('quotes nobody, and gives no address of its own beside the legal details', () => {
    expect(sections.filter(({ part }) => part === 'quotes' || part === 'team')).toEqual([]);
    for (const { content } of sections.filter(({ part }) => part === 'contact')) {
      expect(content).toMatchObject({ address: null, phone: null, email: null, map: null });
    }
  });
});

describe.each(LANGUAGES)('its texts in %s', (language) => {
  const texts = textsIn(language);
  const findings = (pattern: RegExp) =>
    texts.flatMap(([place, text]) => {
      const said = pattern.exec(text);
      return said ? [`${place}: ${said[0]}`] : [];
    });

  it('are all there', () => {
    expect(texts.length).toBeGreaterThan(40);
    expect(texts.filter(([, text]) => text.trim() === '')).toEqual([]);
  });

  it('hold no digit, no currency and no per cent sign', () => {
    expect(findings(/\p{N}/u)).toEqual([]);
    expect(findings(/\p{Sc}|[%‰٪]/u)).toEqual([]);
    expect(
      findings(
        /\b(?:USD|EUR|SEK|NOK|DKK|GBP|CAD|kr|dollars?|euros?|pounds?|cents?|kronor|krona|öre|pund|per ?cent|procent)\b/iu,
      ),
    ).toEqual([]);
  });

  it('hold no number in words, no free time and no plan by its name', () => {
    expect(
      findings(
        /(?<!\p{L})(?:one|two|three|four|five|six|seven|eight|nine|ten|dozens?|hundreds?|thousands?|millions?|två|tre|fyra|fem|sex|sju|åtta|nio|tio|hundra|hundratals|tusen|tusentals|miljoner)(?!\p{L})/iu,
      ),
    ).toEqual([]);
    expect(
      findings(
        /(?<!\p{L})(?:free|trial|days?|months?|gratis|prov\p{L}*|dagar|månad\p{L}*)(?!\p{L})/iu,
      ),
    ).toEqual([]);
    expect(findings(/(?<!\p{L})(?:standard|limited)(?!\p{L})/iu)).toEqual([]);
  });

  it('are shown on every page, which is in that language', () => {
    for (const doc of [draft, filled]) {
      for (const { key, title } of doc.pages) {
        const page = read(html(doc, key, language));
        expect(one('html', page).attribs.lang).toBe(language);
        expect(words(one('title', page))).toBe(`${title[language]} – Vanyre`);
        expect(all('h1', page)).toHaveLength(1);
        expect(all('img', page)).toEqual([]);
      }
    }
    const shown = draft.pages.map(({ key }) =>
      words(one('body', read(html(draft, key, language)))),
    );
    for (const [place, text] of texts) {
      if (place.endsWith(' title') && draft.pages.some(({ key }) => place === `${key} title`)) {
        continue;
      }
      if (place.endsWith(' description')) continue;
      // The first line without the marks of Markdown links.
      const line = (text.split('\n')[0] ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
      expect([place, shown.some((page) => page.includes(line))]).toEqual([place, true]);
    }
  });

  it('lead to the address and the e-mail once they are filled in', () => {
    for (const key of ['contact', 'legal']) {
      const page = read(html(filled, key, language));
      expect(hrefs(page)).toContain('mailto:us@owner.example.com');
      expect(words(one('main', page))).toContain('Example Street, Example Town');
      expect(words(one('main', page))).toContain('Vanyre Group LLC');
    }
    expect(hrefs(read(html(draft, 'contact', language))).join()).not.toContain('mailto:');
  });

  it('stand around the plans the platform gives, and lead to signup without any', () => {
    const signup = (data: object) =>
      hrefs(one('main', read(html(filled, 'plans', language, data)))).filter((to) =>
        to.includes('/signup'),
      );
    expect(signup({})).toHaveLength(1);
    const current = plansCurrentSamples[0];
    expect(signup({ 'plans-all': { 'plans.current': current } })).toHaveLength(
      current?.cards.length ?? 0,
    );
  });
});
