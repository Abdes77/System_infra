// The opening hours of a business as one page of its website states them (Q45.1101). A wrong day
// is worse than no hours, so whatever is not understood whole gives nothing, and so do hours that
// contradict each other: within the JSON-LD (./hours-jsonld.ts), within the text
// (./hours-text.ts) or between the two. An Arabic page is read by its JSON-LD only.
//
// Bounds: `text` is read to 200,000 characters (a line the cut goes through is dropped), a line to
// 2,000 characters (a longer one is not read), `structured` to depth 8 and 2,000 nodes. Every
// regular expression is linear, and the parser of a line looks a bounded way ahead.
import type { Found, FoundHours, ProfilePage } from './found.ts';
import { hoursFromStructured } from './hours-jsonld.ts';
import { hoursFromText } from './hours-text.ts';
import type { Reading } from './hours-week.ts';

/** At most one entry: two different sets of hours on a page are a contradiction. */
export function hoursFrom(page: ProfilePage): readonly Found<FoundHours>[] {
  const data = hoursFromStructured(page.structured, page.url);
  const text: Reading = /^ar\b/i.test(page.lang ?? '')
    ? { kind: 'none' }
    : hoursFromText(page.text, page.lang);
  if (data.kind === 'conflict' || text.kind === 'conflict') return [];
  if (data.kind === 'hours') {
    const differs =
      text.kind === 'hours' && JSON.stringify(text.value) !== JSON.stringify(data.value);
    return differs ? [] : [{ value: data.value, url: page.url, sure: data.sure }];
  }
  return text.kind === 'hours' ? [{ value: text.value, url: page.url, sure: text.sure }] : [];
}
