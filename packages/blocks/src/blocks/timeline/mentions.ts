// A comment as it is written: the text the person sees, where a mention reads `@Name`, and which
// ranges of it are mentions. What is sent holds `@[<user id>]` in their place (QU09.5). No React.

/** Characters (code points) of a sent body at most, as `comments.create` takes them. */
export const BODY_MAX = 10_000;
/** Different members one comment may mention at most. */
export const PEOPLE_MAX = 20;
/** Characters of the word after an `@` that the people are searched by at most. */
export const QUERY_MAX = 40;

/** One mention: `text.slice(start, end)` is `@Name`, and `id` is who is meant. */
export interface Mention {
  start: number;
  end: number;
  id: string;
  name: string;
}
export interface Draft {
  text: string;
  /** In the order of the text, never overlapping. */
  mentions: readonly Mention[];
}
export const EMPTY_DRAFT: Draft = Object.freeze({ text: '', mentions: Object.freeze([]) });

/**
 * The draft as a text area gives it back: with `\n` for each `\r\n` or `\r` of a stored body. What is
 * typed is compared with this one; compared with the stored text, two such line ends make all that
 * stands between them look changed, and its mentions would be lost.
 */
export function asShown(draft: Draft): Draft {
  if (!draft.text.includes('\r')) return draft;
  const shown = (text: string) => text.replace(/\r\n?/g, '\n');
  return {
    text: shown(draft.text),
    mentions: draft.mentions.map((m) => {
      const start = shown(draft.text.slice(0, m.start)).length;
      return { ...m, start, end: start + shown(draft.text.slice(m.start, m.end)).length };
    }),
  };
}

function commonPrefix(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let n = 0;
  while (n < max && a[n] === b[n]) n += 1;
  return n;
}

function commonSuffix(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let n = 0;
  while (n < max && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
}

/**
 * The draft after its text became `nextText`. The changed range is what a common start and end do
 * not cover: the mentions before it stay, those behind it move with the text, and one it touches
 * becomes plain text. `caret` (where it stands after the change) tells where the change was when
 * the characters alone do not: typing `@` before a mention is before it, not inside it.
 */
export function edit(draft: Draft, nextText: string, caret?: number): Draft {
  const before = draft.text;
  const max = Math.min(before.length, nextText.length);
  const prefix = commonPrefix(before, nextText);
  const suffix = commonSuffix(before, nextText);
  let start = prefix;
  let kept = Math.min(suffix, max - prefix);
  if (caret !== undefined) {
    const behind = nextText.length - caret;
    if (behind >= 0 && behind <= suffix && behind <= max) {
      const ahead = Math.min(prefix, max - behind);
      // Only when it explains the change with as few characters as any other reading.
      if (ahead + behind === start + kept) {
        start = ahead;
        kept = behind;
      }
    }
  }
  const oldEnd = before.length - kept;
  const shift = nextText.length - before.length;
  const mentions = draft.mentions.flatMap((m): Mention[] => {
    if (m.end <= start) return [m];
    if (m.start >= oldEnd) return [{ ...m, start: m.start + shift, end: m.end + shift }];
    return [];
  });
  return { text: nextText, mentions };
}

/**
 * The draft with the range `at` (the `@` and the word typed after it) replaced by a mention of
 * `person`, followed by a space; `caret` stands behind that space.
 */
export function insertMention(
  draft: Draft,
  at: { start: number; end: number },
  person: { id: string; name: string },
): { draft: Draft; caret: number } {
  const name = person.name || person.id;
  const label = `@${name}`;
  const rest = draft.text.slice(at.end);
  const space = /^\s/.test(rest) ? '' : ' ';
  const text = draft.text.slice(0, at.start) + label + space + rest;
  const shift = text.length - draft.text.length;
  const end = at.start + label.length;
  const mentions = [
    ...draft.mentions.filter((m) => m.end <= at.start),
    { start: at.start, end, id: person.id, name },
    ...draft.mentions
      .filter((m) => m.start >= at.end)
      .map((m) => ({ ...m, start: m.start + shift, end: m.end + shift })),
  ];
  return { draft: { text, mentions }, caret: end + 1 };
}

/**
 * The word after an `@` that stands before `caret`, when the `@` starts the text or follows white
 * space and the word has no white space and at most `QUERY_MAX` characters; else null.
 */
export function queryAt(text: string, caret: number): string | null {
  const found = /(?:^|\s)@(\S*)$/.exec(text.slice(0, caret));
  const word = found?.[1];
  return word === undefined || [...word].length > QUERY_MAX ? null : word;
}

/** Whether the character at `at` belongs to a mention that is already there. */
export function inMention(draft: Draft, at: number): boolean {
  return draft.mentions.some((m) => m.start <= at && at < m.end);
}

/** The body to send: every mention as `@[<user id>]`. */
export function toBody(draft: Draft): string {
  let body = '';
  let done = 0;
  for (const m of draft.mentions) {
    body += `${draft.text.slice(done, m.start)}@[${m.id}]`;
    done = m.end;
  }
  return body + draft.text.slice(done);
}

const TOKEN = /@\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/gi;

/**
 * The draft of a stored body, to edit it. `names` holds the members by lower-case id; the token of
 * anyone else stays in the text as it is, so that it is sent again unchanged.
 */
export function fromBody(body: string, names: Readonly<Record<string, string>>): Draft {
  let text = '';
  let done = 0;
  const mentions: Mention[] = [];
  for (const match of body.matchAll(TOKEN)) {
    const id = match[1] as string;
    const key = id.toLowerCase();
    if (!Object.hasOwn(names, key)) continue;
    const name = names[key] || id;
    text += body.slice(done, match.index);
    mentions.push({ start: text.length, end: text.length + name.length + 1, id, name });
    text += `@${name}`;
    done = match.index + match[0].length;
  }
  return { text: text + body.slice(done), mentions };
}

/** The characters (code points) of the body as it is sent. */
export function length(draft: Draft): number {
  return [...toBody(draft)].length;
}

/** How many different people the sent body mentions: every token counts, as the server reads them. */
export function peopleCount(draft: Draft): number {
  return new Set(Array.from(toBody(draft).matchAll(TOKEN), (m) => m[1]?.toLowerCase())).size;
}
