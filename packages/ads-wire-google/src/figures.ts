// Daily figures, and the words people typed (Q41.618, Q41.619, and `readFigures`, `readSearchTerms`
// and OP20 in docs/research/advertising-wire-google.md). The spending guard and the invoice rest on
// this: a cost that is missing or cannot be read makes the whole answer unreadable, never a 0, and
// no query has a condition on a status, because what is removed has cost money too.
import { nextPageToken, readCursor, writeCursor } from './cursor.ts';
import { dayText, select } from './gaql.ts';
import {
  adGroupId,
  adId,
  assetGroupAdId,
  assetGroupId,
  campaignId,
  keywordId,
  lastId,
  letterOf,
} from './ids.ts';
import { digitsFor, toMinorUp, unitsToMinor } from './money.ts';
import { operation } from './operation.ts';
import {
  checkOwn,
  countOr0,
  digitsAt,
  type JsonObject,
  numberAt,
  numberOr0,
  objectAt,
  optText,
  rowsOf,
  textAt,
  Unreadable,
} from './read.ts';
import { BIG_ANSWER_BYTES, search } from './request.ts';
import { checkDay, daysBetween } from './time.ts';
import type { FiguresInput, WireContext, WireFigure, WireOperations, WireRequest } from './wire.ts';

/** The most days of one `readFigures`, the first and the last included. */
const DAYS = 100;

type Level = FiguresInput['level'];
type Range = Pick<FiguresInput, 'from' | 'to'>;

// ---------- days and pages ----------

/** Both days count, in the account's zone: Google's days are, so nothing is converted. */
const during = ({ from, to }: Range): string =>
  `segments.date BETWEEN ${dayText(from)} AND ${dayText(to)}`;

/** How many days are asked for, the first and the last included. */
function daysOf({ from, to }: Range): number {
  const days = daysBetween(from, to) + 1;
  if (days < 1) throw new TypeError('from is after to');
  return days;
}

/** One request: what is read, and Google's page token, empty for the first page. */
interface Turn<S extends string> {
  stage: S;
  token: string;
}

function turnOf<S extends string>(
  stages: readonly [S, ...(readonly S[])],
  cursor: string | null,
): Turn<S> {
  return cursor === null
    ? { stage: stages[0], token: '' }
    : (readCursor(cursor, stages) as Turn<S>);
}

/** The token is not ours and not signed, so it stands nowhere but in `pageToken`. */
const pageOf = (ctx: WireContext, query: string, token: string): WireRequest =>
  search(ctx, query, {
    maxResponseBytes: BIG_ANSWER_BYTES,
    ...(token === '' ? {} : { pageToken: token }),
  });

/** The next page of the stage, else the first page of the next stage, else null: the end. */
function nextCursor<S extends string>(
  stages: readonly S[],
  { stage, token }: Turn<S>,
  json: JsonObject,
): string | null {
  const nextToken = nextPageToken(json, token);
  if (nextToken !== null) return writeCursor(stage, nextToken);
  const next = stages[stages.indexOf(stage) + 1];
  return next === undefined ? null : writeCursor(next, '');
}

// ---------- one row ----------

/** An amount the money functions refuse, a negative one say, is named without its value. */
function minorOf(
  ctx: WireContext,
  key: string,
  value: number,
  convert: (value: number, digits: number) => number,
): number {
  const digits = digitsFor(ctx);
  try {
    return convert(value, digits);
  } catch {
    throw new Unreadable(`${key} is not an amount`);
  }
}

const spendAt = (ctx: WireContext, metrics: JsonObject): number =>
  minorOf(ctx, 'costMicros', numberAt(metrics, 'costMicros'), toMinorUp);

/** The cost as the `fieldMask` of an answer names it. */
const COST_FIELD = 'metrics.costMicros';

/** What `idOfCampaign` reads. */
export const CAMPAIGN_FIELDS = [
  'campaign.id',
  'campaign.campaign_budget',
  'campaign.advertising_channel_type',
];

/** The budget is optional at Google; without one the id says `0`, as in `listObjects`. */
export function idOfCampaign(ctx: WireContext, row: JsonObject): string {
  const campaign = objectAt(row, 'campaign');
  const budget = optText(campaign, 'campaignBudget');
  if (budget) checkOwn(ctx, campaign, 'campaignBudget', 'campaignBudgets');
  return campaignId({
    campaign: digitsAt(campaign, 'id'),
    budget: budget ? digitsAt({ campaignBudget: lastId(budget) }, 'campaignBudget') : '0',
    letter: letterOf(optText(campaign, 'advertisingChannelType') ?? ''),
  });
}

const numberIn = (row: JsonObject, object: string): string => digitsAt(objectAt(row, object), 'id');

// ---------- figures ----------

type Stage = Level | 'asset_group';

interface Source {
  from: string;
  /** What the id is made from. */
  fields: readonly string[];
  idOf(row: JsonObject, ctx: WireContext, level: Level): string;
}

const SOURCES: Readonly<Record<Stage, Source>> = {
  account: {
    from: 'customer',
    fields: ['customer.id'],
    idOf(row, ctx) {
      const id = numberIn(row, 'customer');
      if (id !== ctx.accountId) throw new Unreadable('id is of another account');
      return id;
    },
  },
  campaign: {
    from: 'campaign',
    fields: CAMPAIGN_FIELDS,
    idOf: (row, ctx) => idOfCampaign(ctx, row),
  },
  ad_group: {
    from: 'ad_group',
    fields: ['ad_group.id'],
    idOf: (row) => adGroupId(numberIn(row, 'adGroup')),
  },
  /** An asset group is an ad group and at the same time the one ad in it. */
  asset_group: {
    from: 'asset_group',
    fields: ['asset_group.id'],
    idOf(row, _ctx, level) {
      const number = numberIn(row, 'assetGroup');
      return level === 'ad' ? assetGroupAdId(number) : assetGroupId(number);
    },
  },
  ad: {
    from: 'ad_group_ad',
    fields: ['ad_group.id', 'ad_group_ad.ad.id'],
    idOf: (row) => adId(numberIn(row, 'adGroup'), numberIn(objectAt(row, 'adGroupAd'), 'ad')),
  },
  keyword: {
    from: 'keyword_view',
    fields: ['ad_group.id', 'ad_group_criterion.criterion_id'],
    idOf: (row) =>
      keywordId(
        numberIn(row, 'adGroup'),
        digitsAt(objectAt(row, 'adGroupCriterion'), 'criterionId'),
      ),
  },
};

/**
 * What is read one after the other. Google gives nothing for Performance Max under `ad_group` and
 * `ad_group_ad`, and nothing else under `asset_group`, so no spending is left out or comes twice.
 */
function stagesOf(level: Level): readonly [Stage, ...Stage[]] {
  switch (level) {
    case 'account':
    case 'campaign':
    case 'keyword':
      return [level];
    case 'ad_group':
    case 'ad':
      return [level, 'asset_group'];
    default:
      throw new TypeError('level is not a level of figures');
  }
}

const FIGURES = [
  'segments.date',
  'metrics.cost_micros',
  'metrics.impressions',
  'metrics.clicks',
  'metrics.conversions',
  'metrics.conversions_value',
];

/** The day a row is of. One that was not asked for would be counted again with its own days. */
function dayOf(row: JsonObject, { from, to }: Range): string {
  const day = textAt(objectAt(row, 'segments'), 'date');
  try {
    checkDay(day, 'date');
  } catch {
    throw new Unreadable('date is not a day');
  }
  if (day < from || day > to) throw new Unreadable('date is not a day that was asked for');
  return day;
}

export const readFigures: NonNullable<WireOperations['readFigures']> = operation({
  effect: 'read',
  check(_ctx, input) {
    stagesOf(input.level);
    if (daysOf(input) > DAYS) throw new TypeError(`the range is more than ${DAYS} days`);
  },
  build(ctx, input) {
    const { stage, token } = turnOf(stagesOf(input.level), input.cursor);
    const { from, fields } = SOURCES[stage];
    const query = select({ fields: [...fields, ...FIGURES], from, where: [during(input)] });
    return pageOf(ctx, query, token);
  },
  read(ctx, input, json) {
    const { level } = input;
    const stages = stagesOf(level);
    const turn = turnOf(stages, input.cursor);
    // Without rows only the mask says that this answer is about the cost: else "nothing spent".
    const items = rowsOf(ctx.accountId, json, COST_FIELD).map((row): WireFigure => {
      const metrics = objectAt(row, 'metrics');
      const value = numberOr0(metrics, 'conversionsValue');
      return {
        day: dayOf(row, input),
        level,
        id: SOURCES[turn.stage].idOf(row, ctx, level),
        spendMinor: spendAt(ctx, metrics),
        impressions: countOr0(metrics, 'impressions'),
        clicks: countOr0(metrics, 'clicks'),
        leads: numberOr0(metrics, 'conversions'),
        valueMinor: minorOf(ctx, 'conversionsValue', value, unitsToMinor),
      };
    });
    return { ok: true, value: { items, nextCursor: nextCursor(stages, turn, json) } };
  },
});

// ---------- search terms ----------

const TERM_STAGES = ['search_term'] as const;

/**
 * The day stands in the condition only, so Google adds up over the days. The list is never
 * complete: rare terms and those of Performance Max are not in it (C18), so it is no bill.
 */
export const readSearchTerms: NonNullable<WireOperations['readSearchTerms']> = operation({
  effect: 'read',
  check(_ctx, input) {
    daysOf(input);
  },
  build(ctx, input) {
    const query = select({
      fields: [
        'search_term_view.search_term',
        ...CAMPAIGN_FIELDS,
        'ad_group.id',
        'metrics.cost_micros',
        'metrics.clicks',
        'metrics.conversions',
      ],
      from: 'search_term_view',
      where: [during(input)],
    });
    return pageOf(ctx, query, turnOf(TERM_STAGES, input.cursor).token);
  },
  read(ctx, input, json) {
    const items = rowsOf(ctx.accountId, json).map((row) => {
      const metrics = objectAt(row, 'metrics');
      return {
        term: textAt(objectAt(row, 'searchTermView'), 'searchTerm'),
        campaignId: idOfCampaign(ctx, row),
        adGroupId: adGroupId(numberIn(row, 'adGroup')),
        spendMinor: spendAt(ctx, metrics),
        clicks: countOr0(metrics, 'clicks'),
        leads: numberOr0(metrics, 'conversions'),
      };
    });
    const turn = turnOf(TERM_STAGES, input.cursor);
    return { ok: true, value: { items, nextCursor: nextCursor(TERM_STAGES, turn, json) } };
  },
});
