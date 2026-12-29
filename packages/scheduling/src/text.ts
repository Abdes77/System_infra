// Text of one line. `plainLine` is the one of the Calendly events
// (packages/server/src/schedule/calendly-events.ts), moved here unchanged. `inertLine` is ported
// from https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/server/event-text.ts
// (`defang` and the replaced angle brackets of its `plainLine`). Changes: built on `plainLine` of
// this file; every `://` is broken, not only one after a scheme name; invisible and
// direction-changing characters are removed first; the result, marks included, is never longer than
// asked.

/** The longest title and customer name written; the record store takes 500 for a text. */
const MAX_TEXT = 200;

/** `value` on one line, trimmed and cut to `max` characters; empty when there is none. */
export function plainLine(value: string | null | undefined, max = MAX_TEXT): string {
  if (typeof value !== 'string') return '';
  // Control characters (line breaks included) become spaces: a text field holds one line.
  const line = Array.from(value, (ch) => (ch.charCodeAt(0) < 0x20 || ch === '\u007f' ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(line).slice(0, max).join('').trim();
}

/**
 * Zero-width characters and marks that change the direction of a text: they hide what a value says,
 * and one inside a host name would keep it from being seen as one. With them the soft hyphen
 * (U+00AD), the Arabic letter mark (U+061C) and the word joiner (U+2060), which show nothing either.
 */
const INVISIBLE = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069]/g;
const SCHEME = /:\/\//g;
const WWW = /\bwww\./gi;
/** A host name a calendar could turn into a link ("evil.com", "login.evil.co"), not an email's. */
const HOST =
  /(?<![@\w.-])((?:[a-z0-9-]+\.)*[a-z0-9-]+)\.(com|net|org|io|co|us|biz|info|me|ly|app|xyz|link|site|online|top|ru|cn|gl|gg|to|tk)\b/gi;

/** Web addresses made inert, still readable by a person: `https[:]//evil[.]com`. */
function defang(text: string): string {
  return text.replace(SCHEME, '[:]//').replace(WWW, 'www[.]').replace(HOST, '$1[.]$2');
}

/**
 * `value` as `plainLine`, safe to show as data where a program renders HTML or makes links:
 * invisible and direction-changing characters removed, angle brackets replaced by look-alikes, web
 * addresses broken. At most `max` UTF-16 code units.
 */
export function inertLine(value: string | null | undefined, max = MAX_TEXT): string {
  let line = plainLine(value?.replace(INVISIBLE, ''), max);
  for (;;) {
    const text = defang(line.replace(/</g, '\u2039').replace(/>/g, '\u203a'));
    const over = text.length - max;
    if (over <= 0) return text;
    // Cut before the marks are put in, never after: a cut can end a longer word as a host name.
    // A few characters at a time: one can be two code units, or bring marks of its own.
    line = Array.from(line)
      .slice(0, -Math.ceil(over / 4))
      .join('')
      .trim();
  }
}
