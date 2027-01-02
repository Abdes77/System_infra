// How many answers with free times and how many bookings a website gives strangers in a day (track
// TWS2). Each answer with times writes an offer, and with it an audit row that is kept for years; each
// booking takes a time from everybody else. So there are numbers a day behind those of the door, whose
// `perSite` only marks (../door/index.ts, point 8). What one sender, and one person, may have comes
// before the site's number, and each is counted only while the one before held: no address, IPv6
// network or person can use up the day of everybody else.
//
// Once a part of the site's number is taken, the door asks each script for a sum for the rest of that
// UTC day (`ruleNow`), as it does for a form whose day is over, and a sending without a solved one is
// `suspect`. For free times that means nothing (./routes.ts); a booking then takes no time and is stored
// for the company, as every suspect one is (./stored.ts). Each process remembers that for itself when it
// counts; the bookings without one have a number of their own beside it, which all processes count
// together and which is that part, so that they never take more, also when many come at once.
import { commitChange, getTenantDb, platformApi, TenantNotFoundError } from '@erp/db';
import { newId } from '@erp/db/id';
import { clientIp } from '../../middleware/client-ip.ts';
import { emailDetail, phoneDetail } from '../../schedule/booking-callers.ts';
import { createModuleSettingsReader } from '../../settings-module/resolver.ts';
import { countDoor, type DoorDeps, type DoorRule } from '../door/index.ts';
import { doorKeys, mac } from '../door/keys.ts';
import { senderOf } from '../door/sender.ts';
import { doorTable, kindOf } from '../door/table.ts';
import type { EntryPerson } from '../entries/answers.ts';
import type { SiteRef } from '../host.ts';
import { bookingsPerDay, SITES_MODULE } from '../settings.ts';

const HOUR_SECONDS = 3_600;
const DAY_SECONDS = 86_400;
/** Answers with times, of a UTC day at one site: an address, an IPv6 /56, an IPv6 /48, and all. */
export const TIMES_A_DAY = { address: 60, line: 120, block: 300, site: 2_000 } as const;
/**
 * Bookings, of a UTC day at one site: an address (of an hour too), an IPv6 /56, an IPv6 /48, and a person,
 * by the mailbox and by the number. What all may have is the setting `booking.per_day`.
 */
export const BOOKINGS_A_DAY = { address: 5, line: 10, block: 20, person: 3 } as const;
export const BOOKINGS_AN_HOUR = 5;
/** Attempts that took no time and are stored for the company, of a UTC day at one site. */
export const ATTEMPTS_A_DAY = 50;
/** The part of the site's number from which on a script solves a sum for each. */
const PROOF_FROM = { times: 1 / 4, bookings: 1 / 2 } as const;
type What = keyof typeof PROOF_FROM;

/** The job that tells a company that the day of a website is used up; TWS2S03 defines it. */
export const SITES_BOOKINGS_FULL_JOB = 'sites.bookings.full';

/** The most websites of which a process remembers something, for each kind. */
const KEPT = 10_000;
/** Of which sites the part is taken, on which day and of which number. */
const partTaken = new Map<string, { day: string; max: number }>();
/** Of which sites the company should have been told of a day, and was not. */
const untold = new Map<string, string>();

function keep<T>(into: Map<string, T>, key: string, value: T): void {
  into.delete(key);
  into.set(key, value);
  for (const oldest of into.keys()) {
    if (into.size <= KEPT) break;
    into.delete(oldest);
  }
}

/** Forgets everything, as in a process that has just started. For the tests. */
export function forgetBookingDays(): void {
  partTaken.clear();
  untold.clear();
}

type At = Pick<SiteRef, 'tenantId' | 'siteId'>;
const nameOf = ({ tenantId, siteId }: At): string => `${tenantId}:${siteId}`;
const clockOf = (deps: DoorDeps): number => (deps.now ?? Date.now)();
const dayOf = (deps: DoorDeps): string => new Date(clockOf(deps)).toISOString().slice(0, 10);

/** The rule of the door as it holds for this site now: with a sum for each script, or as its line has it. */
export const ruleNow = (what: What, line: DoorRule, site: At, deps: DoorDeps): DoorRule =>
  partTaken.get(`${what}:${nameOf(site)}`)?.day === dayOf(deps) ? { ...line, proofAfter: 0 } : line;

interface Ceiling {
  key: string;
  max: number;
  window?: number;
}
/** Counts one after the other while each holds. */
async function allHold(ceilings: readonly Ceiling[], deps: DoorDeps): Promise<boolean> {
  for (const { key, max, window = DAY_SECONDS } of ceilings) {
    if (!(await countDoor(key, { window, max }, deps)).allowed) return false;
  }
  return true;
}

/** Counts one at the site. `first`: it is the first one over the number. */
async function countAtSite(
  what: What,
  word: string,
  max: number,
  site: At,
  deps: DoorDeps,
): Promise<{ allowed: boolean; first: boolean }> {
  const day = dayOf(deps);
  // No counter takes a limit of none: the first one is over it already.
  const rule = { window: DAY_SECONDS, max: Math.max(1, max) };
  const { count } = await countDoor(`${word}:site:${nameOf(site)}:${day}`, rule, deps);
  const part = `${what}:${nameOf(site)}`;
  if (count >= max * PROOF_FROM[what]) keep(partTaken, part, { day, max });
  // The company set its number higher since, and the part is not taken any more.
  else if ((partTaken.get(part)?.max ?? max) < max) partTaken.delete(part);
  return { allowed: count <= max, first: count === max + 1 };
}

/**
 * Hashes what names a sender or a person at this site, with the door's key of the UTC day, as its own
 * counters have it. Null: the door closed since it let this sending through.
 */
function hasherOf({ tenantId, siteId }: At, deps: DoorDeps): ((who: string) => string) | null {
  const keys = doorKeys(deps.env);
  if (keys === null) return null;
  const dayKey = keys.address(clockOf(deps));
  return (who) => mac(dayKey, ['booking-day', tenantId, siteId, who]).toString('hex').slice(0, 32);
}

/** The ceilings of the address and of the IPv6 networks around it, in this order. */
function ofSender(
  request: Request,
  word: string,
  max: { address: number; line: number; block: number },
  hashed: (who: string) => string,
): Ceiling[] {
  const { address, networks } = senderOf(clientIp(request));
  return [
    { key: `${word}:address:${hashed(address)}`, max: max.address },
    ...(networks
      ? [
          { key: `${word}:line:${hashed(networks.line)}`, max: max.line },
          { key: `${word}:block:${hashed(networks.block)}`, max: max.block },
        ]
      : []),
  ];
}

/**
 * Counts one answer with times for who asks; false above a number, and then nothing may be written.
 * Throws `DoorUnavailable` when it cannot be counted.
 */
export async function mayOfferTimes(
  request: Request,
  site: SiteRef,
  deps: DoorDeps = {},
): Promise<boolean> {
  const hashed = hasherOf(site, deps);
  // What cannot be counted is not offered.
  if (hashed === null) return false;
  if (!(await allHold(ofSender(request, 'booking-day', TIMES_A_DAY, hashed), deps))) return false;
  return (await countAtSite('times', 'booking-day', TIMES_A_DAY.site, site, deps)).allowed;
}

/** How many bookings a day each website of this company takes: its own choice, else its plan's. */
export async function bookingsADay(tenantId: string): Promise<number> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime) throw new TenantNotFoundError(tenantId);
  const reader = createModuleSettingsReader({
    db: getTenantDb(tenantId),
    planKey: runtime.planKey,
  });
  return reader.value<(typeof bookingsPerDay)['default']>(SITES_MODULE, bookingsPerDay.key);
}

/** What a person is told apart by: the mailbox and the number, in whatever way they were written. */
const markedBy = ({ email, phone }: EntryPerson): string[] => [
  ...(email === null ? [] : [`email:${emailDetail(email)?.same ?? email.toLowerCase()}`]),
  ...(phone === null ? [] : [`phone:${phoneDetail(phone)?.same ?? phone.replace(/\D/g, '')}`]),
];

/** Counts of one sending, all of them in the time the door has for its own statements. */
export const countingOnce = (deps: DoorDeps): DoorDeps => ({
  ...deps,
  count: deps.count ?? doorTable(deps.env).count,
});

export interface MayBook {
  /** False above a number: then no time may be taken. */
  allowed: boolean;
  /** This is the one the company is told of (`tellFull`). */
  first: boolean;
  /** Not allowed for want of a solved sum alone: what may be taken without one is taken. */
  unproven?: boolean;
}
/**
 * Counts one booking for who wants it. Only for a sending that was not there before. Throws
 * `DoorUnavailable` when it cannot be counted.
 */
export async function mayBook(
  {
    request,
    person,
    proven,
    perDay,
  }: { request: Request; person: EntryPerson; proven: boolean; perDay: number },
  site: SiteRef,
  deps: DoorDeps,
): Promise<MayBook> {
  const hashed = hasherOf(site, deps);
  if (hashed === null) return { allowed: false, first: false };
  const [address, ...networks] = ofSender(request, 'booking-made', BOOKINGS_A_DAY, hashed) as [
    Ceiling,
    ...Ceiling[],
  ];
  const hour = {
    key: address.key.replace(':address:', ':hour:'),
    max: BOOKINGS_AN_HOUR,
    window: HOUR_SECONDS,
  };
  const people = markedBy(person).map((mark) => ({
    key: `booking-made:person:${hashed(mark)}`,
    max: BOOKINGS_A_DAY.person,
  }));
  if (!(await allHold([hour, address, ...networks, ...people], deps))) {
    return { allowed: false, first: false };
  }
  if (!proven) {
    const day = dayOf(deps);
    // As the site's own number: no counter takes a limit of none.
    const max = Math.max(1, Math.ceil(perDay * PROOF_FROM.bookings));
    if (!(await allHold([{ key: `booking-unproven:site:${nameOf(site)}:${day}`, max }], deps))) {
      keep(partTaken, `bookings:${nameOf(site)}`, { day, max: perDay });
      return { allowed: false, first: false, unproven: true };
    }
  }
  return countAtSite('bookings', 'booking-made', perDay, site, deps);
}

/** Counts one attempt that is to be stored for the company; false: no more of them today. */
export const mayStoreAttempt = (site: SiteRef, deps: DoorDeps): Promise<boolean> =>
  allHold(
    [{ key: `booking-tried:site:${nameOf(site)}:${dayOf(deps)}`, max: ATTEMPTS_A_DAY }],
    deps,
  );

/**
 * Has the company told once that the day of this website is used up: by the `first` one over the number
 * and, when that failed, by the next one in this process. It changes no answer: whatever fails is logged
 * with its kind alone.
 */
export async function tellFull(
  { tenantId, siteId }: SiteRef,
  first: boolean,
  deps: DoorDeps,
): Promise<void> {
  const day = dayOf(deps);
  const name = nameOf({ tenantId, siteId });
  if (!first && untold.get(name) !== day) return;
  untold.delete(name);
  try {
    await commitChange<void>(getTenantDb(tenantId), {
      actor: { userId: null, staffId: null, requestId: newId() },
      action: 'site.bookings.full',
      object: { kind: 'site', id: siteId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({ day }),
      // The topic is written as text: the process of the websites does not load the jobs.
      events: () => [{ topic: `job.${SITES_BOOKINGS_FULL_JOB}`, payload: { siteId, over: day } }],
    });
  } catch (error) {
    keep(untold, name, day);
    console.error('sites.booking.day', { tenantId, siteId, step: 'tell', kind: kindOf(error) });
  }
}
