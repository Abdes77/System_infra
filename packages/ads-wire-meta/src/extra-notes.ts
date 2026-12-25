// The notes of the operations outside the contract, `metaAds` and `metaInstagram`, in the shape of
// `WIRE_NOTES` (Q41.1544).
import type { metaAds } from './dsa.ts';
import type { metaInstagram } from './instagram.ts';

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
const INSTAGRAM = `${DOCS}/instagram/ads-api/guides/pages-ig-account`;

const about = (page: string, ...lines: string[]): WireNote => ({
  page,
  read: '2026-12-23',
  confirmed: false,
  note: lines.join(' '),
});

const UNUSED = 'Nothing calls it: the live check first asks whether an ad needs such an account.';
const NO_TOKEN_KIND = 'The page names no kind of token.';
const DOOR = "The server's door does not let page_backed_instagram_accounts through.";

export const META_EXTRA_NOTES: Readonly<
  Record<keyof typeof metaAds | keyof typeof metaInstagram, WireNote>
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
  readSpendByCountry: {
    page: `${ACCOUNT}/insights`,
    read: '2026-12-25',
    confirmed: false,
    note: [
      'country is, in the words of Meta, where the people reached "are located", taken from home town, present city and usual places.',
      'Meta calls values by breakdown estimated.',
      'No page says that the rows of a day add up to the spending of the account, what stands there for an unknown country, or whether the location fee is in spend.',
      'A day without a row is no proof of 0.',
    ].join(' '),
  },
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
};
