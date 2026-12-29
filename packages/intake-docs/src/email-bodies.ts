// Whether the plain and the HTML body of a message say the same to a person
// (docs/design/part-40-documents.md 10.1, Q40.406). What is told apart is words, numbers and
// amounts, never which of the two is true.
import { Parser } from 'htmlparser2';
import { Collector, type TableHead } from './collect.ts';
import { giveHtml } from './html.ts';
import type { DocLimits } from './limits.ts';
import { seenSigns } from './signs.ts';
import type { Cell } from './table.ts';
import type { Place } from './types.ts';

/** One place of a message in both kinds; a side can have several texts. */
export interface Body {
  plain: string[];
  html: string[];
}

/** A word counts as said by the other body when it stands there among the same words: with so many
 * next to each other, or with its whole line where that is shorter. */
const RUN = 4;
/** With more words in a body they are looked for one by one: the time grows with the runs. */
const MAX_WORDS = 50_000;
/** A line of the foot has no more words. */
const FOOT_WORDS = 12;

/** Lines that a mailing adds around its text: see it in a browser, take me off the list. */
const FOOT = new RegExp(
  [
    'browser|navegador|navigateur|nettleser|webbl[aä]sare|przegl[aą]dar\\p{L}+|selain\\p{L}+',
    'web ?version|online ?version|versi[oó]n web|version en ligne|webversie|webbversion|versione web',
    'unsubscribe|abmelden|abbestellen|afmelden|d[eé]sabonner|d[eé]sinscrire|darse de baja',
    'avregistrera|avprenumerera|avmelde|afmeld|cancelar suscripci[oó]n|disiscriv\\p{L}+|wypisz',
  ].join('|'),
  'u',
);

/** What one body says, line by line. */
interface SaidLine {
  text: string;
  /** Of a row of a table: the same in the words of a list, `Item: Hose, Price: 40`. */
  asList?: string[];
  /** Perhaps nobody sees it: then the other body may say it and need not. */
  isUnsure?: boolean;
}

/** Listens to a trial reading: nothing of it is given. */
class Listener extends Collector {
  readonly said: SaidLine[] = [];
  readonly #names = new Map<number, readonly Cell[]>();

  constructor(limits: DocLimits) {
    super({ emit: { part: async () => {} }, limits, resume: null });
  }

  override line(line: Parameters<Collector['line']>[0]): number {
    this.said.push({ text: line.text, ...(line.maybeHidden && { isUnsure: true }) });
    return super.line(line);
  }

  override table(table: Parameters<Collector['table']>[0]): TableHead {
    const found = super.table(table);
    this.#names.set(found.number, table.header);
    const asList = table.header.filter((name) => name !== null);
    this.said.push({ text: joined(table.header), asList });
    return found;
  }

  override row(table: TableHead, cells: Cell[], places: (Place | null)[]): void {
    const names = this.#names.get(table.number) ?? [];
    const named = cells.flatMap((cell, i) => (cell === null ? [] : [names[i] ?? null, cell]));
    this.said.push({ text: joined(cells), asList: [joined(named)] });
    super.row(table, cells, places);
  }
}

const joined = (cells: readonly Cell[]): string => cells.filter((cell) => cell !== null).join(' ');

/** What the reader of HTML finds in all of `bodies`, and whether one of them says something else
 * than the plain text beside it; null when they are too large together. */
export async function lookAtBodies(
  bodies: readonly Body[],
  limits: DocLimits,
): Promise<{ tables: number; differ: boolean } | null> {
  let maxElements = limits.maxElements;
  let tables = 0;
  let differ = false;
  for (const { plain, html } of bodies) {
    if (html.length === 0) continue;
    const listener = new Listener(limits);
    const given = await giveHtml(html, listener, { maxElements });
    if (!given) return null;
    maxElements -= given.elements;
    tables += given.tables;
    differ ||= plain.length > 0 && !saysSame(plain, html, listener.said);
  }
  return { tables, differ };
}

function saysSame(plain: string[], html: string[], said: SaidLine[]): boolean {
  const around = aroundText(html);
  const shown = said.map(({ text }) => text.toLowerCase()).join('\n');
  let text = seenSigns(plain.join('\n')).text;
  // The text of a picture and the address of a link stand in brackets beside the words.
  text = text.replace(/\[(?:image: |cid:)?([^[\]\n]{1,300})\]/gi, (whole, inner: string) =>
    around.alts.has(flat(inner)) || /^\[cid:/i.test(whole) ? ' ' : whole,
  );
  text = text.replace(ADDRESS, (address) => {
    const lower = address.toLowerCase();
    return around.mails.has(lower) && !shown.includes(lower) ? ' ' : address;
  });
  const lines = withoutNotes(text.split(/\r\n?|[\n\f\v\u2028\u2029]/));

  const sites = { html: new Set(around.sites), plain: new Set<string>() };
  for (const [url] of shown.matchAll(URLS)) sites.html.add(siteOf(url));
  for (const [url] of text.matchAll(URLS)) sites.plain.add(siteOf(url));
  const a = speechOf(
    lines.map((line) => ({ text: line })),
    sites.html,
  );
  const b = speechOf(said, sites.plain);
  // Most messages: the same words in the same order.
  const all = ({ lines }: Speech) => lines.map(({ words }) => words.join(' ')).join(' ');
  if (all(a) === all(b)) return true;
  const size = Math.max(a.count, b.count) > MAX_WORDS ? 1 : RUN;
  const extra = [...around.alts, ...sites.html].map(wordsOf);
  const inPlain = runsOf(a, [...sites.plain].map(wordsOf), size);
  const inHtml = runsOf(b, extra, size);
  return isSaid(a, inHtml, size) && isSaid(b, inPlain, size);
}

// ---------- what is no text of its own ----------

const URLS = /(?:\bhttps?:\/\/|\bwww\.)[^\s<>"'()[\]]+/gi;
const ADDRESS = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/g;

/** Of `https://www.shop.example/a`: `shop.example`. A mailing counts clicks under another name of
 * its own site. */
function siteOf(url: string): string {
  const host = url.toLowerCase().replace(/^https?:\/\//, '');
  const name = (/^[^/?#,;!]{0,300}/.exec(host)?.[0] ?? '').replace(/^.*@|:\d*$/g, '');
  return name.replace(/\.+$/, '').split('.').slice(-2).join('.');
}

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** The texts of the pictures and the addresses of the links. */
function aroundText(html: string[]) {
  const [alts, sites, mails] = [new Set<string>(), new Set<string>(), new Set<string>()];
  for (const page of html) {
    const parser = new Parser({
      onopentag(_, { alt, href = '' }) {
        if (alt) alts.add(flat(alt));
        const mail = /^\s*mailto:([^?]*)/i.exec(href)?.[1];
        if (mail) mails.add(mail.trim().toLowerCase());
        else if (/^\s*https?:\/\//i.test(href)) sites.add(siteOf(href.trim()));
      },
    });
    parser.end(page);
  }
  return { alts, sites, mails };
}

/** Without the numbers that stand for links whose addresses are listed: `[1] https://…`. */
function withoutNotes(lines: string[]): string[] {
  const listed = new Set<string>();
  for (const line of lines) {
    const number = /^\s*\[?(\d{1,3})[\].:)]{1,2}\s*https?:\/\//i.exec(line)?.[1];
    if (number) listed.add(number);
  }
  if (listed.size === 0) return lines;
  return lines.map((line) =>
    line
      .replace(/^\s*\d{1,3}[.:)]\s*(?=https?:\/\/)/i, '')
      .replace(/\[(\d{1,3})\]/g, (whole, number: string) => (listed.has(number) ? ' ' : whole)),
  );
}

/** Without the signs and the numbers of a list, which HTML does not write out. A number is one of a
 * list when it is the first or follows the one before. */
function withoutSigns(lines: SaidLine[]): SaidLine[] {
  let last = 0;
  return lines.map((line) => {
    const [sign = '', number] =
      /^\s*(?:(\d{1,3})[.)]|[a-z][.)]|o(?=\s\s|\t))\s+/i.exec(line.text) ?? [];
    if (number !== undefined) {
      const isNext = Number(number) === 1 || Number(number) === last + 1;
      if (!isNext) return line;
      last = Number(number);
    }
    return sign === '' ? line : { ...line, text: line.text.slice(sign.length) };
  });
}

const isFoot = (text: string): boolean => {
  const words = wordsOf(text.replace(URLS, ' '));
  return words.length <= FOOT_WORDS && !words.some(hasDigit) && FOOT.test(words.join(' '));
};

// ---------- words ----------

/** Words, numbers with the signs in them, and signs of money. A letter of Chinese or Japanese is a
 * word. */
const WORDS =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]|-?\d+(?:[.,:/-]\d+)*|[\p{L}\p{M}\p{N}]+|[\p{Sc}%‰]/gu;

const hasDigit = (word: string): boolean => /\p{N}/u.test(word);

function wordsOf(text: string): string[] {
  const plain = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['"`´\u2018-\u201f\u2032\u2033\u2039\u203a«»]/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replaceAll('€', ' eur ')
    .replaceAll('£', ' gbp ');
  return plain.match(WORDS) ?? [];
}

interface Speech {
  lines: { words: string[]; asList?: string[][]; isUnsure: boolean }[];
  count: number;
}

/** The lines as words, without what the two may have each for itself. An address of a site that the
 * other body does not know is a word that it does not say. */
function speechOf(said: SaidLine[], known: ReadonlySet<string>): Speech {
  const lines: Speech['lines'] = [];
  let count = 0;
  const own = (text: string) =>
    wordsOf(text.replace(URLS, (url) => (known.has(siteOf(url)) ? ' ' : ` ${siteOf(url)} `)));
  const all = withoutSigns(said);
  for (let i = 0; i < all.length; i++) {
    const { text, asList, isUnsure = false } = all[i] as SaidLine;
    if (isFoot(text)) continue;
    // In plain text it can go on in the next line.
    const next = all[i + 1]?.text ?? '';
    const goesOn = /[^.!?:\s]\s*$/.test(text) && /^\s*\p{Ll}/u.test(next);
    if (goesOn && isFoot(next) && isFoot(`${text} ${next}`)) continue;
    const words = own(text);
    if (words.length === 0) continue;
    lines.push({ words, isUnsure, ...(asList && { asList: asList.map(own) }) });
    count += words.length;
  }
  return { lines, count };
}

/** Stands between texts that do not follow each other. */
const BREAK = '\n';

/** All runs of 1 to `size` words that a body says. A row is said as a list too. */
function runsOf({ lines }: Speech, extra: string[][], size: number): Set<string> {
  const stream = lines.flatMap(({ words }) => words);
  for (const words of [...lines.flatMap(({ asList = [] }) => asList), ...extra]) {
    stream.push(BREAK);
    for (const word of words) stream.push(word);
  }
  const runs = new Set<string>();
  for (let i = 0; i < stream.length; i++) {
    let run = '';
    for (let n = 0; n < size && i + n < stream.length; n++) {
      const word = stream[i + n] as string;
      if (word === BREAK) break;
      run += ` ${word}`;
      runs.add(run);
    }
  }
  return runs;
}

const runIn = (words: readonly string[]): string => words.map((word) => ` ${word}`).join('');

/** Every word of `line` stands in one of the runs with those next to it. */
function isMet(line: readonly string[], runs: ReadonlySet<string>, size: number): boolean {
  const length = Math.min(size, line.length);
  // Before `met` all words are.
  let met = 0;
  for (let i = 0; i + length <= line.length && i <= met; i++) {
    if (runs.has(runIn(line.slice(i, i + length)))) met = i + length;
  }
  return met === line.length;
}

function isSaid({ lines }: Speech, runs: ReadonlySet<string>, size: number): boolean {
  return lines.every(({ words, asList, isUnsure }, i) => {
    if (isUnsure) return true;
    if (!isMet(words, runs, size)) return asList?.every((part) => isMet(part, runs, size)) ?? false;
    if (asList) return true;
    // A number alone in its line is that of the words before it or after it.
    if (words.length >= size || !words.some(hasDigit)) return true;
    const before = lines[i - 1]?.words.at(-1);
    const after = lines[i + 1]?.words[0];
    if (before === undefined && after === undefined) return true;
    return (
      (before !== undefined && runs.has(runIn([before, ...words]))) ||
      (after !== undefined && runs.has(runIn([...words, after])))
    );
  });
}
