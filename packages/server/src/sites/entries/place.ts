// Where on a website something was sent from (track TWS8). Anybody can ask a ticket for any place, and
// every address here is a stranger's: a place counts when this site shows a form there, and an
// address when it is one of this site.
import { FORM_HIDDEN, type SiteDoc, type SitePage, type SiteSection } from '@erp/site';
import { domainOf } from '../../domain.ts';
import type { FormValues, TicketPlace } from '../door/index.ts';
import type { SiteRef } from '../host.ts';
import { mayBeShown } from '../pages.ts';
import type { LiveSite } from '../serve.ts';
import { type FormSection, formOf, keptDoc } from './answer-page.ts';

/** Where the form of a website sends to. */
export const FORM_PATH = '/_s/form';

/** A section of a page, where the document has it. */
export interface SectionPlace {
  doc: SiteDoc;
  page: SitePage;
  section: SiteSection;
}
export type FormPlace = SectionPlace & FormSection;

/**
 * The section at this place, whatever part it is: the version is the live one or one visitors may
 * see, of this site. Null for everything else, without saying what.
 */
export async function sectionPlace(
  site: LiveSite,
  place: TicketPlace,
): Promise<SectionPlace | null> {
  const { versionId, pageKey, sectionId } = place;
  if (versionId !== site.versionId && !(await mayBeShown(site, versionId))) return null;
  const doc = await keptDoc(site, versionId);
  const page = doc?.pages.find(({ key }) => key === pageKey);
  const section = page?.sections.find(({ id }) => id === sectionId);
  return doc && page && section ? { doc, page, section } : null;
}

/** The form at this place; null also where the page does not show this section as a form. */
export async function formPlace(site: LiveSite, place: TicketPlace): Promise<FormPlace | null> {
  const found = await sectionPlace(site, place);
  const form = formOf(found?.section);
  return found && form && { ...found, ...form };
}

/** The address as sent, when it is one of the site's own host; else null. */
function ownAddress(text: string | null | undefined, site: SiteRef): URL | null {
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  return web && domainOf(url.host) === domainOf(site.host) ? url : null;
}

/** Whether it is one of our own addresses, which no visitor calls a page: those that answer a sending. */
const isOurs = ({ pathname }: URL): boolean => pathname.startsWith('/_s/');

/**
 * The page of the site the form was first sent from: the `Referer`. From a page that answers a
 * sending it is an address of ours; then the hidden field of that page says it, held to the same rule.
 */
export function sentFrom(request: Request, site: SiteRef, body: FormValues = {}): string | null {
  const referer = ownAddress(request.headers.get('referer'), site);
  if (referer === null || !isOurs(referer)) return referer?.href ?? null;
  const carried = Object.hasOwn(body, FORM_HIDDEN.from) ? body[FORM_HIDDEN.from]?.[0] : undefined;
  const first = ownAddress(carried, site);
  return first === null || isOurs(first) ? null : first.href;
}
