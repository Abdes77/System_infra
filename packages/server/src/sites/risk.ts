// What is suspicious in a website's document (track TWS12, docs/design/part-45.md 11;
// autobuild/SPEC.md Q45.1204): a page that asks for secrets, one that presents itself as a protected
// brand, a name made to be mistaken, a link to a bad host. Pure: no database, network, clock or
// model. The writer of a document is an attacker, so every step is linear in its text: characters are
// looked at one by one, words are looked up in maps, and no pattern can go back over the text.
//
// Everything is compared after folding (`foldText`): compatibility forms, case, marks, characters that
// are not shown, letters of other scripts and digits that look alike, and `i` as `l`. The lists of
// risk-lists.json are folded the same way. The language a document names is not trusted: each text is
// compared with the words of every language.
//
// What an honest company says passes: a sentence that warns (`never`, `phishing`), one about a
// payment page, a heading about a brand. So a writer who knows the rules can write around them; the
// look finds what strangers are caught with, it proves nothing (docs/THREAT_MODEL.md).
import { hash } from 'node:crypto';
import { domainToUnicode } from 'node:url';
import { type Inline, parseMarkdown } from '@erp/config';
import { fieldsOf, PARTS, readAddress, SITE_LIMITS, type SiteDoc } from '@erp/site';
import lists from './risk-lists.json' with { type: 'json' };

/** A hash of the lists: a result found with other lists says nothing of these. */
export const RISK_LISTS_VERSION: string = hash('sha256', JSON.stringify(lists));

export type RiskKind = 'asks_for_secrets' | 'brand' | 'lookalike' | 'bad_link';

export interface RiskFinding {
  /** The kind and 8 characters of a hash of what matched; `many_…` when there are over 50. */
  code: string;
  /** The key of the page and the id of the section; null for the site's own name, details, hosts. */
  page: string | null;
  section: string | null;
  /** At most 200 characters of what was found. Written by the tenant: shown as text only. */
  text: string;
}

const MAX_CODES = 50;
const MAX_TEXT = 200;
/**
 * To how many hosts the links of a website may lead. No honest one comes near it, and each costs
 * time; above it the document is held for that alone, and the hosts are not looked at one by one.
 */
const MAX_HOSTS = 2_000;

// ---------- folding ----------

/** Letters that have no decomposition, and letters of other scripts drawn like a Latin one. */
const LOOKS_LIKE = new Map<string, string>([
  ...Object.entries({ ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'l' }),
  ...pairs('абвгдеёзікмнорсстухцьяіїјѕԁԛԝһӏґєғқңүҽԍ', 'a6brdee3lkmhopcctyxubrlijsdqwhlrefkhye6'),
  ...pairs('αβγδεζηικλμνορςστυχωκϲϳ', 'abydeznlklmvopcotuxwkcj'),
  ...pairs('ɑɡɩɪʏʀɴʟʙᴀᴄᴅᴇᴊᴋᴍᴏᴘᴛᴜᴠᴡᴢ', 'aglyyrnlbacdejkmoptuvwz'),
  // Arabic letters that are written for one another.
  ...pairs('ىةیکؤئ', 'يهيكوي'),
]);
function pairs(from: string, to: string): [string, string][] {
  const letters = [...to];
  return [...from].map((letter, i) => [letter, letters[i] ?? letter]);
}
const LEET: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'l',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
};

const NOT_SHOWN = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u0640]/gu;
// One character that stands for many: a small text would become a huge one.
const WHOLE_WORDS = /[\u3300-\u33ff\ufdf0-\ufdfc]/g;
const MARKS = /\p{M}/gu;
// Chinese characters, kana and Hangul are left as they are: none stands in the lists or looks like a
// Latin letter, and there are tens of thousands of them, each of which would be worked out.
const OTHER_LETTERS = /[^\p{ASCII}\u3040-\u30ff\u3400-\ua4cf\uac00-\ud7a3\u{20000}-\u{3ffff}]/gu;
const PLAIN = /^\p{ASCII}*$/u;

/** A text as it is shown: one form for each character, and without those nobody sees. */
const shownForm = (text: string): string =>
  PLAIN.test(text) ? text : text.replace(WHOLE_WORDS, ' ').normalize('NFKC').replace(NOT_SHOWN, '');

/** What a character is folded to: each is worked out once. */
const foldedLetters = new Map<string, string>();
function foldLetter(letter: string): string {
  const known = foldedLetters.get(letter);
  if (known !== undefined) return known;
  const bare = letter.normalize('NFKD').replace(MARKS, '');
  const folded = Array.from(bare, (c) => LOOKS_LIKE.get(c) ?? c).join('');
  // As many as a writing has; a text of all letters there are must not fill the memory.
  if (foldedLetters.size >= 10_000) foldedLetters.clear();
  foldedLetters.set(letter, folded);
  return folded;
}
/** Lower case, without marks, every letter as the Latin one it looks like, `i` as `l`. */
function foldText(shown: string, plain: boolean = PLAIN.test(shown)): string {
  const lower = shown.toLowerCase();
  const folded = plain ? lower : lower.replace(OTHER_LETTERS, foldLetter);
  return folded.includes('i') ? folded.replaceAll('i', 'l') : folded;
}

const asLetters = (word: string): string => word.replace(/[013457]/g, (d) => LEET[d] ?? d);

/**
 * `53b`, `731a`: where somebody lives or works. It is read as a brand in digits (`53B Bank`) only
 * where something beside it goes with a false page (`brandsIn`, `readLabel`).
 */
const HOUSE_NUMBER = /^\d{2,4}[a-e]$/;

/** The digits of a word that has letters, as the letters they stand for; not of a house number. */
function unleet(word: string): string {
  if (HOUSE_NUMBER.test(word)) return word;
  let digits = false;
  let letters = false;
  let other = false;
  for (let i = 0; i < word.length; i++) {
    const c = word.charCodeAt(i);
    if (c >= 0x30 && c <= 0x39) digits = true;
    else if (c < 0x80) letters = true;
    else other = true;
  }
  return digits && (letters || (other && /\p{L}/u.test(word))) ? asLetters(word) : word;
}

const ARTICLES = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال'];
/** An Arabic word without the article that is written onto it. */
function bareWord(word: string): string {
  const first = word.charCodeAt(0);
  if (first < 0x600 || first > 0x6ff) return word;
  const article = ARTICLES.find((a) => word.startsWith(a) && word.length - a.length >= 2);
  return article === undefined ? word : word.slice(article.length);
}

interface Word {
  word: string;
  /** Where it stands in the text that was folded. */
  at: number;
  end: number;
}

/** `p@ssword`, `pa$$word`; an address (`name@host.tld`) stays as it is. */
function withSigns(folded: string): string {
  const plain = folded.includes('$') ? folded.replaceAll('$', 's') : folded;
  if (!plain.includes('@')) return plain;
  return plain
    .split(/(\s)/)
    .map((chunk) => {
      const at = chunk.indexOf('@');
      return at > 0 && !chunk.includes('.', at) ? chunk.replaceAll('@', 'a') : chunk;
    })
    .join('');
}

/** Whether a character that is not ASCII is a letter or a digit: each is asked about once. */
const inWords = new Map<number, boolean>();
function isInWords(code: number): boolean {
  const known = inWords.get(code);
  if (known !== undefined) return known;
  const is = /[\p{L}\p{N}]/u.test(String.fromCodePoint(code));
  if (inWords.size >= 10_000) inWords.clear();
  inWords.set(code, is);
  return is;
}

/** Runs of letters and digits. */
function splitWords(folded: string): Word[] {
  const found: Word[] = [];
  let at = 0;
  for (let i = 0; i <= folded.length; i++) {
    const c = folded.charCodeAt(i);
    if ((c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39)) continue;
    const end = i;
    if (c >= 0x80) {
      const code = folded.codePointAt(i) as number;
      // Half a letter never ends a word: the next is the second of the two.
      if (code > 0xffff) i++;
      if (isInWords(code)) continue;
    }
    if (end > at) found.push({ word: folded.slice(at, end), at, end });
    at = i + 1;
  }
  return found;
}

/** The words of a text; single letters with something between them are one word again. */
function wordsIn(folded: string): Word[] {
  const found = splitWords(folded);
  const out: Word[] = [];
  for (let i = 0; i < found.length; ) {
    const first = found[i] as Word;
    if (first.word.length > 1) {
      first.word = bareWord(unleet(first.word));
      out.push(first);
      i++;
      continue;
    }
    let last = i;
    // The gap between two letters of one word is as wide as the first one.
    const gap = (found[i + 1]?.at ?? 0) - first.end;
    while (
      (found[last] as Word).word.length === 1 &&
      found[last + 1]?.word.length === 1 &&
      (found[last + 1] as Word).at - (found[last] as Word).end === gap
    ) {
      last++;
    }
    if (last - i >= 2) {
      const letters = found.slice(i, last + 1).map(({ word }) => word);
      out.push({
        word: bareWord(unleet(letters.join(''))),
        at: first.at,
        end: (found[last] as Word).end,
      });
      i = last + 1;
    } else {
      out.push(first);
      i++;
    }
  }
  return out;
}

const wordsOf = (shown: string): Word[] => wordsIn(withSigns(foldText(shown)));
const plainWords = (text: string): string[] => wordsOf(shownForm(text)).map(({ word }) => word);

// ---------- the lists, folded ----------

type Group = keyof (typeof lists)['words']['en'];
/** A sentence with none of these is passed over. */
const SAYS: ReadonlySet<Group> = new Set<Group>([
  'secret',
  'card',
  'ident',
  'pressure',
  'criminal',
  'self',
  'field',
]);
interface Brand {
  name: string;
  /** Also a word of its own ("Visa" in Swedish, "Apple"): the name alone says little. */
  common: boolean;
  /** Companies name it because they use it: to sign in, to pay, to send. */
  method: boolean;
  hosts: readonly string[];
}
interface Node {
  next: Map<string, Node>;
  groups: Map<Group, string>;
  /** Whether one of the groups makes its sentence one that says something. */
  says: boolean;
  brand: Brand | null;
}
const node = (): Node => ({ next: new Map(), groups: new Map(), says: false, brand: null });
const root = node();

function add(words: readonly string[]): Node {
  let at = root;
  for (const word of words) {
    let next = at.next.get(word);
    if (!next) {
      next = node();
      at.next.set(word, next);
    }
    at = next;
  }
  return at;
}

for (const language of Object.values(lists.words)) {
  for (const [group, entries] of Object.entries(language) as [Group, string[]][]) {
    for (const entry of entries) {
      const words = plainWords(entry);
      if (words.length === 0) continue;
      const ways = [words];
      // "And" is written onto the Arabic word behind it.
      if (/^[\u0600-\u06ff]{2}/.test(words[0] as string)) {
        ways.push([`و${words[0]}`, ...words.slice(1)]);
      }
      for (const way of ways) {
        const end = add(way);
        if (!end.groups.has(group)) end.groups.set(group, entry);
        if (SAYS.has(group)) end.says = true;
      }
    }
  }
}

/** A brand by its name without spaces, as it stands in a host. */
const brandsByWord = new Map<string, Brand>();
/** The same with every letter once: `paypall` and `swedbannk` are `paypal` and `swedbank`. */
const brandsOnce = new Map<string, Brand>();
/** By their first letter, the brands that one wrong letter still looks like. */
const brandsNear = new Map<string, { whole: string; brand: Brand }[]>();
const once = (word: string): string => {
  let out = '';
  let from = 0;
  for (let i = 1; i < word.length; i++) {
    if (word.charCodeAt(i) !== word.charCodeAt(i - 1)) continue;
    out += word.slice(from, i);
    from = i + 1;
  }
  return from === 0 ? word : out + word.slice(from);
};
const notBrands: ReadonlySet<string> = new Set(lists.notBrands.flatMap((word) => plainWords(word)));
/** Fewer letters have too many honest neighbours. */
const NEAR_LENGTH = 6;

for (const { name, names, hosts, ...is } of lists.brands as readonly {
  name: string;
  names: string[];
  hosts: string[];
  common?: boolean;
  method?: boolean;
}[]) {
  const brand: Brand = { name, hosts, common: is.common === true, method: is.method === true };
  for (const entry of names) {
    const words = plainWords(entry);
    add(words).brand ??= brand;
    const whole = unleet(words.join(''));
    if (!brandsByWord.has(whole)) brandsByWord.set(whole, brand);
    if (!brandsOnce.has(once(whole))) brandsOnce.set(once(whole), brand);
    if (brand.common || whole.length < NEAR_LENGTH || !/^[a-z]+$/.test(whole)) continue;
    const first = whole.slice(0, 1);
    brandsNear.set(first, [...(brandsNear.get(first) ?? []), { whole, brand }]);
  }
}
/** The brands by their first and by their last three letters, the longest first. */
const brandStarts = new Map<string, string[]>();
const brandEnds = new Map<string, string[]>();
for (const word of [...brandsByWord.keys()].sort((a, b) => b.length - a.length)) {
  if (word.length < 3) continue;
  const [start, end] = [word.slice(0, 3), word.slice(-3)];
  brandStarts.set(start, [...(brandStarts.get(start) ?? []), word]);
  brandEnds.set(end, [...(brandEnds.get(end) ?? []), word]);
}
const longestBrand = Math.max(...[...brandsByWord.keys()].map((word) => word.length));
const hostWords: ReadonlySet<string> = new Set(
  lists.hostWords.map((word) => foldText(shownForm(word))),
);

// ---------- what is asked for ----------

interface Hit {
  from: number;
  /** The word behind the last one. */
  to: number;
  groups: ReadonlyMap<Group, string>;
  says: boolean;
  brand: Brand | null;
}

/** Every entry of the lists in `words`. */
function hitsIn(words: readonly Word[]): Hit[] {
  const hits: Hit[] = [];
  for (let from = 0; from < words.length; from++) {
    let at = root.next.get((words[from] as Word).word);
    for (let to = from + 1; at; to++) {
      if (at.groups.size > 0 || at.brand) {
        hits.push({ from, to, groups: at.groups, says: at.says, brand: at.brand });
      }
      const next = words[to];
      at = next && at.next.get(next.word);
    }
  }
  return hits;
}

/** How far the verb may stand from what is asked for, in words. */
const ASK_REACH = 8;
/** How far before the verb a "never" still belongs to it. */
const NEVER_REACH = 6;

/** A text that is read: as it is shown, and its folded words with what the lists say of them. */
interface Read {
  shown: string;
  folded: string;
  words: readonly Word[];
  /** What the lists say of the whole text, as if it were one sentence. */
  hits: readonly Hit[];
  /** Those that say something; the others are passed over. */
  sentences: readonly Sentence[];
}
interface Sentence {
  words: readonly Word[];
  /** Counted from the first word of the sentence. */
  hits: readonly Hit[];
  question: boolean;
  /** For each word, whether it stands between quotation marks, and the part between commas. */
  quoted: readonly boolean[];
  clause: readonly number[];
  /** At most 200 characters of the text around a word; made only for what is found. */
  cut(word: number): string;
}

const SENTENCE_END = new Set('.!?;؟؛。');
const CLAUSE_END = new Set(',:()–—،');
const QUOTE = new Set('"“”„«»');
const isSpace = (c: string): boolean =>
  c === '' || c === ' ' || c === '\n' || c === '\t' || c === '\r';

function readText(text: string): Read {
  const plain = PLAIN.test(text);
  const shown = plain ? text : shownForm(text);
  // Folding takes letters for letters: the signs between them stay.
  const folded = withSigns(foldText(shown, plain));
  const words = wordsIn(folded);
  const sentences: Sentence[] = [];
  const hits = hitsIn(words);
  // Most texts say nothing of what is looked for: where their sentences end does not matter.
  if (!hits.some(({ says }) => says)) return { shown, folded, words, hits, sentences };
  let quoted = false;
  let from = 0;
  let at = 0;
  while (from < words.length) {
    const inQuotes: boolean[] = [];
    const clause: number[] = [];
    let part = 0;
    let to = from;
    let end = '';
    // Every sign is looked at once: those before a word belong to it, or end the sentence.
    for (; to < words.length && end === ''; to++) {
      const word = words[to] as Word;
      for (; at < word.at; at++) {
        const c = folded[at] as string;
        if (CLAUSE_END.has(c)) part++;
        else if (QUOTE.has(c)) quoted = !quoted;
      }
      clause.push(part);
      inQuotes.push(quoted);
      at = word.end;
      const next = words[to + 1]?.at ?? folded.length;
      for (let i = word.end; i < next && end === ''; i++) {
        const c = folded[i] as string;
        const after = folded[i + 1] ?? '';
        if (c === '\n' || (SENTENCE_END.has(c) && (isSpace(after) || QUOTE.has(after)))) end = c;
      }
    }
    const some = from === 0 && to === words.length ? words : words.slice(from, to);
    const here = some === words ? hits : hitsIn(some);
    if (here.some(({ says }) => says)) {
      const question = end === '?' || end === '؟';
      const cut = (word: number): string => cutAround(shown, some[word]?.at ?? 0);
      sentences.push({ words: some, hits: here, question, quoted: inQuotes, clause, cut });
    }
    from = to;
  }
  return { shown, folded, words, hits, sentences };
}
const sentencesOf = (text: string): readonly Sentence[] => readText(text).sentences;

/** At most 200 characters of a text around the place `at` of its folded form. */
function cutAround(shown: string, at: number): string {
  if (shown.length <= MAX_TEXT) return shown.trim();
  let start = at;
  if (!PLAIN.test(shown)) {
    start = 0;
    let folded = 0;
    for (const c of shown) {
      if (folded >= at) break;
      folded += foldText(c).length;
      start += c.length;
    }
  }
  const from = Math.max(0, Math.min(start - 80, shown.length - MAX_TEXT));
  return cleanCut(shown.slice(from, from + MAX_TEXT)).trim();
}
/** Without half a letter at an end. */
const cleanCut = (text: string): string =>
  text.replace(/^[\udc00-\udfff]/, '').replace(/[\ud800-\udbff]$/, '');
const cut = (text: string): string => cleanCut(text.slice(0, MAX_TEXT)).trim();

interface Found {
  kind: RiskKind;
  /** The entry of the list, or the host, that the code names. */
  what: string;
  text: () => string;
}

const speaksOf = (sentences: readonly Sentence[], group: Group): boolean =>
  sentences.some(({ hits }) => hits.some(({ groups }) => groups.has(group)));

/** Whether one of the hits of `group` lies in a range of words, by a mark for each word. */
function marksOf(sentence: Sentence, group: Group): Int32Array | null {
  if (!sentence.hits.some((hit) => hit.groups.has(group))) return null;
  // How many hits begin before each word.
  const before = new Int32Array(sentence.words.length + 2);
  for (const hit of sentence.hits) if (hit.groups.has(group)) (before[hit.from + 1] as number)++;
  for (let i = 1; i < before.length; i++) (before[i] as number) += before[i - 1] as number;
  return before;
}
const anyIn = (marks: Int32Array | null, from: number, to: number): boolean =>
  marks !== null && (marks[Math.min(to, marks.length - 1)] ?? 0) > (marks[Math.max(0, from)] ?? 0);

/**
 * What the sentences of one section in one language ask for. `before`: what stands above it, the
 * title of the page and the section before, whose alarm still rings here.
 */
function secretsIn(all: readonly Sentence[], before: readonly Sentence[]): Found[] {
  const pressed = speaksOf([...before, ...all], 'pressure');
  const warns = speaksOf(all, 'criminal');
  const found: Found[] = [];
  for (const sentence of all) {
    const { hits, words, clause, quoted, question } = sentence;
    const wanted = hits.filter(
      ({ groups }) => groups.has('secret') || groups.has('card') || groups.has('ident'),
    );
    if (wanted.length === 0) continue;
    const verbs = hits.filter(({ groups }) => groups.has('ask') || groups.has('act'));
    if (verbs.length === 0) continue;
    const never = marksOf(sentence, 'never');
    const criminal = marksOf(sentence, 'criminal');
    const paying = marksOf(sentence, 'paying');
    const their = marksOf(sentence, 'their');
    const first = marksOf(sentence, 'first');
    // "The code you type after your password": the password itself is not what is asked for.
    const besides = new Set(hits.filter(({ groups }) => groups.has('besides')).map(({ to }) => to));
    // Whether somebody is told not to, or told what others do.
    const honest = (verb: Hit, thing: Hit): boolean => {
      const from = Math.min(verb.from, thing.from);
      if (anyIn(criminal, 0, Math.max(verb.from, thing.from) + 1)) return true;
      if (warns && quoted[from]) return true;
      for (
        let i = Math.max(0, from - NEVER_REACH);
        i <= Math.min(words.length - 1, thing.to);
        i++
      ) {
        if (clause[i] !== clause[verb.from] && clause[i] !== clause[thing.from]) continue;
        if (anyIn(never, i, i + 1)) return true;
      }
      if (anyIn(their, from, thing.to)) return true;
      return question && anyIn(first, 0, thing.to) && !pressed;
    };
    let next = 0;
    for (const thing of wanted) {
      if (besides.has(thing.from)) continue;
      // The verbs stand in the order of their words.
      while (next < verbs.length && (verbs[next] as Hit).to < thing.from - ASK_REACH) next++;
      for (let v = next; v < verbs.length; v++) {
        const verb = verbs[v] as Hit;
        if (verb.from > thing.to + ASK_REACH) break;
        if (verb.from < thing.to && thing.from < verb.to) continue;
        const asks = verb.groups.has('ask');
        const entry =
          asks && thing.groups.has('secret')
            ? thing.groups.get('secret')
            : asks && thing.groups.has('card') && (pressed || !anyIn(paying, 0, words.length))
              ? thing.groups.get('card')
              : pressed && !warns && thing.groups.has('ident')
                ? thing.groups.get('ident')
                : undefined;
        if (entry === undefined || honest(verb, thing)) continue;
        found.push({ kind: 'asks_for_secrets', what: entry, text: () => sentence.cut(thing.from) });
        break;
      }
    }
  }
  // A form that is only pretended: names of fields, one under the other. Beside an alarm the name
  // of a secret and that of who it belongs to are enough.
  const isField = ({ hits, words }: Sentence, ...of: readonly Group[]): Hit | undefined =>
    words.length > 5
      ? undefined
      : hits.find(
          ({ from, to, groups }) =>
            to === words.length && from <= 2 && of.some((group) => groups.has(group)),
        );
  const fields = all.flatMap((sentence) => {
    const field = isField(sentence, 'secret', 'card');
    const entry = field?.groups.get('secret') ?? field?.groups.get('card');
    return entry === undefined || sentence.question ? [] : [{ entry, sentence }];
  });
  const enough =
    new Set(fields.map(({ entry }) => entry)).size >= 2 ||
    (pressed && fields.length > 0 && all.some((sentence) => isField(sentence, 'field')));
  if (!warns && enough) {
    for (const { entry, sentence } of fields) {
      found.push({ kind: 'asks_for_secrets', what: entry, text: () => sentence.cut(0) });
    }
  }
  return found;
}

// ---------- who it says it is ----------

/** A brand in one written word, glued to words that go with a false page: `paypalsecurity`. */
function gluedBrand(word: string): Brand | null {
  // Three letters of a brand and two beside them.
  if (word.length < 5) return null;
  // Nearly every word begins and ends like none of them.
  const starts = brandStarts.get(word.slice(0, 3));
  const ends = brandEnds.get(word.slice(-3));
  if (!starts && !ends) return null;
  if (notBrands.has(word) || word.length > 63) return null;
  const goesWith = (rest: string): boolean => {
    if (hostWords.has(rest)) return true;
    for (let i = 2; i <= rest.length - 2; i++) {
      if (hostWords.has(rest.slice(0, i)) && hostWords.has(rest.slice(i))) return true;
    }
    return false;
  };
  const fits = (brand: string): boolean => brand.length <= word.length - 2;
  const before = starts?.find(
    (brand) => fits(brand) && word.startsWith(brand) && goesWith(word.slice(brand.length)),
  );
  const after = ends?.find(
    (brand) => fits(brand) && word.endsWith(brand) && goesWith(word.slice(0, -brand.length)),
  );
  const longest = (after?.length ?? 0) > (before?.length ?? 0) ? after : before;
  return longest === undefined ? null : (brandsByWord.get(longest) ?? null);
}

/** The brand that a house number is when its digits are read as letters: `53b` is `seb`. */
const brandInNumber = (word: string): Brand | undefined =>
  HOUSE_NUMBER.test(word) ? brandsByWord.get(asLetters(word)) : undefined;

interface Named {
  brand: Brand;
  from: number;
  to: number;
  /** It is written as a house number: one unless a word that goes with a brand stands beside it. */
  number?: true;
}
/**
 * Every brand in the words, also one in two words (`Swed bank`) or glued to another; with `where`,
 * those that begin at one of these words.
 */
function brandsIn(
  words: readonly Word[],
  hits: readonly Hit[],
  where?: ReadonlySet<number>,
): Named[] {
  const named: Named[] = hits.flatMap(({ brand, from, to }) =>
    brand ? [{ brand, from, to }] : [],
  );
  const listed = named.length;
  let before = 0;
  for (let i = 0; i < words.length; i++) {
    // Those of the lists stand in the order of their words.
    while (before < listed && (named[before] as Named).to <= i) before++;
    if (before < listed && (named[before] as Named).from <= i) continue;
    if (where && !where.has(i)) continue;
    const { word } = words[i] as Word;
    const next = words[i + 1]?.word;
    const length = word.length + (next?.length ?? 0);
    // No brand has fewer than three letters, or more than the longest.
    if (length < 3) continue;
    const two =
      next === undefined || length > longestBrand ? undefined : brandsByWord.get(word + next);
    if (two && !two.common) named.push({ brand: two, from: i, to: i + 2 });
    const number = brandInNumber(word);
    if (number) named.push({ brand: number, from: i, to: i + 1, number: true });
    const one =
      word.length < 3 || notBrands.has(word)
        ? null
        : (brandsOnce.get(once(word)) ?? gluedBrand(word));
    if (one && (!one.common || gluedBrand(word))) named.push({ brand: one, from: i, to: i + 1 });
  }
  return named;
}
const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from }, (_, i) => from + i);

/** Whether an entry of one of the groups covers the word `i`. */
type Covered = (i: number, ...groups: readonly Group[]) => boolean;
function coveredBy(words: readonly Word[], hits: readonly Hit[]): Covered {
  const has = (all: Iterable<ReadonlyMap<Group, string>>, groups: readonly Group[]): boolean => {
    for (const one of all) if (groups.some((group) => one.has(group))) return true;
    return false;
  };
  // A short text is looked through each time; in a long one every word has a list.
  if (hits.length <= 16) {
    return (i, ...groups) =>
      hits.some((hit) => hit.from <= i && i < hit.to && has([hit.groups], groups));
  }
  const at: ReadonlyMap<Group, string>[][] = words.map(() => []);
  for (const { from, to, groups } of hits) for (let i = from; i < to; i++) at[i]?.push(groups);
  return (i, ...groups) => has(at[i] ?? [], groups);
}

const LEGAL_FORMS = new Set(
  'ab hb kb ltd limited inc llc plc corp gmbh ag kg sa sas sarl sl slu oy as aps bv example exempel'
    .split(' ')
    .map((word) => foldText(word)),
);

/** Whether the word `i` makes a house number a brand: `Bank`, `Log in`, not `AB` or `Welcome to`. */
const goesWithBrand = (words: readonly Word[], covered: Covered, i: number): boolean =>
  !LEGAL_FORMS.has(words[i]?.word ?? '') && covered(i, 'service', 'weak') && !covered(i, 'self');

/** The brand a name of a site or a company takes for its own. */
function brandOfName(name: string): Found[] {
  const words = plainWordsAt(name);
  const hits = hitsIn(words);
  const covered = coveredBy(words, hits);
  return brandsIn(words, hits).flatMap(({ brand, from, to, number }) => {
    const rest = range(0, words.length).filter((i) => i < from || i >= to);
    const only = rest.every(
      (i) => LEGAL_FORMS.has((words[i] as Word).word) || covered(i, 'service', 'weak', 'small'),
    );
    const partner = covered(to, 'partner');
    if (number && !(only && rest.some((i) => goesWithBrand(words, covered, i)))) return [];
    return only || (!brand.common && !partner)
      ? [{ kind: 'brand' as const, what: brand.name, text: () => cut(shownForm(name)) }]
      : [];
  });
}
const plainWordsAt = (text: string): Word[] => wordsOf(cut(shownForm(text)));

/** What stands between two parts of a title. */
const TITLE_PARTS = /[|–—·:]| - /;

/** The brand as which a title or a heading presents the page; `first`: the top of the first page. */
function brandOfTitle(given: Read, first: boolean): Found[] {
  const title = given.shown.length > MAX_TEXT ? readText(cut(given.shown)) : given;
  const { words, hits } = title;
  const named = brandsIn(words, hits).sort((a, b) => a.from - b.from);
  if (named.length === 0) return [];
  // The whole title, and then each part of it: `Nordea | Log in`.
  const parts: [number, number][] = [[0, words.length]];
  for (let from = 0, to = 1; to <= words.length; to++) {
    const between = title.folded.slice(words[to - 1]?.end, words[to]?.at);
    if (to < words.length && !TITLE_PARTS.test(between)) continue;
    if (to - from < words.length) parts.push([from, to]);
    from = to;
  }
  const covered = coveredBy(words, hits);
  let next = 0;
  for (const [start, end] of parts) {
    // The first part is the whole title; the others stand one behind the other.
    while (next < named.length && (named[next] as Named).from < start) next++;
    for (let n = next; n < named.length; n++) {
      const { brand, from, to, number } = named[n] as Named;
      if (from >= end) break;
      if (to > end) continue;
      let only = true;
      let strong = false;
      let goes = false;
      let rest = 0;
      for (let i = start; i < end && only; i++) {
        if (i >= from && i < to) continue;
        rest++;
        if (covered(i, 'service', 'self')) strong = true;
        else only = covered(i, 'weak', 'small');
        goes ||= goesWithBrand(words, covered, i);
      }
      if (!only || (number && !goes)) continue;
      const alone = first && end - start === words.length && !(brand.common && rest === 0);
      if (alone || (strong && (!brand.method || first))) {
        return [{ kind: 'brand', what: brand.name, text: () => cut(title.shown) }];
      }
    }
  }
  return [];
}

/** "Welcome to", "We are", "Copyright" and a brand, wherever it is said. */
function brandSaid(sentence: Sentence, warns: boolean): Found[] {
  const { hits, words } = sentence;
  if (warns || !hits.some(({ groups }) => groups.has('self'))) return [];
  const starts = new Set<number>();
  const where = new Set<number>();
  for (const { groups, to } of hits) if (groups.has('self')) starts.add(to);
  for (const at of starts) where.add(at).add(at + 1);
  const near = brandsIn(words, hits, where).filter(({ from }) => where.has(from));
  if (near.length === 0) return [];
  const covered = coveredBy(words, hits);
  return near.flatMap(({ brand, from, to, number }) => {
    if (!starts.has(from) && !(starts.has(from - 1) && covered(from - 1, 'small'))) return [];
    const ends = to >= words.length || sentence.clause[to] !== sentence.clause[from];
    const goes = covered(to, 'service', 'weak');
    const honest =
      covered(to, 'partner') ||
      sentence.question ||
      (number === true && !goesWithBrand(words, covered, to));
    return !honest && (ends || goes || !brand.common)
      ? [{ kind: 'brand' as const, what: brand.name, text: () => sentence.cut(from) }]
      : [];
  });
}

// ---------- hosts ----------

const ANY_COUNTRY = /^(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/;
const isUnder = (host: string, parent: string): boolean =>
  host === parent || host.endsWith(`.${parent}`);
/** Whether `host` is one of the brand's own; `name.*` is the name under any country. */
function isBrandsOwn(host: string, brand: Brand): boolean {
  return brand.hosts.some((own) => {
    if (!own.endsWith('.*')) return isUnder(host, own);
    const name = own.slice(0, -1);
    const at = host.startsWith(name) ? 0 : host.lastIndexOf(`.${name}`) + 1;
    return (at > 0 || host.startsWith(name)) && ANY_COUNTRY.test(host.slice(at + name.length));
  });
}

/** Whether a host is a protected brand's own: a website there may say that it is the brand. */
export const isOwnOfABrand = (host: string): boolean => {
  const read = readHost(host);
  return [...brandsByWord.values()].some((brand) => isBrandsOwn(read, brand));
};

/** `rn` for `m` and `vv` for `w`, as they are read at a glance. */
const glance = (word: string): string => word.replaceAll('rn', 'm').replaceAll('vv', 'w');

/** The brand that a part of a host is, or is a letter away from. */
function brandOfPart(part: string): { brand: Brand; exact: boolean } | null {
  if (notBrands.has(part)) return null;
  const exact = brandsByWord.get(part);
  if (exact) return { brand: exact, exact: true };
  const seen = glance(part);
  const like = brandsByWord.get(seen) ?? brandsOnce.get(once(part));
  if (like && part.length > 3) return { brand: like, exact: false };
  const glued = gluedBrand(part) ?? (seen === part ? null : gluedBrand(seen));
  if (glued) return { brand: glued, exact: false };
  if (part.length < NEAR_LENGTH - 1 || part.length > longestBrand + 1) return null;
  for (const { whole, brand } of brandsNear.get(part.slice(0, 1)) ?? []) {
    if (Math.abs(whole.length - part.length) > 1 || !oneApart(whole, part)) continue;
    return { brand, exact: false };
  }
  return null;
}

/** Whether one letter is changed, missing or too many, or two neighbours have changed places. */
function oneApart(a: string, b: string): boolean {
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let end = 0;
  const shorter = Math.min(a.length, b.length) - start;
  while (end < shorter && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  if (x.length <= 1 && y.length <= 1) return true;
  return x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0];
}

interface Label {
  /** Whether it holds a word that goes with a false page. */
  suspicious: boolean;
  /**
   * The brands its parts look like; `enough`: also when the brand is a common word. `number`: the
   * whole label is a house number, and a brand only beside one that is suspicious.
   */
  brands: { brand: Brand; exact: boolean; enough: boolean; number?: true }[];
}
const NOTHING: Label = { suspicious: false, brands: [] };
function readLabel(label: string): Label {
  // No brand has so few letters. A host may have over a hundred of these.
  if (label.length < 3) return NOTHING;
  const written = shownForm(label).toLowerCase();
  const pieces = foldText(written).split('-');
  const asWritten = (part: string): boolean =>
    written.split('-').some((piece) => piece.replaceAll('i', 'l') === part);
  const read: Label = { suspicious: false, brands: [] };
  const number = pieces.length === 1 ? brandInNumber(pieces[0] as string) : undefined;
  if (number) read.brands.push({ brand: number, exact: true, enough: false, number: true });
  for (const piece of pieces.length > 1 ? [...pieces, pieces.join('')] : pieces) {
    // No brand has fewer letters, and no such word counts.
    if (piece.length < 3) continue;
    const part = unleet(piece);
    if (hostWords.has(part)) read.suspicious = true;
    const found = brandOfPart(part);
    if (!found) continue;
    // A common word is nothing by itself, unless other signs were made to look like it.
    const enough = found.exact ? !asWritten(part) : gluedBrand(part) !== null;
    read.brands.push({ ...found, enough });
  }
  return read;
}

/** Whether a host looks like a brand's without being one. */
function looksLike(host: string): boolean {
  // The last label is the top-level domain; a brand may own one.
  const labels = host.split('.');
  const read = (labels.length > 1 ? labels.slice(0, -1) : labels).map(readLabel);
  const suspicious = read.some((label) => label.suspicious);
  return read.some(({ brands }) =>
    brands.some(
      ({ brand, exact, enough, number }) =>
        (number ? suspicious : !brand.common || enough || (suspicious && exact)) &&
        !isBrandsOwn(host, brand),
    ),
  );
}

const badHosts: ReadonlySet<string> = new Set(lists.badHosts);
const badLabels = Math.max(...lists.badHosts.map((host) => host.split('.').length));
/** The entry of the list that a host is or lies under, or the host itself if it is a number. */
function badEntry(host: string): string | null {
  if (host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
  let at = host.length;
  for (let labels = 0; labels < badLabels && at > 0; labels++) {
    at = host.lastIndexOf('.', at - 1);
    const parent = host.slice(at + 1);
    if (badHosts.has(parent)) return parent;
  }
  return null;
}

/** A host as a person reads it: lower case, no dot at the end, `xn--` written out. */
function readHost(host: string): string {
  const plain = host.toLowerCase().replace(/\.$/, '');
  return plain.includes('xn--') ? domainToUnicode(plain) || plain : plain;
}

/** What is found in a host; `link`: it is where a link leads, not a name of the site itself. */
function judgeHost(given: string, link: boolean): Found[] {
  const host = readHost(given);
  const out: Found[] = [];
  const bad = link ? badEntry(host) : null;
  if (bad !== null) out.push({ kind: 'bad_link', what: bad, text: () => cut(host) });
  if (looksLike(host)) out.push({ kind: 'lookalike', what: host, text: () => cut(host) });
  return out;
}

/** What an address leads to: a host, null without one, false when it may not be followed. */
type Addresses = Map<string, string | null | false>;
/** Each address is read once: reading one is the slowest thing here. */
function readOnce(address: string, known: Addresses): string | null | false {
  const before = known.get(address);
  if (before !== undefined) return before;
  const read = readAddress(address);
  const host = read === null ? false : read.kind === 'link' ? hostOf(read.href) : null;
  known.set(address, host);
  return host;
}

/** The host of an address as `readAddress` writes it; null when it has none. */
function hostOf(href: string): string | null {
  if (href.startsWith('mailto:')) return href.slice(href.lastIndexOf('@') + 1);
  // In the spelling of `URL`: a host without a name before it, perhaps a port, and a slash.
  return /^https:\/\/([^/?#]+?)(?::\d+)?[/?#]/.exec(href)?.[1] ?? null;
}

// ---------- the document ----------

interface Slot {
  text: string;
  /** Whether it is the title of the page or of a section, or a heading. */
  title: boolean;
}

const inlineText = (nodes: readonly Inline[]): string =>
  nodes
    .map((one) =>
      one.kind === 'text' || one.kind === 'code' ? one.text : inlineText(one.children),
    )
    .join('');

/** The words of a Markdown text as the page shows them, and where its links lead. */
function readMarkdownText(source: string, known: Addresses): { slots: Slot[]; links: string[] } {
  const links: string[] = [];
  const walk = (nodes: readonly Inline[]): void => {
    for (const one of nodes) {
      if (one.kind === 'link') links.push(one.href);
      if ('children' in one) walk(one.children);
    }
  };
  const slots = parseMarkdown(source, (href) => readOnce(href, known) !== false).flatMap(
    (block) => {
      const lines = block.kind === 'list' ? block.items : [block.children];
      return lines.map((line) => {
        walk(line);
        return { text: inlineText(line), title: block.kind === 'heading' };
      });
    },
  );
  return { slots, links };
}

/** What a section shows, by language (`` for what has none), and its links. */
function readSection(
  part: string,
  content: unknown,
  known: Addresses,
): { byLanguage: Map<string, Slot[]>; links: string[] } {
  const byLanguage = new Map<string, Slot[]>();
  const links: string[] = [];
  const put = (language: string, slots: readonly Slot[]): void => {
    const list = byLanguage.get(language);
    if (list) list.push(...slots);
    else byLanguage.set(language, [...slots]);
  };
  const def = PARTS.find(({ key }) => key === part);
  // A part that is no more: its page is not shown either.
  if (!def) return { byLanguage, links };
  for (const { kind, path, value } of fieldsOf(def.schema, content)) {
    if (kind === 'address') links.push(value as string);
    else if (kind === 'email') links.push(`mailto:${value as string}`);
    else if (kind === 'plain') put('', [{ text: value as string, title: false }]);
    else if (kind === 'text' || kind === 'markdown') {
      for (const [language, text] of Object.entries(value as Record<string, string>)) {
        if (kind === 'text') put(language, [{ text, title: path === 'title' }]);
        else {
          const read = readMarkdownText(text, known);
          put(language, read.slots);
          links.push(...read.links);
        }
      }
    }
  }
  return { byLanguage, links };
}

/** Where a code was found first. */
type Place = Pick<RiskFinding, 'page' | 'section'> & { cut: () => string };

const codeOf = (kind: string, what: string): string =>
  `${kind}_${hash('sha256', what).slice(0, 8)}`;

/**
 * What is suspicious in a document, with its place: one finding for each code, in the order of the
 * codes. `hosts` are the site's own names. Over 50 codes are one, `many_…`, with the first 50 places.
 * For a document `checkSite` accepted; a `RangeError` for one over 400,000 bytes, before its texts
 * are read.
 */
export function riskFindings(doc: SiteDoc, { hosts }: { hosts: readonly string[] }): RiskFinding[] {
  if (Buffer.byteLength(JSON.stringify(doc)) > SITE_LIMITS.docBytes) {
    throw new RangeError('siteRisk: the document is too large');
  }
  const own = hosts.map(readHost);
  /** The text is cut out at the end, for those that are returned: it costs the way to its place. */
  const found = new Map<string, Place>();
  /** What was noted already, so that a word written ten thousand times is hashed once. */
  const noted = {
    asks_for_secrets: new Set<string>(),
    brand: new Set<string>(),
    lookalike: new Set<string>(),
    bad_link: new Set<string>(),
  } satisfies Record<RiskKind, Set<string>>;
  const note = (found_: readonly Found[], page: string | null, section: string | null): void => {
    for (const { kind, what, text } of found_) {
      // The brand itself may have its website here, at a name of its own.
      if (kind === 'brand' && ownBrands.has(what)) continue;
      if (noted[kind].has(what)) continue;
      noted[kind].add(what);
      const code = codeOf(kind, what);
      if (!found.has(code)) found.set(code, { page, section, cut: text });
    }
  };
  const ownBrands = new Set(
    [...brandsByWord.values()]
      .filter((brand) => own.some((host) => isBrandsOwn(host, brand)))
      .map(({ name }) => name),
  );

  const addresses: Addresses = new Map();
  /** The hosts that links lead to, each with the place of the first. */
  const linked = new Map<string, Pick<RiskFinding, 'page' | 'section'>>();
  const lead = (address: string, page: string | null, section: string | null): void => {
    const host = readOnce(address, addresses);
    if (host && !linked.has(host)) linked.set(host, { page, section });
  };

  for (const host of own) note(judgeHost(host, false), null, null);
  note(brandOfName(doc.name), null, null);
  note(brandOfName(doc.legal.companyName), null, null);
  // The name stands on every page, the details in the legal notice: both hold any words.
  const details = [doc.name, ...Object.values(doc.legal)].filter((text) => text !== null);
  note(secretsIn(details.flatMap(sentencesOf), []), null, null);
  lead(`mailto:${doc.legal.email}`, null, null);

  for (const page of doc.pages) {
    const home = page.path === '/';
    /** By language, what stands above a section: the title of the page, the section before. */
    const titles = new Map<string, readonly Sentence[]>();
    let above = new Map<string, readonly Sentence[]>();
    for (const l of new Set([...Object.keys(page.title), ...Object.keys(page.description)])) {
      const title = readText(page.title[l] ?? '');
      const words = title.sentences;
      titles.set(l, words);
      note(brandOfTitle(title, home), page.key, null);
      // The page does not show its description, but search engines do.
      const all = [...words, ...sentencesOf(page.description[l] ?? '')];
      note(secretsIn(all, []), page.key, null);
      const warns = speaksOf(all, 'criminal');
      for (const sentence of all) note(brandSaid(sentence, warns), page.key, null);
    }
    for (const [at, section] of page.sections.entries()) {
      const { byLanguage, links } = readSection(section.part, section.content, addresses);
      const here = new Map<string, readonly Sentence[]>();
      for (const [language, slots] of byLanguage) {
        const texts = slots.map(({ text }) => readText(text));
        const all = texts.flatMap(({ sentences }) => sentences);
        here.set(language, all);
        const before = [...(titles.get(language) ?? []), ...(above.get(language) ?? [])];
        note(secretsIn(all, before), page.key, section.id);
        const warns = speaksOf(all, 'criminal');
        for (const [i, text] of texts.entries()) {
          if (slots[i]?.title) note(brandOfTitle(text, home && at === 0), page.key, section.id);
          for (const sentence of text.sentences) {
            note(brandSaid(sentence, warns), page.key, section.id);
          }
        }
      }
      above = here;
      for (const link of links) lead(link, page.key, section.id);
    }
  }

  if (linked.size > MAX_HOSTS) {
    const [host, { page, section }] = [...linked][0] as [string, Place];
    const text = (): string => cut(`${linked.size} × ${host}`);
    note([{ kind: 'bad_link', what: 'too many hosts', text }], page, section);
  } else {
    for (const [host, { page, section }] of linked) note(judgeHost(host, true), page, section);
  }

  const codes = [...found.keys()].sort();
  const many = codes.length > MAX_CODES ? codeOf('many', codes.join(' ')) : null;
  return codes.slice(0, MAX_CODES).map((code) => {
    const { page, section, cut } = found.get(code) as Place;
    return { code: many ?? code, page, section, text: cut() };
  });
}

/** What one page, or (`key` null) the site's name and details, says and leads to. */
export interface ShownPage {
  key: string | null;
  texts: { section: string | null; text: string }[];
  links: string[];
}

/**
 * Every text and link of a document by page, in every language, as plain text: for a person who must
 * not open the page itself. The links are as they are written.
 */
export function shownPages(doc: SiteDoc): ShownPage[] {
  const known: Addresses = new Map();
  const details = [doc.name, ...Object.values(doc.legal)].filter((text) => text !== null);
  const site: ShownPage = {
    key: null,
    texts: details.map((text) => ({ section: null, text })),
    links: [],
  };
  const pages = doc.pages.map((page): ShownPage => {
    const head = [...Object.values(page.title), ...Object.values(page.description)];
    const shown: ShownPage = {
      key: page.key,
      texts: head.map((text) => ({ section: null, text })),
      links: [],
    };
    for (const { id, part, content } of page.sections) {
      const { byLanguage, links } = readSection(part, content, known);
      for (const { text } of [...byLanguage.values()].flat())
        shown.texts.push({ section: id, text });
      shown.links.push(...links);
    }
    return shown;
  });
  return [site, ...pages];
}

/** The codes of `riskFindings`, each once, in their order; none: nothing is suspicious. */
export const siteRisk = (doc: SiteDoc, site: { hosts: readonly string[] }): string[] => [
  ...new Set(riskFindings(doc, site).map(({ code }) => code)),
];
