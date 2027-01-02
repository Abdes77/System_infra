// The page `/_s/c` (track TWS3; autobuild/SPEC.md Q45.302): the present answer of this browser and the
// form to change it, in the look of the site, or what became of an answer that was sent without
// script. It is different for each visitor, so nobody keeps it, and it sets no cookie.
import {
  type Answer,
  type ConsentState,
  PARTS,
  readAnswer,
  renderConsentPage,
  type SiteDoc,
  siteCss,
} from '@erp/site';
import { contentHash, NO_SCRIPT, siteBase } from '../addresses.ts';
import { type SiteAssets, siteAssets } from '../assets.ts';
import { byteMemory, HTML_TYPE, readDoc, shownDoc, visitsOf } from '../pages.ts';
import { reportLink } from '../report-page.tsx';
import type { LiveSite } from '../serve.ts';
import { answerOf, dayOf, refusalOf } from './answers.ts';
import { refusesBySignal } from './here.ts';
import { standingOf, type VisitorStanding } from './visitors.ts';

/** The most bytes one process keeps of documents, for this page and for the place of an answer. */
const KEPT_BYTES = 8 * 1024 * 1024;

const parts = new Map(PARTS.map((part) => [part.key, part]));

/**
 * What the two cookies say together: only a row makes a yes, and a row that is gone is a no.
 * `silent`: the database has just failed this request. When it does not say who the visitor is
 * either, the cookie of the answer says what held until now; without that cookie it rejects.
 */
async function presentAnswer(
  request: Request,
  site: LiveSite,
  now: Date,
  silent: boolean,
): Promise<Answer | null> {
  const said = readAnswer(request.headers.get('cookie'));
  let who: VisitorStanding;
  try {
    who = await standingOf(request, site);
  } catch (error) {
    if (silent && said !== null) return said;
    throw error;
  }
  if (who.state === 'gone') return refusalOf(now);
  if (who.state !== 'known' && said?.what === 'none') return said;
  // Somebody nobody asked, now where the law asks: nothing new is kept, but what was kept before is
  // there until a refusal, and "not kept" would be untrue.
  if (who.state === 'ask') return answerOf({ basis: 'not_asked', marketing: true }, dayOf(now));
  if (who.state !== 'known') return null;
  const row = answerOf({ basis: who.basis, marketing: who.visitor.marketing }, dayOf(now));
  // When it was given, and to which wording, only the cookie tells.
  return said === null || said.what === 'none'
    ? row
    : { ...row, day: said.day, wording: said.wording };
}

/** `language` when the document lists it, else its first. */
export const languageIn = (doc: SiteDoc, language: string | null | undefined): string =>
  doc.languages.find((one) => one === language) ?? doc.languages[0] ?? 'en';

/** What the page is to say beside the present answer. */
export interface ConsentView extends Pick<ConsentState, 'said' | 'asks'> {
  language?: string | null;
  status?: number;
  /** The database failed this request: the page is made without it where that can be. */
  silent?: boolean;
}

export interface ConsentPages {
  /** The document of a version of the site, or null; kept, for its content never changes. */
  docOf(site: LiveSite, versionId: string): Promise<SiteDoc | null>;
  /** The page; null when the site has no document. */
  show(request: Request, site: LiveSite, view: ConsentView): Promise<Response | null>;
}

export function consentPages(
  now: () => number,
  assets: () => SiteAssets = siteAssets,
): ConsentPages {
  const docs = byteMemory<SiteDoc>(KEPT_BYTES, now);

  async function docOf(site: LiveSite, versionId: string): Promise<SiteDoc | null> {
    const key = JSON.stringify([site.tenantId, site.siteId, versionId]);
    const kept = docs.get(key);
    if (kept !== undefined) return kept;
    const doc = await readDoc(site, versionId);
    // Read into objects it takes about twice the room of its text.
    if (doc !== null) docs.set(key, doc, JSON.stringify(doc).length * 2);
    return doc;
  }

  return {
    docOf,
    async show(request, site, { said, asks, language, status = 200, silent = false }) {
      const doc = await docOf(site, site.versionId);
      if (doc === null) return null;
      const at = new Date(now());
      const today = dayOf(at);
      const answer = await presentAnswer(request, site, at, silent);
      const hashes = {
        style: contentHash(siteCss(doc.design)),
        script: assets().script?.hash ?? NO_SCRIPT,
      };
      const spoken = languageIn(doc, language);
      const base = siteBase(site, doc, hashes, visitsOf(site));
      const html = renderConsentPage({
        doc: shownDoc({ parts }, doc, site.features),
        language: spoken,
        // The footer of every page of a website, this one too, can report it.
        base: { ...base, footerSlot: reportLink(spoken, base) },
        answer,
        today,
        signal: refusesBySignal(request),
        // It comes from the address, which anybody can write: only an answer of today was just saved.
        said: said === 'saved' && answer?.day !== today ? undefined : said,
        asks,
      });
      const headers = { 'Content-Type': HTML_TYPE, 'Cache-Control': 'no-store' };
      return new Response(html, { status, headers });
    },
  };
}
