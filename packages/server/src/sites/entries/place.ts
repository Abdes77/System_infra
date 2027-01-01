// Where on a website something was sent from (track TWS8). Anybody can ask a ticket for any place, and
// every address here is a stranger's: a place counts when this site shows a form there, and an
// address when it is one of this site.
import { FORM_HIDDEN, type SiteDoc, type SitePage } from '@erp/site';
import { domainOf } from '../../domain.ts';
import type { FormValues, TicketPlace } from '../door/index.ts';
import type { SiteRef } from '../host.ts';
import { mayBeShown } from '../pages.ts';
import type { LiveSite } from '../serve.ts';
import { type FormSection, formOf, keptDoc } from './answer-page.ts';

/** Where the form of a website sends to. */
export const FORM_PATH = '/_s/form';

export interface FormPlace extends FormSection {
  doc: SiteDoc;
  page: SitePage;
}

/**
 * The form at this place: the version is the live one or one visitors may see, of this site, and
 * its page shows this section as a form. Null for everything else, without saying what.
 */
export async function formPlace(site: LiveSite, place: TicketPlace): Promise<FormPlace | null> {
  const { versionId, pageKey, sectionId } = place;
  if (versionId !== site.versionId && !(await mayBeShown(site, versionId))) return null;
  const doc = await keptDoc(site, versionId);
  const page = doc?.pages.find(({ key }) => key === pageKey);
  if (!doc || !page) return null;
  const form = formOf(page.sections.find(({ id }) => id === sectionId));
  return form && { ...form, doc, page };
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

/**
 * The page of the site the form was first sent from: the `Referer`. From a page that answers a
 * sending it is the address of the form itself; then the hidden field of that page says it, held
 * to the same rule.
 */
export function sentFrom(request: Request, site: SiteRef, body: FormValues = {}): string | null {
  const referer = ownAddress(request.headers.get('referer'), site);
  if (referer?.pathname !== FORM_PATH) return referer?.href ?? null;
  const carried = Object.hasOwn(body, FORM_HIDDEN.from) ? body[FORM_HIDDEN.from]?.[0] : undefined;
  const first = ownAddress(carried, site);
  return first === null || first.pathname === FORM_PATH ? null : first.href;
}
