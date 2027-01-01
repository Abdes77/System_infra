// What a person without script reads who sent something to a website that is only looked at
// (`siteMode` `pages`; `aroundSite` in ../serve.ts): the site's frame, one sentence of our catalog
// and the way back. It does not say why, and nothing of what was sent, which nobody read. This
// refusal comes before any limit, so the page is made once for a version and a language and kept.
import { plainAnswer } from '../headers.ts';
import { type ByteMemory, byteMemory } from '../pages.ts';
import type { LiveSite, OpenSite } from '../serve.ts';
import { anyForm, drawAnswer, keptDoc, pageAnswer, wordsOf } from './answer-page.ts';
import { sentFrom } from './place.ts';

/** The most bytes this process keeps of these pages. */
const KEPT_PAGE_BYTES = 4 * 1024 * 1024;

let pages: ByteMemory<string> | undefined;

/**
 * The refusal, `403` and `no-store`, as a page in the language of the page it was sent from, else
 * the site's first. A site without a version to draw gets the status alone, and so does one whose
 * document cannot be read now: the refusal stands whether or not it can be shown.
 */
export async function closedPage(request: Request, site: LiveSite | OpenSite): Promise<Response> {
  try {
    const html = 'versionId' in site ? await drawn(request, site) : null;
    return html === null ? plainAnswer(403) : pageAnswer(403, html);
  } catch (error) {
    const { tenantId, siteId } = site;
    console.error('sites.closed_page.failed', { tenantId, siteId, error: String(error) });
    return plainAnswer(403);
  }
}

async function drawn(request: Request, site: LiveSite): Promise<string | null> {
  const doc = await keptDoc(site, site.versionId);
  const language = doc && wordsOf(request, doc, sentFrom(request, site))?.language;
  const page = doc?.pages[0];
  if (!doc || !language || !page) return null;
  pages ??= byteMemory(KEPT_PAGE_BYTES);
  const key = JSON.stringify([site.tenantId, site.siteId, site.versionId, site.mainHost, language]);
  const kept = pages.get(key);
  if (kept !== undefined) return kept;
  // Without the words of a form of the document: what was sent may have been none.
  const section = anyForm({ ...page, sections: [] });
  // In this mode the part draws no form for any answer; with one it adds the way back.
  const answer = { state: 'sent' } as const;
  const html = drawAnswer(site, { doc, page, language, section, answer });
  pages.set(key, html, html.length * 2);
  return html;
}
