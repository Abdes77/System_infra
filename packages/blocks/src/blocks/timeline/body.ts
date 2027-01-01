// The body of a comment as parts to draw: text, mentions and links. A body is plain text; only the
// mention token `@[<user id>]` (docs/design/part-07.md 4.5) and `https://` addresses mean more than
// their characters. HTML, Markdown and every other scheme stay the text they are.

export type BodyPart =
  | { t: 'text'; text: string }
  | { t: 'mention'; id: string }
  | { t: 'link'; href: string };

// An address ends at a character that turns the direction of the text: none belongs in one, and with
// it an address reads as another one than it opens.
const TOKEN =
  /@\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]|https:\/\/[^\s\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gi;
/** Punctuation that ends the sentence around an address, not the address. */
const CLOSING = '.,;:!?)';
const SCHEME = 'https://';

/**
 * `found` without the punctuation at its end. Counted from the end: an expression tries each run of
 * punctuation anew, which takes a tenth of a second for one hostile body of 10,000 characters, in every draw.
 */
function withoutClosing(found: string): string {
  let end = found.length;
  while (end > 0 && CLOSING.includes(found.charAt(end - 1))) end -= 1;
  return found.slice(0, end);
}

/** The parts of `body` in order; put together again they are the body. */
export function parseBody(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  let done = 0;
  const textTo = (end: number) => {
    if (end > done) parts.push({ t: 'text', text: body.slice(done, end) });
  };
  for (const match of body.matchAll(TOKEN)) {
    const [found, id] = match;
    if (id !== undefined) {
      textTo(match.index);
      parts.push({ t: 'mention', id: id.toLowerCase() });
      done = match.index + found.length;
      continue;
    }
    const href = withoutClosing(found);
    // The scheme in small letters only, and with something behind it.
    if (!href.startsWith(SCHEME) || href.length === SCHEME.length) continue;
    textTo(match.index);
    parts.push({ t: 'link', href });
    done = match.index + href.length;
  }
  textTo(body.length);
  return parts;
}

/** The ids `body` mentions, each once, in order. */
export function mentionedIn(body: string): string[] {
  return [...new Set(parseBody(body).flatMap((p) => (p.t === 'mention' ? [p.id] : [])))];
}
