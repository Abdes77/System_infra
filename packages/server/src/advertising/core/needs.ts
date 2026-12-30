// What somebody must do before advertising goes on (Q41.1185, `status`): each track names its needs through
// a provider. A need holds a code and, only to help, a name and a link. Both are ours: a link comes from a
// line that was registered for the code, never from an answer of a platform, because a person who trusts us
// will follow it.
import type { AdsPlatform } from '@erp/ads';
import { schemas } from '@erp/api-contract';
import type { TenantDb } from '@erp/db';
import { mistakeLine, noteMistake } from './mistake.ts';

export interface AdsNeed {
  code: string;
  /** Null: a need of no platform (part 39: `mailbox`). */
  platform: AdsPlatform | null;
  /** May be the id of a request without a row in `ads_accounts`: it is handed on and not looked up. */
  accountId: string | null;
  /** Our own name of the campaign or account: one line, at most 200 characters. */
  name: string | null;
  /** From `needLink`. */
  link: string | null;
}

export type NeedProvider = (db: TenantDb) => Promise<readonly AdsNeed[]>;

// ---------- links ----------

/** What a part of a link may be: digits, or letters, digits, `_` and `-`. */
const PART_FORMS = { digits: '[0-9]{1,40}', word: '[A-Za-z0-9_-]{1,100}' } as const;
export type NeedLinkPart = keyof typeof PART_FORMS;
/** The longest part of each form, to try a line with. */
const LONGEST: Record<NeedLinkPart, string> = { digits: '9'.repeat(40), word: 'w'.repeat(100) };

export interface NeedLinkLine {
  host: (typeof schemas.ADVERTISING_LINK_HOSTS)[number];
  /** What follows the host, from its slash on. `{accountId}` stands where the part of that name goes. */
  path: string;
  /** Every part of `path` with its form. */
  parts?: Readonly<Record<string, NeedLinkPart>>;
}

interface Registered {
  owner: string;
  line: NeedLinkLine;
  /** Matches the links of this line and no other text. */
  pattern: RegExp;
}

const needSchema = schemas.advertisingNeedSchema;
const PLACE = /\{(\w+)\}/;
const links = new Map<string, Registered>();

const formsOf = ({ parts = {} }: NeedLinkLine): Map<string, NeedLinkPart> =>
  new Map(Object.entries(parts));

/** The link with these parts; null when one is missing, too many or not of its form. */
function linkOf(line: NeedLinkLine, parts: Readonly<Record<string, string>>): string | null {
  const forms = formsOf(line);
  const given = new Map(Object.entries(parts));
  if (given.size !== forms.size) return null;
  for (const [name, form] of forms) {
    if (!new RegExp(`^${PART_FORMS[form]}$`).test(given.get(name) ?? '')) return null;
  }
  const path = line.path.replace(new RegExp(PLACE, 'g'), (_, name: string) =>
    encodeURIComponent(given.get(name) ?? ''),
  );
  return `https://${line.host}${path}`;
}

function patternOf(line: NeedLinkLine): RegExp {
  const forms = formsOf(line);
  const fixed = (text: string) => text.replace(/[^\w/]/g, '\\$&');
  // Every second piece is the name of a part.
  const path = line.path
    .split(PLACE)
    .map((piece, n) => (n % 2 === 0 ? fixed(piece) : PART_FORMS[forms.get(piece) ?? 'digits']))
    .join('');
  return new RegExp(`^https://${fixed(line.host)}${path}$`);
}

/** Why a line cannot be registered, or null. */
function faultOf(line: NeedLinkLine): string | null {
  const forms = formsOf(line);
  if ([...forms.values()].some((form) => !Object.hasOwn(PART_FORMS, form))) return 'no such form';
  const places = [...line.path.matchAll(new RegExp(PLACE, 'g'))].map(([, name]) => name as string);
  if (new Set(places).size !== forms.size || places.some((name) => !forms.has(name))) {
    return 'its path and its parts do not name the same';
  }
  // The published form decides, with the longest parts there can be: host, slash, characters, length.
  const longest = [...forms].map(([name, form]) => [name, LONGEST[form]]);
  const link = linkOf(line, Object.fromEntries(longest));
  return needSchema.shape.link.safeParse(link).success ? null : 'no address of a platform';
}

/**
 * The links of the codes that `owner` (a track or a file) raises, one line for each. Throws, and registers
 * none of them, for a code that has a line already, its own or another owner's, and for a line that is no
 * address of a platform. The answer takes them away again.
 */
export function registerNeedLinks(
  owner: string,
  lines: Readonly<Record<string, NeedLinkLine>>,
): () => void {
  const added = Object.entries(lines).map(([code, line]) => {
    const holder = links.get(code)?.owner;
    const fault = holder === undefined ? faultOf(line) : `it is registered by ${holder}`;
    if (fault !== null) throw new Error(`registerNeedLinks: ${owner}, ${code}: ${fault}`);
    return [code, { owner, line, pattern: patternOf(line) }] as const;
  });
  for (const [code, one] of added) links.set(code, one);
  return () => {
    for (const [code, one] of added) if (links.get(code) === one) links.delete(code);
  };
}

/**
 * The link of a need with this code. Null, and staff hear of it, when nobody registered the code or a part
 * is not of its form: the need is then shown without a link.
 */
export function needLink(
  code: string,
  parts: Readonly<Record<string, string>> = {},
): string | null {
  const found = links.get(code);
  const link = found === undefined ? null : linkOf(found.line, parts);
  // The line alone: no tenant is known here.
  if (link === null) mistakeLine('need_link', codeOf(code));
  return link;
}

// ---------- needs ----------

const providers = new Set<NeedProvider>();

/** Adds a provider; the same function again counts once. The answer takes it away again. */
export function registerNeeds(provider: NeedProvider): () => void {
  providers.add(provider);
  return () => {
    providers.delete(provider);
  };
}

/** The code for the log, when it is one. */
const codeOf = (code: unknown): { code?: string } => {
  const read = schemas.advertisingCodeSchema.safeParse(code);
  return read.success ? { code: read.data } : {};
};

/** The need as it may be shown; null for one that has no code, platform or id to show at all. */
async function checkedNeed(need: AdsNeed, tenantId: string): Promise<AdsNeed | null> {
  const { code, platform, accountId, name, link } = need;
  const bare = needSchema.safeParse({ code, platform, accountId, name: null, link: null });
  if (!bare.success) {
    await noteMistake('need', { tenantId, ...codeOf(code) });
    return null;
  }
  const isNameOurs = needSchema.shape.name.safeParse(name).success;
  const isLinkOurs =
    link === null || (typeof link === 'string' && links.get(code)?.pattern.test(link) === true);
  if (isNameOurs && isLinkOurs) return { ...bare.data, name, link };
  await noteMistake('need', { tenantId, code });
  return bare.data;
}

/**
 * Every need of the tenant, in the order the providers were registered. A name or a link that is not ours
 * takes both from its need, and a provider that throws takes its own needs alone; staff hear of either.
 */
export async function needsOf(db: TenantDb): Promise<AdsNeed[]> {
  const { tenantId } = db;
  const needs: AdsNeed[] = [];
  for (const provider of [...providers]) {
    try {
      const said = await provider(db);
      const shown: (AdsNeed | null)[] = [];
      for (const need of said) shown.push(await checkedNeed(need, tenantId));
      // All of a provider or none: one that is broken half way has thrown by now.
      needs.push(...shown.filter((need) => need !== null));
    } catch (error) {
      await noteMistake('need_provider', { tenantId }, error);
    }
  }
  return needs;
}
