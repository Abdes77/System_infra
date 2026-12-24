// The body of a comment as parts to draw: text, mentions and links. A body is plain text; only the
// mention token `@[<user id>]` (docs/design/part-07.md 4.5) and `https://` addresses mean more than
// their characters. HTML, Markdown and every other scheme stay the text they are.

export type BodyPart =
  | { t: 'text'; text: string }
  | { t: 'mention'; id: string }
  | { t: 'link'; href: string };

const TOKEN =
  /@\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]|https:\/\/[^\s]+/gi;
/** Punctuation that ends the sentence around an address, not the address. */
const CLOSING = /[.,;:!?)]+$/;
const SCHEME = 'https://';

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
    const href = found.replace(CLOSING, '');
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
