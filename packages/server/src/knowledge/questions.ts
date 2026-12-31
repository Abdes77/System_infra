// The questions the platform still has about the business (docs/design/part-45.md section 6;
// Q45.1108, Q45.1111): rows of `tenant.knowledge_questions`, one per question whoever asks. What the
// website does not say, or its pages say in two ways, is asked once, answered by the tenant, and used:
// an answer is a value of the profile or a fact, both of the origin `answer`, which no reading of the
// web replaces (`mayReplace` of ./profile.ts, `edited_by` of ./items.ts).
//
// Who writes the rows: whoever asks, inside its own change (`askTenant`; the end of a reading with
// `askAfterReading`), the change that takes a public page back (`withoutTakenBack`), and the person
// who answers (`answerQuestion`).
//
// Locks: every writer takes the tenant's question lock first (`lockQuestions`), so two of them never
// wait for each other's rows. It comes after the knowledge lock and before the profile's row in the
// order at the head of ./profile.ts. The profile is only read here, never locked.
//
// An answer for the profile is two changes, because `saveProfile` is one of its own: the value first,
// the question second. The second looks at what the profile holds by then, so a question is
// `answered` only with the value that stands there: of two answers at once the one that was replaced
// is a conflict, whichever closes first. A run cut off between the two leaves the question open, and
// the same answer given again only closes it.
//
// Audit rows and events carry the id, the key and the state of a question, never an answer or a choice.
import {
  type Actor,
  commitChange,
  type OutboxEvent,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  writeAuditEntry,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  cleanText,
  type FoundFieldName,
  givenByPages,
  type KnowledgeCategory,
  mergeProfile,
  type PageFound,
  parseProfileValue,
  sameAnswer,
  saysAll,
} from '@erp/knowledge';
import { sameValue } from '@erp/settings-registry';
import { storedBytes } from './brand.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from './errors.ts';
import {
  activeItemCount,
  KNOWLEDGE_ITEM_CHANGED,
  lockActiveItems,
  MAX_ACTIVE_ITEMS,
  MAX_ITEM_CONTENT,
} from './items.ts';
import {
  type ProfileInput,
  profileOf,
  readProfile,
  type StoredFields,
  saveProfile,
} from './profile.ts';
import { questionText } from './text.ts';

/** The topic of every change of a question; its payload is `{ id, key, state }`. */
export const KNOWLEDGE_QUESTION_CHANGED = 'knowledge.question.changed';

/** Every question there is, in the order of asking: the legal details first. */
export const QUESTION_KEYS = [
  'profile.legalName',
  'profile.registerNumber',
  'profile.vatNumber',
  'profile.address',
  'profile.email',
  'profile.phone',
  'profile.names',
  'profile.hours',
  'fact.services',
  'fact.service_area',
  'fact.pricing',
  'fact.licenses',
  'fact.differentiators',
] as const satisfies readonly (`profile.${FoundFieldName}` | `fact.${KnowledgeCategory}`)[];
export type QuestionKey = (typeof QUESTION_KEYS)[number];
export type QuestionState = 'open' | 'answered' | 'skipped';

export interface AskFor {
  key: QuestionKey;
  /** The module that asks, such as `profile` or `site`: 1 to 64 characters. */
  askedFor: string;
  /** The values pages gave, each in the form of the answer; one the answer could not be is left out. */
  choices?: readonly unknown[];
}
export interface KnowledgeQuestion {
  id: string;
  key: QuestionKey;
  askedFor: string;
  state: QuestionState;
  choices: unknown[];
  version: number;
  /** When a person answered or said that it does not apply. */
  answeredAt: Date | null;
}

/** The most questions given out at once. */
export const MAX_QUESTIONS_AT_ONCE = 5;
const MAX_CHOICES = 5;
/** The check `knowledge_questions_choices_size`. */
const MAX_CHOICES_BYTES = 16_384;
const MAX_ASKED_FOR = 64;
/** What a reading asks as. */
const PROFILE_ASKS = 'profile';
/** The legal details a reading asks for when no page gave them. */
const LEGAL_DETAILS: readonly QuestionKey[] = [
  'profile.legalName',
  'profile.registerNumber',
  'profile.address',
  'profile.email',
];

const isKey = (key: unknown): key is QuestionKey =>
  (QUESTION_KEYS as readonly unknown[]).includes(key);

type After<K, Start extends string> = K extends `${Start}.${infer Name}` ? Name : never;
type FieldAsked = After<QuestionKey, 'profile'>;
type CategoryAsked = After<QuestionKey, 'fact'>;
/** What a question is about: a field of the profile, or the facts of a category. */
type About = { field: FieldAsked } | { category: CategoryAsked };
function aboutOf(key: QuestionKey): About {
  const name = key.slice(key.indexOf('.') + 1);
  return key.startsWith('profile.')
    ? { field: name as FieldAsked }
    : { category: name as CategoryAsked };
}

// ---------- the rows ----------

type Row = {
  id: string;
  key: QuestionKey;
  asked_for: string;
  state: QuestionState;
  choices: unknown[] | null;
  answered_at: Date | null;
  version: number;
};
const COLUMNS = 'id::text, key, asked_for, state, choices, answered_at, version';

const toQuestion = (row: Row): KnowledgeQuestion => ({
  id: row.id,
  key: row.key,
  askedFor: row.asked_for,
  state: row.state,
  choices: row.choices ?? [],
  version: Number(row.version),
  answeredAt: row.answered_at,
});

/** The tenant's questions in the order of asking; a key this build does not know is not given. */
async function readRows(
  tx: TenantReadTx | TenantWriteTx,
  only: 'open' | 'all' = 'all',
): Promise<Row[]> {
  const rows = await tx.query<Row>(
    `select ${COLUMNS} from tenant.knowledge_questions
      where tenant_id = $1::uuid and ($2::boolean or state = 'open')`,
    [tx.tenantId, only === 'all'],
  );
  return rows
    .filter(({ key }) => isKey(key))
    .sort((a, b) => QUESTION_KEYS.indexOf(a.key) - QUESTION_KEYS.indexOf(b.key));
}

/** One question of the tenant; `KnowledgeNotFoundError` when it has none of that id. */
async function readRow(tx: TenantReadTx | TenantWriteTx, id: string): Promise<Row> {
  const [row] = await tx.query<Row>(
    `select ${COLUMNS} from tenant.knowledge_questions where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  if (row === undefined || !isKey(row.key)) throw new KnowledgeNotFoundError();
  return { ...row, version: Number(row.version) };
}

/** Takes the tenant's question lock for the rest of the change (see the head of this file). */
export async function lockQuestions(tx: TenantWriteTx): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtext($1::uuid::text || ':knowledge_questions'))`,
    [tx.tenantId],
  );
}

/** The fields as the profile stores them: a cleared one is there, with a null value. */
async function storedFields(tx: TenantWriteTx): Promise<StoredFields> {
  const [row] = await tx.query<{ fields: StoredFields }>(
    'select fields from tenant.knowledge_profile where tenant_id = $1::uuid',
    [tx.tenantId],
  );
  return row?.fields ?? {};
}
const originOf = (fields: StoredFields, field: FieldAsked): unknown =>
  (fields[field] as { from?: unknown } | null | undefined)?.from;

/** What became of a question, as its audit row and its event have it. */
type Changed = { id: string; key: QuestionKey; state: QuestionState };
const changedOf = ({ id, key, state }: Changed): Changed => ({ id, key, state });
const eventOf = (question: Changed): OutboxEvent => ({
  topic: KNOWLEDGE_QUESTION_CHANGED,
  payload: changedOf(question),
});

/** One audit row for the questions a change of something else opened, changed or closed. */
async function recorded(
  tx: TenantWriteTx,
  actor: Actor,
  action: string,
  changed: readonly Changed[],
): Promise<OutboxEvent[]> {
  if (changed.length === 0) return [];
  await writeAuditEntry(tx, {
    actor,
    action,
    object: { kind: 'knowledge_questions', id: tx.tenantId },
    detail: { questions: changed.map(changedOf) },
  });
  return changed.map(eventOf);
}

/** Writes an open question's choices, or closes it without a person's word. */
async function rewrite(
  tx: TenantWriteTx,
  row: Row,
  state: 'open' | 'skipped',
  choices: readonly unknown[] | null,
  askedFor = row.asked_for,
): Promise<Changed> {
  await tx.query(
    `update tenant.knowledge_questions
        set state = $3, choices = $4::jsonb, asked_for = $5, answer = null, answered_at = null,
            answered_by = null, version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, row.id, state, choices === null ? null : JSON.stringify(choices), askedFor],
  );
  return { id: row.id, key: row.key, state };
}

// ---------- values ----------

/** Half of a character pair, which the database refuses in JSON. */
const HALF_PAIR = /\p{Surrogate}/gu;

/** The answer in the form it is kept in; undefined when it is none to this question. */
function answerOf(key: QuestionKey, value: unknown): unknown {
  const about = aboutOf(key);
  if ('field' in about) {
    const parsed = parseProfileValue(about.field, value);
    return parsed.ok ? parsed.value : undefined;
  }
  const text = typeof value === 'string' ? cleanText(value).replaceAll(HALF_PAIR, '\ufffd') : '';
  return text !== '' && [...text].length <= MAX_ITEM_CONTENT ? text : undefined;
}

/** Whether two answers to a question say the same. */
function same(key: QuestionKey, a: unknown, b: unknown): boolean {
  const about = aboutOf(key);
  return sameValue(a, b) || ('field' in about && sameAnswer(about.field, a, b));
}

/** Whether the choice `there` says all that `choice` does. A fuller address is a choice of its own. */
function covers(key: QuestionKey, there: unknown, choice: unknown): boolean {
  const about = aboutOf(key);
  return sameValue(there, choice) || ('field' in about && saysAll(about.field, there, choice));
}

/** The different ones of the values, at most five and what the row takes; null when none is left. */
function choicesOf(key: QuestionKey, values: readonly unknown[] = []): unknown[] | null {
  const out: unknown[] = [];
  for (const value of values) {
    if (out.length === MAX_CHOICES) break;
    const choice = answerOf(key, value);
    if (choice === undefined || out.some((there) => covers(key, there, choice))) continue;
    out.push(choice);
  }
  while (storedBytes(out) > MAX_CHOICES_BYTES) out.pop();
  return out.length === 0 ? null : out;
}

/** Whether the choices are those of before, in whatever order and writing. */
function sameChoices(key: QuestionKey, a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((one) => b.some((other) => same(key, one, other)));
}

// ---------- asking ----------

/**
 * Whether a closed question is asked again: only one about the profile that was skipped. A person who
 * said "does not apply" is asked when pages now give other choices; a question that closed by itself
 * was never answered, so it may also come back without any.
 */
function asksAgain(row: Row, choices: unknown[] | null): boolean {
  if (row.state !== 'skipped' || !('field' in aboutOf(row.key))) return false;
  if (choices === null) return row.answered_at === null;
  return !sameChoices(row.key, choices, row.choices ?? []);
}

function checkedAsks(asks: readonly AskFor[]): Map<QuestionKey, AskFor> {
  const out = new Map<QuestionKey, AskFor>();
  for (const ask of asks) {
    if (!isKey(ask?.key)) throw new TypeError('askTenant: a key that is no question');
    const { askedFor } = ask;
    const length = typeof askedFor === 'string' ? [...askedFor].length : 0;
    if (length < 1 || length > MAX_ASKED_FOR) {
      throw new TypeError('askTenant: askedFor needs 1 to 64 characters');
    }
    // Asked twice in one call: the one with choices says more.
    if (out.get(ask.key)?.choices === undefined) out.set(ask.key, ask);
  }
  return out;
}

/** `askTenant`, with what changed. The caller holds the question lock. */
async function ask(
  tx: TenantWriteTx,
  asks: ReadonlyMap<QuestionKey, AskFor>,
): Promise<{ open: string[]; changed: Changed[] }> {
  const rows = new Map((await readRows(tx)).map((row) => [row.key, row]));
  const fields = await storedFields(tx);
  const categories = [...asks.keys()].map(aboutOf).flatMap((a) => ('field' in a ? [] : a.category));
  const told = new Set(
    categories.length === 0
      ? []
      : (
          await tx.query<{ category: string }>(
            `select distinct category from tenant.knowledge_items
              where tenant_id = $1::uuid and archived_at is null and category = any($2::text[])`,
            [tx.tenantId, categories],
          )
        ).map(({ category }) => category),
  );
  /** A person gave or cleared the field, or the category has a fact. */
  const isKnown = (about: About): boolean =>
    'field' in about
      ? ['person', 'answer'].includes(originOf(fields, about.field) as string)
      : told.has(about.category);

  const open: string[] = [];
  const changed: Changed[] = [];
  for (const key of QUESTION_KEYS) {
    const asked = asks.get(key);
    if (asked === undefined) continue;
    const row = rows.get(key);
    if (isKnown(aboutOf(key))) {
      if (row?.state === 'open') open.push(row.id);
      continue;
    }
    const choices = choicesOf(key, asked.choices);
    const id = row?.id ?? newId();
    if (row === undefined) {
      await tx.query(
        `insert into tenant.knowledge_questions (tenant_id, id, key, asked_for, choices)
         values ($1::uuid, $2::uuid, $3, $4, $5::jsonb)`,
        [tx.tenantId, id, key, asked.askedFor, choices === null ? null : JSON.stringify(choices)],
      );
      changed.push({ id, key, state: 'open' });
    } else if (row.state === 'open') {
      // Who asks without choices knows of none: those that are there stay.
      if (choices !== null && !sameValue(choices, row.choices)) {
        changed.push(await rewrite(tx, row, 'open', choices));
      }
    } else if (asksAgain(row, choices)) {
      changed.push(await rewrite(tx, row, 'open', choices, asked.askedFor));
    } else continue;
    open.push(id);
  }
  return { open, changed };
}

/**
 * Asks the tenant, inside the caller's change, whose audit row and event name the keys. Safe to
 * repeat: a question is there once, and an open one gets the new choices. Nothing opens for a field of
 * the profile that a person or an answer gave or cleared, for a category that has an active fact, nor
 * for a question that was answered or skipped (but see `asksAgain`). Resolves to the ids of the asked
 * questions that are open now, in the order of `QUESTION_KEYS`. An unknown key is a `TypeError`.
 *
 * It takes the question lock: call it after every lock of the order at the head of ./profile.ts but
 * the profile's row, and with that one not held.
 */
export async function askTenant(tx: TenantWriteTx, keys: readonly AskFor[]): Promise<string[]> {
  const asks = checkedAsks(keys);
  await lockQuestions(tx);
  return (await ask(tx, asks)).open;
}

/**
 * Asks what a reading leaves open, in the change that ends it, and closes what it settled; resolves to
 * the events that change has to give out. `found` is what the pages of all confirmed sources say.
 * Asked, once the tenant has a confirmed website: the fields pages differ about, with the profile's
 * own value as the first choice and what most pages say next, and the legal details the profile does
 * not have. Closed as `skipped`: a question with choices once the pages agree on the value the
 * profile has, one this function asked without choices once the profile has a value, and any about a
 * field a person has written or cleared since, whose answer nobody would take.
 */
export async function askAfterReading(
  tx: TenantWriteTx,
  actor: Actor,
  { found, hasWebsite }: { found: readonly PageFound[]; hasWebsite: boolean },
): Promise<OutboxEvent[]> {
  await lockQuestions(tx);
  const stored = await storedFields(tx);
  const profile = profileOf(stored);
  // Joined with no profile, every field shows what the pages say, also one a person has given.
  const said = mergeProfile({}, found);
  /** The values of each field that pages differ about, the profile's own first. */
  const differ = new Map<string, readonly unknown[]>();
  for (const { field, values } of said.questions) {
    const own = profile[field]?.value;
    const given = values.map(({ value }) => value);
    // Pages that only leave out different parts of the profile's address ask nothing.
    if (own !== undefined && given.every((value) => saysAll(field, own, value))) continue;
    differ.set(`profile.${field}`, own === undefined ? given : [own, ...given]);
  }

  const closed: Changed[] = [];
  for (const row of await readRows(tx, 'open')) {
    const about = aboutOf(row.key);
    if (!('field' in about)) continue;
    const own = profile[about.field]?.value;
    const agreed = said.fields[about.field]?.value;
    const answered =
      row.choices === null
        ? row.asked_for === PROFILE_ASKS && own !== undefined
        : own !== undefined && agreed !== undefined && sameAnswer(about.field, own, agreed);
    const byPerson = originOf(stored, about.field) === 'person';
    if (byPerson || (answered && !differ.has(row.key)))
      closed.push(await rewrite(tx, row, 'skipped', row.choices));
  }

  const asks = new Map<QuestionKey, AskFor>();
  for (const key of hasWebsite ? QUESTION_KEYS : []) {
    const about = aboutOf(key);
    if (!('field' in about)) continue;
    const choices = differ.get(key);
    if (choices !== undefined) {
      asks.set(key, { key, askedFor: PROFILE_ASKS, choices });
    } else if (profile[about.field] === undefined && LEGAL_DETAILS.includes(key)) {
      asks.set(key, { key, askedFor: PROFILE_ASKS });
    }
  }
  const { changed } = await ask(tx, asks);
  return recorded(tx, actor, 'knowledge.questions.ask', [...closed, ...changed]);
}

/**
 * Takes out of the choices of the open questions what only a public page gave that is taken back: a
 * choice stays that a page still standing (`found`) gives or that the profile holds. With fewer than
 * two left the question closes, or, for a legal detail the profile no longer has, stays open without
 * choices. The caller holds the question lock and has changed the profile. Resolves to the events its
 * change has to give out.
 */
export async function withoutTakenBack(
  tx: TenantWriteTx,
  actor: Actor,
  found: readonly PageFound[],
): Promise<OutboxEvent[]> {
  const profile = profileOf(await storedFields(tx));
  const changed: Changed[] = [];
  for (const row of await readRows(tx, 'open')) {
    const about = aboutOf(row.key);
    if (!('field' in about) || row.choices === null) continue;
    const { field } = about;
    const own = profile[field]?.value;
    const given = givenByPages(field, row.choices, found);
    const left = row.choices.filter(
      (choice) => given.includes(choice) || (own !== undefined && saysAll(field, own, choice)),
    );
    if (left.length === row.choices.length) continue;
    const choices = choicesOf(row.key, own === undefined ? left : [own, ...left]);
    if (choices !== null && choices.length > 1) {
      changed.push(await rewrite(tx, row, 'open', choices));
    } else if (own === undefined && LEGAL_DETAILS.includes(row.key)) {
      changed.push(await rewrite(tx, row, 'open', null));
    } else changed.push(await rewrite(tx, row, 'skipped', choices));
  }
  return recorded(tx, actor, 'knowledge.questions.take_back', changed);
}

// ---------- read ----------

/** The open questions, the first ones in the order of asking (at most five), and how many are open. */
export async function listQuestions(
  db: TenantDb,
  options: { limit?: number } = {},
): Promise<{ questions: KnowledgeQuestion[]; open: number }> {
  const asked = Math.floor(Number(options.limit ?? MAX_QUESTIONS_AT_ONCE));
  const limit = Math.min(Math.max(asked || 1, 1), MAX_QUESTIONS_AT_ONCE);
  const rows = await db.read((tx) => readRows(tx, 'open'));
  return { questions: rows.slice(0, limit).map(toQuestion), open: rows.length };
}

// ---------- answer ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refuse = (code: string): never => {
  throw new ValidationError([{ path: 'answer', code }]);
};

/** Takes the question lock and reads the question, at the version the person saw. */
async function holdAt(tx: TenantWriteTx, id: string, expectedVersion: number): Promise<Row> {
  await lockQuestions(tx);
  const row = await readRow(tx, id);
  if (row.version !== expectedVersion) throw new KnowledgeConflictError();
  return row;
}

/** What a person's word makes of a question. */
interface Closing {
  state: 'answered' | 'skipped';
  /** What is stored; null for `skipped`. */
  answer: unknown;
  /** Whether the person's word was taken; false: the question closes, and the call is a conflict. */
  taken: boolean;
}

/** The change that closes a question. `decide` runs under the locks and may refuse; then `write`. */
async function closeQuestion(
  db: TenantDb,
  actor: Actor,
  id: string,
  decide: (tx: TenantWriteTx) => Promise<Closing>,
  write: (tx: TenantWriteTx) => Promise<OutboxEvent[]> = async () => [],
): Promise<KnowledgeQuestion> {
  let closing: Closing = { state: 'skipped', answer: null, taken: false };
  let events: OutboxEvent[] = [];
  const question = await commitChange(db, {
    actor,
    action: 'knowledge.question.answer',
    object: { kind: 'knowledge_question', id },
    authorize: async () => {},
    validate: async (tx) => {
      closing = await decide(tx);
    },
    apply: async (tx) => {
      events = await write(tx);
      const { state, answer, taken } = closing;
      const [row] = await tx.query<Row>(
        `update tenant.knowledge_questions
            set state = $3, answer = $4::jsonb, answered_at = case when $5::boolean then now() end,
                answered_by = case when $5::boolean then $6::uuid end,
                version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
        [
          tx.tenantId,
          id,
          state,
          state === 'answered' ? JSON.stringify(answer) : null,
          taken,
          actor.userId,
        ],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return toQuestion(row);
    },
    audit: ({ key, state }) => ({ key, state }),
    events: (row) => [eventOf(row), ...events],
  });
  if (!closing.taken) throw new KnowledgeConflictError();
  return question;
}

/** The answer to a question about a field of the profile: the value first, then the question. */
async function answerField(
  db: TenantDb,
  actor: Actor,
  { id, version }: Row,
  field: FieldAsked,
  given: unknown,
): Promise<KnowledgeQuestion> {
  const parsed = parseProfileValue(field, given);
  if (!parsed.ok) return refuse(parsed.code);
  const { value } = parsed;
  await saveProfile(db, actor, { [field]: { value, from: 'answer' } } as ProfileInput, {
    first: async (tx) => {
      await holdAt(tx, id, version);
    },
  });
  // What `saveProfile` names in `kept` is a field of a person's: it is seen here, as is one written
  // after the value was saved.
  return closeQuestion(db, actor, id, async (tx) => {
    await lockQuestions(tx);
    const now = await readRow(tx, id);
    const fields = await storedFields(tx);
    const stored = (fields[field] as { value?: unknown } | undefined)?.value;
    const byPerson = originOf(fields, field) === 'person';
    // Somebody else closed it, or answered after this answer: nothing of theirs is changed.
    const closed = now.version !== version && now.state !== 'open';
    if (byPerson && !closed) return { state: 'skipped', answer: null, taken: false };
    const stands = originOf(fields, field) === 'answer' && sameValue(stored, value);
    // A question that closed by itself meanwhile (`answered_at` is null) takes the answer.
    if (!stands || (closed && now.answered_at !== null)) throw new KnowledgeConflictError();
    return { state: 'answered', answer: value, taken: true };
  });
}

/** The fact that holds the answer to a question; undefined when it was never answered. */
async function answerFact(
  tx: TenantWriteTx,
  key: QuestionKey,
): Promise<{ id: string; archived: boolean } | undefined> {
  const [fact] = await tx.query<{ id: string; archived: boolean }>(
    `select id::text, archived_at is not null as archived from tenant.knowledge_items
      where tenant_id = $1::uuid and origin = 'answer' and key = $2
      order by created_at, id limit 1 for update`,
    [tx.tenantId, `answer:${key}`],
  );
  return fact;
}

/** The audit row and the event of a fact that a question's change wrote. */
async function factWritten(
  tx: TenantWriteTx,
  actor: Actor,
  action: string,
  id: string,
  detail: Record<string, string | boolean | string[]>,
): Promise<OutboxEvent[]> {
  await writeAuditEntry(tx, { actor, action, object: { kind: 'knowledge_item', id }, detail });
  return [{ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id } }];
}

/**
 * The answer to a question about facts: one fact and its question in one change. Answered again, the
 * same fact gets the new text; its title, category and audience stay as a person may have set them.
 */
function answerCategory(
  db: TenantDb,
  actor: Actor,
  { id, version, key }: Row,
  category: CategoryAsked,
  given: unknown,
): Promise<KnowledgeQuestion> {
  const content = answerOf(key, given);
  if (typeof content !== 'string') return refuse('knowledge_invalid_content');
  let fact: Awaited<ReturnType<typeof answerFact>>;
  return closeQuestion(
    db,
    actor,
    id,
    async (tx) => {
      await lockActiveItems(tx);
      await holdAt(tx, id, version);
      fact = await answerFact(tx, key);
      const adds = fact === undefined || fact.archived;
      if (adds && (await activeItemCount(tx)) >= MAX_ACTIVE_ITEMS) refuse('knowledge_item_limit');
      return { state: 'answered', answer: content, taken: true };
    },
    async (tx) => {
      if (fact !== undefined) {
        await tx.query(
          `update tenant.knowledge_items
              set content = $3, archived_at = null, edited_by = $4::uuid, updated_by = $4::uuid,
                  version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, fact.id, content, actor.userId],
        );
        return factWritten(tx, actor, 'knowledge.item.update', fact.id, { changed: ['content'] });
      }
      const itemId = newId();
      await tx.query(
        `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content, key,
           position, audience, edited_by, created_by, updated_by)
         values ($1::uuid, $2::uuid, 'answer', $3, $4, $5, $6,
           (select coalesce(max(position) + 1, 0) from tenant.knowledge_items
             where tenant_id = $1::uuid and category = $3), 'public', $7::uuid, $7::uuid, $7::uuid)`,
        [tx.tenantId, itemId, category, questionText(key), content, `answer:${key}`, actor.userId],
      );
      const detail = { category, origin: 'answer', pinned: false };
      return factWritten(tx, actor, 'knowledge.item.create', itemId, detail);
    },
  );
}

/** Whether the profile gives out an answer for the field; a person's word is none. */
const isAnswers = (profile: ReturnType<typeof profileOf>, field: FieldAsked): boolean =>
  profile[field]?.from === 'answer';

/**
 * "Does not apply". What an earlier answer to the question gave goes with it: its fact is archived,
 * and its value of the profile cleared, as by the person, while it still is that answer's. A question
 * still open can have one too: of an answer that was cut off before it closed the question.
 */
async function skipQuestion(db: TenantDb, actor: Actor, row: Row): Promise<KnowledgeQuestion> {
  const { id, version, key } = row;
  const about = aboutOf(key);
  const wasAnswered = row.state === 'answered';
  if ('field' in about) {
    const { profile, version: expectedVersion } = await readProfile(db);
    if (isAnswers(profile, about.field)) {
      const cleared = { [about.field]: { value: null, from: 'person' } } as ProfileInput;
      await saveProfile(db, actor, cleared, {
        expectedVersion,
        first: async (tx) => {
          await holdAt(tx, id, version);
        },
      });
    }
  }
  const hasFact = 'category' in about && wasAnswered;
  return closeQuestion(
    db,
    actor,
    id,
    async (tx) => {
      if (hasFact) await lockActiveItems(tx);
      await holdAt(tx, id, version);
      // Somebody's answer was saved since this one looked: theirs, which closes the question next.
      if ('field' in about && isAnswers(profileOf(await storedFields(tx)), about.field)) {
        throw new KnowledgeConflictError();
      }
      return { state: 'skipped', answer: null, taken: true };
    },
    async (tx) => {
      const fact = hasFact ? await answerFact(tx, key) : undefined;
      if (fact === undefined || fact.archived) return [];
      await tx.query(
        `update tenant.knowledge_items
            set archived_at = now(), edited_by = $3::uuid, updated_by = $3::uuid,
                version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, fact.id, actor.userId],
      );
      return factWritten(tx, actor, 'knowledge.item.archive', fact.id, { archived: true });
    },
  );
}

/**
 * Takes a person's answer at the question's expected version; null means "does not apply" and skips
 * it. An answer the field or the fact does not take is a `ValidationError` at `answer`, and nothing is
 * written. `KnowledgeConflictError`: the question changed, somebody else answered at the same moment,
 * or a person wrote or cleared the field meanwhile (their word stands, and the question is skipped).
 * Answered again, the same field or fact changes. An unknown id is `KnowledgeNotFoundError`.
 */
export async function answerQuestion(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number; answer: unknown },
): Promise<KnowledgeQuestion> {
  if (typeof input.id !== 'string' || !UUID.test(input.id)) throw new KnowledgeNotFoundError();
  const row = await db.read((tx) => readRow(tx, input.id.toLowerCase()));
  if (row.version !== input.expectedVersion) throw new KnowledgeConflictError();
  if (input.answer === null) return skipQuestion(db, actor, row);
  const about = aboutOf(row.key);
  return 'field' in about
    ? answerField(db, actor, row, about.field, input.answer)
    : answerCategory(db, actor, row, about.category, input.answer);
}
