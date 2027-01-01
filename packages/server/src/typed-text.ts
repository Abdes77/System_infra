// Text a person typed, as it is kept: without what cannot be seen or stored. For the titles and
// notes of shared screens and the titles of a user's own pages.
import { hasSomethingToSee } from './share/plain-line.ts';

/** Control characters, those that turn the direction of text, and halves of a surrogate pair. */
const UNSEEN = /[\p{Cc}\p{Bidi_Control}\p{Cs}]/gu;

/** A typed text that shows something; else null. */
const seen = (text: string | undefined): string | null =>
  text !== undefined && hasSomethingToSee(text) ? text : null;

/** A typed text without what cannot be seen or stored; null when nothing is left to see. */
export function typedText(text: string | undefined): string | null {
  return seen(text?.replace(UNSEEN, '').trim());
}

/** As `typedText`, line by line: the line breaks stay. */
export function typedLines(text: string | undefined): string | null {
  const lines = text?.split(/\r\n?|\n/).map((line) => line.replace(UNSEEN, ''));
  return seen(lines?.join('\n').trim());
}
