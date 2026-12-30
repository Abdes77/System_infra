// The terms a member reads before turning the market on (Q56.1817). A published version is never
// changed: a change is a new version at the end, with at least 30 days of grace.
import { bytesOf } from './bytes.ts';
import type { Text } from './form.ts';

export type MarketTerms = Readonly<{
  version: number;
  /** When the version is in force, in milliseconds since 1970, UTC. */
  from: number;
  text: Text;
  /** The text of the second, separate consent: listings on the public marketplace. */
  publicText: Text;
  graceDays: number;
}>;

const DRAFT =
  'DRAFT, not in force: a lawyer has to confirm these terms before anybody can turn the market on.';

const TEXT_1 = [
  DRAFT,
  '',
  '1. Offers',
  'An offer binds the buyer for 48 hours.',
  'The buyer can take it back in the first ten minutes.',
  'A change of the listing ends the offer.',
  'For a fixed price, the seller reads the name, the country and the message of whoever makes an offer.',
  'When the seller accepts, an agreement is made.',
  '',
  '2. Auctions',
  'A bid binds and cannot be taken back.',
  'A bid that was outbid stays binding until the auction ends, because it can become the highest again.',
  'A bid in the last two minutes moves the end of the auction. This happens at most 60 times.',
  "The highest bid at or above the seller's secret lowest price is an agreement.",
  'Of that price, others read only "reached" or "not yet reached".',
  'An auction without such a price says so, and its highest bid is an agreement.',
  'The seller may cancel an auction until its end.',
  'Once there are bids, the seller has to give a reason, and the bidders read it.',
  '',
  '3. Who may read what',
  "Every member reads a listing and the seller's name, country and region.",
  'A seller can hide the name until there is an agreement.',
  'Every member reads a wanted list with the name of the member it belongs to.',
  'In an auction, and only there, a bidder is shown as a number.',
  '',
  '4. What is sent at an agreement',
  "Both members get the listing as published and each other's legal details.",
  "The buyer also gets the unit's class, its identity numbers and the place where it stands.",
  'Nothing else is added.',
  '',
  '5. Where, what it costs and how to pay',
  'The market and its data stand in the EU.',
  'There is no fee.',
  'The buyer pays the seller directly.',
  '',
  '6. Turning the market off',
  'You can turn it off at any time.',
  'This ends your own listings, offers, wanted lists and auctions at once.',
  'An auction whose time is already over is settled first. Agreements stay.',
  '',
  '7. Ending an agreement',
  'Ending an agreement needs both sides.',
  'One side alone can end it when the other has left the platform.',
  'One side alone can also end it before the unit was handed over, when the other has never answered or its account is not active.',
  'It can then do so 14 days after saying so.',
  'While the other side is active, 30 days must also have passed since the agreement.',
  "The 14 days start again after a day on which the other side's account can only read or is shut.",
  '',
  '8. Reports',
  'People of the platform look at reports.',
  'They can stop a listing or a member.',
  'They say why, and they answer an appeal.',
].join('\n');

const PUBLIC_TEXT_1 = [
  DRAFT,
  '',
  'A listing that is marked public can be read by anybody on the public marketplace.',
  "It can be public only with the seller's name.",
  'It shows a fixed price with tax or on the margin, or it says "ask for the price".',
  'An auction is never public.',
  "A visitor's question goes to the seller alone.",
  'You can turn this off apart from the market.',
  'For reports, the same holds as for the market: people of the platform look at them.',
  'They can stop a listing or a member, say why, and answer an appeal.',
].join('\n');

export const MARKET_TERMS: readonly MarketTerms[] = [
  {
    version: 1,
    // 30 December 2026.
    from: 1_798_588_800_000,
    text: { en: TEXT_1 },
    publicText: { en: PUBLIC_TEXT_1 },
    graceDays: 0,
  },
];

/** The whole entry of a version in its one form of bytes; null for a version that is not there. */
export function termsBytes(version: number): string | null {
  const entry = MARKET_TERMS.find((terms) => terms.version === version);
  return entry === undefined ? null : bytesOf(entry);
}
