// The notes of the operations outside the contract, `metaAds`, `metaInstagram` and
// `metaLeadSubscription`, in the shape of `WIRE_NOTES` (Q41.1544).
import type { metaAds } from './dsa.ts';
import type { metaInstagram } from './instagram.ts';
import type { metaLeadSubscription } from './page-fields.ts';

interface WireNote {
  /** The page of Meta the operation follows first. */
  page: string;
  /** The day it was read. */
  read: string;
  /** false: a request, answer or error of the tests stands on no page, so a live check must show it. */
  confirmed: boolean;
  note: string;
}

const DOCS = 'https://developers.facebook.com/documentation/ads-commerce';
const ACCOUNT = `${DOCS}/marketing-api/reference/ad-account`;
const SUBSCRIBED = 'https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/';
const INSTAGRAM = `${DOCS}/instagram/ads-api/guides/pages-ig-account`;

const readOn =
  (read: string) =>
  (page: string, ...lines: string[]): WireNote => ({
    page,
    read,
    confirmed: false,
    note: lines.join(' '),
  });
const about = readOn('2026-12-23');
const aboutLater = readOn('2026-12-25');

const PAGE_TOKEN =
  "Needs the Page's own token and the proof made from it, under the same two secret names (PAGE_TOKEN_EXTRAS).";
const UNUSED = 'Nothing calls it: the live check first asks whether an ad needs such an account.';
const NO_TOKEN_KIND = 'The page names no kind of token.';
const DOOR = "The server's door does not let page_backed_instagram_accounts through.";

export const META_EXTRA_NOTES: Readonly<
  Record<
    keyof typeof metaAds | keyof typeof metaInstagram | keyof typeof metaLeadSubscription,
    WireNote
  >
> = {
  readDsaDefaults: about(
    ACCOUNT,
    'An answer counts only with the id of the account asked, so an unreadable one never says that both names are missing.',
    'The errors of the tests are ours or from the list of codes; no page names the HTTP status.',
  ),
  setDsaDefaults: about(
    ACCOUNT,
    'Meta does not allow only one of the two names, so both are always sent; two empty texts would delete both and are never sent.',
    'The page names success as the return type and shows no answer of this change.',
  ),
  readSpendByCountry: aboutLater(
    `${ACCOUNT}/insights`,
    'country is, in the words of Meta, where the people reached "are located", taken from home town, present city and usual places.',
    'Meta calls values by breakdown estimated.',
    'No page says that the rows of a day add up to the spending of the account, what stands there for an unknown country, or whether the location fee is in spend.',
    'A day without a row is no proof of 0.',
  ),
  readAccountCounter: aboutLater(
    ACCOUNT,
    'Meta counts amount_spent "with respect to spend_cap", or as the total where there is no limit.',
    'The unit of amount_spent stands on no page; it is read in the smallest unit, as spend_cap is.',
    'The count can start anew, as with the first limit of an account or when somebody resets it, so a smaller number than the last one is no mistake.',
    'Both amounts are rounded down, that of getAccount is rounded up.',
  ),
  readPageInstagram: about(
    INSTAGRAM,
    'Meta shows an empty response when a Page has none; the shape of the answer stands nowhere.',
    NO_TOKEN_KIND,
    UNUSED,
    DOOR,
  ),
  createPageInstagram: about(
    INSTAGRAM,
    'Meta answers with the account that exists, so a repeat makes no second one. It changes the Page of the customer.',
    NO_TOKEN_KIND,
    UNUSED,
    DOOR,
  ),
  createAdOnInstagram: about(
    INSTAGRAM,
    'The request is that of createAd with instagram_user_id beside page_id; what createAd leaves unconfirmed is unconfirmed here too.',
    NO_TOKEN_KIND,
    UNUSED,
    DOOR,
  ),
  readPageFields: aboutLater(
    SUBSCRIBED,
    PAGE_TOKEN,
    "Meta's pages contradict each other on whose id an entry has, that of the app or that of the Page, so an answer can be unclear; then nothing may be sent.",
    'That limit is taken stands on no page of this edge.',
  ),
  removeLeadField: aboutLater(
    SUBSCRIBED,
    PAGE_TOKEN,
    'It sends the other fields that were read, never fewer, and throws when leadgen is the last one: Meta requires a field, and no page shows an empty list.',
    'It throws without seen, a clear reading of readPageFields of this Page that is at most 60 seconds old. Ask leadFieldStep first.',
  ),
};
