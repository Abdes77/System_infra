// The rules of a plan's terms, in one place (track TWS15, step S01): which plan is sold (./sale.ts), which
// offer applies to it (./offer.ts), which price line is meant (./price.ts) and what the terms are, put
// together (./terms.ts). Signup, billing and the websites call them here.
// The function of the websites may hold no file of `auth/`, `billing/` or `procedures/` and no payment
// library, so nothing here imports one, types included (test/plan-terms/imports.test.ts). What a caller alone
// knows is handed in: the platform API, the mode of the prices, and how a price is read.
export {
  type Issue,
  offerSeatsIssue,
  openedByOffer,
  type Sold,
  saleIssue,
  soldTo,
} from './offer.ts';
export {
  choiceAmong,
  choiceOf,
  lineOfOffer,
  offerPrice,
  type PricedSale,
  planPrice,
  priceOfLine,
  type SaleChoice,
  type SalePrice,
  type SaleTax,
} from './price.ts';
export {
  judgeSale,
  limitsWithSeats,
  PLAN_KEY,
  type Sale,
  type SaleRefusal,
  SEATS_MAX,
} from './sale.ts';
export { offerTerms, type PriceRead, type Terms, termsOf, whatFollows } from './terms.ts';
