// Our marker, the short text at the end of a name: by it a creation whose answer was lost is found
// again (Q41.913).
import { refuse } from './refuse.ts';

export function checkMarker(marker: string): string {
  if (typeof marker !== 'string' || marker.trim() === '') refuse('marker_missing', 'marker');
  return marker;
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** The end of `%5B` is no letter of a longer marker: in an address it stands for `[`. */
const ESCAPED = /%[0-9A-F]{2}$/i;

/** Whether `marker` stands in `text` as it is, and not as a part of a longer one. */
export function holds(text: string, marker: string): boolean {
  for (let i = text.indexOf(marker); i >= 0; i = text.indexOf(marker, i + 1)) {
    const before = ESCAPED.test(text.slice(Math.max(i - 3, 0), i)) ? '' : text.charAt(i - 1);
    if (!LETTER_OR_DIGIT.test(before + text.charAt(i + marker.length))) return true;
  }
  return false;
}
