// @vitest-environment node
import { expect, it } from 'vitest';
import { MARKET_NEWS_KINDS, MARKET_REFUSALS, MARKET_WHY } from '../src/index.ts';

it('has these kinds of news, in this order', () => {
  expect(MARKET_NEWS_KINDS).toEqual(
    (
      'offer_new offer_accepted offer_declined offer_expired offer_void offer_taken_back ' +
      'listing_withdrawn listing_held listing_released listing_ended wanted_match deal_agreed ' +
      'deal_changed member_off member_stopped bid_outbid bid_first bid_high_again reserve_reached ' +
      'auction_over auction_moved auction_cancelled'
    ).split(' '),
  );
});

it('has these refusals, in this order', () => {
  expect(MARKET_REFUSALS).toEqual(
    (
      'MARKET_NOT_AVAILABLE changed offer_open offer_bound own_listing currency limit invalid ' +
      'pictures_missing auction_only wrong_state too_late key_reused'
    ).split(' '),
  );
});

it('has these reasons, in this order', () => {
  expect(MARKET_WHY).toEqual(
    (
      'member_off stopped closed terms_over key_off unit_gone measure listing_changed ' +
      'listing_over checking no_answer party_gone'
    ).split(' '),
  );
});
