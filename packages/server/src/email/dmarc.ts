// The DMARC verdict of a sending domain (design part 9, 2.27): the TXT records at
// `_dmarc.<domain>`. No `v=DMARC1` record is `missing`; more than one, or one without a valid
// `p=` tag, is `invalid`; otherwise the policy (`none`, `quarantine`, `reject`). The platform
// only reads and advises; it never asks a tenant to weaken a policy.
//
// The resolver is injectable. While the fake email provider is active (no RESEND_API_KEY) the
// default resolver is a fake that finds no record, so tests, K1 and the browser suite never
// query live DNS. The real lookup (`node:dns/promises`) gives up after 3 seconds; a timeout or a
// DNS error other than "no record" is `invalid`, never a throw.
import { Resolver } from 'node:dns/promises';

export type DmarcVerdict = 'missing' | 'none' | 'quarantine' | 'reject' | 'invalid';

/** The TXT records of a name, each as its strings (the shape of `resolveTxt`). */
export type TxtResolver = (name: string) => Promise<string[][]>;

/** How long the real lookup may take. */
export const DMARC_TIMEOUT_MS = 3000;

/** DNS error codes that mean "there is no such record", not "the lookup failed". */
const NO_RECORD = new Set(['ENODATA', 'ENOTFOUND', 'ENONAME']);

const POLICIES = new Set(['none', 'quarantine', 'reject']);

/** The verdict of the TXT records found at `_dmarc.<domain>`. */
export function dmarcVerdict(records: readonly (readonly string[] | string)[]): DmarcVerdict {
  const texts = records.map((r) => (typeof r === 'string' ? r : r.join('')).trim());
  // RFC 7489 6.6.3: a record that does not start with `v=DMARC1` is no DMARC record.
  const dmarc = texts.filter((t) => /^v\s*=\s*DMARC1\s*(;|$)/i.test(t));
  if (dmarc.length === 0) return 'missing';
  if (dmarc.length > 1) return 'invalid';
  const tags = new Map<string, string>();
  for (const part of (dmarc[0] as string).split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim().toLowerCase();
    if (!tags.has(name))
      tags.set(
        name,
        part
          .slice(eq + 1)
          .trim()
          .toLowerCase(),
      );
  }
  const policy = tags.get('p');
  return policy !== undefined && POLICIES.has(policy) ? (policy as DmarcVerdict) : 'invalid';
}

/** The fake resolver: no record anywhere. */
export const fakeTxtResolver: TxtResolver = async () => [];

/** The real lookup through `node:dns/promises`, one try, cancelled after `timeoutMs`. */
export function dnsTxtResolver(timeoutMs: number = DMARC_TIMEOUT_MS): TxtResolver {
  return async (name) => {
    const resolver = new Resolver({ timeout: timeoutMs, tries: 1 });
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        resolver.cancel();
        reject(Object.assign(new Error('dmarc: the lookup timed out'), { code: 'ETIMEOUT' }));
      }, timeoutMs);
    });
    try {
      return await Promise.race([resolver.resolveTxt(name), timeout]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** The real lookup when RESEND_API_KEY is set (the real provider), else the fake. */
export function defaultTxtResolver(): TxtResolver {
  return process.env.RESEND_API_KEY ? dnsTxtResolver() : fakeTxtResolver;
}

export interface DmarcOptions {
  /** Default: `defaultTxtResolver()`. */
  resolveTxt?: TxtResolver;
  /** Default: 3 seconds. */
  timeoutMs?: number;
}

/** The DMARC verdict of `domain`; never throws. */
export async function checkDmarc(
  domain: string,
  options: DmarcOptions = {},
): Promise<DmarcVerdict> {
  const resolve = options.resolveTxt ?? defaultTxtResolver();
  const timeoutMs = options.timeoutMs ?? DMARC_TIMEOUT_MS;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<'timeout'>((done) => {
    timer = setTimeout(() => done('timeout'), timeoutMs);
  });
  try {
    const records = await Promise.race([resolve(`_dmarc.${domain}`), timeout]);
    if (records === 'timeout') return 'invalid';
    return dmarcVerdict(Array.isArray(records) ? records : []);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' && NO_RECORD.has(code) ? 'missing' : 'invalid';
  } finally {
    clearTimeout(timer);
  }
}
