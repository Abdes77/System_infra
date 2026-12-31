// What a page that was read gives for the business profile, and the joining of all of it into the
// profile (docs/design/part-45.md section 6; Q45.1101, Q45.1102, Q45.1104). `onPageRead` is pure:
// the crawl's job writes its answer beside the page's row (`found`, `pictures`), and at the end of
// a reading `saveFinds` joins what all pages gave and hands it to `saveProfile`.
//
// What a page says is data. The readers of `@erp/knowledge` give values of a fixed form, each is
// checked with `parseProfileValue` before it is kept, and neither the page's text nor its links to
// people stay behind. `saveProfile` would let a public page replace the own website's value; that
// it does not is a rule of `mergeProfile`, so finds are never saved another way.
import type { Actor, Json, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { parseUrl } from '@erp/egress';
import {
  brandFrom,
  contactFrom,
  extractPage,
  type Found,
  type FoundFieldName,
  type FoundFields,
  hoursFrom,
  type LogoCandidate,
  type MergeQuestion,
  mergeProfile,
  type PageContact,
  type PageContent,
  type PageFound,
  type ProfilePage,
  parseProfileValue,
  personalFact,
  picturesOf,
  sameSite,
  socialFrom,
} from '@erp/knowledge';
import { z } from 'zod';
import { MAX_PAGE_URL } from './crawl.ts';
import { KnowledgeConflictError } from './errors.ts';
import { type ProfileInput, readProfile, saveProfile } from './profile.ts';

export interface PageRead {
  /** Where the page was read: addresses on it are resolved against it. */
  url: string;
  /** The address that is kept, at most `MAX_PAGE_URL` characters. */
  address: string;
  html: string;
  structured: readonly unknown[];
  contacts: readonly PageContact[];
  /** The texts of its style sheets. */
  styles: readonly string[];
  /** Steps from the start page; left out: the start page itself, which alone gives colours. */
  depth?: number;
}
export interface PictureCandidate {
  src: string;
  alt: string | null;
  role: 'logo' | 'photo';
  state: 'new' | 'stored' | 'refused';
  code: string | null;
  /** Written by the job `knowledge.pictures` (./brand-pictures.ts): how often it was asked for. */
  tries?: number;
  /** How often the picture maker had no turn for it. */
  busy?: number;
  /** Once stored: the id of its row of `tenant.knowledge_images`. */
  image?: string;
}
export interface PageFinds {
  found: PageFound;
  /** Addresses on other hosts the page names: those of its `sameAs` first, then its links. */
  outside: string[];
  /** How many of them, from the first on, stand in its `sameAs`; left out when none does. */
  sameAs?: number;
  pictures: PictureCandidate[];
}

/** Characters of the page's text the readers get: contact details often stand in the footer. */
const MAX_TEXT = 200_000;
/**
 * Bounds of the second reading that no real page reaches, so that a page made to be slow blocks the
 * worker for a moment only: the depths of its tags together and its elements (as `brandFrom` has
 * them) and the lines of its text.
 */
const MAX_DEPTHS = 8_000_000;
const MAX_ELEMENTS = 100_000;
const MAX_LINES = 20_000;
const MAX_OUTSIDE = 40;
const MAX_PICTURES = 20;
/** The checks `found_size` and `pictures_size` of `tenant.knowledge_crawl_pages`. */
const MAX_FOUND_BYTES = 65_536;
const MAX_PICTURES_BYTES = 32_768;
/** Kept free for each picture: what ./brand-pictures.ts writes (`state`, `code`, `tries`, `image`). */
const PICTURE_ROOM = 70;
/** Entries of the JSON-LD, and of one `sameAs`, that are looked at for `outside`. */
const MAX_NODES = 200;
const MAX_SAME_AS = 50;

/** The fields a page gives several entries of; the profile keeps them as a list. */
const LISTS: ReadonlySet<FoundFieldName> = new Set(['names', 'languages', 'colors', 'social']);

/** At most as many bytes as Postgres counts for `<column>::text`, which has a blank after `,` and `:`. */
export function storedBytes(value: unknown): number {
  const json = JSON.stringify(value);
  return Buffer.byteLength(json, 'utf8') + (json.match(/[,:]/g)?.length ?? 0);
}

/** The finds of one field the profile would take, each in the form the profile keeps. */
function accepted(name: FoundFieldName, finds: readonly Found<unknown>[], address: string) {
  const out: Found<unknown>[] = [];
  for (const { value, sure } of finds) {
    const isList = LISTS.has(name);
    const parsed = parseProfileValue(name, isList ? [value] : value);
    if (!parsed.ok) continue;
    out.push({ value: isList ? (parsed.value as unknown[])[0] : parsed.value, url: address, sure });
  }
  return out;
}

/**
 * The forms of a person's address: `first.last@`, with more names or an initial (`a.b.last@`,
 * `anna-lisa.last@`, `last.a@`), a number or a tag at the end.
 */
const NAMES_MAIL =
  /^(?!e-(?:post|mail)@)(?:\p{L}{2,}|\p{L}(?=[._]))(?:[._]\p{L}+|-\p{L}{2,}){1,3}\d{0,4}(?:\+[^@]*)?@/u;

/**
 * Whether a mail address is a person's: by its form, and no role by the rule for facts
 * (`personalFact`), which reads a fact of the team so. "info.lund@" is a role. One name alone
 * (`anna@`) is not told from the name of a business.
 */
function isPersonsMail({ value }: Found<unknown>): boolean {
  const content = String(value);
  if (!NAMES_MAIL.test(content)) return false;
  return personalFact({ category: 'team', title: '', content, quote: '' }, 'website') !== null;
}

/** What `name` of a JSON-LD node holds, as a list. */
function valuesOf(node: unknown, name: string): unknown[] {
  if (typeof node !== 'object' || node === null || !Object.hasOwn(node, name)) return [];
  const value = (node as Record<string, unknown>)[name];
  return Array.isArray(value) ? value : [value];
}

/** The `sameAs` addresses of the page's JSON-LD, those of a person left out. */
function sameAsOf(structured: readonly unknown[]): unknown[] {
  const nodes = structured
    .slice(0, MAX_NODES)
    .flatMap((node) => [node, ...valuesOf(node, '@graph').slice(0, MAX_NODES)])
    .slice(0, MAX_NODES);
  return nodes
    .filter((node) => !valuesOf(node, '@type').includes('Person'))
    .flatMap((node) => valuesOf(node, 'sameAs').slice(0, MAX_SAME_AS));
}

function outsideOf(page: ProfilePage): Pick<PageFinds, 'outside' | 'sameAs'> {
  const out = new Set<string>();
  const add = (raws: readonly unknown[]) => {
    for (const raw of raws) {
      if (out.size >= MAX_OUTSIDE) break;
      if (typeof raw !== 'string' || raw.length > MAX_PAGE_URL) continue;
      const url = parseUrl(raw);
      if (url === null) continue;
      url.hash = '';
      if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') continue;
      const address = url.toString();
      if (address.length <= MAX_PAGE_URL && !sameSite(address, page.url)) out.add(address);
    }
    return out.size;
  };
  const sameAs = add(sameAsOf(page.structured));
  add(page.links);
  return { outside: [...out], ...(sameAs === 0 ? {} : { sameAs }) };
}

function picturesFrom(page: PageRead, logos: readonly LogoCandidate[]): PictureCandidate[] {
  const out = new Map<string, PictureCandidate>();
  const add = (src: string, alt: string | null, role: PictureCandidate['role']) => {
    if (out.size >= MAX_PICTURES || out.has(src) || !sameSite(src, page.url)) return;
    out.set(src, { src, alt, role, state: 'new', code: null });
  };
  for (const { value, alt } of logos) add(value, alt, 'logo');
  for (const { src, alt } of picturesOf(page.html, page.url)) add(src, alt, 'photo');
  const pictures = [...out.values()];
  const most = MAX_PICTURES_BYTES - MAX_PICTURES * PICTURE_ROOM;
  while (storedBytes(pictures) > most) pictures.pop();
  return pictures;
}

/** Cuts lists from their end until the row takes the finds: first `outside`, then the longest field. */
function fit(finds: PageFinds): PageFinds {
  const fields: Partial<Record<FoundFieldName, readonly Found<unknown>[]>> = {
    ...finds.found.fields,
  };
  const outside = [...finds.outside];
  const found = { ...finds.found, fields: fields as FoundFields };
  const given = () => {
    const sameAs = Math.min(finds.sameAs ?? 0, outside.length);
    return { found, outside, ...(sameAs === 0 ? {} : { sameAs }) };
  };
  while (storedBytes(storedFound(given())) > MAX_FOUND_BYTES) {
    if (outside.pop() !== undefined) continue;
    const [longest] = (Object.keys(fields) as FoundFieldName[]).sort(
      (a, b) => (fields[b]?.length ?? 0) - (fields[a]?.length ?? 0),
    );
    if (longest === undefined) break;
    fields[longest] = fields[longest]?.slice(0, -1);
    if (fields[longest]?.length === 0) delete fields[longest];
  }
  return { ...given(), pictures: finds.pictures };
}

/** The text without what stands after its first `MAX_LINES` lines. */
function cutLines(text: string): string {
  let end = -1;
  for (let lines = 0; lines < MAX_LINES; lines += 1) {
    end = text.indexOf('\n', end + 1);
    if (end === -1) return text;
  }
  return text.slice(0, end);
}

/** What stands in the column `found` of a page's row. */
export function storedFound({ found, outside, sameAs }: Omit<PageFinds, 'pictures'>): Json {
  return { ...found, outside, ...(sameAs === undefined ? {} : { sameAs }) } as unknown as Json;
}

/** A page with far more of its text than the extraction gets (`extractPage` alone: 12,000 characters). */
export const longPage = (html: string, url: string): PageContent =>
  extractPage(html, url, {
    maxChars: MAX_TEXT,
    maxDepths: MAX_DEPTHS,
    maxElements: MAX_ELEMENTS,
  });

/**
 * What a read page gives for the profile: its finds, the addresses elsewhere it names and the
 * pictures of the site itself. Pure. A public page gives no colours and no pictures: they are
 * those of the site it stands on, not of the business; nor the mail address of a person.
 */
export function onPageRead(page: PageRead, from: 'website' | 'public'): PageFinds {
  const { url, address, html, structured, contacts } = page;
  const content = longPage(html, url);
  const { title, siteName, lang, links } = content;
  const text = cutLines(content.text);
  const read: ProfilePage = { url, title, siteName, lang, text, links, structured, contacts };
  const own = from === 'website';
  const brand = own ? brandFrom({ url, html, css: page.styles }) : { colors: [], logos: [] };
  const given: FoundFields = {
    ...contactFrom(read),
    hours: hoursFrom(read),
    social: socialFrom(read),
    colors: (page.depth ?? 0) === 0 ? brand.colors : [],
  };
  const fields: Partial<Record<FoundFieldName, readonly Found<unknown>[]>> = {};
  for (const [name, finds] of Object.entries(given) as [FoundFieldName, Found<unknown>[]][]) {
    // Who works there says the business's own website; nobody's address is taken from another page.
    const usable = own || name !== 'email' ? finds : finds.filter((find) => !isPersonsMail(find));
    const kept = accepted(name, usable, address);
    if (kept.length > 0) fields[name] = kept;
  }
  return fit({
    found: { url: address, from, fields: fields as FoundFields },
    ...outsideOf(read),
    pictures: own ? picturesFrom(page, brand.logos) : [],
  });
}

/** The finds are joined again at most this often because the profile changed meanwhile. */
const MAX_JOINS = 3;

/** What `saveProfile` takes as the address of a value. */
const sourceUrl = z.url({ protocol: /^https?$/, normalize: true }).max(MAX_PAGE_URL);

/** A public page whose finds were read: its confirmation as it stood then. */
type ConfirmedPage = { id: string; at: string };

/**
 * What the pages of the tenant's confirmed sources gave, as their rows hold it, and the public
 * pages among those sources.
 */
type FindRow = { found: PageFound; kind: string } & ConfirmedPage;
const findRows = (tx: TenantReadTx | TenantWriteTx): Promise<FindRow[]> =>
  tx.query<FindRow>(
    `select p.found - 'outside' - 'sameAs' as found, s.kind, s.id::text,
            s.confirmed_at::text as at
       from tenant.knowledge_crawl_pages p
       join tenant.knowledge_sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
      where p.tenant_id = $1::uuid and p.state in ('read', 'unchanged') and p.found is not null
        and s.confirmed_at is not null`,
    [tx.tenantId],
  );

function findsOf(rows: readonly FindRow[]): { found: PageFound[]; pages: ConfirmedPage[] } {
  const pages = rows.filter(({ kind }) => kind === 'public_page');
  return {
    found: rows.map((row) => row.found),
    pages: [...new Map(pages.map(({ id, at }) => [id, { id, at }])).values()],
  };
}

/**
 * What stands at the end of a reading, for the questions it leaves (./questions.ts): the finds of
 * all confirmed sources, and whether the tenant confirmed a website as its own. The caller holds the
 * tenant's source lock, so no public page is taken back beside it.
 */
export async function standingFinds(
  tx: TenantWriteTx,
): Promise<{ found: PageFound[]; hasWebsite: boolean }> {
  const { found } = findsOf(await findRows(tx));
  const website = await tx.query(
    `select 1 as there from tenant.knowledge_sources
      where tenant_id = $1::uuid and kind = 'website' and confirmed_at is not null limit 1`,
    [tx.tenantId],
  );
  return { found, hasWebsite: website.length > 0 };
}

/**
 * Holds the public pages the finds came from for the rest of the change; `KnowledgeConflictError`
 * when one was removed since, also when it was listed and confirmed again: what it gave was taken
 * out of the profile and must not come back. Runs before the profile's row is locked, as a removal
 * locks the two in that order too (the head of ./profile.ts).
 */
async function holdPages(tx: TenantWriteTx, pages: readonly ConfirmedPage[]): Promise<void> {
  if (pages.length === 0) return;
  const now = await tx.query<ConfirmedPage>(
    `select id::text, confirmed_at::text as at from tenant.knowledge_sources
      where tenant_id = $1::uuid and id = any($2::uuid[]) order by created_at, id for share`,
    [tx.tenantId, pages.map(({ id }) => id)],
  );
  const at = new Map(now.map((page) => [page.id, page.at]));
  if (pages.some((page) => at.get(page.id) !== page.at)) throw new KnowledgeConflictError();
}

/**
 * Joins what all read pages of the tenant gave into its profile. Resolves to the names of the
 * fields that were written and to the questions pages that differ raise. Safe to run twice: the
 * same finds again write nothing. A profile that changed while they were joined is joined anew:
 * two readings of a tenant may end at once, and the public page's must not replace what the own
 * website's has just written. So are the finds of a public page that was removed meanwhile.
 */
export async function saveFinds(
  db: TenantDb,
  actor: Actor,
): Promise<{ changed: string[]; questions: readonly MergeQuestion[] }> {
  for (let joins = 1; ; joins += 1) {
    try {
      return await joinFinds(db, actor);
    } catch (error) {
      if (!(error instanceof KnowledgeConflictError) || joins === MAX_JOINS) throw error;
    }
  }
}

/** One joining, of what is read here; `KnowledgeConflictError` when it has changed. */
async function joinFinds(
  db: TenantDb,
  actor: Actor,
): Promise<{ changed: string[]; questions: readonly MergeQuestion[] }> {
  const { found, pages } = findsOf(await db.read(findRows));
  const before = await readProfile(db);
  const { fields, questions } = mergeProfile(before.profile, found);
  // One wrong field would make `saveProfile` refuse all, and a joined value was never checked whole.
  const input = Object.fromEntries(
    Object.entries(fields).filter(
      ([name, { value, url }]) =>
        parseProfileValue(name as FoundFieldName, value).ok && sourceUrl.safeParse(url).success,
    ),
  );
  const names = Object.keys(input);
  if (names.length === 0) return { changed: [], questions };
  const { version, kept } = await saveProfile(db, actor, input as ProfileInput, {
    expectedVersion: before.version,
    first: (tx) => holdPages(tx, pages),
  });
  return {
    changed: version === before.version ? [] : names.filter((name) => !kept.includes(name)),
    // What a person cleared is not asked again.
    questions: questions.filter(({ field }) => !kept.includes(field)),
  };
}
