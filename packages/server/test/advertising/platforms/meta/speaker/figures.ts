// What was spent and reached. Written from docs/research/advertising-wire-meta.md, section `readFigures`.
import type { WireFigure } from '@erp/ads-wire-meta';
import { cannotSay, pageAnswer } from './answer.ts';
import type { Sayer, Understood } from './look.ts';
import { checkFields, cursorOf, understood } from './reads.ts';
import { accountOf, meaningOf, members, objectOf, type Parts, refuse } from './request.ts';
import type { Json } from './types.ts';

/** Meta's name of a level, and the states of its objects but `DELETED`, which Meta refuses. */
const LEVELS = {
  account: { name: 'account', states: null },
  campaign: { name: 'campaign', states: 'ACTIVE PAUSED IN_PROCESS WITH_ISSUES ARCHIVED' },
  adset: {
    name: 'ad_group',
    states: 'ACTIVE PAUSED CAMPAIGN_PAUSED IN_PROCESS WITH_ISSUES ARCHIVED',
  },
  ad: {
    name: 'ad',
    states:
      'ACTIVE PAUSED PENDING_REVIEW DISAPPROVED PREAPPROVED PENDING_BILLING_INFO CAMPAIGN_PAUSED ADSET_PAUSED IN_PROCESS WITH_ISSUES ARCHIVED',
  },
} as const;
const ROW_FIELDS = 'spend impressions inline_link_clicks actions action_values'.split(' ');

function json(name: string, text: string): Json {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return refuse(`${name} is no JSON`);
  }
}

function dayOf(name: string, value: Json | undefined): string {
  const day = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) ? value : '';
  const at = Date.parse(`${day}T12:00:00Z`);
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day) {
    return refuse(`${name} is ${JSON.stringify(value)} and no day`);
  }
  return day;
}

/** The days asked for, each in rows of its own. */
export function daysHeard({ query }: Parts): { from: string; to: string } {
  if (query.get('time_increment') !== '1') refuse('time_increment is not one day');
  const range = objectOf('time_range', json('time_range', query.get('time_range') ?? ''), {
    required: ['since', 'until'],
  });
  const from = dayOf('since', range.since);
  const to = dayOf('until', range.until);
  if (from > to) refuse('since is after until');
  return { from, to };
}

/** Below the account, archived objects show only when the filter names their state. */
function checkFilter(text: string | undefined, level: string, states: string | null): void {
  if (states === null) {
    if (text !== undefined) refuse('the figures of an account are filtered');
    return;
  }
  const wanted = [{ field: `${level}.effective_status`, operator: 'IN', value: states.split(' ') }];
  const sorted = (value: Json) =>
    JSON.stringify(value, (_key, part) => (Array.isArray(part) ? [...part].sort() : part));
  if (sorted(json('filtering', text ?? 'null')) !== sorted(wanted)) {
    refuse(`filtering is ${text} at the level ${level}`);
  }
}

export function hearFigures(parts: Parts): Understood | null {
  const [on = '', edge, ...more] = parts.path;
  if (parts.method !== 'GET' || edge !== 'insights' || more.length > 0) return null;
  const accountId = accountOf(on) ?? refuse(`figures of ${on}`);
  members(parts.headers.keys(), {});
  const { query } = parts;
  const required = [
    'level',
    'time_range',
    'time_increment',
    'action_attribution_windows',
    'fields',
  ];
  const cursor = cursorOf(parts, required, ['filtering']);
  const level = query.get('level') ?? '';
  const { name, states } = meaningOf('level', level, LEVELS);
  checkFields(parts, [`${level}_id`, ...ROW_FIELDS]);
  const windows = json('action_attribution_windows', query.get('action_attribution_windows') ?? '');
  if (JSON.stringify(windows) !== '["7d_click","1d_view"]') {
    refuse(`the windows are ${JSON.stringify(windows)}`);
  }
  const { from, to } = daysHeard(parts);
  checkFilter(query.get('filtering'), level, states);
  return understood('readFigures', { level: name, from, to, cursor }, { accountId });
}

/** Whole units of the currency as decimal text. */
export function decimal(minor: number, digits: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) cannotSay(`an amount of ${minor}`);
  if (digits === 0) return String(minor);
  const text = String(minor).padStart(digits + 1, '0');
  return `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

/** Which window saw it nobody tells the speaker, so all of it stands at the click. */
const action = (type: string, value: string) => [{ action_type: type, value, '7d_click': value }];

export const figureAnswers: Readonly<Record<string, Sayer>> = {
  readFigures(heard, value, look) {
    const accountId = heard.accountId ?? cannotSay('figures without an account');
    const money = look.account(accountId) ?? cannotSay(`the currency of ${accountId}`);
    const asked = heard.input as { level: WireFigure['level']; from: string; to: string };
    const { items, nextCursor } = value as unknown as {
      items: readonly WireFigure[];
      nextCursor: string | null;
    };
    const level = Object.entries(LEVELS).find(([, { name }]) => name === asked.level)?.[0];
    const data = items.map((row): Json => {
      if (row.level !== asked.level || row.day < asked.from || row.day > asked.to) {
        cannotSay(`a row of the ${row.level} on ${row.day}`);
      }
      if (row.level === 'account' && row.id !== accountId) cannotSay(`the account ${row.id}`);
      return {
        account_id: accountId,
        ...(row.level === 'account' ? {} : { [`${level}_id`]: row.id }),
        date_start: row.day,
        date_stop: row.day,
        spend: decimal(row.spendMinor, money.digits),
        impressions: String(row.impressions),
        inline_link_clicks: String(row.clicks),
        ...(row.leads > 0 ? { actions: action('lead', String(row.leads)) } : {}),
        ...(row.valueMinor > 0
          ? { action_values: action('omni_purchase', decimal(row.valueMinor, money.digits)) }
          : {}),
      };
    });
    return pageAnswer(`act_${accountId}/insights`, data, nextCursor);
  },
};
