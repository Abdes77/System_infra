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

/** The issues the API lists for a refused `signup.start`: `{ path, code }` each. */
export function issuesOf(error: unknown): { path: string; code: string }[] {
  const data = (error as { data?: { issues?: unknown } } | null)?.data;
  const issues = Array.isArray(data?.issues) ? data.issues : [];
  return issues.filter(
    (i): i is { path: string; code: string } =>
      typeof (i as { path?: unknown })?.path === 'string' &&
      typeof (i as { code?: unknown })?.code === 'string',
  );
}

/** What a link to `/signup` asks for. Kept through sign-in and the way back from payment. */
export type Asked = { offer?: string; plan?: string; seats?: number };

const OFFER_MAX = 40;
const PLAN = /^[A-Za-z0-9_.-]{1,64}$/;
const SEATS_MAX = 100_000;

/** `offer`, `plan` and `seats` of an address or of the kept copy; anything else is dropped. */
export function askedOf(search: Record<string, unknown>): Asked {
  const asked: Asked = {};
  // The router reads `?seats=2` as a number, and the kept copy holds one.
  const text = (value: unknown): string =>
    typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  const offer = text(search.offer);
  if (offer !== '' && offer.length <= OFFER_MAX) asked.offer = offer;
  const plan = text(search.plan);
  if (PLAN.test(plan)) asked.plan = plan;
  const seats = text(search.seats);
  if (/^\d+$/.test(seats) && Number(seats) >= 1 && Number(seats) <= SEATS_MAX) {
    asked.seats = Number(seats);
  }
  return asked;
}

const ASKED_KEY = 'signup.asked';

/** The kept copy of this tab; empty when there is none or the storage cannot be used. */
export function readAsked(): Asked {
  try {
    const kept: unknown = JSON.parse(window.sessionStorage.getItem(ASKED_KEY) ?? 'null');
    return typeof kept === 'object' && kept !== null
      ? askedOf(kept as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function keepAsked(asked: Asked): void {
  try {
    window.sessionStorage.setItem(ASKED_KEY, JSON.stringify(asked));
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
  trial?: { days: number; cardRequired: boolean } | undefined;
  verify?: boolean | undefined;
};

export type NextStep =
  | { step: 'pay'; checkoutUrl: string }
  | { step: 'offer-gone'; checkoutUrl: string }
  | { step: 'terms-card'; days: number; checkoutUrl: string }
  | { step: 'terms-code'; days: number; signupId: string };

/** What follows an answer of `start`; null for an answer that fits no way. */
export function nextStepOf(answer: Started, asked: boolean): NextStep | null {
  const { checkoutUrl, trial, verify, signupId } = answer;
  if (!trial) {
    if (!checkoutUrl || verify) return null;
    return { step: asked ? 'offer-gone' : 'pay', checkoutUrl };
  }
  if (trial.cardRequired) {
    if (!checkoutUrl || verify) return null;
    return { step: 'terms-card', days: trial.days, checkoutUrl };
  }
  if (!verify || checkoutUrl) return null;
  return { step: 'terms-code', days: trial.days, signupId };
}
