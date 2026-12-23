// What kind of business it is and whether its trade is restricted (Q41.1408;
// autobuild/steps/TADA-brief-rules.md, "Kind of business"), by the words of `trades.json`. Pure.
// What restricted means for targeting is not decided here.
import { comparable } from '@erp/knowledge';
import type { BusinessFact } from './knowledge.ts';
import { finder, read, type Text } from './sentences.ts';
import trades from './trades.json' with { type: 'json' };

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
  services: boolean;
  text: Text;
}

function lookup(list: TradeList) {
  const entries = [...trades[list].en, ...trades[list].es];
  const find = finder({ words: entries, signs: [] });
  const written = new Map(entries.map((entry) => [comparable(entry), entry]));
  /** The different entries found, each with the first text it stands in. */
  return (sources: readonly Source[]): TradeHit[] => {
    const hits = new Map<string, TradeHit>();
    for (const { factId, text } of sources) {
      for (const { first, end } of find(text)) {
        const key = text.words
          .slice(first, end)
          .map((word) => word.text)
          .join(' ');
        const word = written.get(key);
        if (word !== undefined && !hits.has(word)) hits.set(word, { list, word, factId });
      }
    }
    return [...hits.values()];
  };
}

const LOOKUPS: Record<TradeList, ReturnType<typeof lookup>> = {
  urgent: lookup('urgent'),
  firms: lookup('firms'),
  shop: lookup('shop'),
  housing: lookup('housing'),
  employment: lookup('employment'),
  credit: lookup('credit'),
  political: lookup('political'),
};

export function findTrade(input: {
  facts: readonly BusinessFact[];
  inboxTrade: string | null;
}): TradeFound {
  const inbox: Source[] = input.inboxTrade
    ? [{ factId: null, services: false, text: read(input.inboxTrade) }]
    : [];
  const facts: Source[] = input.facts.flatMap((fact) =>
    [fact.title, fact.content].map((part) => ({
      factId: fact.id,
      services: fact.category === 'services',
      text: read(part),
    })),
  );
  const services = facts.filter((source) => source.services);

  // In doubt the restricted one is taken: one word anywhere. Political ends the run, so only what
  // the business says it does counts.
  const restricted = RESTRICTED.map((list) =>
    LOOKUPS[list]([...inbox, ...(list === 'political' ? services : facts)]),
  ).filter((hits) => hits.length > 0);

  const said = KINDS.map((kind) => LOOKUPS[kind](inbox)).filter((hits) => hits.length > 0);
  const [first] = KINDS.map((kind) => LOOKUPS[kind](services))
    .filter((hits) => hits.length > 0)
    .toSorted((a, b) => b.length - a.length);
  const decided = said.length === 1 ? (said[0] ?? []) : (first ?? []);

  // One word of every list that decided comes first, so that the limit hides none of them.
  const lists = [...restricted, decided].filter((hits) => hits.length > 0);
  const hits = [
    ...lists.flatMap((all) => all.slice(0, 1)),
    ...lists.flatMap((all) => all.slice(1)),
  ];

  return {
    kind: KINDS.find((kind) => kind === decided[0]?.list) ?? 'other',
    restricted: RESTRICTED.filter((list) => restricted.some((all) => all[0]?.list === list)),
    hits: hits.slice(0, MOST_HITS),
  };
}
