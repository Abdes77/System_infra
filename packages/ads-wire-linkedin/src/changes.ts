// Q41.1021: the changes of what already runs. Nothing but LinkedIn's own success is `ok`: a change
// that may stand is never said to be undone.
import { moneyAboveZero } from './amounts.ts';
import { bidFields } from './bids.ts';
import { runSchedule } from './create.ts';
import { parsing, readError, unreadable } from './errors.ts';
import { bareId } from './ids.ts';
import { isObject, readJson } from './json.ts';
import { objectPath } from './objects.ts';
import { restRequest } from './request.ts';
import { list, value } from './restli.ts';
import type {
  WireAnswer,
  WireContext,
  WireError,
  WireOperations,
  WireRequest,
  WireResponse,
  WireStatus,
} from './wire.ts';

function update(path: ReturnType<typeof objectPath>, patch: object): WireRequest {
  return restRequest({ method: 'POST', path, restliMethod: 'PARTIAL_UPDATE', body: { patch } });
}

const updated = parsing([204], (_ctx, { id }: { id: string }) => ({ ok: true, value: { id } }));

/** The budget and the bid stand on the ad group: LinkedIn's campaign has neither. */
function adGroupPath(ctx: WireContext, { kind, id }: { kind: string; id: string }) {
  if (kind !== 'ad_group') throw new TypeError('The budget and the bid stand on the ad group');
  return objectPath(ctx, kind, id);
}

/** Whether the object is a draft is not known here, so the words never change (`WIRE_NOTES`). */
function statusWord(status: WireStatus): 'ACTIVE' | 'PAUSED' | 'PENDING_DELETION' {
  switch (status) {
    case 'active':
      return 'ACTIVE';
    case 'paused':
      return 'PAUSED';
    case 'removed':
      return 'PENDING_DELETION';
    default:
      throw new TypeError('The status is not known');
  }
}

export const setStatus: WireOperations['setStatus'] = {
  effect: 'change',
  build: (ctx, { kind, id, status }) => {
    const field = kind === 'ad' ? 'intendedStatus' : 'status';
    return update(objectPath(ctx, kind, id), { $set: { [field]: statusWord(status) } });
  },
  parse: updated,
};

export const setBudget: WireOperations['setBudget'] = {
  effect: 'change',
  build: (ctx, input) =>
    update(adGroupPath(ctx, input), {
      $set: { dailyBudget: moneyAboveZero(ctx, input.dailyMinor) },
    }),
  parse: updated,
};

export const setBid: WireOperations['setBid'] = {
  effect: 'change',
  build: (ctx, input) => {
    // The input does not name the goal. A wrong guess is a combination LinkedIn refuses.
    const column = input.bid.strategy === 'max_clicks' ? 'other' : 'leads';
    return update(adGroupPath(ctx, input), { $set: bidFields(ctx, input.bid, column) });
  },
  parse: updated,
};

/** What went wrong with one ad group of a batch; null when LinkedIn says that it has the new end. */
function failureOf(
  ctx: WireContext,
  headers: WireResponse['headers'],
  result: unknown,
  error: unknown,
): WireError | null {
  const entry = error ?? result;
  if (!isObject(entry)) return unreadable('The answer to the batch leaves out an ad group').error;
  if (error === undefined && entry.status === 204) return null;
  // An entry has the form of an error answer, with its own status.
  const body = new TextEncoder().encode(JSON.stringify(entry));
  return readError(ctx, { status: Number(entry.status), headers, body });
}

/** `results` and `errors` by ad group. Once one failed, the others may still have the new end. */
function readBatch(
  ctx: WireContext,
  input: { campaignId: string; adGroupIds: string[] },
  response: WireResponse,
): WireAnswer<{ id: string }> {
  const json = readJson(response.body);
  const answer = json.ok && isObject(json.value) ? json.value : {};
  if (answer.results === undefined && answer.errors === undefined) {
    return response.status >= 400
      ? { ok: false, error: readError(ctx, response) }
      : unreadable('The answer to the batch does not name its ad groups');
  }
  const { results = {}, errors = {} } = answer;
  if (!isObject(results) || !isObject(errors)) {
    return unreadable('The answer to the batch cannot be read by ad group');
  }
  for (const id of input.adGroupIds) {
    const error = failureOf(ctx, response.headers, results[id], errors[id]);
    if (error !== null) return { ok: false, error: { ...error, field: id, outcome: 'unknown' } };
  }
  // Every ad group asked for has its result here, so more results are of others.
  const asked = Object.keys(results).length === input.adGroupIds.length;
  const complete = asked && input.adGroupIds.length > 0 && Object.keys(errors).length === 0;
  return complete && response.status === 200
    ? { ok: true, value: { id: input.campaignId } }
    : unreadable('The answer to the batch contradicts itself');
}

export const setEndDay: WireOperations['setEndDay'] = {
  effect: 'change',
  build: (ctx, { campaignId, adGroupIds, endDay }) => {
    bareId('sponsoredCampaignGroup', campaignId);
    const [first, ...more] = adGroupIds;
    if (first === undefined)
      throw new TypeError('The end stands on the ad groups, and none is named');
    if (new Set(adGroupIds).size < adGroupIds.length)
      throw new TypeError('An ad group is named twice');
    // The start is not sent; with the last day as its first, only an end that is over throws.
    const { end } = runSchedule(ctx, { startDay: endDay, endDay });
    // Nested, because LinkedIn refuses a `runSchedule` without its start, which never changes.
    const patch = { runSchedule: { $set: { end } } };
    if (more.length === 0) return update(objectPath(ctx, 'ad_group', first), patch);
    const ids = adGroupIds.map((id) => bareId('sponsoredCampaign', id));
    return restRequest({
      method: 'POST',
      path: ['adAccounts', value(bareId('sponsoredAccount', ctx.accountId)), 'adCampaigns'],
      query: [['ids', list(ids.map(value))]],
      restliMethod: 'BATCH_PARTIAL_UPDATE',
      body: { entities: Object.fromEntries(ids.map((id) => [id, { patch }])) },
    });
  },
  parse: (ctx, input, response) =>
    input.adGroupIds.length === 1
      ? updated(ctx, { id: input.campaignId }, response)
      : // Every status: a refusal can name ad groups that have the new end.
        parsing([response.status], readBatch)(ctx, input, response),
};
