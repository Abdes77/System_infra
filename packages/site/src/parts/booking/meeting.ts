import { siteText } from '../../text.ts';
import { wordsIn } from '../form/questions.ts';
import type { BookingContent } from './index.tsx';

/**
 * What a booking made on this page is called, on one line: what the section says is booked, else its
 * title, in the language of the page or the first of the site, else words of our catalog.
 */
export function meetingOf(
  { meeting, title }: Pick<BookingContent, 'meeting' | 'title'>,
  language: string,
  fallback: string,
): string {
  const words = wordsIn(meeting, language, fallback) ?? wordsIn(title, language, fallback);
  return (words ?? siteText('booking.title', language).text).replace(/\s+/g, ' ').trim();
}
