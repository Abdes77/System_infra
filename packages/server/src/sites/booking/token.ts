// How a website knows a visitor who books again (track TWS2, autobuild/SPEC.md Q45.203): a cookie with
// 32 random bytes, made when he first asks for times and needed for the service he asks for, so without
// a question of consent. Its value leaves the cookie for nowhere. The schedule keeps offers and holds
// for a company and not for a website, so what it gets, and keeps the hash of, is `siteToken`: made of
// the cookie for one site, and of no use in the cookie's place.
import { createHash } from 'node:crypto';
import { serialize } from 'hono/utils/cookie';
import { cookieValues, hostCookie, soundCookies } from '../../middleware/host-cookie.ts';
import { isLocalPlainHttp, isPortalToken, portalTokenHash } from '../../portal/session.ts';
import { newVisitorToken } from '../../schedule/booking-callers.ts';

/** As long as an offer of the schedule lives (`OFFER_LIFE_MS`). */
const COOKIE_SECONDS = 24 * 60 * 60;
/** The longest time a browser keeps a cookie (400 days); a longer one is an error of the writer. */
const MAX_COOKIE_SECONDS = 400 * 24 * 60 * 60;
/** Names what the hash below is for; another use of the same cookie takes another label. */
const LABEL = 'site-booking/1';

const cookieName = (request: Request): string => hostCookie('vs_b', !isLocalPlainHttp(request.url));

/** The value of the visitor's cookie; null without one, and for one we did not make or that came twice. */
export function readBookingCookie(request: Request): string | null {
  const sound = soundCookies(request.headers.get('cookie') ?? '');
  const [value, ...more] = cookieValues(sound, cookieName(request));
  return more.length === 0 && isPortalToken(value) ? value : null;
}

/** A value for a visitor without a cookie. */
export const newBookingCookie = (): string => newVisitorToken();

/** The header `Set-Cookie` that keeps `value` with this visitor: for 24 hours, or for `seconds`. */
export const bookingCookie = (
  request: Request,
  value: string,
  seconds: number = COOKIE_SECONDS,
): string =>
  serialize(cookieName(request), value, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: !isLocalPlainHttp(request.url),
    maxAge: Math.min(Math.max(1, Math.ceil(seconds)), MAX_COOKIE_SECONDS),
  });

/** What the schedule knows this visitor of this site by: `visitorToken` of its `website_visitor`. */
export const siteToken = (cookie: string, siteId: string): string =>
  createHash('sha256')
    .update(JSON.stringify([LABEL, cookie, siteId]))
    .digest('base64url');

/** What the schedule keeps of him, the key of his offers and holds. */
export const siteTokenHash = (cookie: string, siteId: string): string =>
  portalTokenHash(siteToken(cookie, siteId));
