// The pages a person without script reads whose sending was not taken, for a reason that lies in none
// of the words: the site is only looked at (`siteMode` `pages`; `aroundSite` in ../serve.ts), too much
// came in, or the database gave no answer. Each is the site's frame and one sentence of our catalog,
// says nothing of what was sent, and is made once for a version, a page and a language and kept:
// nobody is counted before the first, the second answers whoever was counted out, and the third comes
// when nothing can be read.
import { plainAnswer } from '../headers.ts';
import { type ByteMemory, byteMemory } from '../pages.ts';
import type { LiveSite, OpenSite } from '../serve.ts';
import { anyForm, drawAnswer, keptDoc, pageAnswer, wordsOf } from './answer-page.ts';
import { sentFrom } from './place.ts';

/** The most bytes this process keeps of these pages. */
const KEPT_PAGE_BYTES = 4 * 1024 * 1024;

let pages: ByteMemory<string> | undefined;

/** Why, and with which status. */
const STATUS = { closed: 403, too_many: 429, no_answer: 503 } as const;
type Why = keyof typeof STATUS;

/**
 * The page, `no-store`, in the language of the page it was sent from, else the site's first. A site
 * without a version to draw gets the status alone, and so does one whose document cannot be read
 * now: the refusal stands whether or not it can be shown. `headers` are added to either.
 */
export async function refusalPage(
  request: Request,
  site: LiveSite | OpenSite,
  why: Why,
  headers: Readonly<Record<string, string>> = {},
): Promise<Response> {
  const status = STATUS[why];
  try {
    const html = 'versionId' in site ? await drawn(request, site, why) : null;
    if (html === null) return plainAnswer(status, headers);
    const answer = pageAnswer(status, html);
    for (const [name, value] of Object.entries(headers)) answer.headers.set(name, value);
    return answer;
  } catch (error) {
    const { tenantId, siteId } = site;
    console.error('sites.refusal_page.failed', { tenantId, siteId, why, error: String(error) });
    return plainAnswer(status, headers);
  }
}

async function drawn(request: Request, site: LiveSite, why: Why): Promise<string | null> {
  const doc = await keptDoc(site, site.versionId);
  const words = doc && wordsOf(request, doc, sentFrom(request, site));
  // A site that is only looked at does not say which page it was: what was sent may be of none.
  const page = why === 'closed' ? doc?.pages[0] : words?.page;
  if (!doc || !words || !page) return null;
  const { language } = words;
  pages ??= byteMemory(KEPT_PAGE_BYTES);
  const { tenantId, siteId, versionId, mainHost } = site;
  const key = JSON.stringify([tenantId, siteId, versionId, mainHost, why, page.key, language]);
  const kept = pages.get(key);
  if (kept !== undefined) return kept;
  const html = drawAnswer(site, {
    doc,
    page,
    language,
    // Of a closed site without the words of a form of the document.
    section: anyForm(why === 'closed' ? { ...page, sections: [] } : page),
    // In the mode `pages` the part draws no form for any answer; with one it adds the way back.
    answer: { state: why === 'closed' ? 'sent' : why },
  });
  pages.set(key, html, html.length * 2);
  return html;
}
