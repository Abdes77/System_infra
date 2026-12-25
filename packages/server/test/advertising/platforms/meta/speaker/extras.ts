// The operations outside the wire's contract, `metaAds` and `metaInstagram` (Q41.1544); the two on the apps
// of a Page stand in `leads.ts`. Written from
// their notes and Meta's pages: the reference of the ad account, its `insights` and the breakdowns, and
// the guide on Instagram accounts of Pages, opened again on 25 December 2026.
import type { MetaAccountCounter, MetaCountrySpend, MetaDsaDefaults } from '@erp/ads-wire-meta';
import { amount, cannotSay, jsonAnswer, pageAnswer } from './answer.ts';
import { hearCreate, made } from './creates.ts';
import { daysHeard, decimal } from './figures.ts';
import type { Look, Sayer, Understood } from './look.ts';
import { checkFields, cursorOf, fieldsOf, understood } from './reads.ts';
import {
  accountOf,
  idOf,
  isId,
  members,
  type Parts,
  refuse,
  sameNames,
  textOf,
} from './request.ts';
import type { Json } from './types.ts';

type Body = Readonly<Record<string, Json>>;
const PAYOR = 'default_dsa_payor';
const BENEFICIARY = 'default_dsa_beneficiary';
const NAMES = [PAYOR, BENEFICIARY];
const COUNTER = ['account_id', 'currency', 'spend_cap', 'amount_spent'];
/** The most characters of each name on an ad set, which takes these over. */
const MOST = 512;

const nameHeard = (field: string, value: Json | undefined): string => {
  const name = textOf(field, value);
  return name.length <= MOST ? name : refuse(`${field} has ${name.length} characters`);
};

/** What is read or written of the account itself. Meta keeps both names or none: one alone is refused,
 *  and two empty ones would delete both. */
function hearAccount(parts: Parts, accountId: string): Understood | null {
  const { method, query, body } = parts;
  if (method === 'GET') {
    // Told from `getAccount`, which has the same address, by the fields alone.
    const isCounter = sameNames(fieldsOf(parts), COUNTER);
    if (!isCounter && !sameNames(fieldsOf(parts), NAMES)) return null;
    members(query.keys(), { required: ['fields'] });
    return understood(isCounter ? 'readAccountCounter' : 'readDsaDefaults', {}, { accountId });
  }
  if (body === null || !NAMES.some((name) => Object.hasOwn(body, name))) return null;
  members(query.keys(), {});
  members(Object.keys(body), { required: NAMES });
  const input = {
    payor: nameHeard(PAYOR, body[PAYOR]),
    beneficiary: nameHeard(BENEFICIARY, body[BENEFICIARY]),
  };
  return understood('setDsaDefaults', input, { accountId });
}

/** Told from the figures by `breakdowns`; any other one, or another level, would be other rows. */
function hearCountries(parts: Parts, accountId: string): Understood {
  const { query } = parts;
  const cursor = cursorOf(parts, ['level', 'time_range', 'time_increment', 'breakdowns', 'fields']);
  if (query.get('breakdowns') !== 'country') refuse(`breakdowns is ${query.get('breakdowns')}`);
  if (query.get('level') !== 'account') refuse(`level is ${query.get('level')}`);
  checkFields(parts, ['account_id', 'spend']);
  return understood('readSpendByCountry', { ...daysHeard(parts), cursor }, { accountId });
}

/** The hidden account of a Page: read, or made where there is none. */
function hearHidden({ method, query, body }: Parts, on: string): Understood {
  const pageId = idOf(on);
  if (method === 'GET') {
    members(query.keys(), { required: ['fields'] });
    if (query.get('fields') !== 'id') refuse(`fields is "${query.get('fields')}"`);
  } else {
    members(query.keys(), {});
    members(Object.keys(body ?? {}), {});
  }
  const operation = method === 'GET' ? 'readPageInstagram' : 'createPageInstagram';
  return understood(operation, { pageId }, { objectIds: [pageId] });
}

/** An ad that names an Instagram account beside the Page. Without that member it is any ad, and heard
 *  as one. */
function hearOnInstagram(parts: Parts, look: Look): Understood | null {
  const { body } = parts;
  const creative = body?.creative as Body | undefined;
  const story = creative?.object_story_spec as Body | undefined;
  if (!body || !story || !Object.hasOwn(story, 'instagram_user_id')) return null;
  const { instagram_user_id: account, ...rest } = story;
  const instagramUserId = idOf(textOf('instagram_user_id', account));
  const plain = { ...body, creative: { ...creative, object_story_spec: rest } };
  const ad = hearCreate({ ...parts, body: plain }, look);
  if (ad?.operation !== 'createAd') return refuse('an Instagram account outside an ad');
  return {
    ...ad,
    operation: 'createAdOnInstagram',
    input: { ...(ad.input as Body), instagramUserId },
  };
}

function hearOwn(parts: Parts): Understood | null {
  const [on = '', edge, ...more] = parts.path;
  if (more.length > 0) return null;
  if (edge === 'page_backed_instagram_accounts') return hearHidden(parts, on);
  const accountId = accountOf(on);
  if (accountId === null) return null;
  if (edge === undefined) return hearAccount(parts, accountId);
  const byCountry = edge === 'insights' && parts.method === 'GET' && parts.query.has('breakdowns');
  return byCountry ? hearCountries(parts, accountId) : null;
}

/** Asked before the other parts: two of these go to the address of another operation. */
export function hearExtra(parts: Parts, look: Look): Understood | null {
  const heard = hearOwn(parts);
  if (heard) members(parts.headers.keys(), {});
  return heard ?? hearOnInstagram(parts, look);
}

export const extraAnswers: Readonly<Record<string, Sayer>> = {
  readDsaDefaults({ accountId }, value) {
    const { payor, beneficiary } = value as unknown as MetaDsaDefaults;
    return jsonAnswer({
      ...(payor === null ? {} : { [PAYOR]: payor }),
      ...(beneficiary === null ? {} : { [BENEFICIARY]: beneficiary }),
      // There even when both names are missing: without it nobody could tell that from no answer.
      id: `act_${accountId}`,
    });
  },
  readAccountCounter({ accountId: id }, value, look) {
    const accountId = id ?? cannotSay('a count without an account');
    const money = look.account(accountId) ?? cannotSay(`the currency of ${accountId}`);
    const { counterMinor, limitMinor } = value as unknown as MetaAccountCounter;
    return jsonAnswer({
      account_id: accountId,
      currency: money.currency,
      // "A value of 0 means no spending-cap"; the total is counted then too.
      spend_cap: limitMinor === null ? '0' : amount(limitMinor, money),
      amount_spent: amount(counterMinor, money),
      id: `act_${accountId}`,
    });
  },
  setDsaDefaults: () => jsonAnswer({ success: true }),
  readPageInstagram(_heard, value) {
    const { id } = value as { id: string | null };
    if (id !== null && !isId(id)) cannotSay(`the Instagram account ${id}`);
    return jsonAnswer({ data: id === null ? [] : [{ id }] });
  },
  createPageInstagram: made,
  createAdOnInstagram: made,
  readSpendByCountry(heard, value, look) {
    const accountId = heard.accountId ?? cannotSay('spending without an account');
    const { digits } = look.account(accountId) ?? cannotSay(`the currency of ${accountId}`);
    const { from, to } = heard.input as { from: string; to: string };
    const { items, nextCursor } = value as unknown as {
      items: readonly MetaCountrySpend[];
      nextCursor: string | null;
    };
    const data = items.map(({ country, day, spendMinor }): Json => {
      if (day < from || day > to) cannotSay(`a row on ${day}`);
      if (country !== null && !/^[A-Z]{2}$/.test(country)) cannotSay(`the country ${country}`);
      return {
        account_id: accountId,
        spend: decimal(spendMinor, digits),
        date_start: day,
        date_stop: day,
        // No page shows what stands there when Meta does not know it.
        ...(country === null ? {} : { country }),
      };
    });
    return pageAnswer(`act_${accountId}/insights`, data, nextCursor);
  },
};
