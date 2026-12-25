// What a pay address shows when it leads to no payment page: one sentence and the way back
// (autobuild/SPEC.md Q45.904). Plain HTML without style or script, its texts from
// locales/<lang>.json. It names no amount, no seller and no reference: whoever holds the address
// learns how the payment stands and nothing of whose it is.
import { textDir } from '@erp/print';
import { escapeHtml } from '@erp/print/html';
import { catalogText } from '../emails/text.ts';
import en from './locales/en.json' with { type: 'json' };
import type { PaymentState } from './types.ts';

/**
 * Why there is no payment page: the state of a payment that is not `started`; `late`, its hour is
 * over; `closed`, the tenant or this deployment takes it no more, or the provider refused it;
 * `unavailable`, no answer; `busy`, too many requests.
 */
export type PayPageCase =
  | Exclude<PaymentState, 'started'>
  | 'late'
  | 'closed'
  | 'unavailable'
  | 'busy';

/** The texts of one language. A state without its sentence does not compile. */
export type PayPageTexts = { title: string; back: string; why: Record<PayPageCase, string> };

const CATALOGS: Readonly<Record<string, PayPageTexts>> = { en };

const CSP = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** The first language of an `accept-language` header that has a catalog; else English. */
function languageOf(header: string | null, catalogs: Readonly<Record<string, unknown>>): string {
  for (const part of (header ?? '').split(',')) {
    const tag = (part.split(';')[0] ?? '').trim().toLowerCase();
    const found = [tag, tag.split('-')[0] ?? ''].find((lang) => Object.hasOwn(catalogs, lang));
    if (found !== undefined) return found;
  }
  return 'en';
}

export interface PayPage {
  why: PayPageCase;
  status: 200 | 429 | 503;
  /** The way back; null when the payment is not known, and then the page has no link. */
  cancelUrl: string | null;
  acceptLanguage: string | null;
  /** Seconds, for an answer that may be different later. */
  retryAfter?: number;
}

export function payPage(
  page: PayPage,
  catalogs: Readonly<Record<string, PayPageTexts>> = CATALOGS,
): Response {
  const lang = languageOf(page.acceptLanguage, catalogs);
  const text = (key: string): string => escapeHtml(catalogText(catalogs, key, lang) ?? '');
  const back =
    page.cancelUrl === null
      ? ''
      : `\n<p><a href="${escapeHtml(page.cancelUrl)}">${text('back')}</a></p>`;
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}" dir="${textDir(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text('title')}</title>
</head>
<body>
<main>
<h1>${text('title')}</h1>
<p>${text(`why.${page.why}`)}</p>${back}
</main>
</body>
</html>
`;
  const headers = new Headers({
    'content-type': 'text/html; charset=utf-8',
    'content-language': lang,
    'content-security-policy': CSP,
  });
  if (page.retryAfter !== undefined) headers.set('retry-after', String(page.retryAfter));
  return new Response(html, { status: page.status, headers });
}
