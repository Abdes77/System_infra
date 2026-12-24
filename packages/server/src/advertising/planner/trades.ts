// What kind of business it is and whether its trade is restricted (Q41.1408;
// autobuild/steps/TADA-brief-rules.md, "Kind of business"), by the words of `trades.json`. Pure.
// `words/restricted.json` adds what counts only where a business says what it does. What restricted
// means for targeting is not decided here.
import { comparable } from '@erp/knowledge';
import type { BusinessFact } from './knowledge.ts';
import {
  entryAs,
  finder,
  type Hit,
  type Hits,
  isYear,
  Passage,
  passagesOf,
  read,
  scanner,
  setOf,
  type Text,
} from './sentences.ts';
import trades from './trades.json' with { type: 'json' };
import phrases from './words/phrases.json' with { type: 'json' };
import restricted from './words/restricted.json' with { type: 'json' };

type TradeList = keyof typeof trades;
/** In the order they win a tie. */
const KINDS = ['urgent', 'firms', 'shop'] as const satisfies readonly TradeList[];
export type BusinessKind = (typeof KINDS)[number] | 'other';
export type RestrictedTrade = Exclude<TradeList, (typeof KINDS)[number]>;
const RESTRICTED: readonly RestrictedTrade[] = ['housing', 'employment', 'credit', 'political'];

export interface TradeHit {
  list: TradeList;
  /** The entry of the list, as it stands there. */
  word: string;
  /** Null: the trade of the inbox settings. */
  factId: string | null;
}
export interface TradeFound {
  kind: BusinessKind;
  restricted: RestrictedTrade[];
  /** For staff: which word decided. */
  hits: TradeHit[];
}

const MOST_HITS = 20;

interface Source {
  factId: string | null;
  passage: Passage;
}

/** The entries of a list, and how each of them stands there. */
function listOf(words: readonly string[]) {
  return { words, signs: [], written: new Map(words.map((word) => [comparable(word), word])) };
}
interface InTwo {
  en: readonly string[];
  es: readonly string[];
}
const both = ({ en, es }: InTwo) => listOf([...en, ...es]);
type List = ReturnType<typeof listOf>;

const OFFICES = both(restricted.offices);
const officesOf = finder(OFFICES);
/** "running for mayor", "para alcalde": what stands around such an entry decides (`candidaciesIn`). */
function endsInOffice(entry: string): boolean {
  const text = read(entry);
  return officesOf(text).some(({ end }) => end === text.words.length);
}
const withoutOffice = ({ en, es }: InTwo) =>
  listOf([...en, ...es].filter((entry) => !endsInOffice(entry)));
const withOffice = (...lists: InTwo[]) =>
  listOf(lists.flatMap(({ en, es }) => [...en, ...es]).filter(endsInOffice));

const EVERYWHERE = {
  housing: both(trades.housing),
  employment: both(trades.employment),
  credit: both(trades.credit),
};
/** Asked only where the business says what it does. */
const IN_SERVICES = {
  urgent: both(trades.urgent),
  firms: both(trades.firms),
  shop: both(trades.shop),
  political: withoutOffice(trades.political),
};
const MORE_IN_SERVICES = {
  housing: both(restricted.housing),
  employment: both(restricted.employment),
  credit: both(restricted.credit),
  political: withoutOffice(restricted.political),
};
const IN_INBOX = {
  housing: listOf(restricted.inbox.housing),
  employment: listOf(restricted.inbox.employment),
  credit: listOf(restricted.inbox.credit),
  political: listOf(restricted.inbox.political),
};
const CANDIDACY = {
  candidacies: both(restricted.candidacies),
  slogans: withOffice(trades.political, restricted.political),
  offices: OFFICES,
  votes: both(restricted.votes),
  payers: both(restricted.payers),
  work: both(restricted.work),
  superlative: phrases.superlative,
};

const scanEverywhere = scanner(EVERYWHERE);
const scanServices = scanner(IN_SERVICES);
const scanMore = scanner(MORE_IN_SERVICES);
const scanInbox = scanner(IN_INBOX);
const scanCandidacy = scanner(CANDIDACY);

const wordOf = (text: Text, hit: Hit, { written }: List) => written.get(entryAs(text, hit));

/** Between "candidate for" and "Senate": "the Texas", "U.S.", "la". */
const BETWEEN = setOf('the la el al state us u s de los estados unidos');
const MOST_BETWEEN = 4;
/** "Vote For Us": written like a heading it still asks for no person. "Vote Team Prieto" does. */
const OURSELVES = setOf('us nosotros');
/** Behind an office these begin something else: "city council of Tampa". */
const BEHIND_OFFICE = setOf('of in for and de del en por y');
const PAID_BY = 'paid for by';

/** Does a word lean on what was found: "office manager", "Mayor Park", "Mayor's Day"? */
function isLeanedOn({ raw, words }: Text, { to, end }: Hit): boolean {
  const next = words[end];
  if (!next || BEHIND_OFFICE.has(next.text) || isYear(next)) return false;
  return /^(?:\s+|['’\u2010\u2011-])$/.test(raw.slice(to, next.from));
}

/** The offices nothing leans on, or only the rest of another one: "city council member". */
function officesIn(text: Text, named: readonly Hit[]): Hit[] {
  const found: Hit[] = [];
  for (const hit of named.toReversed()) {
    const next = found.at(-1);
    const goesOn = !!next && next.first < hit.end && next.end > hit.end;
    if (goesOn || !isLeanedOn(text, hit)) found.push(hit);
  }
  return found;
}

/**
 * Who stands for an office, or asks for votes: "A candidate for mayor", "Vote for Prieto". A false
 * hit ends the run of an honest business, so a sentence about work holds none that names an office.
 */
function candidaciesIn(passage: Passage): string[] {
  const all = scanCandidacy(passage.text);
  if (all.candidacies.length + all.slogans.length + all.votes.length === 0) return [];
  return passage.sentences.flatMap(({ words: text }) => {
    const found = scanCandidacy(text);
    const { raw, words } = text;
    const isWork = found.work.length > 0;
    const named = isWork ? [] : officesIn(text, found.offices);
    const starts = new Set(named.map(({ first }) => first));
    const ends = new Set(named.map(({ end }) => end));
    const slogans = found.slogans.filter(({ end }) => ends.has(end));
    const stands = found.candidacies.filter(({ end }) => {
      for (let at = end; at <= end + MOST_BETWEEN && at < words.length; at += 1) {
        if (starts.has(at)) return true;
        const word = words[at];
        const isBetween =
          word && (word.capital || /^\p{N}/u.test(word.text) || BETWEEN.has(word.text));
        if (!isBetween) return false;
      }
      return false;
    });
    /** "Services paid for by Medicare": a campaign is named, or an office somebody stands for. */
    const isOfCampaign =
      !isWork &&
      (found.payers.length > 0 || named.some(({ first }) => words[first - 1]?.text === 'for'));
    const asks = found.votes.filter((hit) => {
      const next = words[hit.end];
      if (found.superlative.length > 0 || !next?.capital || OURSELVES.has(next.text)) return false;
      if (!/^\s+$/.test(raw.slice(hit.to, next.from))) return false;
      return isOfCampaign || entryAs(text, hit) !== PAID_BY;
    });
    return [
      ...slogans.map((hit) => wordOf(text, hit, CANDIDACY.slogans)),
      ...stands.map((hit) => wordOf(text, hit, CANDIDACY.candidacies)),
      ...asks.map((hit) => wordOf(text, hit, CANDIDACY.votes)),
    ].filter((word) => word !== undefined);
  });
}

/** The different entries found of each list, each with the first text it stands in. */
class Collected {
  readonly #hits = new Map<TradeList, Map<string, TradeHit>>();

  add(list: TradeList, word: string | undefined, factId: string | null) {
    const hits = this.#hits.get(list) ?? new Map<string, TradeHit>();
    this.#hits.set(list, hits);
    if (word !== undefined && !hits.has(word)) hits.set(word, { list, word, factId });
  }

  addAll<K extends TradeList>(
    lists: Readonly<Record<K, List>>,
    found: Hits<K>,
    { factId, passage }: Source,
  ) {
    for (const list of Object.keys(lists) as K[]) {
      for (const hit of found[list]) this.add(list, wordOf(passage.text, hit, lists[list]), factId);
    }
  }

  of(list: TradeList): TradeHit[] {
    return [...(this.#hits.get(list)?.values() ?? [])];
  }
}

/** What a source says where a business says what it does. */
function addServices(into: Collected, source: Source) {
  const { text } = source.passage;
  into.addAll(IN_SERVICES, scanServices(text), source);
  into.addAll(MORE_IN_SERVICES, scanMore(text), source);
  for (const word of candidaciesIn(source.passage)) into.add('political', word, source.factId);
}

export function findTrade(input: {
  facts: readonly BusinessFact[];
  inboxTrade: string | null;
}): TradeFound {
  const inbox = new Collected();
  const facts = new Collected();
  if (input.inboxTrade) {
    const source = { factId: null, passage: new Passage(input.inboxTrade) };
    inbox.addAll(EVERYWHERE, scanEverywhere(source.passage.text), source);
    addServices(inbox, source);
    // A bare word is enough in the one line that names the trade: "bank".
    inbox.addAll(IN_INBOX, scanInbox(source.passage.text), source);
  }
  for (const fact of input.facts) {
    const { title, content } = passagesOf(fact);
    for (const passage of [title, content]) {
      const source = { factId: fact.id, passage };
      facts.addAll(EVERYWHERE, scanEverywhere(passage.text), source);
      if (fact.category === 'services') addServices(facts, source);
    }
  }

  // In doubt the restricted one is taken: one word anywhere. Political ends the run, so only what
  // the business says it does counts.
  const restrictedBy = RESTRICTED.map((list) => {
    const said = inbox.of(list);
    const words = new Set(said.map(({ word }) => word));
    return [...said, ...facts.of(list).filter(({ word }) => !words.has(word))];
  }).filter((hits) => hits.length > 0);

  const said = KINDS.map((kind) => inbox.of(kind)).filter((hits) => hits.length > 0);
  const [first] = KINDS.map((kind) => facts.of(kind))
    .filter((hits) => hits.length > 0)
    .toSorted((a, b) => b.length - a.length);
  const decided = said.length === 1 ? (said[0] ?? []) : (first ?? []);

  // One word of every list that decided comes first, so that the limit hides none of them.
  const lists = [...restrictedBy, decided].filter((hits) => hits.length > 0);
  const hits = [
    ...lists.flatMap((all) => all.slice(0, 1)),
    ...lists.flatMap((all) => all.slice(1)),
  ];

  return {
    kind: KINDS.find((kind) => kind === decided[0]?.list) ?? 'other',
    restricted: RESTRICTED.filter((list) => restrictedBy.some((all) => all[0]?.list === list)),
    hits: hits.slice(0, MOST_HITS),
  };
}
