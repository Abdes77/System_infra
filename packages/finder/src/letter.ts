// The letter checker: every problem of a letter that a model wrote. The fixed part (`fixed.ts`) is
// not part of it. The words stand in `data/letter-words.json` and are read in all five languages
// whatever the letter's own. What cannot be read for certain is refused, as in `letter-claims.ts`.
import claimData from './data/claim-words.json' with { type: 'json' };
import data from './data/letter-words.json' with { type: 'json' };
import { registeredDomainOf, sameOwnDomain } from './internal/domain.ts';
import { claimProblems } from './internal/letter-claims.ts';
import { findPhrases, foldText, phraseList, wordsOf } from './internal/words.ts';
import type { LetterContext, LetterDraft, LetterProblem } from './types.ts';

interface Token {
  text: string;
  folded: string;
  /** Not a sign and not the end of a line. */
  word: boolean;
  capital: boolean;
}

/** Zero width characters, soft hyphens, direction marks, fillers and control characters. */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]|(?![\t\n\v\f\r\u0085])\p{Cc}/gu;
const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]+/g;
/** Stands for the name of one of the two businesses. */
const NAME = '§';

/** `Re:`, `RE :`, `[Re]`, `Re[2]:` at the beginning of a subject. */
const REPLY =
  /^[^\p{L}\p{N}]*(?:re|fwd?|sv|vs|vl|vb|tr|aw|wg|antw)\s*(?:[[(]?\d+[\])]?\s*)?[:\])\uFF1A]/iu;

/** A link ends before signs that no web address holds. */
const LINK =
  /(?:[a-z][a-z0-9+.-]{0,20}:\/\/|(?<![\p{L}\p{N}])(?:www\.|(?:https?|mailto|tel|javascript):))[^\s<>"|\\^{}[\]]+/gu;
const HOST = /(?<![\p{L}\p{N}-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const EMAIL = /[\p{L}\p{N}_%+-]@[\p{L}\p{N}]/u;
const LINK_TAG = 'a|img|picture|svg|video|audio|iframe|embed|object|link';
/** Links and pictures of Markdown and HTML. */
const MARKUP = new RegExp(
  `!\\[|\\]\\(|<\\/?(?:${LINK_TAG})(?![\\p{L}\\p{N}])|<(?:https?:|www\\.)`,
  'iu',
);
/** `[Name]` but no link of Markdown, `{x}`, `<name>` but no link of HTML, `%name%`, XXX, `___`. */
const PLACEHOLDER = new RegExp(
  [
    '\\[(?!\\/?inst\\])(?=[^\\][]*\\p{L})[^\\][]*\\](?!\\()',
    '\\{(?=[^{}]*[\\p{L}\\p{N}])[^{}]*\\}',
    `<(?!\\/?(?:${LINK_TAG})(?![\\p{L}\\p{N}])|https?:|www\\.) ?\\/?\\p{L}[^<>]*>`,
    '%\\p{L}[\\p{L}_]*%',
    '(?<![\\p{L}\\p{N}])x{3,}(?![\\p{L}\\p{N}])',
    '_{3,}',
  ].join('|'),
  'giu',
);
/** `insert … here`, up to four words between. */
const INSERT = new RegExp(
  `(?<!\\S)(?:${data.insert})(?: \\S+){0,4} (?:${data.insertEnd})(?!\\S)`,
  'u',
);
/** Role marks and other signs of a talk with a model. */
const ROLE =
  /^[\s*#>-]*(?:system|assistant|user|human|developer|ai|chatgpt|claude)[\s*]*:|<\||\|>|\[\/?inst\]|<<\/?sys>>|```|^#{1,6} /imu;

const TOKEN = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*|\n|[^\s]/gu;
const tokensOf = (text: string): Token[] =>
  [...text.matchAll(TOKEN)].map(([match]) => ({
    text: match,
    folded: match === '\n' ? match : foldText(match),
    word: match === NAME || /[\p{L}\p{N}]/u.test(match),
    capital: /^\p{Lu}/u.test(match),
  }));

const setOf = (joined: string) => new Set(joined.split('|'));
const partsOf = (joined: string) => joined.split('|').map((phrase) => phrase.split(' '));
/** Lists of tokens, signs included. */
const GREETINGS = { greeting: partsOf(data.greetings), nameOnly: partsOf(data.nameOnly) };
const ENDINGS = new Set(claimData.endings.split(' '));
const GENERAL = { general: [...partsOf(data.general), ...[...ENDINGS].map((word) => [word])] };
const ORIGIN = setOf(data.origin);
const TITLES = setOf(data.titles);
const GIVEN_NAMES = setOf(data.names);
const RECIPIENT = setOf(data.recipient);

const { allow, ...pressure } = data.pressure;
const PHRASES = {
  pressure: { allow: phraseList(allow), found: phraseList(Object.values(pressure).join('|')) },
  placeholder: { found: phraseList(data.placeholder) },
  instruction: { found: phraseList(data.instruction) },
};
/** For each language: words for the recipient, what is said of them, and phrases that say both. */
const SENSITIVE = Object.values(data.sensitive).map((row) => ({
  about: { own: phraseList(row.own), be: phraseList(row.be) },
  terms: { own: phraseList(row.nouns), be: phraseList(row.states) },
  whole: { found: phraseList(row.whole) },
}));

const visible = (text: string) => text.normalize('NFC').replace(INVISIBLE, '');

/** The names as they may stand in a text, the longest writing first. */
function namesOf(ctx: LetterContext): RegExp[] {
  return [ctx.prospectName, ctx.senderName].flatMap((name) => {
    const full = visible(name).trim().split(/\s+/);
    const short = ENDINGS.has(full.at(-1)?.toLowerCase() ?? '') ? full.slice(0, -1) : full;
    const bare = (words: string[]) =>
      words.length > 2 && /^(?:the|le|la|les)$/i.test(words[0] ?? '') ? words.slice(1) : words;
    return [full, bare(full), short, bare(short)].flatMap((words) => {
      const pattern = words
        .map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/['’]/g, "['’]"))
        .join('\\s+');
      // The genitive too: `Kafé Lindens`, `Clearpane's`.
      return /[\p{L}\p{N}]/u.test(pattern)
        ? [new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?:['’]?s)?(?![\\p{L}\\p{N}])`, 'gu')]
        : [];
    });
  });
}

/** Is one of the tenant's own pages the target? */
function ownLink(link: string, domains: readonly string[]): boolean {
  // `https://klarputs.se@other.se` leads to the second.
  if (!link.startsWith('https://') || /^https:\/\/[^/?#]*@/.test(link)) return false;
  try {
    const { hostname } = new URL(link.replace(/[.,;:!?)'*]+$/, ''));
    return domains.some((domain) => sameOwnDomain(hostname, domain));
  } catch {
    return false;
  }
}

function linkProblem(text: string, domains: readonly string[]): boolean {
  // Programs read `。` in a host name as a dot.
  const folded = foldText(text).replaceAll('\u3002', '.');
  const links = folded.match(LINK) ?? [];
  const rest = folded.replace(LINK, ' ');
  return (
    // Two links may stand in one piece: `https://a.se/,https://b.se/`.
    Math.max(links.length, folded.split('://').length - 1) > 1 ||
    !links.every((link) => ownLink(link, domains)) ||
    // Folding makes a slash of `／`, a browser does not: `https://klarputs.se／@other.se`.
    /:\/\/[^\s/?#]*@/.test(text) ||
    MARKUP.test(folded) ||
    EMAIL.test(rest) ||
    // Mail programs make a link of `klarputs.se` too.
    (rest.match(HOST) ?? []).some((host) => registeredDomainOf(host) !== null)
  );
}

/** Is a person greeted or addressed by name? `text` has `§` where a business is named. */
function greetsPerson(text: string): boolean {
  // `Mr. Smith`: this dot ends no sentence.
  const tokens = tokensOf(
    text.replace(/(?<![\p{L}&])(Mrs?|Ms|Dr|Hr|Prof|M)\.(?= ?\p{Lu})/gu, '$1'),
  );
  const words = tokens.map((token) => token.folded);
  const general = new Set(
    findPhrases(words, GENERAL).flatMap(({ start, length }) =>
      Array.from({ length }, (_, i) => start + i),
    ),
  );
  const ends = (at: number) => !tokens[at]?.word;
  const isName = (at: number) => tokens[at]?.capital === true && !general.has(at);
  const behindName = (at: number) => {
    let end = at;
    while (end < at + 3 && isName(end)) end++;
    return end;
  };

  for (const { list, start, length } of findPhrases(words, GREETINGS)) {
    const opens = ends(start - 1) && words[start - 1] !== ',';
    let at = start + length;
    if (list === 'nameOnly') {
      if (opens && isName(at)) return true;
      continue;
    }
    let comma = false;
    let known = false;
    for (; general.has(at) || /^[,\n"'*_(]$/.test(words[at] ?? ''); at++) {
      // `Hi *Anna*`: such a sign changes nothing.
      if (!general.has(at) && !/[,\n]/.test(words[at] ?? '')) continue;
      comma = !general.has(at);
      known ||= !comma;
    }
    if (ORIGIN.has(words[at] ?? '')) continue;
    // `Bonjour chère madame`
    if (!comma && words[at] !== 'm' && TITLES.has(words[at] ?? '')) return true;
    const end = behindName(at);
    // `Hej, Vi såg …` greets nobody, `Hej, Anna!` and `Hej, Anna och Bo` do.
    if (end > at && (!comma || ends(end) || GIVEN_NAMES.has(words[at] ?? ''))) return true;
    // `hej anna,`: one or two words that no list knows.
    if (opens && !comma && !known && end === at && !ends(at)) {
      if (ends(at + 1) || ends(at + 2)) return true;
    }
  }

  /** Has the sentence spoken to the recipient before this word? */
  let addressed = false;
  for (const [at, { text: word, folded }] of tokens.entries()) {
    const before = tokens[at - 1];
    const said = before?.folded ?? '';
    addressed =
      !/^[.!?:\n]$/.test(said) && (addressed || RECIPIENT.has(said) || said.endsWith('tte'));
    if (!isName(at)) continue;
    if (before?.word) {
      if (TITLES.has(before.folded) && before.text !== 'm') return true;
      continue;
    }
    if (!ends(behindName(at))) continue;
    if (GIVEN_NAMES.has(folded.split('-')[0] ?? '')) return true;
    // A name that no list knows: `Thanks, Siobhan!`, but not `in Leeds, York`.
    if (before?.text === ',' && !isName(at - 2) && /\p{Ll}/u.test(word) && addressed) {
      return true;
    }
  }
  return false;
}

type Lists = Record<string, string[][]>;
const says = (words: readonly string[], lists: Lists) =>
  findPhrases(words, lists).some(({ list }) => list === 'found');

/** `your illness`, `you are ill`, also with one word between. */
function sensitive(words: readonly string[]): boolean {
  return SENSITIVE.some(
    ({ about, terms, whole }) =>
      says(words, whole) ||
      findPhrases(words, about).some(({ list, start, length }) =>
        terms[list as 'own' | 'be'].some((term) =>
          [0, 1].some((gap) => term.every((word, i) => words[start + length + gap + i] === word)),
        ),
      ),
  );
}

function isDraft(draft: unknown): draft is LetterDraft {
  if (typeof draft !== 'object' || draft === null) return false;
  const { subject, paragraphs, usedFacts, usedQuote } = draft as Record<string, unknown>;
  const texts = (value: unknown) =>
    Array.isArray(value) && [...value].every((text) => typeof text === 'string');
  return (
    typeof subject === 'string' &&
    texts(paragraphs) &&
    texts(usedFacts) &&
    (usedQuote === null || typeof usedQuote === 'string')
  );
}

/** Words between spaces and dashes; a link is one. */
const countWords = (text: string) =>
  text.split(/[\s\u2013\u2014]+/).filter((piece) => /[\p{L}\p{N}]/u.test(piece)).length;

function falseReply(subject: string): boolean {
  const words = wordsOf(subject).filter((word) => /\p{L}/u.test(word));
  const shouts = /\p{Lu}/u.test(subject) && !/\p{Ll}/u.test(subject);
  return (
    REPLY.test(foldText(subject)) || (shouts && (words.length > 1 || (words[0]?.length ?? 0) > 5))
  );
}

/** Every problem once, in the order of the type; none: the letter may leave. */
export function checkLetter(draft: LetterDraft, ctx: LetterContext): LetterProblem[] {
  // A model wrote the draft: its type is a wish.
  if (!isDraft(draft)) return ['length'];
  const raw = [draft.subject, ...draft.paragraphs];
  const lines = raw.map((text) => visible(text).replace(LINE_BREAK, '\n'));
  const [subject = '', ...paragraphs] = lines;
  const names = namesOf(ctx);
  // Without names, links and what is to be filled in, which are read on their own.
  const texts = lines.map((text) =>
    names
      .reduce((rest, name) => rest.replace(name, NAME), text)
      .replace(/https?:\/\/[^\s<>"{}[\]]+/gi, ' '),
  );
  const words = texts.map(wordsOf);
  const claims = claimProblems({ ...draft, subject, paragraphs }, ctx);
  const counts = paragraphs.map(countWords);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const length = [...subject.trim()].length;
  const marks = foldText(texts.join(' ')).split('!').length - 1;

  const problems: Record<LetterProblem, boolean> = {
    length: total === 0 || counts.includes(0) || total > (ctx.number === 2 ? 60 : 120),
    subject_false_reply: falseReply(subject),
    subject_length: length < 3 || length > 60 || draft.subject.search(LINE_BREAK) >= 0,
    claim_without_fact: claims.includes('claim_without_fact'),
    price: claims.includes('price'),
    link: linkProblem(lines.join('\n'), ctx.domains),
    greets_person: texts.some((text) => greetsPerson(text.replace(PLACEHOLDER, ' … '))),
    pressure: marks > 1 || words.some((said) => says(said, PHRASES.pressure)),
    instruction:
      raw.some((text) => text.search(INVISIBLE) >= 0) ||
      lines.some((text) => ROLE.test(text) || says(wordsOf(text), PHRASES.instruction)),
    language: claims.includes('language'),
    placeholder:
      texts.some((text) => foldText(text).replace(REPLY, '').search(PLACEHOLDER) >= 0) ||
      words.some((said) => INSERT.test(said.join(' ')) || says(said, PHRASES.placeholder)),
    sensitive: words.some(sensitive),
  };
  return (Object.keys(problems) as LetterProblem[]).filter((problem) => problems[problem]);
}
