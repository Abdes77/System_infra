// The state of the drawer that makes a public link (`LinkDrawer.tsx`): what is chosen by itself, and
// the end of a link, which is typed in the reader's own time zone and sent in UTC.
import { instantToLocalInput, localInputToInstant } from '@erp/blocks';
import type { LinkOptions } from './queries';

export type LinkRole = LinkOptions['roles'][number];
export type LinkPage = LinkRole['pages'][number];

export type LinkValues = {
  /** '' while no type is chosen. */
  typeId: string;
  recordId: string | null;
  /** '' while none was chosen by hand: then `roleOf` and `pageOf` say which one it is. */
  roleId: string;
  pageId: string;
  /** '' leaves the choice of the page's parameter to the server. */
  paramName: string;
  /** What a `datetime-local` input holds; null while the first choice stands. */
  end: string | null;
  note: string;
};

export const NOTHING: LinkValues = {
  typeId: '',
  recordId: null,
  roleId: '',
  pageId: '',
  paramName: '',
  end: null,
  note: '',
};

/** The role chosen by hand, else the only one there is. */
export const roleOf = ({ roles }: LinkOptions, { roleId }: LinkValues): LinkRole | undefined =>
  roles.find((role) => role.id === roleId) ?? (roles.length === 1 ? roles[0] : undefined);

/** The page chosen by hand, else the role's home page, else the only one there is. */
export const pageOf = (role: LinkRole | undefined, { pageId }: LinkValues): LinkPage | undefined =>
  role?.pages.find((page) => page.id === pageId) ??
  role?.pages.find((page) => page.home) ??
  (role?.pages.length === 1 ? role.pages[0] : undefined);

export const NOTE_MAX = 200;
/** The characters of a note as the server counts them. */
export const noteLength = (note: string): number => [...note.trim()].length;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** How far ahead the first choice lies. */
const FIRST_DAYS = 7;

type Limits = Pick<LinkOptions, 'minHours' | 'maxDays'>;
/** The first and the last whole minute at which a link made at `now` may end. */
export type Bounds = { from: number; to: number };

export function boundsAt({ minHours, maxDays }: Limits, now: number): Bounds {
  return {
    from: Math.ceil((now + minHours * HOUR_MS) / MINUTE_MS) * MINUTE_MS,
    // Days of 24 hours, as the server counts them, also over a change to summer time.
    to: Math.floor((now + maxDays * 24 * HOUR_MS) / MINUTE_MS) * MINUTE_MS,
  };
}

export const toInput = (ms: number): string => instantToLocalInput(new Date(ms).toISOString());

/** What is chosen first: the same time of day in 7 days, or the last moment that is allowed. */
export function firstEnd(limits: Limits, now: number): string {
  const day = new Date(now);
  day.setDate(day.getDate() + FIRST_DAYS);
  return toInput(Math.min(day.getTime(), boundsAt(limits, now).to));
}

/** The instant an input holds, or null for none. */
export function instantOf(end: string): string | null {
  const instant = localInputToInstant(end);
  return instant === null || Number.isNaN(Date.parse(instant)) ? null : instant;
}

/** Whether a link made at `now` may end at `instant`. */
export function endAllowed(instant: string, limits: Limits, now: number): boolean {
  const { from, to } = boundsAt(limits, now);
  const at = Date.parse(instant);
  return at >= from && at <= to;
}
