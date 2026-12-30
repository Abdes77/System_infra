// `staff.intakeProfiles.*` (track TIMPL1; docs/design/part-40-changes.md L4 to L9 and section 7):
// staff review the import profiles workspaces offer. Both tables are written by the admin role.
//   - The text of an offer comes from a workspace's server and is not trusted: it is shown only
//     after `readLearnedBody`, a header only after `listedIssue`. No answer and no error repeats
//     raw text, and none says whose offer it is.
//   - Each change runs in one transaction that takes the lock of the shelf first
//     (`platform.intake_profiles_lock`, migration 4030), reads any state in a later statement, so
//     that it sees what a withdrawal committed before it, then locks the offer before the profile,
//     as `platform_api.intake_profile_withdraw` does, and writes its audit row: ids and codes only.
import { parseConfigDoc } from '@erp/config';
import { layerRefsOf, layersOf } from '@erp/config/server';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { headerIssue, type LearnedBody, readLearnedBody } from '@erp/server';
import {
  checkPublish,
  headersToConfirm,
  listedIssue,
  type PublishedTemplate,
} from '../intake/publish-check.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 50;
/** The check of migration 4030 on `platform.intake_profiles.name`. */
const MAX_NAME = 80;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Issue = { path: string; code: string };

const refuse = (errors: unknown, issues: Issue[]): never => {
  throw (errors as Raise).VALIDATION?.({ data: { issues } });
};
const invalid = (errors: unknown, path: string, code: string): never =>
  refuse(errors, [{ path, code }]);
const notFound = (errors: unknown): never => {
  throw (errors as Raise).NOT_FOUND?.();
};
const conflict = (errors: unknown, reason: string): never => {
  throw (errors as Raise).CONFLICT?.({ data: { reason } });
};
const checkId = (errors: unknown, path: string, id: string): void => {
  if (!UUID.test(id)) invalid(errors, path, 'invalid_id');
};

/** Signs nobody sees: control, turning and ignorable ones, the line breaks and the blank Braille. */
const UNSEEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u;
/** A run of digits and the signs people write between them: `+46 70-123 45 67`. */
const NUMBERS = /[+(]*\p{Nd}[\p{Nd}\s().+/-]*/gu;

/**
 * Whether a phone number stands anywhere in the text. `headerIssue` reads one only when it is the
 * whole text, so each row of neighbouring words of a run is asked: in `2024 +46 70 123 45 67` the
 * run as a whole is none.
 */
function holdsPhone(text: string): boolean {
  const runs =
    text
      .normalize('NFKC')
      .replace(/\p{Pd}/gu, '-')
      .match(NUMBERS) ?? [];
  return runs.some((run) => {
    const words = run.trim().split(/\s+|(?=\+)/);
    return words.some((_, from) =>
      words
        .slice(from)
        .some((_, more) => headerIssue(words.slice(from, from + more + 1).join(' ')) === 'phone'),
    );
  });
}

/**
 * The name of a profile, trimmed. Every workspace that uses the profile reads it, so it is one line
 * of visible signs and no address or number of anybody's.
 */
function checkName(errors: unknown, raw: string): string {
  const name = raw.trim();
  if (name === '') return invalid(errors, 'name', 'required');
  if ([...name].length > MAX_NAME) return invalid(errors, 'name', 'too_long');
  if (UNSEEN.test(name)) return invalid(errors, 'name', 'invalid_character');
  const issue = headerIssue(name);
  if (issue === 'email' || issue === 'url' || issue === 'phone') {
    return invalid(errors, 'name', issue);
  }
  if (holdsPhone(name)) return invalid(errors, 'name', 'phone');
  return name;
}

const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);
const iso = (value: string | Date): string => new Date(value).toISOString();

// ---- pages ----

/** The cursor: the last row's id, and in the list of offers its time to the microsecond. */
const cursorOf = (parts: string[]): string =>
  Buffer.from(JSON.stringify(parts), 'utf8').toString('base64url');

const TIME = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
/** True when the time exists (no month 13, no 30 February), so that the query can read it. */
function isTime(text: string): boolean {
  if (!TIME.test(text)) return false;
  const ms = text.slice(0, 23);
  const at = new Date(`${ms}Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 23) === ms;
}

/** The parts of a cursor of this list; a cursor is the caller's text. */
function readCursor(
  errors: unknown,
  cursor: string | undefined,
  parts: ((text: string) => boolean)[],
): (string | null)[] {
  if (cursor === undefined) return parts.map(() => null);
  try {
    const read: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(read) &&
      read.length === parts.length &&
      parts.every((good, i) => typeof read[i] === 'string' && good(read[i]))
    ) {
      return read;
    }
  } catch {
    // Falls through to the refusal below.
  }
  return invalid(errors, 'cursor', 'invalid_cursor');
}
const isId = (text: string): boolean => UUID.test(text);

// ---- templates ----

/**
 * The newest published version of each template of the keys, by key, as people see it with no other
 * layer beside it: in the neutral words. A draft is never read. Never called inside a transaction:
 * the layers are read on a connection of the same small pool, and callers that each hold one while
 * they wait for the lock of the shelf would leave none.
 */
async function publishedTemplates(keys: string[]): Promise<Map<string, PublishedTemplate>> {
  if (keys.length === 0) return new Map();
  const newest = await authDb('admin').query<{ key: string; id: string; version: number }>(
    `select t.key, t.id::text as id, max(v.version)::int as version
       from platform.templates t join platform.template_versions v on v.template_id = t.id
      where t.key = any($1::text[]) and v.status = 'published'
      group by t.key, t.id`,
    [[...new Set(keys)]],
  );
  const pins = newest.map(({ id, version }) => ({ templateId: id, version }));
  // One query for all of them; each is then composed by itself, since they are no company's list.
  await layerRefsOf(pins, { role: 'admin' });
  const found = new Map<string, PublishedTemplate>();
  for (const [i, pin] of pins.entries()) {
    const [layer] = await layersOf([pin], { role: 'admin' });
    const key = newest[i]?.key;
    if (layer && key !== undefined) found.set(key, { key, doc: parseConfigDoc(layer.doc) });
  }
  return found;
}

// ---- offers ----

type OfferState = 'offered' | 'published' | 'rejected' | 'withdrawn';
type RejectReason = 'not_a_known_system' | 'looks_like_data' | 'duplicate' | 'wrong_mapping';
type OfferRow = {
  id: string;
  state: OfferState;
  offered_at: string | Date;
  offered_key: string;
  reviewed_at: string | Date | null;
  reason: RejectReason | null;
  profile_id: string | null;
  signatures: string[];
  body: unknown;
  unfamiliar: string[];
};
// The workspace and the person who offered are not read at all.
const OFFER = `select id::text as id, state, offered_at,
    to_char(offered_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as offered_key,
    reviewed_at, reason, profile_id::text as profile_id, signatures, body::text as body, unfamiliar
  from platform.intake_profile_offers`;
/** A row without `offered_by` is a remembered withdrawal and no offer (migration 4030). */
const IS_OFFER = 'offered_by is not null';
/**
 * A page of the offers of one state, oldest first: state, time and id of the cursor, how many. The
 * order names the column of the table: `id` alone would be the text of the answer, which the index
 * of migration 4034 does not hold.
 */
export const OFFERS_PAGE = `${OFFER} o
  where ${IS_OFFER} and state = $1
    and ($2::text is null or (o.offered_at, o.id) > ($2::text::timestamptz, $3::text::uuid))
  order by o.offered_at, o.id
  limit $4`;

/** The body of a row when it is there and in the format, else null. */
function readable(stored: unknown): LearnedBody | null {
  if (stored === null) return null;
  const read = readLearnedBody(json(stored));
  return read.ok ? read.body : null;
}

/** What the rows show of themselves, in their order. */
async function offersOut(rows: OfferRow[]) {
  const bodies = rows.map((row) => readable(row.body));
  const templates = await publishedTemplates(
    bodies.flatMap((body) => (body ? [body.template] : [])),
  );
  return rows.map((row, i) => {
    const body = bodies[i] ?? null;
    const doc = (body && templates.get(body.template)?.doc) ?? null;
    const headers = headersToConfirm(row.unfamiliar, body, doc);
    return {
      body,
      headers,
      out: {
        id: row.id,
        state: row.state,
        offeredAt: iso(row.offered_at),
        reviewedAt: row.reviewed_at === null ? null : iso(row.reviewed_at),
        reason: row.reason,
        profileId: row.profile_id,
        template: body?.template ?? null,
        tables: body?.tables.length ?? null,
        unfamiliar: headers.length,
      },
    };
  });
}

export const intakeProfilesOffers = impl.staff.intakeProfiles.offers.handler(
  async ({ input, errors }) => {
    const [at, id] = readCursor(errors, input.cursor, [isTime, isId]);
    const db = authDb('admin');
    const rows = await db.query<OfferRow>(OFFERS_PAGE, [
      input.state ?? 'offered',
      at,
      id,
      PAGE + 1,
    ]);
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    return {
      rows: (await offersOut(page)).map(({ out }) => out),
      nextCursor: rows.length > PAGE && last ? cursorOf([last.offered_key, last.id]) : null,
    };
  },
);

export const intakeProfilesOffer = impl.staff.intakeProfiles.offer.handler(
  async ({ input, errors }) => {
    checkId(errors, 'offerId', input.offerId);
    const db = authDb('admin');
    const rows = await db.query<OfferRow>(`${OFFER} where ${IS_OFFER} and id = $1::uuid`, [
      input.offerId,
    ]);
    const [row] = rows;
    const [offer] = await offersOut(rows);
    if (!row || !offer) return notFound(errors);
    // The same question a workspace asks, so staff see what it would be answered.
    const profiles = await db.query<{ id: string; name: string; version: number; body: unknown }>(
      `select id::text as id, name, version, body::text as body
         from platform_api.intake_profiles_by_signature($1::text[])`,
      [row.signatures],
    );
    const shown = offer.headers.filter((header) => listedIssue(header) === null);
    return {
      ...offer.out,
      body: offer.body,
      readable: offer.body !== null,
      unfamiliar: shown,
      hidden: offer.headers.length - shown.length,
      profiles: profiles.map(({ body, ...profile }) => ({ ...profile, body: readable(body) })),
    };
  },
);

// ---- the four changes ----

/** One change of the shelf: a transaction that holds its lock before it reads anything. */
const changeShelf = <T>(change: (tx: SqlRunner) => Promise<T>): Promise<T> =>
  authDb('admin').transaction(async (tx) => {
    await tx.query('select platform.intake_profiles_lock()');
    return change(tx);
  });

/** The offer, locked; refused when nobody has it or it is no longer open. */
async function openOffer(tx: SqlRunner, errors: unknown, id: string): Promise<OfferRow> {
  const [offer] = await tx.query<OfferRow>(
    `${OFFER} where ${IS_OFFER} and id = $1::uuid for update`,
    [id],
  );
  if (!offer) return notFound(errors);
  if (offer.state !== 'offered') conflict(errors, 'offer_not_open');
  return offer;
}

type ProfileState = 'published' | 'retired' | 'withdrawn';
type ProfileRow = {
  id: string;
  name: string;
  version: number;
  state: ProfileState;
  signatures: string[];
  body: unknown;
  published_at: string | Date;
  updated_at: string | Date;
};
const PROFILE = `select id::text as id, name, version, state, signatures, body::text as body,
    published_at, updated_at
  from platform.intake_profiles`;

/** The profile, locked; refused when nobody has it. */
async function lockedProfile(tx: SqlRunner, errors: unknown, id: string): Promise<ProfileRow> {
  const [profile] = await tx.query<ProfileRow>(`${PROFILE} where id = $1::uuid for update`, [id]);
  return profile ?? notFound(errors);
}

export const intakeProfilesPublish = impl.staff.intakeProfiles.publish.handler(
  async ({ input, context, errors }) => {
    checkId(errors, 'offerId', input.offerId);
    if (input.profileId !== undefined) checkId(errors, 'profileId', input.profileId);
    else if (input.replace) invalid(errors, 'replace', 'profile_required');
    // An offer that only joins a profile leaves its name as it is and may say none; one that is
    // given is checked all the same, because the staff audit keeps the input.
    const joinsOnly = input.profileId !== undefined && !input.replace;
    const name = joinsOnly && input.name.trim() === '' ? null : checkName(errors, input.name);
    const { staffId } = context.staff;

    // Before the transaction (`publishedTemplates`). The body of an open offer never changes, and
    // one that is gone or decided is refused below.
    const [named] = await authDb('admin').query<{ template: string | null }>(
      `select body ->> 'template' as template from platform.intake_profile_offers
        where id = $1::uuid`,
      [input.offerId],
    );
    const templates = await publishedTemplates(named?.template ? [named.template] : []);

    return changeShelf(async (tx) => {
      const offer = await openOffer(tx, errors, input.offerId);
      const stored = json(offer.body);
      const key = (stored as { template?: unknown }).template;
      const checked = checkPublish({
        offer: { body: stored, signatures: offer.signatures, unfamiliar: offer.unfamiliar },
        template: templates.get(String(key)) ?? null,
        confirmHeaders: input.confirmHeaders,
      });
      if (!checked.ok) return refuse(errors, checked.issues);
      const text = JSON.stringify(checked.body);

      let profile: { id: string; version: number };
      if (input.profileId === undefined) {
        profile = { id: newId(), version: 1 };
        await tx.query(
          `insert into platform.intake_profiles
             (id, name, version, state, signatures, body, published_by, published_at, updated_at)
           values ($1::uuid, $2, 1, 'published', $3::text[], $4::text::jsonb, $5::uuid, now(), now())`,
          [profile.id, name, offer.signatures, text, staffId],
        );
      } else {
        const joined = await lockedProfile(tx, errors, input.profileId);
        if (joined.state !== 'published') conflict(errors, 'profile_not_published');
        if (!joined.signatures.some((signature) => offer.signatures.includes(signature))) {
          invalid(errors, 'profileId', 'no_shared_signature');
        }
        profile = { id: joined.id, version: joined.version };
        if (input.replace) {
          profile.version += 1;
          await tx.query(
            `update platform.intake_profiles
                set name = $2, version = $3, signatures = $4::text[], body = $5::text::jsonb,
                    published_by = $6::uuid, published_at = now(), updated_at = now()
              where id = $1::uuid`,
            [profile.id, name, profile.version, offer.signatures, text, staffId],
          );
        }
      }
      await tx.query(
        `update platform.intake_profile_offers
            set state = 'published', profile_id = $2::uuid, reviewed_by = $3::uuid,
                reviewed_at = now()
          where id = $1::uuid`,
        [offer.id, profile.id, staffId],
      );
      const answer = { profileId: profile.id, version: profile.version };
      await context.audit.record(tx, { target: `intakeOffer:${offer.id}`, detail: answer });
      return answer;
    });
  },
);

export const intakeProfilesReject = impl.staff.intakeProfiles.reject.handler(
  async ({ input, context, errors }) => {
    checkId(errors, 'offerId', input.offerId);
    await changeShelf(async (tx) => {
      const offer = await openOffer(tx, errors, input.offerId);
      await tx.query(
        `update platform.intake_profile_offers
            set state = 'rejected', reason = $2, body = null, unfamiliar = '{}',
                reviewed_by = $3::uuid, reviewed_at = now()
          where id = $1::uuid`,
        [offer.id, input.reason, context.staff.staffId],
      );
      await context.audit.record(tx, {
        target: `intakeOffer:${offer.id}`,
        detail: { state: 'rejected', reason: input.reason },
      });
    });
    return {};
  },
);

export const intakeProfilesRename = impl.staff.intakeProfiles.rename.handler(
  async ({ input, context, errors }) => {
    checkId(errors, 'profileId', input.profileId);
    const name = checkName(errors, input.name);
    return changeShelf(async (tx) => {
      // In every state: a workspace still reads the name beside its offer when the profile is gone.
      const { id, version, state } = await lockedProfile(tx, errors, input.profileId);
      await tx.query(
        'update platform.intake_profiles set name = $2, updated_at = now() where id = $1::uuid',
        [id, name],
      );
      await context.audit.record(tx, {
        target: `intakeProfile:${id}`,
        detail: { version, state },
      });
      return { profileId: id, name };
    });
  },
);

export const intakeProfilesRetire = impl.staff.intakeProfiles.retire.handler(
  async ({ input, context, errors }) => {
    checkId(errors, 'profileId', input.profileId);
    return changeShelf(async (tx) => {
      const { id, version, state } = await lockedProfile(tx, errors, input.profileId);
      if (state !== 'published') conflict(errors, 'profile_not_published');
      // The text stays until the offer it came from is withdrawn (L9).
      await tx.query(
        `update platform.intake_profiles set state = 'retired', updated_at = now()
          where id = $1::uuid`,
        [id],
      );
      await context.audit.record(tx, {
        target: `intakeProfile:${id}`,
        detail: { version, state: 'retired' },
      });
      return { profileId: id };
    });
  },
);

// ---- profiles ----

const profileOut = (row: ProfileRow, body: LearnedBody | null) => ({
  id: row.id,
  name: row.name,
  version: row.version,
  state: row.state,
  publishedAt: iso(row.published_at),
  updatedAt: iso(row.updated_at),
  tables: body?.tables.length ?? null,
});

export const intakeProfilesList = impl.staff.intakeProfiles.list.handler(
  async ({ input, errors }) => {
    // By id, which holds the time the profile was made: a replace does not move a row between pages.
    const [after] = readCursor(errors, input.cursor, [isId]);
    const rows = await authDb('admin').query<ProfileRow>(
      `${PROFILE}
        where ($1::text is null or state = $1::text) and ($2::text is null or id > $2::text::uuid)
        order by id
        limit $3`,
      [input.state ?? null, after, PAGE + 1],
    );
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    return {
      rows: page.map((row) => profileOut(row, readable(row.body))),
      nextCursor: rows.length > PAGE && last ? cursorOf([last.id]) : null,
    };
  },
);

export const intakeProfilesGet = impl.staff.intakeProfiles.get.handler(
  async ({ input, errors }) => {
    checkId(errors, 'profileId', input.profileId);
    const [row] = await authDb('admin').query<ProfileRow>(`${PROFILE} where id = $1::uuid`, [
      input.profileId,
    ]);
    if (!row) return notFound(errors);
    const body = readable(row.body);
    return { ...profileOut(row, body), signatures: row.signatures, body };
  },
);
