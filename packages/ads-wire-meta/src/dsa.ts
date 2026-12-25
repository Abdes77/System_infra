// The two names Meta shows on ads in Europe, as defaults of the ad account (Q41.1544): who pays and
// who benefits. Two more members of `metaAds` stand in files
// of their own: the spending by country in `by-country.ts`, the account's counter in
// `account-counter.ts`.
import { readAccountCounter } from './account-counter.ts';
import { part, plainText } from './answers.ts';
import { readSpendByCountry } from './by-country.ts';
import { member, needSuccess, readAnswer } from './errors.ts';
import { actPath, getRequest, postRequest } from './request.ts';
import type { WireOperation } from './wire.ts';

export interface MetaDsaDefaults {
  payor: string | null;
  beneficiary: string | null;
}

const PAYOR = 'default_dsa_payor';
const BENEFICIARY = 'default_dsa_beneficiary';
const MAX_NAME = 512;

/** A name of the answer: absent or empty is none; there but no text is no answer we can read. */
function nameOf(json: unknown, field: string): string | null {
  const value = part(json, field);
  // `part` reads null as absent; a null that stands there is no text, and no proof of "no name".
  if (value === undefined && !Object.hasOwn(json as object, field)) return null;
  if (typeof value !== 'string') throw new Error(`${field} is no text`);
  return value === '' ? null : plainText(value);
}

/** Two empty texts would delete both names at Meta, so a name that says nothing is never sent. */
function sendable(value: string, what: string): string {
  if (
    typeof value !== 'string' ||
    value.trim() === '' ||
    value.length > MAX_NAME ||
    /\p{Cc}/u.test(value)
  ) {
    throw new TypeError(
      `the ${what} must be 1 to ${MAX_NAME} characters, not only spaces, with no control character`,
    );
  }
  return value;
}

const readDsaDefaults: WireOperation<Record<string, never>, MetaDsaDefaults> = {
  effect: 'read',
  build: (ctx) => getRequest(actPath(ctx.accountId), { fields: `${PAYOR},${BENEFICIARY}` }),
  parse: (ctx, _input, response) =>
    readAnswer(response, (json) => {
      // Meta always sends the id. Without this, an answer nobody can read would say that both
      // names are missing, and we would overwrite the names a person wrote.
      if (member(json, 'id') !== `act_${ctx.accountId}`) {
        throw new Error('id is not that of the account asked');
      }
      return { payor: nameOf(json, PAYOR), beneficiary: nameOf(json, BENEFICIARY) };
    }),
};

const setDsaDefaults: WireOperation<{ payor: string; beneficiary: string }, { ok: true }> = {
  effect: 'change',
  build: (ctx, { payor, beneficiary }) =>
    // Always both: Meta does not allow only one of them to exist.
    postRequest(
      actPath(ctx.accountId),
      {},
      {
        [PAYOR]: sendable(payor, 'payor'),
        [BENEFICIARY]: sendable(beneficiary, 'beneficiary'),
      },
    ),
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      needSuccess(json);
      return { ok: true };
    }),
};

export const metaAds = {
  readDsaDefaults,
  setDsaDefaults,
  readSpendByCountry,
  readAccountCounter,
};
