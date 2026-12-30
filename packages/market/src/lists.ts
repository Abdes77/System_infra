// The lists of codes (Q56.1818). Later steps add at the end of a list.

export const MARKET_NEWS_KINDS = [
  'offer_new',
  'offer_accepted',
  'offer_declined',
  'offer_expired',
  'offer_void',
  'offer_taken_back',
  'listing_withdrawn',
  'listing_held',
  'listing_released',
  'listing_ended',
  'wanted_match',
  'deal_agreed',
  'deal_changed',
  'member_off',
  'member_stopped',
  'bid_outbid',
  'bid_first',
  'bid_high_again',
  'reserve_reached',
  'auction_over',
  'auction_moved',
  'auction_cancelled',
] as const;

export type MarketNewsKind = (typeof MARKET_NEWS_KINDS)[number];

export const MARKET_REFUSALS = [
  'MARKET_NOT_AVAILABLE',
  'changed',
  'offer_open',
  'offer_bound',
  'own_listing',
  'currency',
  'limit',
  'invalid',
  'pictures_missing',
  'auction_only',
  'wrong_state',
  'too_late',
  'key_reused',
] as const;

export type MarketRefusal = (typeof MARKET_REFUSALS)[number];

export const MARKET_WHY = [
  'member_off',
  'stopped',
  'closed',
  'terms_over',
  'key_off',
  'unit_gone',
  'measure',
  'listing_changed',
  'listing_over',
  'checking',
  'no_answer',
  'party_gone',
] as const;

export type MarketWhy = (typeof MARKET_WHY)[number];
