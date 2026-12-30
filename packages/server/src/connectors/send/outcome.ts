// The words of the one sender (autobuild/SPEC.md Q58.101): a finished request with its secrets by
// name, the three answers, and the refusals every sender shares. The types are structural and this
// folder's own, so the contract of no caller is named here.
//
// Who may import this folder, and which parts of it: `test/connectors/send/importers.test.ts`. The
// sender checks no account, no host and no feature: its caller does. It knows neither of the two, and
// what it cannot know it gets as an argument.
import type { EgressPolicy } from '@erp/egress';

/** The members of the gate's `EgressRequest`, with the secrets by name only. */
export interface SendRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Absolute https URL; may hold `{{secret:<name>}}` in path and query. */
  url: string;
  headers: Readonly<Record<string, string>>;
  body?: string | Uint8Array;
  /** Exactly the placeholders used in url and headers. */
  secrets: readonly string[];
  maxResponseBytes?: number;
}

export interface SendResponse {
  status: number;
  /** Lower-case names. */
  headers: Readonly<Record<string, string>>;
  body: Uint8Array;
}

/** The members of the gate's policy that no caller sets by `BodyPolicy`: the sender decides them. */
export const POLICY_OF_SENDER = [
  'hosts',
  'ports',
  'maxRedirects',
  'timeoutMs',
  'maxResponseBytes',
] as const satisfies readonly (keyof EgressPolicy)[];

/**
 * What a caller may ask of the gate for the body of a request: a larger one than its default. The
 * sender never raises that by itself; only the callers that the test of the gate lists do. The type
 * stops a fresh literal only, so `send.ts` looks at the value too.
 */
export type BodyPolicy = Omit<EgressPolicy, (typeof POLICY_OF_SENDER)[number]>;

/** Why a request did not leave: a code of ours, never a text of a vendor. */
export interface Refusal {
  reason: string;
  retryAfterMs: number | null;
}
export interface NotSent extends Refusal {
  kind: 'not_sent';
}
export type Outcome =
  | { kind: 'answered'; response: SendResponse }
  /** The last attempt was not sent. After a `401` the first one was: see `exchange`. */
  | NotSent
  /** It may have arrived. */
  | { kind: 'lost'; code: string };

/** How a caller is called in the fixed texts of errors and in the keys of log lines. */
export interface SenderName {
  /** `<text> transport: …`, `<text> request: …`, `<text> secrets: …`. */
  text: string;
  /** `<log>.pace_note_failed` and the like. */
  log: string;
}

/** The wait of a `paced` that nobody named, and of `platform_stopped`. */
export const LATER_MS = 60_000;

export const notSent = (reason: string, retryAfterMs: number | null = null): NotSent => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});

/**
 * What a hook of the caller has against the next step: null, or its refusal as it stands. One that
 * throws, or answers anything else, lets nothing out: `not_available`, and `<log>.<line>` in the log.
 * What it threw may hold anything and is dropped.
 */
export async function askCaller(
  hook: () => Promise<Refusal | null | undefined> | undefined,
  { name, line, vendor }: { name: SenderName; line: string; vendor: string },
): Promise<NotSent | null> {
  try {
    const refusal = await hook();
    if (refusal === null) return null;
    const { reason, retryAfterMs } = refusal ?? {};
    if (typeof reason === 'string' && (retryAfterMs === null || typeof retryAfterMs === 'number'))
      return notSent(reason, retryAfterMs);
  } catch {
    // Said below: a check that did not come to an end lets nothing out.
  }
  console.error(`${name.log}.${line}`, { platform: vendor });
  return notSent('not_available');
}

/** Answers of `refreshConnection` and of the gate that stand for a wait, or for a missing part. */
const REFUSALS: Readonly<Record<string, () => NotSent>> = {
  connection_missing: () => notSent('sign_in_again'),
  oauth_not_connected: () => notSent('sign_in_again'),
  oauth_refresh_failed: () => notSent('sign_in_again'),
  connector_off: () => notSent('feature_off'),
  secrets_unavailable: () => notSent('not_available'),
  oauth_not_configured: () => notSent('not_available'),
  host_blocked: () => notSent('not_available'),
  address_not_public: () => notSent('not_available'),
  self_host: () => notSent('not_available'),
  dns_failed: () => notSent('paced', LATER_MS),
  tls: () => notSent('paced', LATER_MS),
};

/** A code that only a mistake of ours brings about: thrown without address, call or cause. */
export function bug(name: SenderName, code: string): never {
  throw new Error(`${name.text} transport: ${code}`);
}

/** The refusal a code stands for; any other code is a `bug`. */
export const refusalOf = (name: SenderName, code: string): NotSent =>
  REFUSALS[code]?.() ?? bug(name, code);
