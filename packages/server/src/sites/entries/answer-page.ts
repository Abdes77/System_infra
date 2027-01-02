// The pages that answer a sending without script (track TWS8, autobuild/SPEC.md Q45.802): the form
// once more, its errors, the refusal, the thanks. Each is the page of the document with the form's
// section alone, drawn by `renderPage` as every page is. It may hold what a person typed: it is
// kept by nobody, no search engine lists it, and the memory of the public pages (../pages.ts) is
// neither asked nor filled. Its referrer policy is the one of every page (`sealAnswer`): with
// `no-referrer` the browser would send `Origin: null`, and the door would refuse the next sending.
//
// This file, place.ts and refusal-page.ts are loaded in a circle with serve.ts and pages.ts: nothing
// of those two is used while the files load.
import {
  FORM_ANSWER,
  type FormAnswer,
  type FormContent,
  PARTS,
  renderPage,
  type SiteDoc,
  type SitePage,
  type SiteSection,
  siteCss,
} from '@erp/site';
import { contentHash, findPage, NO_SCRIPT, siteBase } from '../addresses.ts';
import { siteAssets } from '../assets.ts';
import { contentPolicy } from '../headers.ts';
import { type ByteMemory, byteMemory, HTML_TYPE, readDoc, SITE_MODE_KEY } from '../pages.ts';
import { type ShownSite, siteMode } from '../serve.ts';

/** The most bytes this process keeps of documents for these pages. */
const KEPT_DOC_BYTES = 16 * 1024 * 1024;

let docs: ByteMemory<SiteDoc> | undefined;
/** The documents being read now, by the same key. */
const reading = new Map<string, Promise<SiteDoc | null>>();

/**
 * The document of a version of this site, or null. Kept in the process, since its content never
 * changes and the door asks a question (`confirm`) before it counts anybody. Whoever asks while it
 * is being read waits for that reading: a flood the route refuses costs one, not one each. Whether
 * visitors may see the version is the caller's question.
 */
export async function keptDoc(site: ShownSite, versionId: string): Promise<SiteDoc | null> {
  docs ??= byteMemory(KEPT_DOC_BYTES);
  const key = JSON.stringify([site.tenantId, site.siteId, versionId]);
  const kept = docs.get(key);
  if (kept !== undefined) return kept;
  const running = reading.get(key);
  if (running !== undefined) return running;
  const memory = docs;
  const made = readDoc(site, versionId)
    .then((doc) => {
      // Read into objects it takes about twice the room of its text.
      if (doc !== null) memory.set(key, doc, JSON.stringify(doc).length * 2);
      return doc;
    })
    .finally(() => reading.delete(key));
  reading.set(key, made);
  return made;
}

/**
 * Whether what was sent is answered with a page: `Accept` names HTML and not JSON, which is what
 * the website's script asks for. Nobody else reads a page.
 */
export function wantsPage(request: Request): boolean {
  const named = (request.headers.get('accept') ?? '')
    .split(',')
    .map((range) => range.split(';')[0]?.trim().toLowerCase());
  return named.includes('text/html') && !named.includes('application/json');
}

/** A section that the renderer shows, with the content of its part. */
export interface ReadSection<C> {
  section: SiteSection;
  content: C;
}
export type FormSection = ReadSection<FormContent>;

/**
 * What the renderer reads of `section`, when it has the part `key`, whose content is a `C`; null when
 * it would not be shown.
 */
export function sectionOf<C>(section: SiteSection | undefined, key: string): ReadSection<C> | null {
  const part = PARTS.find((one) => one.key === key);
  if (!part || section?.part !== part.key || !part.variants.includes(section.variant)) return null;
  const read = part.schema.safeParse(section.content);
  return read.success ? { section, content: read.data as C } : null;
}

export const formOf = (section: SiteSection | undefined): FormSection | null =>
  sectionOf<FormContent>(section, 'form');

/** The first form of a page, else one without a word of its own, which speaks with our catalog. */
export function anyForm(page: SitePage): SiteSection {
  for (const section of page.sections) {
    const form = formOf(section);
    if (form) return form.section;
  }
  const content: FormContent = {
    title: {},
    intro: null,
    message: false,
    questions: [],
    button: {},
    thanks: null,
  };
  return { id: 'form', part: 'form', variant: 'simple', facts: [], content };
}

/** A page of a document and a language of it. */
export interface PageWords {
  page: SitePage;
  language: string;
}

/** The names under which an address of ours carries a page and a language. */
export const wordsQuery = ({ page, language }: PageWords): string =>
  new URLSearchParams({ p: page.key, l: language }).toString();

/** The address of the thanks. */
export const sentPath = (words: PageWords): string => `/_s/form/sent?${wordsQuery(words)}`;

/**
 * The page and the language an address of ours carries, else those of the page at `from`, else the
 * first of the document. All of it is a stranger's: it chooses among what the document has, and
 * nothing of it is shown. Null: a document without a page or a language.
 */
export function wordsOf(request: Request, doc: SiteDoc, from: string | null): PageWords | null {
  const { searchParams } = new URL(request.url);
  const there = from === null ? null : findPage(doc, new URL(from).pathname);
  const page =
    doc.pages.find(({ key }) => key === searchParams.get('p')) ?? there?.page ?? doc.pages[0];
  const language =
    doc.languages.find((one) => one === searchParams.get('l')) ??
    there?.language ??
    doc.languages[0];
  return page === undefined || language === undefined ? null : { page, language };
}

/** What a page with these words is made of. */
export interface PartPage extends PageWords {
  doc: SiteDoc;
  section: SiteSection;
  /** What the part is given, by its name: what was sent and what is answered to it. */
  data: Readonly<Record<string, unknown>>;
}
export interface AnswerPage extends Omit<PartPage, 'data'> {
  answer: FormAnswer;
}

/** Draws the page that answers a form. */
export const drawAnswer = (site: ShownSite, { answer, ...page }: AnswerPage): string =>
  drawPart(site, { ...page, data: { [FORM_ANSWER]: answer } });

/**
 * Draws the page. `site` names the version of `doc`. The other pages of the document stay, for the
 * frame and the section link to them; of this one, beside the section, only the legal details and the
 * privacy text, which the same links look for. The section sends to an address that carries page and
 * language on, for the page it is sent from next has no other way to say them.
 */
export function drawPart(site: ShownSite, made: PartPage): string {
  const { doc, page, language, section, data } = made;
  const legal = page.sections.filter(({ id, part }) => part === 'legal' && id !== section.id);
  const alone: SitePage = { ...page, noindex: true, sections: [section, ...legal] };
  const base = siteBase(site, doc, {
    style: contentHash(siteCss(doc.design)),
    script: siteAssets().script?.hash ?? NO_SCRIPT,
  });
  return renderPage({
    doc: { ...doc, pages: doc.pages.map((one) => (one === page ? alone : one)) },
    pageKey: page.key,
    language,
    data: { [section.id]: { ...data, [SITE_MODE_KEY]: siteMode(site) } },
    base: { ...base, own: (path) => `${base.own(path)}?${wordsQuery(made)}` },
  });
}

/** A page that holds a person's words, or answers one person. */
export const pageAnswer = (status: number, html: string): Response =>
  new Response(html, {
    status,
    headers: {
      'Content-Security-Policy': contentPolicy(['form', 'legal']),
      'Content-Type': HTML_TYPE,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
