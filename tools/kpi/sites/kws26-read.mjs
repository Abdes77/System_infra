// KWS26 (./kws26.mjs): reads the page of the plans as a visitor does, from the words in the HTML alone. It
// has its own list of what is written how in English and Swedish, and asks neither the part `plans` nor
// its catalogue, its formatter or `@erp/money`: a mistake there must not hide itself here.
import { DomUtils, parseDocument } from 'htmlparser2';

/** How a currency is written in each language, and the digits behind its point. */
const MONEY = {
  en: { '€': 'eur', $: 'usd', SEK: 'sek', '¥': 'jpy', KWD: 'kwd', HUF: 'huf' },
  sv: { '€': 'eur', US$: 'usd', kr: 'sek', JPY: 'jpy', KWD: 'kwd', HUF: 'huf' },
};
const DIGITS = { eur: 2, usd: 2, sek: 2, jpy: 0, kwd: 3, huf: 0 };
/** `€1,249.00` and `SEK 1,249.00`; `1 249,00 kr`. */
const AMOUNT = {
  en: /^(?<sign>\D+?) ?(?<whole>\d{1,3}(?:,\d{3})*)(?:\.(?<part>\d+))?$/,
  sv: /^(?<whole>\d{1,3}(?: \d{3})*)(?:,(?<part>\d+))? (?<sign>\D+)$/,
};
/** Anything that looks like a price, in either language, wherever it stands. */
const PRICE_LIKE =
  /(?:\p{Sc}|(?<!\p{L})[A-Z]{3}) ?\d|\d ?(?:\p{Sc}|US\$|(?:kr|[A-Z]{3})(?!\p{L}))/gu;

const WORDS = {
  en: {
    price: /^(?<amount>.+) per user and (?<interval>month|year)$/,
    tax: { 'Tax is included.': 'inclusive', 'Tax is added where it applies.': 'exclusive' },
    days: /^Free for (?<days>\d+) days?\.$/,
    endless: 'This offer has no end.',
    card: { 'A card is needed.': true, 'No card is needed.': false },
    unsaid: 'Signup shows the price before you confirm anything.',
  },
  sv: {
    price: /^(?<amount>.+) per användare och (?<interval>månad|år)$/,
    tax: { 'Skatt ingår.': 'inclusive', 'Skatt tillkommer där den gäller.': 'exclusive' },
    days: /^Gratis i (?<days>\d+) (?:dygn|dag|dagar)\.$/,
    endless: 'Erbjudandet har inget slut.',
    card: { 'Ett betalkort behövs.': true, 'Inget betalkort behövs.': false },
    unsaid: 'Priset visas vid registreringen innan du bekräftar något.',
  },
};
const INTERVAL = { month: 'month', year: 'year', månad: 'month', år: 'year' };

/** An amount as it is written, back in minor units; throws on one that is not written right. */
export function readMoney(text, language) {
  const said = AMOUNT[language].exec(text)?.groups;
  const currency = said && MONEY[language][said.sign.trim()];
  if (!said || !currency) throw new Error(`no amount in ${language}: "${text}"`);
  const part = said.part ?? '';
  if (part.length !== DIGITS[currency]) throw new Error(`not the digits of ${currency}: "${text}"`);
  return { amount: Number(said.whole.replace(/\D/g, '') + part), currency };
}

const UNSEEN = new Set(['head', 'script', 'style', 'template']);
const INLINE = new Set(['a', 'b', 'bdi', 'em', 'i', 'span', 'strong']);
const tidy = (text) => text.replace(/\s+/g, ' ').trim();

/** The lines a visitor reads in these nodes: the text of every block, without what is not shown. */
function linesIn(nodes) {
  const lines = [''];
  const walk = (node) => {
    if (node.type === 'text') lines[lines.length - 1] += node.data;
    if (!('children' in node) || UNSEEN.has(node.name)) return;
    const block = !INLINE.has(node.name);
    if (block) lines.push('');
    node.children.forEach(walk);
    if (block) lines.push('');
  };
  nodes.forEach(walk);
  return lines.map(tidy).filter((line) => line !== '');
}

/** The one of `found` there has to be; null when `none` is allowed and there is none. */
function only(found, what, none = false) {
  if (found.length === 1) return found[0];
  if (found.length === 0 && none) return null;
  throw new Error(`${found.length} times ${what}`);
}

/** What one card says. `days`: a number, `endless`, or null without an offer; so is `card` then null. */
function readCard(lines, language) {
  const words = WORDS[language];
  const among = (list) => lines.flatMap((line) => (Object.hasOwn(list, line) ? [list[line]] : []));
  const matching = (pattern) => lines.flatMap((line) => pattern.exec(line)?.groups ?? []);
  const said = only(matching(words.price), 'a price', true);
  const tax = only(among(words.tax), 'a tax', said === null);
  if (said === null && tax !== null) throw new Error('a tax without a price');
  const unsaid = lines.filter((line) => line === words.unsaid).length;
  if (unsaid !== (said === null ? 1 : 0)) throw new Error('the price is said and it is not');
  const days = matching(words.days).map((found) => Number(found.days));
  if (lines.includes(words.endless)) days.push('endless');
  const length = only(days, 'a free period', true);
  const card = only(among(words.card), 'a card', length === null);
  if (length === null && card !== null) throw new Error('a word of the card without an offer');
  return {
    price: said && {
      ...readMoney(said.amount, language),
      interval: INTERVAL[said.interval],
      tax,
    },
    days: length,
    card,
  };
}

/**
 * The plans on a page: `{ cards, prices, problems }`. A card is a list item with its own link to signup:
 * `{ name, price, days, card, link }`. `prices`: how often something that looks like a price stands on
 * the whole page. `problems`: what could not be understood, in words; there is no card for it.
 */
export function readPlans(html, language) {
  const page = parseDocument(html);
  const problems = [];
  const root = only(DomUtils.getElementsByTagName('html', page), 'a page');
  if (root.attribs.lang !== language) problems.push(`a page in ${root.attribs.lang}`);
  const cards = [];
  for (const link of DomUtils.getElementsByTagName('a', page)) {
    const { href = '' } = link.attribs;
    if (!/^https:\/\/[^/]+\/signup\?/.test(href)) continue;
    let item = link.parent;
    while (item && item.name !== 'li') item = item.parent;
    try {
      if (!item) throw new Error('a link to a plan outside of the list');
      const titles = DomUtils.getElementsByTagName('h3', item);
      const name = linesIn([only(titles, 'a name')]).join(' ');
      cards.push({ name, ...readCard(linesIn([item]), language), link: href });
    } catch (error) {
      problems.push(error.message);
    }
  }
  const prices = linesIn([page]).join('\n').match(PRICE_LIKE)?.length ?? 0;
  const read = cards.filter(({ price }) => price !== null).length;
  if (problems.length === 0 && prices !== read) {
    problems.push(`${prices} prices on the page, ${read} of them in the plans`);
  }
  return { cards, prices, problems };
}
