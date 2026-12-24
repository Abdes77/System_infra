// The five changes of what exists: status, budget, end, bid and the limit of the account. Written from
// docs/research/advertising-wire-meta.md, sections `setStatus` to `setAccountCap`.
//
// All go to `POST /<id>` with one member, and that member alone tells which change it is. Meta's request
// does not say of what kind the object is, nor what stands above it.
import { cannotSay, capHeard, dayHeard, jsonAnswer, unitsHeard } from './answer.ts';
import { known, type Look, type Sayer, type Understood } from './look.ts';
import { accountOf, idOf, meaningOf, members, type Parts } from './request.ts';
import type { Json } from './types.ts';

type Body = Readonly<Record<string, Json>>;

/** `DELETED` is not among them: the figures of a deleted object vanish, so nothing of ours means it. */
const STATUS = { ACTIVE: 'active', PAUSED: 'paused', ARCHIVED: 'removed' };

const CHANGES: Readonly<
  Record<string, { operation: string; heard: (id: string, body: Body, look: Look) => Json }>
> = {
  status: {
    operation: 'setStatus',
    heard: (id, { status }) => ({ id, status: meaningOf('status', status, STATUS) }),
  },
  daily_budget: {
    operation: 'setBudget',
    heard: (id, { daily_budget }, look) => ({
      id,
      dailyMinor: unitsHeard('daily_budget', daily_budget, known(look.owner(id), id)),
    }),
  },
  end_time: {
    operation: 'setEndDay',
    heard: (id, { end_time }, look) => ({
      adGroupIds: [id],
      endDay: dayHeard('end_time', end_time, 'last', known(look.owner(id), id).timeZone),
    }),
  },
  // On an ad set: the amount alone, neither the strategy nor whether it is a target or the most.
  bid_amount: {
    operation: 'setBid',
    heard: (id, { bid_amount }, look) => {
      const maxClickMinor = unitsHeard('bid_amount', bid_amount, known(look.owner(id), id));
      return { id, bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor } };
    },
  },
  // On a campaign: it can only lose its cap, a new one would need the amounts of all ad sets.
  bid_strategy: {
    operation: 'setBid',
    heard: (id, { bid_strategy }) => ({
      id,
      bid: meaningOf('bid_strategy', bid_strategy, {
        LOWEST_COST_WITHOUT_CAP: {
          strategy: 'max_clicks',
          targetMinor: null,
          maxClickMinor: null,
        },
      }),
    }),
  },
};

export function hearChange(parts: Parts, look: Look): Understood | null {
  const { method, path, query, headers, body } = parts;
  const [on = '', ...more] = path;
  if (method !== 'POST' || more.length > 0 || body === null) return null;
  // `X-Client-Idempotent-Key` is refused here: Meta ignores it on a change, so it would protect nothing.
  const alone = (name: string) => {
    members(query.keys(), {});
    members(headers.keys(), {});
    members(Object.keys(body), { required: [name] });
  };
  const accountId = accountOf(on);
  if (accountId !== null) {
    if (!Object.hasOwn(body, 'spend_cap')) return null;
    alone('spend_cap');
    const moreMinor = capHeard(body.spend_cap, known(look.account(accountId), accountId));
    const input = { moreMinor, spentMinor: 0 };
    return { operation: 'setAccountCap', accountId, managerId: null, objectIds: [], input };
  }
  const name = Object.keys(CHANGES).find((one) => Object.hasOwn(body, one));
  const change = CHANGES[name ?? ''];
  if (name === undefined || !change) return null;
  const id = idOf(on);
  alone(name);
  return {
    operation: change.operation,
    accountId: look.owner(id)?.accountId ?? null,
    managerId: null,
    objectIds: [id],
    input: change.heard(id, body, look),
  };
}

/** Meta says only that it went well. The id is ours, so another one than the asked is a mistake. */
const changed: Sayer = ({ objectIds: [asked] }, value) => {
  const { id } = value as { id: string };
  if (id !== asked) cannotSay(`a change of ${id} where ${asked} was to be changed`);
  return jsonAnswer({ success: true });
};

export const changeAnswers: Readonly<Record<string, Sayer>> = {
  setStatus: changed,
  setBudget: changed,
  setEndDay: changed,
  setBid: changed,
  setAccountCap: () => jsonAnswer({ success: true }),
};
