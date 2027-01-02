// What the signup form checks while the visitor types. The server repeats every check
// (`signupIssues` of the client API) and also refuses a subdomain that is taken; these only
// tell the visitor early.
const SUBDOMAIN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const RESERVED = new Set(['admin', 'app', 'api', 'www', 'staging']);

export type SubdomainProblem = 'invalid' | 'reserved';

/** A subdomain from a company name: lower case letters and digits, words joined by `-`. */
export function suggestSubdomain(name: string): string {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** Why a subdomain cannot be used, or null when it looks usable. */
export function subdomainProblem(subdomain: string): SubdomainProblem | null {
  if (!SUBDOMAIN.test(subdomain)) return 'invalid';
  if (RESERVED.has(subdomain)) return 'reserved';
  return null;
}

/** An issue the API lists; `message` of refused seats is the plan's bound, a number. */
export type Issue = { path: string; code: string; message?: string };

/** The issues the API lists for a refused `signup.start`: `{ path, code }` each. */
export function issuesOf(error: unknown): Issue[] {
  const data = (error as { data?: { issues?: unknown } } | null)?.data;
  const issues = Array.isArray(data?.issues) ? data.issues : [];
  return issues.filter(
    (i): i is Issue =>
      typeof (i as { path?: unknown })?.path === 'string' &&
      typeof (i as { code?: unknown })?.code === 'string',
  );
}

/**
 * Whether `signup.status` says that the trial of an offer with a price of its own was refused: that price
 * goes with the offer, so this signup ends, and a new one goes on `withoutOffer`.
 */
export const offerRefused = (error: unknown): boolean =>
  issuesOf(error).some(({ path, code }) => path === 'seen' && code === 'terms_changed');

/** The bound of the plan that refused seats name; null when the answer names none. */
export function boundOf(issue: Issue): string | null {
  return typeof issue.message === 'string' && /^\d{1,9}$/.test(issue.message)
    ? issue.message
    : null;
}

import { type Asked, askedOf } from './asked';

/** The address of the signup that asks for `asked`, as `askedOf` reads it back. */
export function signupHref(asked: Asked, cancelled: boolean): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(asked)) search.set(key, String(value));
  if (cancelled) search.set('cancelled', '1');
  return search.size > 0 ? `/signup?${search}` : '/signup';
}

const ASKED_KEY = 'signup.asked';

/** Whether what is kept in this tab is another user's than `user`. Nothing kept says nothing. */
export function keptByAnother(user: string): boolean {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(ASKED_KEY) ?? 'null') as {
      user?: unknown;
    } | null;
    return kept !== null && kept.user !== user;
  } catch {
    return false;
  }
}

/**
 * What `user` kept in this tab; empty when there is nothing or the storage cannot be used. The
 * copy of another user, or of nobody known, is dropped (as in `views/billing/kept.ts`).
 */
export function readAsked(user: string): Asked {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(ASKED_KEY) ?? 'null') as Record<
      string,
      unknown
    > | null;
    if (kept === null) return {};
    if (kept.user !== user) {
      forgetAsked();
      return {};
    }
    return askedOf(kept);
  } catch {
    return {};
  }
}

export function keepAsked(user: string, asked: Asked): void {
  try {
    window.sessionStorage.setItem(ASKED_KEY, JSON.stringify({ ...asked, user }));
  } catch {
    // No storage: the way back from payment starts without the values of the link.
  }
}

export function forgetAsked(): void {
  try {
    window.sessionStorage.removeItem(ASKED_KEY);
  } catch {
    // Nothing was kept.
  }
}

/** The answer of `signup.start`. */
export type Started = {
  signupId: string;
  checkoutUrl?: string | undefined;
  /** The offer; `days` absent: it has no end. */
  trial?: { days?: number | undefined; cardRequired: boolean } | undefined;
  verify?: boolean | undefined;
};

export type NextStep =
  | { step: 'pay'; checkoutUrl: string }
  | { step: 'offer-gone'; checkoutUrl: string }
  /** `days` null: no end. */
  | { step: 'terms-card'; days: number | null; checkoutUrl: string }
  | { step: 'terms-code'; days: number | null; signupId: string };

/** What follows an answer of `start`; null for an answer that fits no way. */
export function nextStepOf(answer: Started, asked: boolean): NextStep | null {
  const { checkoutUrl, trial, verify, signupId } = answer;
  if (!trial) {
    if (!checkoutUrl || verify) return null;
    return { step: asked ? 'offer-gone' : 'pay', checkoutUrl };
  }
  if (trial.cardRequired) {
    if (!checkoutUrl || verify) return null;
    return { step: 'terms-card', days: trial.days ?? null, checkoutUrl };
  }
  if (!verify || checkoutUrl) return null;
  return { step: 'terms-code', days: trial.days ?? null, signupId };
}
