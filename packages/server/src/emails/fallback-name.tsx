// The display name of the fallback sender (design part 9, 2.25): the tenant's name, the word
// "via" and the platform's name, from the email catalog, so the fixed form is catalog text like
// every other email text.
import { emailText } from './text.ts';

/** The fallback display name in `lang`; the caller has cleaned both names. */
export function fallbackSenderName(tenant: string, platform: string, lang = 'en'): string {
  return emailText('fallback.senderName', lang, { tenant, platform });
}
