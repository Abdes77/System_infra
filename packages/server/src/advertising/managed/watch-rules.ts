// The look at an account that no tenant's job looks after (TADM contract section 6, points 23, 24 and
// 28): what to ask or stop next, when a reading is whole, and what `ads_watch_note` is told. Pure.
//
// The job asks `nextStep`, sends it, hands the answer to `seenAfter` and asks again, until the step is
// `note`; then `judge`. `WatchSeen` is plain JSON, so it can lie in a cursor between runs. A reading is
// whole (`ok`) only when the account, the campaigns to the end and the figures of every day came; only
// then does a day without a row mean 0. Whatever failed is never "nothing spent".
import type { AdsWatch, AdsWatchSeen } from '@erp/db';
import { isTimeZone, localDay } from '@erp/money';
import type { AccountRef } from '../transport/index.ts';
import type { WireError } from '../transport/wire-types.ts';
import { DAY_MS, instant, millis } from './look-times.ts';
import type { RequestRow } from './request.ts';
import { type ManagedPlatform, PLATFORM_RULES } from './rules.ts';

/** The days read back at most, today not counted. */
export const DAYS_BACK = 35;
/** Bounds of one look: a list or a report that never ends is "not read" from here on. */
export const MAX_PAGES = 50;
export const MAX_CAMPAIGNS = 2000;
export const MAX_POLLS = 30;
/** Microsoft asks to poll a report every 2 to 15 minutes. */
const POLL_WAIT_MS = 2 * 60_000;
/** The address of a finished report works for 5 minutes; after 4 it is asked for again. */
const ADDRESS_MS = 4 * 60_000;
/** TikTok answers at most 30 days in one request; the other wires page by themselves. */
const TIKTOK_DAYS = 30;
/** Days after our closing of an account until the platform is asked to close it. */
export const CLOSE_AFTER_DAYS: Readonly<Partial<Record<ManagedPlatform, number>>> = {
  tiktok: 30,
  linkedin: 35,
};
/** `ads_watch_note` ends a quiet look 3 days after an accepted closing, so at the next look after that. */
const CLOSING_ENDS_MS = 4 * DAY_MS;
/**
 * The smallest amounts Meta takes, in our minor units: a hundredth, or a whole unit, of a currency with
 * 0, 2 or 3 digits. The wire writes it for a cap of 0, which would mean "no cap".
 */
const SMALLEST_CAPS: readonly number[] = [1, 10, 100];

/** `AdsWatch` comes from `ads_watch_next` alone: no row of an open account has its shape. */
type NoSlot<T> = T extends AdsWatch ? never : true;
export const OPEN_ACCOUNT_IS_NO_SLOT: [NoSlot<AccountRef>, NoSlot<RequestRow>] = [true, true];

export type WatchStep =
  | { do: 'read_account' }
  | { do: 'list_campaigns'; cursor: string | null }
  | { do: 'read_figures'; from: string; to: string; cursor: string | null }
  | { do: 'submit_report'; from: string; to: string }
  | { do: 'poll_report'; reportId: string }
  | { do: 'download_report'; from: string; to: string; downloadUrl: string }
  /** The report is not ready: end this run and ask again at `until`. */
  | { do: 'wait'; until: string }
  | { do: 'set_status'; id: string; status: 'removed' | 'paused' }
  /** `setAccountCap` with `moreMinor` 0. */
  | { do: 'set_cap'; spentMinor: number }
  | { do: 'close_account' }
  /** The look is over. `wrongAccount`: the caller puts the task `alarm_wrong_account`. */
  | { do: 'note'; wrongAccount: boolean };

/** What the wires answer to each step that sends, as far as it is read. */
export interface WatchAccount {
  accountId: string;
  managerId: string | null;
  currency: string;
  timeZone: string;
  usable: boolean;
  cap: { amountMinor: number; spentMinor: number } | null;
}
export interface WatchFigure {
  day: string;
  level: string;
  id: string;
  spendMinor: number;
}
export interface WatchAnswers {
  read_account: WatchAccount;
  list_campaigns: {
    items: readonly { id: string; parentId: string | null; status: string }[];
    nextCursor: string | null;
  };
  read_figures: { items: readonly WatchFigure[]; nextCursor: string | null };
  submit_report: { reportId: string };
  poll_report: { state: 'running' | 'done' | 'failed'; downloadUrl: string | null };
  download_report: readonly WatchFigure[];
  set_status: { id: string };
  set_cap: { ok: true };
  close_account: { ok: true };
}
export type SentStep = Extract<WatchStep, { do: keyof WatchAnswers }>;
/** A `WireAnswer` fits. `error: null`: nothing was sent, the answer was lost, or no wire does it. */
export type WatchReply<T> =
  | { ok: true; value: T }
  | { ok: false; error: Pick<WireError, 'class' | 'outcome'> | null };

type Read = 'open' | 'whole' | 'broken';
export interface WatchSeen {
  startedAt: string;
  wrongAccount: boolean;
  /** The platform says there is no such account. */
  gone: boolean;
  accountAsked: boolean;
  /** Only forms that `ads_watch_note` takes; anything else is null. */
  account: {
    currency: string | null;
    timeZone: string | null;
    parent: string | null;
    usable: boolean;
    cap: WatchAccount['cap'];
  } | null;
  /** `stop`: campaigns that need an action; `again`: listed a second time, after the figures. */
  list: { state: Read; cursor: string | null; pages: number; stop: string[]; again: boolean };
  figures: {
    state: Read;
    /** The first day of the request that comes next. */
    at: string | null;
    cursor: string | null;
    pages: number;
    /** `pollAt`: when it is asked again; with an address, how long that is used. */
    report: { id: string; url: string | null; polls: number; pollAt: string } | null;
    /** Days with spend; null until a part of the figures came. */
    days: Record<string, number> | null;
  };
  /** Actions that were sent: none is sent twice in one look. */
  tried: string[];
  cap: 'none' | 'read_back' | 'read' | 'refused';
  closeSent: boolean;
  closeOk: boolean;
}

export function nothingSeen(now: string): WatchSeen {
  return {
    startedAt: instant(now),
    wrongAccount: false,
    gone: false,
    accountAsked: false,
    account: null,
    list: { state: 'open', cursor: null, pages: 0, stop: [], again: false },
    figures: { state: 'open', at: null, cursor: null, pages: 0, report: null, days: null },
    tried: [],
    cap: 'none',
    closeSent: false,
    closeOk: false,
  };
}

/**
 * A cursor older than 24 hours is forgotten: the reading failed. So is one from further ahead, which a
 * wrong clock wrote: it would wait for its report until then.
 */
const expired = (seen: WatchSeen, now: string) =>
  Math.abs(millis(now) - millis(seen.startedAt)) > DAY_MS;

const dayPlus = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dayOf = (at: string, zone: string) => localDay(new Date(millis(at)), zone);

const noteText = (value: string | null, form: RegExp) =>
  value !== null && form.test(value) ? value : null;
const noteZone = (zone: string) => (zone.length <= 64 && isTimeZone(zone) ? zone : null);
/** The form of a day that `ads_watch_note` takes. */
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isMinor = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 999_999_999_999_999;

/** The zone the days are counted in: the slot's, else what the account says, else UTC. */
function zoneOf(slot: AdsWatch, seen: WatchSeen): string {
  const zone = slot.timeZone ?? seen.account?.timeZone ?? 'UTC';
  return isTimeZone(zone) ? zone : 'UTC';
}

/**
 * The days whose figures are read, `from` after `to` when there is none yet. Null: they cannot be read
 * in this look, without a currency, or while the first closed day is not known in a zone just learnt.
 */
function daysToRead(slot: AdsWatch, seen: WatchSeen): { from: string; to: string } | null {
  if ((slot.currency ?? seen.account?.currency ?? null) === null) return null;
  const zone = zoneOf(slot, seen);
  let first = slot.watchFrom;
  if (slot.timeZone === null && seen.account === null) {
    // The account did not answer, so no zone is known, and east of UTC the first day can still be the
    // day of closing. Nothing lowers a sum again: only the days after it are certain.
    first = dayPlus(first, 1);
  } else if (slot.timeZone === null && seen.account?.timeZone) {
    // `watchFrom` was counted in UTC. Without `closedAt` the next look gets it in the zone.
    if (slot.closedAt === null) return null;
    first = dayPlus(dayOf(slot.closedAt, zone), 1);
  }
  const to = dayOf(seen.startedAt, zone);
  const oldest = dayPlus(to, -DAYS_BACK);
  if (first < oldest) first = oldest;
  return { from: first, to };
}

const chunkEnd = (platform: ManagedPlatform, at: string, to: string) => {
  const last = platform === 'tiktok' ? dayPlus(at, TIKTOK_DAYS - 1) : to;
  return last < to ? last : to;
};

function figureStep(
  platform: ManagedPlatform,
  slot: AdsWatch,
  seen: WatchSeen,
  now: string,
): WatchStep | null {
  const range = daysToRead(slot, seen);
  const { state, at, cursor, report } = seen.figures;
  if (state !== 'open' || range === null || range.from > range.to) return null;
  if (platform !== 'microsoft') {
    const from = at ?? range.from;
    return { do: 'read_figures', from, to: chunkEnd(platform, from, range.to), cursor };
  }
  if (report === null) return { do: 'submit_report', ...range };
  const early = millis(now) < millis(report.pollAt);
  if (early && report.url !== null)
    return { do: 'download_report', ...range, downloadUrl: report.url };
  if (early) return { do: 'wait', until: report.pollAt };
  return { do: 'poll_report', reportId: report.id };
}

/**
 * Meta's cap with `moreMinor` 0 holds. Where nothing is spent it is the smallest amount: 1, or more in
 * a currency that Meta takes in larger steps, and then it is ours, read back now or at an earlier look.
 */
function capHolds(slot: AdsWatch, seen: WatchSeen, cap: WatchAccount['cap']): boolean {
  if (cap === null) return false;
  const { amountMinor, spentMinor } = cap;
  if (amountMinor <= Math.max(spentMinor, 1)) return true;
  const ours = seen.cap === 'read' || amountMinor === slot.capMinor;
  return spentMinor === 0 && ours && SMALLEST_CAPS.includes(amountMinor);
}

function closeDue(
  platform: ManagedPlatform,
  slot: AdsWatch,
  seen: WatchSeen,
  now: string,
): boolean {
  const after = CLOSE_AFTER_DAYS[platform];
  const { account, figures } = seen;
  if (after === undefined || account === null || !slot.closed || slot.closedAt === null)
    return false;
  if (millis(now) - millis(slot.closedAt) < after * DAY_MS) return false;
  if (account.usable) return true;
  // Suspended or closed: the wires cannot tell. At TikTok leaving closes, at LinkedIn only this look.
  if (slot.closeOkAt === null) return PLATFORM_RULES[platform].closes === 'later';
  // Spending seen after a closing the platform accepted: only another accepted closing ends the look.
  // Figures of earlier days that grew since show by the look not having ended.
  const closedDay = dayOf(slot.closeOkAt, zoneOf(slot, seen));
  const overdue = millis(now) - millis(slot.closeOkAt) >= CLOSING_ENDS_MS;
  return Object.keys(figures.days ?? {}).some((day) => overdue || day > closedDay);
}

export function nextStep(
  platform: ManagedPlatform,
  slot: AdsWatch,
  seen: WatchSeen,
  now: string,
): WatchStep {
  const over: WatchStep = { do: 'note', wrongAccount: seen.wrongAccount };
  if (expired(seen, now) || seen.wrongAccount || seen.gone) return over;
  if (!seen.accountAsked) return { do: 'read_account' };
  if (seen.list.state === 'open') return { do: 'list_campaigns', cursor: seen.list.cursor };
  const id = seen.list.stop.find((one) => !seen.tried.includes(one));
  if (id !== undefined) return { do: 'set_status', id, status: slot.closed ? 'removed' : 'paused' };
  const figures = figureStep(platform, slot, seen, now);
  if (figures !== null) return figures;
  if (platform === 'meta' && seen.account !== null) {
    if (seen.cap === 'read_back') return { do: 'read_account' };
    const { cap } = seen.account;
    if (seen.cap === 'none' && !capHolds(slot, seen, cap))
      return { do: 'set_cap', spentMinor: cap?.spentMinor ?? 0 };
  }
  if (!seen.closeSent && closeDue(platform, slot, seen, now)) return { do: 'close_account' };
  return over;
}

function takeAccount(slot: AdsWatch, seen: WatchSeen, value: WatchAccount): void {
  if (value.accountId !== slot.externalId) {
    seen.wrongAccount = true;
    return;
  }
  const { cap } = value;
  seen.account = {
    currency: noteText(value.currency, /^[A-Z]{3}$/),
    timeZone: noteZone(value.timeZone),
    parent: noteText(value.managerId, /^[!-~]{1,100}$/),
    usable: value.usable,
    cap: cap !== null && isMinor(cap.amountMinor) && isMinor(cap.spentMinor) ? { ...cap } : null,
  };
}

function takeCampaigns(
  slot: AdsWatch,
  seen: WatchSeen,
  value: WatchAnswers['list_campaigns'],
): void {
  const { list } = seen;
  // A campaign has no parent, or it is the account.
  if (value.items.some((c) => c.parentId !== null && c.parentId !== slot.externalId)) {
    seen.wrongAccount = true;
    return;
  }
  for (const { id, status } of value.items) {
    const needs = status !== 'removed' && (slot.closed || status !== 'paused');
    if (needs && !list.stop.includes(id)) list.stop.push(id);
  }
  list.pages += 1;
  list.cursor = value.nextCursor;
  if (list.stop.length > MAX_CAMPAIGNS) {
    list.stop.length = MAX_CAMPAIGNS;
    list.state = 'broken';
  } else if (value.nextCursor === null) list.state = 'whole';
  else if (list.pages >= MAX_PAGES) list.state = 'broken';
}

/** Takes the rows of one answer for the days `from` to `to`; false: nothing of it can be used. */
function takeRows(
  slot: AdsWatch,
  seen: WatchSeen,
  rows: readonly WatchFigure[],
  { from, to }: { from: string; to: string },
): boolean {
  if (rows.some((row) => row.level !== 'account' || row.id !== slot.externalId)) {
    seen.wrongAccount = true;
    return false;
  }
  if (
    rows.some(
      (row) => !(DAY.test(row.day) && row.day >= from && row.day <= to && isMinor(row.spendMinor)),
    )
  ) {
    seen.figures.state = 'broken';
    return false;
  }
  const days = seen.figures.days ?? {};
  // The greatest number of a day, never a sum: a page that comes twice adds nothing.
  for (const { day, spendMinor } of rows) {
    if (spendMinor > 0) days[day] = Math.max(days[day] ?? 0, spendMinor);
  }
  seen.figures.days = days;
  return true;
}

function takeFigures(
  platform: ManagedPlatform,
  slot: AdsWatch,
  seen: WatchSeen,
  step: Extract<SentStep, { do: 'read_figures' }>,
  value: WatchAnswers['read_figures'],
): void {
  const range = daysToRead(slot, seen);
  const { figures } = seen;
  if (range === null || !takeRows(slot, seen, value.items, step)) return;
  figures.pages += 1;
  figures.at = step.from;
  figures.cursor = value.nextCursor;
  const end = chunkEnd(platform, step.from, range.to);
  if (value.nextCursor === null) {
    if (end >= range.to) figures.state = 'whole';
    else figures.at = dayPlus(end, 1);
  }
  if (figures.state === 'open' && figures.pages >= MAX_PAGES) figures.state = 'broken';
}

/**
 * A campaign can be switched on between the list and the figures: where the figures show spending of
 * today or yesterday and the list had nothing to stop, the campaigns are listed once more.
 */
function listAgain(slot: AdsWatch, seen: WatchSeen): void {
  const { list, figures } = seen;
  if (figures.state === 'open' || list.again || list.state !== 'whole' || list.stop.length > 0)
    return;
  const yesterday = dayPlus(dayOf(seen.startedAt, zoneOf(slot, seen)), -1);
  if (Object.keys(figures.days ?? {}).some((day) => day >= yesterday))
    seen.list = { state: 'open', cursor: null, pages: 0, stop: [], again: true };
}

/** What was seen, with the answer to `step`, a step `nextStep` gave for it. */
export function seenAfter<S extends SentStep>(
  platform: ManagedPlatform,
  slot: AdsWatch,
  before: WatchSeen,
  step: S,
  reply: WatchReply<WatchAnswers[S['do']]>,
  now: string,
): WatchSeen {
  const seen = structuredClone(before);
  const sent: SentStep = step;
  const value = <K extends keyof WatchAnswers>() => (reply as { value: WatchAnswers[K] }).value;
  const { figures } = seen;
  switch (sent.do) {
    case 'read_account':
      if (seen.accountAsked) seen.cap = 'read';
      seen.accountAsked = true;
      if (reply.ok) takeAccount(slot, seen, value<'read_account'>());
      else if (reply.error?.class === 'notFound' && before.account === null) seen.gone = true;
      break;
    case 'list_campaigns':
      if (reply.ok) takeCampaigns(slot, seen, value<'list_campaigns'>());
      else seen.list.state = 'broken';
      break;
    case 'read_figures':
      if (reply.ok) takeFigures(platform, slot, seen, sent, value<'read_figures'>());
      else figures.state = 'broken';
      break;
    case 'submit_report':
      if (reply.ok) {
        const { reportId } = value<'submit_report'>();
        figures.report = { id: reportId, url: null, polls: 0, pollAt: instant(now) };
      } else figures.state = 'broken';
      break;
    case 'poll_report': {
      const poll = reply.ok ? value<'poll_report'>() : null;
      const { report } = figures;
      if (poll === null || poll.state === 'failed' || report === null) figures.state = 'broken';
      else if (poll.state === 'done') {
        report.url = poll.downloadUrl;
        report.pollAt = new Date(millis(now) + ADDRESS_MS).toISOString();
        // Done without an address: there are no rows.
        if (poll.downloadUrl === null) {
          figures.state = 'whole';
          figures.days ??= {};
        }
      } else {
        report.url = null;
        report.polls += 1;
        report.pollAt = new Date(millis(now) + POLL_WAIT_MS).toISOString();
        if (report.polls >= MAX_POLLS) figures.state = 'broken';
      }
      break;
    }
    case 'download_report':
      if (!reply.ok) figures.state = 'broken';
      else if (takeRows(slot, seen, value<'download_report'>(), sent)) figures.state = 'whole';
      break;
    case 'set_status':
      seen.tried.push(sent.id);
      if (reply.ok && value<'set_status'>().id !== sent.id) seen.wrongAccount = true;
      break;
    case 'set_cap':
      // A certain refusal changed nothing; everything else is read back.
      seen.cap = reply.ok || reply.error?.outcome !== 'not_applied' ? 'read_back' : 'refused';
      break;
    case 'close_account':
      seen.closeSent = true;
      seen.closeOk = reply.ok;
      break;
  }
  listAgain(slot, seen);
  return seen;
}

/** What `ads_watch_note` is told of this look. */
export function judge(
  platform: ManagedPlatform,
  slot: AdsWatch,
  seen: WatchSeen,
  now: string,
): AdsWatchSeen {
  const stale = expired(seen, now) || seen.wrongAccount;
  const account = stale ? null : seen.account;
  const range = daysToRead(slot, seen);
  // Closed today: no day to read yet. A first day further ahead comes from a wrong clock, and what is
  // spent until then would never be seen: not whole.
  const none = range !== null && range.from === dayPlus(range.to, 1);
  const running = !stale && seen.list.state === 'whole' ? seen.list.stop.length : null;
  // Days that were seen count whatever else failed.
  const newDays = none ? {} : seen.figures.days;
  const figuresWhole = none || (range !== null && seen.figures.state === 'whole');
  const cap = platform === 'meta' && account !== null ? account.cap : null;
  return {
    ok: account !== null && !seen.gone && running !== null && figuresWhole,
    newDays: newDays === null ? null : { ...newDays },
    running,
    usable: account?.usable ?? null,
    capMinor: capHolds(slot, seen, cap) ? (cap?.amountMinor ?? null) : null,
    closeOk: seen.closeOk,
    gone: !stale && seen.gone,
    parentExternalId: account?.parent ?? null,
    currency: account?.currency ?? null,
    timeZone: account?.timeZone ?? null,
  };
}
