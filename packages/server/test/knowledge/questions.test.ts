// The questions the platform still has about the business (TWS11S08; docs/design/part-45.md section 6;
// Q45.1108, Q45.1111): asked once whoever asks, answered once by the tenant, and used. An answer is a
// person's word: no reading takes its place, none of two at once is lost unseen, and neither the audit
// log nor the outbox holds a word of it. The readings are real ones, of a local server that stands
// behind the website and two public pages.
import { commitChange, registerPreCommitCheck, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createTestEgress, startTestServer, type TestReply } from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from '../../src/knowledge/errors.ts';
import {
  archiveItem,
  listItems,
  lockActiveItems,
  MAX_ACTIVE_ITEMS,
  updateItem,
} from '../../src/knowledge/items.ts';
import { readProfile, saveProfile } from '../../src/knowledge/profile.ts';
import {
  addPublicPage,
  confirmPublicPage,
  dropPublicPages,
  listPublicPages,
  removePublicPage,
} from '../../src/knowledge/public-pages.ts';
import {
  type AskFor,
  answerQuestion,
  askTenant,
  type KnowledgeQuestion,
  listQuestions,
  lockQuestions,
  QUESTION_KEYS,
  type QuestionKey,
} from '../../src/knowledge/questions.ts';
import { addSource, requestCrawl } from '../../src/knowledge/sources.ts';
import { grantFeatures } from '../inbox/support.ts';
import {
  asMigrator,
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  rows,
  seedFacts,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const [P1, P2, P3, P4] = ['41', '42', '43', '44'].map((end) => `+46 8 465 00 ${end}`) as [
  string,
  string,
  string,
  string,
];

// ---------- a tenant and its questions ----------

let t: KnowledgeTenant;
beforeEach(async () => {
  t = await knowledgeTenant('kq');
  await grantFeatures(t.tenantId, ['knowledge.profile']);
});

const ask = (...asks: (Omit<AskFor, 'askedFor'> & { askedFor?: string })[]) =>
  inChange(t.db, (tx) =>
    askTenant(
      tx,
      asks.map((one) => ({ askedFor: 'site', ...one })),
    ),
  );
const answer = (q: { id: string; version: number }, value: unknown) =>
  answerQuestion(t.db, t.actor(), { id: q.id, expectedVersion: q.version, answer: value });

type Stored = {
  id: string;
  key: string;
  asked_for: string;
  state: string;
  choices: unknown[] | null;
  answer: unknown;
  answered_by: string | null;
  version: number;
};
/** Every question by its key, as the table holds it. */
const stored = async (): Promise<Record<string, Stored>> =>
  Object.fromEntries(
    (
      await rows<Stored>(
        t,
        `select id::text, key, asked_for, state, choices, answer, answered_by::text, version
           from tenant.knowledge_questions where tenant_id = $1::uuid`,
      )
    ).map((row) => [row.key, row]),
  );
const question = async (key: QuestionKey): Promise<Stored> => {
  const row = (await stored())[key];
  if (row === undefined) throw new Error(`no question ${key}`);
  return row;
};
const profile = async () => (await readProfile(t.db)).profile;
const answerFacts = async () =>
  (await listItems(t.db, { includeArchived: true })).filter(({ origin }) => origin === 'answer');
const person = (fields: Parameters<typeof saveProfile>[2]) => saveProfile(t.db, t.actor(), fields);
/** What the audit log and the outbox hold, as text. */
const trails = async () =>
  JSON.stringify([
    await asMigrator(t, 'select action, detail from tenant.audit_log where tenant_id = $1::uuid'),
    await asMigrator(t, 'select topic, payload from tenant.outbox where tenant_id = $1::uuid'),
  ]);
/** The connection that waits for one of these. */
const waiterFor = async (pids: number[]): Promise<number> => {
  for (let tries = 0; tries < 500; tries += 1) {
    const [waiting] = await asMigrator<{ pid: number }>(
      t,
      `select distinct pid from pg_locks
        where $1::uuid is not null and not granted and pg_blocking_pids(pid) && $2::int[]
          and pid <> all($2::int[])`,
      [pids],
    );
    if (waiting !== undefined) return Number(waiting.pid);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('nothing waited');
};
/** A change that does `first`, says so by its connection, and stays open until `end` is called. */
async function held(first: Parameters<typeof inChange>[1]) {
  const opened = Promise.withResolvers<void>();
  const holds = Promise.withResolvers<number>();
  const change = inChange(t.db, async (tx) => {
    await first(tx);
    const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
    holds.resolve(Number(own?.pid));
    await opened.promise;
  });
  change.catch(holds.reject);
  return { pid: await holds.promise, change, end: () => opened.resolve() };
}
const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof ValidationError ? error.issues : error),
  );

// ---------- asking ----------

describe('asking', () => {
  it('twice is one question, which gets the new choices and keeps its version when they are the same', async () => {
    const [id] = await ask({ key: 'profile.phone', choices: [P1, P2] });
    expect(await ask({ key: 'profile.phone', choices: [P1, P2], askedFor: 'profile' })).toEqual([
      id,
    ]);
    expect(await stored()).toEqual({
      'profile.phone': {
        id,
        key: 'profile.phone',
        asked_for: 'site',
        state: 'open',
        choices: [P1, P2],
        answer: null,
        answered_by: null,
        version: 1,
      },
    });
    expect(await ask({ key: 'profile.phone', choices: [P3, P2] })).toEqual([id]);
    expect(await question('profile.phone')).toMatchObject({ choices: [P3, P2], version: 2 });
    // Who knows of no choice takes none away.
    expect(await ask({ key: 'profile.phone' })).toEqual([id]);
    expect(await question('profile.phone')).toMatchObject({ choices: [P3, P2], version: 2 });
  });

  it('by two at once, in another order, is one question each', async () => {
    const asks: AskFor[] = QUESTION_KEYS.map((key) => ({ key, askedFor: 'site' }));
    const got = await Promise.all([
      ask(...asks),
      ask(...asks.toReversed()),
      ask(...asks),
      ask(...asks.toReversed()),
    ]);
    expect(new Set(got.map((ids) => ids.join())).size).toBe(1);
    expect(got[0]).toHaveLength(QUESTION_KEYS.length);
    expect(Object.keys(await stored())).toHaveLength(QUESTION_KEYS.length);
  });

  it('refuses a key that is no question, and nothing of the call is written', async () => {
    for (const key of ['profile.colors', 'fact.other', 'profile', '__proto__']) {
      await expect(
        ask({ key: 'profile.phone' }, { key: key as QuestionKey }),
        key,
      ).rejects.toBeInstanceOf(TypeError);
    }
    for (const askedFor of ['', 'x'.repeat(65)]) {
      await expect(ask({ key: 'profile.phone', askedFor })).rejects.toBeInstanceOf(TypeError);
    }
    expect(await stored()).toEqual({});
  });

  it('keeps at most five different choices that could be the answer, in 16 KiB', async () => {
    const numbers = Array.from({ length: 7 }, (_, n) => `+46 8 465 00 5${n}`);
    await ask({ key: 'profile.phone', choices: ['', 7, numbers[0], '+46-8-4650050', ...numbers] });
    expect((await question('profile.phone')).choices).toEqual(numbers.slice(0, 5));
    // Addresses as long as the profile takes them: five do not fit.
    const long = '\u{1f3e0}'.repeat(200);
    const address = (n: number) => ({
      lines: [`${n}${long.slice(4)}`, long, long],
      postalCode: `${n}`,
      city: long,
      region: long,
      country: null,
    });
    await ask({ key: 'profile.address', choices: [1, 2, 3, 4, 5].map(address) });
    expect((await question('profile.address')).choices).toEqual([1, 2, 3, 4].map(address));
  });

  it('opens nothing for what a person or an answer gave, nor for a field a person cleared', async () => {
    await person({
      phone: { value: P1, from: 'person' },
      email: { value: null, from: 'person' },
      legalName: { value: 'Exempel Tak AB', from: 'answer' },
      vatNumber: { value: 'SE123', from: 'website' },
    });
    const ids = await ask(
      { key: 'profile.phone', choices: [P2, P3] },
      { key: 'profile.email' },
      { key: 'profile.legalName' },
      { key: 'profile.vatNumber' },
    );
    expect(ids).toHaveLength(1);
    expect(Object.keys(await stored())).toEqual(['profile.vatNumber']);
  });

  it('opens nothing for a category that has an active fact; an archived one tells nothing', async () => {
    await seedFacts(t, [
      { origin: 'website', category: 'services', title: 'Roofs', content: 'Roofs.' },
      { origin: 'manual', category: 'pricing', title: 'Old', content: 'Old.', archived: true },
    ] as Parameters<typeof seedFacts>[1]);
    await ask({ key: 'fact.services' }, { key: 'fact.pricing' });
    expect(Object.keys(await stored())).toEqual(['fact.pricing']);
  });

  it('leaves an answered question, and asks a skipped one again only for other choices', async () => {
    await ask({ key: 'profile.phone', choices: [P1, P2] }, { key: 'fact.pricing' });
    await answer(await question('profile.phone'), null);
    await answer(await question('fact.pricing'), null);
    const skipped = await stored();
    expect(skipped['profile.phone']).toMatchObject({ state: 'skipped', answered_by: t.userId });
    // The same choices in another order and writing, and none.
    for (const choices of [[P2, '+46-8-4650041'], undefined]) {
      expect(await ask({ key: 'profile.phone', ...(choices && { choices }) })).toEqual([]);
    }
    expect(await ask({ key: 'fact.pricing', choices: ['From 100'] })).toEqual([]);
    expect(await stored()).toEqual(skipped);

    expect(await ask({ key: 'profile.phone', choices: [P1, P3] })).toHaveLength(1);
    const again = await question('profile.phone');
    expect(again).toMatchObject({ state: 'open', choices: [P1, P3], answered_by: null });
    await answer(again, P3);
    expect(await ask({ key: 'profile.phone', choices: [P1, P4] })).toEqual([]);
    expect(await question('profile.phone')).toMatchObject({ state: 'answered', answer: P3 });
  });
});

describe('the list', () => {
  it('gives the first five in the order of asking, and how many are open', async () => {
    await ask(...QUESTION_KEYS.toReversed().map((key) => ({ key })));
    const keys = async (limit?: number) => {
      const { questions, open } = await listQuestions(t.db, limit === undefined ? {} : { limit });
      return [questions.map(({ key }) => key), open];
    };
    const all = QUESTION_KEYS.length;
    expect(await keys()).toEqual([QUESTION_KEYS.slice(0, 5), all]);
    expect(await keys(2)).toEqual([QUESTION_KEYS.slice(0, 2), all]);
    expect(await keys(0)).toEqual([QUESTION_KEYS.slice(0, 1), all]);
    expect(await keys(50)).toEqual([QUESTION_KEYS.slice(0, 5), all]);
    await answer(await question('profile.legalName'), 'Exempel Tak AB');
    await answer(await question('profile.vatNumber'), null);
    expect(await keys(3)).toEqual([
      ['profile.registerNumber', 'profile.address', 'profile.email'],
      all - 2,
    ]);
    const other = await knowledgeTenant('kq');
    expect(await listQuestions(other.db)).toEqual({ questions: [], open: 0 });
  });
});

// ---------- answering ----------

describe('an answer about the profile', () => {
  it('is the value of its field, checked as every value of it, and changes it again when given again', async () => {
    await ask({ key: 'profile.phone', choices: [P1, P2] });
    const open = await question('profile.phone');
    const answered = await answer(open, `  ${P2} `);
    expect(answered).toEqual({
      id: open.id,
      key: 'profile.phone',
      askedFor: 'site',
      state: 'answered',
      choices: [P1, P2],
      version: 2,
      answeredAt: expect.any(Date),
    } satisfies KnowledgeQuestion);
    expect((await profile()).phone).toMatchObject({ value: P2, from: 'answer', url: null });
    expect(await question('profile.phone')).toMatchObject({ answer: P2, answered_by: t.userId });

    expect((await answer(answered, P3)).version).toBe(3);
    expect((await profile()).phone).toMatchObject({ value: P3, from: 'answer' });
    expect((await question('profile.phone')).answer).toBe(P3);
    // A website that says something else does not take its place.
    const { kept } = await person({ phone: { value: P4, from: 'website' } });
    expect(kept).toEqual(['phone']);
  });

  it.each<[QuestionKey, unknown]>([
    ['profile.phone', ''],
    ['profile.phone', { value: P1, from: 'person' }],
    ['profile.email', 'no address'],
    ['profile.names', 'Exempel Tak'],
    ['profile.address', { lines: ['A 1'], postalCode: null, city: null, region: null }],
    ['profile.hours', { monday: [{ open: '17:00', close: '08:00' }] }],
    ['profile.phone', undefined],
  ])('%s that the field refuses (%j) writes nothing', async (key, value) => {
    await ask({ key });
    const before = await stored();
    expect(await refusal(answer(await question(key), value))).toEqual([
      { path: 'answer', code: 'knowledge_profile_invalid' },
    ]);
    expect(await stored()).toEqual(before);
    expect(await readProfile(t.db)).toEqual({ version: null, profile: {} });
  });

  it('of two at once is one conflict, and the profile holds the one that was taken', async () => {
    for (let round = 0; round < 8; round += 1) {
      const key = QUESTION_KEYS[round % 3] as QuestionKey;
      const field = key.slice(8) as 'legalName' | 'registerNumber' | 'vatNumber';
      if (round < 3) await ask({ key });
      const at = await question(key);
      const values = [`First ${round}`, `Second ${round}`];
      const got = await Promise.allSettled(values.map((value) => answer(at, value)));
      const refused = got.filter((one) => one.status === 'rejected');
      expect(refused.map((one) => one.reason)).toEqual([expect.any(KnowledgeConflictError)]);
      const won = values[got.findIndex((one) => one.status === 'fulfilled')];
      expect((await question(key)).answer).toBe(won);
      expect((await profile())[field]).toMatchObject({ value: won, from: 'answer' });
    }
  });

  /** Runs `then` in the place of, or just before, the change that closes a question, once. */
  const beforeClosing = (then: () => Promise<void>) => {
    const stop = registerPreCommitCheck(async (change) => {
      if (change.action !== 'knowledge.question.answer') return;
      stop();
      await then();
    });
    return stop;
  };

  it('cut off before the question is closed leaves it open; given again it writes nothing twice', async () => {
    await ask({ key: 'profile.phone', choices: [P1, P2] });
    const open = await question('profile.phone');
    beforeClosing(async () => {
      throw new Error('cut off');
    });
    await expect(answer(open, P2)).rejects.toThrow('cut off');
    const cut = await readProfile(t.db);
    expect(cut.profile.phone).toMatchObject({ value: P2, from: 'answer' });
    expect(await question('profile.phone')).toEqual(open);

    expect(await answer(open, P2)).toMatchObject({ state: 'answered', version: 2 });
    expect(await readProfile(t.db)).toEqual(cut);
    expect(await question('profile.phone')).toMatchObject({ answer: P2 });
  });

  it('replaced by another answer before it closed its question is a conflict, not a stale answer', async () => {
    await ask({ key: 'profile.phone' });
    const open = await question('profile.phone');
    // The other one has written its value, and closes after this one looked.
    beforeClosing(async () => {
      await person({ phone: { value: P3, from: 'answer' } });
    });
    await expect(answer(open, P2)).rejects.toBeInstanceOf(KnowledgeConflictError);
    expect(await question('profile.phone')).toEqual(open);
    expect((await answer(open, P3)).state).toBe('answered');
    expect((await profile()).phone?.value).toBe(P3);
  });

  it('that somebody else gave too, who closed the question first, is a conflict and changes nothing', async () => {
    await ask({ key: 'profile.phone' });
    const open = await question('profile.phone');
    beforeClosing(async () => {
      await answer(open, P2);
    });
    await expect(answer(open, P2)).rejects.toBeInstanceOf(KnowledgeConflictError);
    expect(await question('profile.phone')).toMatchObject({ state: 'answered', version: 2 });
  });

  it('to a question that a reading changed or closed after the value was saved is taken all the same', async () => {
    for (const set of [`choices = '["${P4}"]'`, `state = 'skipped'`]) {
      await inChange(t.db, (tx) =>
        tx.query('delete from tenant.knowledge_questions where tenant_id = $1::uuid', [
          tx.tenantId,
        ]),
      );
      await inChange(t.db, (tx) =>
        tx.query('delete from tenant.knowledge_profile where tenant_id = $1::uuid', [tx.tenantId]),
      );
      await ask({ key: 'profile.phone', choices: [P1, P2] });
      const open = await question('profile.phone');
      beforeClosing(() =>
        inChange(t.db, async (tx) => {
          await tx.query(
            `update tenant.knowledge_questions set ${set}, version = version + 1
              where tenant_id = $1::uuid`,
            [tx.tenantId],
          );
        }),
      );
      expect(await answer(open, P2), set).toMatchObject({ state: 'answered', version: 3 });
    }
  });

  it('a person cleared or wrote the field meanwhile: a conflict, the question skipped, their word stays', async () => {
    await ask({ key: 'profile.phone', choices: [P1, P2] }, { key: 'profile.legalName' });
    await person({
      phone: { value: null, from: 'person' },
      legalName: { value: 'Exempel Tak AB', from: 'person' },
    });
    const before = await readProfile(t.db);
    for (const [key, value] of [
      ['profile.phone', P2],
      ['profile.legalName', 'Annat Namn AB'],
    ] as const) {
      await expect(answer(await question(key), value)).rejects.toBeInstanceOf(
        KnowledgeConflictError,
      );
      expect(await question(key)).toMatchObject({
        state: 'skipped',
        answer: null,
        answered_by: null,
        version: 2,
      });
    }
    expect(await readProfile(t.db)).toEqual(before);
    expect((await profile()).phone).toBeUndefined();
    expect(await ask({ key: 'profile.phone', choices: [P3, P4] })).toEqual([]);
    expect(await trails()).not.toMatch(/465 00 4|Annat/);
  });

  it('a person cleared the field between the value and the closing: the same', async () => {
    await ask({ key: 'profile.phone' });
    beforeClosing(async () => {
      await person({ phone: { value: null, from: 'person' } });
    });
    await expect(answer(await question('profile.phone'), P2)).rejects.toBeInstanceOf(
      KnowledgeConflictError,
    );
    expect(await question('profile.phone')).toMatchObject({ state: 'skipped', answer: null });
    expect((await profile()).phone).toBeUndefined();
  });

  it('that does not apply takes back the value of an answer that was cut off before it closed', async () => {
    await ask({ key: 'profile.phone', choices: [P1, P2] });
    const open = await question('profile.phone');
    beforeClosing(async () => {
      throw new Error('cut off');
    });
    await expect(answer(open, P2)).rejects.toThrow('cut off');
    expect((await answer(open, null)).state).toBe('skipped');
    expect((await profile()).phone).toBeUndefined();
  });

  it('that does not apply is the conflict when an answer is saved just before it closes', async () => {
    await ask({ key: 'profile.phone', choices: [P1, P2] });
    const open = await question('profile.phone');
    beforeClosing(async () => {
      await person({ phone: { value: P2, from: 'answer' } });
    });
    await expect(answer(open, null)).rejects.toBeInstanceOf(KnowledgeConflictError);
    expect(await question('profile.phone')).toEqual(open);
    expect((await answer(open, P2)).state).toBe('answered');
    expect((await profile()).phone).toMatchObject({ value: P2, from: 'answer' });
  });

  it('that does not apply writes no value; said after an answer it takes that value back, and no other', async () => {
    await ask({ key: 'profile.phone' }, { key: 'profile.email' }, { key: 'profile.vatNumber' });
    await person({ vatNumber: { value: 'SE123', from: 'website' } });
    await answer(await question('profile.vatNumber'), null);
    expect((await profile()).vatNumber?.value).toBe('SE123');

    await answer(await question('profile.phone'), P1);
    await answer(await question('profile.email'), 'svar@exempeltak.example.com');
    await person({ email: { value: 'hej@exempeltak.example.com', from: 'person' } });
    await answer(await question('profile.phone'), null);
    await answer(await question('profile.email'), null);
    expect(await profile()).toMatchObject({ email: { value: 'hej@exempeltak.example.com' } });
    expect((await profile()).phone).toBeUndefined();
    for (const key of ['profile.phone', 'profile.email', 'profile.vatNumber'] as const) {
      expect(await question(key)).toMatchObject({ state: 'skipped', answer: null });
    }
  });
});

describe('an answer about facts', () => {
  const TEXT = 'Vi lägger tak.\nMed "tio års" garanti. \u{1f3e0}';

  it('is one public fact by a person, titled by the question; given again the same fact changes', async () => {
    await ask({ key: 'fact.services' });
    const answered = await answer(await question('fact.services'), `\u0000 ${TEXT}  `);
    const [fact, ...more] = await answerFacts();
    expect(more).toEqual([]);
    expect(fact).toMatchObject({
      origin: 'answer',
      category: 'services',
      title: 'Which services do you offer?',
      content: TEXT,
      audience: 'public',
      key: 'answer:fact.services',
      editedBy: t.userId,
      archivedAt: null,
    });
    expect((await question('fact.services')).answer).toBe(TEXT);

    // A person gave it another title and kept it inside: that stays when the answer is given again.
    const id = fact?.id as string;
    await updateItem(t.db, t.actor(), {
      id,
      expectedVersion: 1,
      title: 'Tak',
      audience: 'internal',
    });
    const again = await answer(answered, 'Bara tak.');
    expect(await answerFacts()).toEqual([
      expect.objectContaining({ id, title: 'Tak', content: 'Bara tak.', audience: 'internal' }),
    ]);

    // "Does not apply" takes the fact away, and an answer brings the same one back.
    const skipped = await answer(again, null);
    expect(skipped.state).toBe('skipped');
    expect((await answerFacts()).map(({ archivedAt }) => archivedAt)).toEqual([expect.any(Date)]);
    await answer(skipped, TEXT);
    expect(await answerFacts()).toEqual([
      expect.objectContaining({ id, content: TEXT, archivedAt: null }),
    ]);
  });

  it('takes 1 to 4,000 characters, the longest in what the row takes', async () => {
    await ask({ key: 'fact.pricing' });
    const open = await question('fact.pricing');
    for (const value of ['', ' \n ', 'x'.repeat(4001), 7, ['a'], { lines: [] }, undefined]) {
      expect(await refusal(answer(open, value))).toEqual([
        { path: 'answer', code: 'knowledge_invalid_content' },
      ]);
    }
    expect(await answerFacts()).toEqual([]);
    const answered = await answer(open, '\u{1f3e0}'.repeat(4000));
    // Half of a character pair is no text the database takes.
    await answer(answered, 'Från 900 \ud83c kronor');
    expect((await question('fact.pricing')).answer).toBe('Från 900 \ufffd kronor');
  });

  it('of two at once is one fact and one conflict', async () => {
    await ask({ key: 'fact.pricing' });
    const open = await question('fact.pricing');
    const got = await Promise.allSettled([answer(open, 'A'), answer(open, 'B')]);
    expect(got.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    const won = got[0].status === 'fulfilled' ? 'A' : 'B';
    expect((await answerFacts()).map(({ content }) => content)).toEqual([won]);
    expect((await question('fact.pricing')).answer).toBe(won);
  });

  it('has a place within the 500 active facts, or is refused with nothing written', async () => {
    await ask({ key: 'fact.pricing' });
    const ids = await seedFacts(
      t,
      Array.from({ length: MAX_ACTIVE_ITEMS }, (_, n) => ({
        origin: 'manual',
        category: 'faq',
        title: `Fact ${n}`,
        content: `Fact ${n}.`,
      })) as Parameters<typeof seedFacts>[1],
    );
    const open = await question('fact.pricing');
    expect(await refusal(answer(open, 'Från 900 kronor'))).toEqual([
      { path: 'answer', code: 'knowledge_item_limit' },
    ]);
    expect(await question('fact.pricing')).toEqual(open);
    const [first] = ids;
    await archiveItem(t.db, t.actor(), { id: first as string, expectedVersion: 1, archived: true });
    const answered = await answer(open, 'Från 900 kronor');
    // The last place is its own: changed again it needs no other.
    expect((await answer(answered, 'Från 950 kronor')).state).toBe('answered');
  });

  it('waits for a fact that is being written, and does not take the last place beside it', async () => {
    await ask({ key: 'fact.pricing' });
    const fact = { origin: 'manual', category: 'faq', title: 'Fact', content: 'Fact.' };
    await seedFacts(
      t,
      Array.from({ length: MAX_ACTIVE_ITEMS - 1 }, () => fact) as Parameters<typeof seedFacts>[1],
    );
    const open = await question('fact.pricing');
    const writer = await held(async (tx) => {
      await lockActiveItems(tx);
      await tx.query(
        `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content)
         values ($1::uuid, $2::uuid, 'manual', 'faq', 'Last', 'Last.')`,
        [tx.tenantId, newId()],
      );
    });
    const refused = refusal(answer(open, 'Från 900 kronor'));
    try {
      await waiterFor([writer.pid]);
    } finally {
      writer.end();
      await writer.change;
    }
    expect(await refused).toEqual([{ path: 'answer', code: 'knowledge_item_limit' }]);
    expect(await question('fact.pricing')).toEqual(open);
  });
});

describe('whose question it is', () => {
  it('an id of another tenant, an unknown one and a stale version change nothing', async () => {
    await ask({ key: 'profile.phone' }, { key: 'fact.pricing' });
    const before = await stored();
    const other = await knowledgeTenant('kq');
    for (const { id } of Object.values(before)) {
      for (const value of ['Hej', null]) {
        await expect(
          answerQuestion(other.db, other.actor(), { id, expectedVersion: 1, answer: value }),
        ).rejects.toBeInstanceOf(KnowledgeNotFoundError);
        await expect(answer({ id, version: 2 }, value)).rejects.toBeInstanceOf(
          KnowledgeConflictError,
        );
      }
    }
    await expect(answer({ id: newId(), version: 1 }, null)).rejects.toThrow(KnowledgeNotFoundError);
    await expect(answer({ id: 'x', version: 1 }, null)).rejects.toThrow(KnowledgeNotFoundError);
    expect(await stored()).toEqual(before);
    expect(await readProfile(other.db)).toEqual({ version: null, profile: {} });
  });
});

it('the audit log and the outbox name the question and its state, never a word of an answer', async () => {
  await ask({ key: 'profile.phone', choices: [P1, P2] }, { key: 'fact.pricing' });
  const phone = await question('profile.phone');
  const pricing = await question('fact.pricing');
  await answer(phone, P2);
  await answer(await answer(pricing, 'Hemliga priser från 900'), 'Hemliga priser från 950');
  const audit = await asMigrator<{ object_id: string; detail: unknown }>(
    t,
    `select object_id, detail from tenant.audit_log
      where tenant_id = $1::uuid and action = 'knowledge.question.answer' order by at, id`,
  );
  const state = 'answered';
  expect(audit).toEqual([
    { object_id: phone.id, detail: { key: 'profile.phone', state } },
    { object_id: pricing.id, detail: { key: 'fact.pricing', state } },
    { object_id: pricing.id, detail: { key: 'fact.pricing', state } },
  ]);
  const events = await asMigrator<{ payload: unknown }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'knowledge.question.changed' order by created_at, id`,
  );
  expect(events).toHaveLength(3);
  expect(events[0]).toEqual({ payload: { id: phone.id, key: 'profile.phone', state } });
  expect(await trails()).not.toMatch(/465 00|Hemliga|priser/);
});

// ---------- readings ----------

const OWN = 'exempeltak.example.com';
const PLACES = 'places.example.org';

describe('a reading', () => {
  let replies: Record<string, TestReply>;
  let server: Awaited<ReturnType<typeof startTestServer>>;
  beforeEach(async () => {
    replies = {};
    server = await startTestServer((r) => {
      const host = (r.headers.host ?? '').replace(/:\d+$/, '');
      return replies[`${host}${r.path}`] ?? { status: 404 };
    });
    const hosts = [OWN, PLACES].flatMap((host) => [host, `www.${host}`]);
    setEgressForTests(
      createTestEgress({
        resolve: Object.fromEntries(hosts.map((host) => [host, ['127.0.0.1']])),
        allowAddresses: ['127.0.0.1'],
        connect: Object.fromEntries(
          hosts.map((host) => [host, { address: '127.0.0.1', port: server.port }]),
        ),
      }),
    );
  });
  afterEach(async () => {
    setEgressForTests(null);
    await server.close();
  });

  const html = (body: string, head = ''): TestReply => ({
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: `<!doctype html><html lang="sv"><head>${head}</head><body>${body}</body></html>`,
  });
  /** A page that gives these values of the business in its data. */
  const says = (values: Record<string, unknown>, links: string[] = []) =>
    html(
      `<p>Exempel Tak lägger och lagar tak i Exempelstad med omnejd.</p>
       ${links.map((path) => `<a href="${path}">Mer</a>`).join('')}`,
      `<script type="application/ld+json">${JSON.stringify({ '@type': 'LocalBusiness', name: 'Exempel Tak', ...values })}</script>`,
    );
  const LEGAL = {
    legalName: 'Exempel Tak AB',
    email: 'info@exempeltak.example.com',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Storgatan 12',
      postalCode: '123 45',
      addressLocality: 'Exempelstad',
      addressCountry: 'SE',
    },
  };

  async function run(sourceId: string) {
    for (let slice = 0; slice < 10; slice += 1) {
      const id = newId();
      const ctx: JobContext = {
        job: 'knowledge.crawl',
        tenantId: t.tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db: t.db,
        actor: { userId: null, staffId: null, requestId: `job:questions-${id}` },
        event: { id, topic: 'job.knowledge.crawl', payload: { sourceId }, createdAt: new Date() },
        idempotencyKey: `knowledge.crawl:${id}`,
        commit: (change) => commitChange(t.db, change),
      };
      if ((await runKnowledgeCrawl(ctx)) === undefined) return;
    }
    throw new Error('the reading did not end');
  }
  let source: string;
  /** Reads the website: the start page and the pages it links to. */
  async function website(pages: Record<string, Record<string, unknown>>) {
    const paths = Object.keys(pages);
    for (const path of paths) {
      replies[`${OWN}${path}`] = says(pages[path] ?? {}, path === '/' ? paths : []);
    }
    const added = await addSource(t.db, t.actor(), {
      url: `https://${OWN}/`,
      own: true,
      mustConfirm: true,
    });
    source = added.id;
    await run(source);
  }
  async function readAgain() {
    await requestCrawl(t.db, t.actor(), { id: source });
    await run(source);
  }
  const listed = async (id: string) => {
    const page = (await listPublicPages(t.db)).find((one) => one.id === id);
    if (page === undefined) throw new Error('not listed');
    return { id, expectedVersion: page.version };
  };
  async function publicPage(path: string, values: Record<string, unknown>) {
    replies[`${PLACES}${path}`] = says(values);
    const url = `https://${PLACES}${path}`;
    const { id } = await addPublicPage(t.db, t.actor(), { url, max: 5 });
    await confirmPublicPage(t.db, t.actor(), await listed(id));
    await run(id);
    return id;
  }
  const takeBack = async (id: string) => removePublicPage(t.db, t.actor(), await listed(id));
  const states = async () =>
    Object.fromEntries(Object.entries(await stored()).map(([key, { state }]) => [key, state]));

  it('asks once about pages that differ, the more frequent value in the profile and first; agreed it closes', async () => {
    const pages = {
      '/': { ...LEGAL, telephone: P2 },
      '/om': { telephone: P1 },
      '/kontakt': { telephone: P1 },
    };
    await website(pages);
    expect((await profile()).phone).toMatchObject({ value: P1, from: 'website' });
    const asked = await question('profile.phone');
    expect(asked).toMatchObject({ state: 'open', asked_for: 'profile', choices: [P1, P2] });
    // The registration number is the one legal detail no page gives.
    expect(await states()).toEqual({ 'profile.phone': 'open', 'profile.registerNumber': 'open' });
    expect((await question('profile.registerNumber')).choices).toBeNull();
    const [audit] = await asMigrator<{ detail: { questions: { key: string }[] } }>(
      t,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.questions.ask'`,
    );
    expect(audit?.detail.questions).toEqual([
      { id: expect.any(String), key: 'profile.registerNumber', state: 'open' },
      { id: asked.id, key: 'profile.phone', state: 'open' },
    ]);
    expect(await trails()).not.toMatch(/465 00/);

    // The same pages again change nothing.
    await readAgain();
    expect(await question('profile.phone')).toEqual(asked);

    replies[`${OWN}/`] = says({ ...LEGAL, telephone: P1 }, Object.keys(pages));
    await readAgain();
    expect(await question('profile.phone')).toMatchObject({
      state: 'skipped',
      answered_by: null,
      version: 2,
    });
  });

  it('that gives a legal detail closes its question, and asks no legal detail that a person cleared', async () => {
    await person({ email: { value: null, from: 'person' } });
    await website({ '/': {} });
    expect(await states()).toEqual({
      'profile.legalName': 'open',
      'profile.registerNumber': 'open',
      'profile.address': 'open',
    });
    replies[`${OWN}/`] = says(LEGAL);
    await readAgain();
    expect(await states()).toEqual({
      'profile.legalName': 'skipped',
      'profile.registerNumber': 'open',
      'profile.address': 'skipped',
    });
  });

  it('closes the question about a field a person wrote or cleared since, also while its pages differ', async () => {
    for (const value of [P3, null]) {
      t = await knowledgeTenant('kq');
      await grantFeatures(t.tenantId, ['knowledge.profile']);
      await website({ '/': { ...LEGAL, telephone: P2 }, '/om': { telephone: P1 } });
      expect(await states()).toMatchObject({ 'profile.phone': 'open' });
      await person({
        phone: { value, from: 'person' },
        registerNumber: { value, from: 'person' },
      });
      await readAgain();
      expect(await states(), String(value)).toEqual({
        'profile.phone': 'skipped',
        'profile.registerNumber': 'skipped',
      });
    }
  });

  it('after an answer leaves the answer, in the profile and among the facts', async () => {
    const pages = { '/': { ...LEGAL, telephone: P2 }, '/om': { telephone: P1 } };
    await website(pages);
    await answer(await question('profile.phone'), P3);
    await ask({ key: 'fact.pricing' });
    await answer(await question('fact.pricing'), 'Från 900 kronor');
    const before = [await stored(), await profile(), await answerFacts()];
    replies[`${OWN}/om`] = says({ telephone: P4 });
    await readAgain();
    expect([await stored(), await profile(), await answerFacts()]).toEqual(before);
    expect((await profile()).phone).toMatchObject({ value: P3, from: 'answer' });
  });

  it('asks nothing without a confirmed website, nor without the feature', async () => {
    await publicPage('/a', { telephone: P1 });
    await publicPage('/b', { telephone: P2 });
    expect(await stored()).toEqual({});
    // A website from before the feature, which nobody said is the business's own.
    await addSource(t.db, t.actor(), { url: `https://${OWN}/` });
    await publicPage('/c', { telephone: P3 });
    expect(await stored()).toEqual({});

    const without = await knowledgeTenant('kq');
    t = without;
    await website({ '/': { telephone: P1 }, '/om': { telephone: P2 } });
    expect(await stored()).toEqual({});
  });

  it('puts the website’s stored value first where only public pages say something, and they differ', async () => {
    await website({ '/': { ...LEGAL, telephone: P1 } });
    // The website names no number any more; what it said stays in the profile.
    replies[`${OWN}/`] = says(LEGAL);
    await readAgain();
    await publicPage('/a', { telephone: P2 });
    expect((await stored())['profile.phone']).toBeUndefined();
    await publicPage('/b', { telephone: P3 });
    expect((await profile()).phone).toMatchObject({ value: P1, from: 'website' });
    expect((await question('profile.phone')).choices).toEqual([P1, P2, P3]);
  });

  describe('an address the website gives only in part', () => {
    const at = (postalCode?: string, addressLocality?: string) => ({
      address: {
        '@type': 'PostalAddress',
        streetAddress: 'Storgatan 12',
        postalCode,
        addressLocality,
      },
    });
    const codes = async () => {
      const choices = (await stored())['profile.address']?.choices;
      return (choices as { postalCode: string | null }[] | undefined)?.map((c) => c.postalCode);
    };
    /** The website said this once and names no address any more. */
    async function world(own: ReturnType<typeof at>) {
      await website({ '/': { ...LEGAL, ...own } });
      const { address: _, ...rest } = LEGAL;
      replies[`${OWN}/`] = says(rest);
      await readAgain();
    }

    it('hides none of the fuller ones public pages give, and one taken back is offered no more', async () => {
      await world(at(undefined, 'Exempelstad'));
      await publicPage('/a', at('123 45', 'Exempelstad'));
      const b = await publicPage('/b', at('543 21', 'Exempelstad'));
      expect((await profile()).address).toMatchObject({
        value: { postalCode: null },
        from: 'website',
      });
      expect(await codes()).toEqual([null, '123 45', '543 21']);
      await takeBack(b);
      expect(await codes()).toEqual([null, '123 45']);
    });

    it('asks nothing when the profile’s own says all that the pages differ about', async () => {
      await world(at('123 45', 'Exempelstad'));
      await publicPage('/a', at(undefined, 'Exempelstad'));
      await publicPage('/b', at('123 45'));
      const [audit] = await asMigrator<{ detail: { finds: { questions: string[] } } }>(
        t,
        `select detail from tenant.audit_log
          where tenant_id = $1::uuid and action = 'knowledge.crawl.finish'
          order by at desc, id desc limit 1`,
      );
      // The pages do differ, and neither says more than the profile has.
      expect(audit?.detail.finds.questions).toEqual(['address']);
      expect((await profile()).address).toMatchObject({ from: 'website' });
      expect(await codes()).toBeUndefined();
    });
  });

  describe('a public page taken back', () => {
    /** A website without a number, and public pages that give these. */
    async function world(...phones: string[]): Promise<string[]> {
      await website({ '/': LEGAL });
      const ids: string[] = [];
      for (const [n, telephone] of phones.entries()) {
        ids.push(await publicPage(`/${'abcd'[n]}`, { telephone }));
      }
      return ids;
    }

    it('takes its value out of the choices; one another page gives too stays', async () => {
      const [a, b, c] = (await world(P1, P2, P3, P1)) as [string, string, string];
      expect((await question('profile.phone')).choices).toEqual([P1, P2, P3]);
      // The value of the page taken back stands on another page too.
      const before = await question('profile.phone');
      const told = () =>
        asMigrator<{ payload: unknown }>(
          t,
          `select payload from tenant.outbox
            where tenant_id = $1::uuid and topic = 'knowledge.question.changed'
              and payload->>'key' = 'profile.phone' order by created_at, id`,
        );
      // Opened by the second page's reading, one choice more by the third's.
      const asked = await told();
      const event = { payload: { id: before.id, key: 'profile.phone', state: 'open' } };
      expect(asked).toEqual([event, event]);
      await takeBack(a);
      expect(await question('profile.phone')).toEqual(before);
      await takeBack(b);
      expect(await question('profile.phone')).toMatchObject({ state: 'open', choices: [P1, P3] });
      expect(await told()).toEqual([...asked, event]);
      await takeBack(c);
      expect(await question('profile.phone')).toMatchObject({ state: 'skipped', choices: [P1] });
      expect(await trails()).not.toMatch(/465 00/);
    });

    it('leaves the value of another page that waits to be read again', async () => {
      const [a, b] = (await world(P1, P2, P3)) as [string, string];
      await confirmPublicPage(t.db, t.actor(), await listed(b));
      await takeBack(a);
      // The profile took the value of the page that is read, so that one stands first.
      expect((await profile()).phone?.value).toBe(P3);
      expect((await question('profile.phone')).choices).toEqual([P3, P2]);
    });

    it('by the way back tool the same, and nothing of the pages is offered any more', async () => {
      await world(P1, P2, P3);
      await dropPublicPages(t.db, t.actor());
      expect(await question('profile.phone')).toMatchObject({ state: 'skipped' });
      expect((await profile()).phone).toBeUndefined();
      expect((await listQuestions(t.db)).questions).toEqual([
        expect.objectContaining({ key: 'profile.registerNumber', choices: [] }),
      ]);
    });

    it('leaves a legal detail that nobody gives now open without choices, and it is asked again', async () => {
      const { legalName: _, ...rest } = LEGAL;
      await website({ '/': rest });
      const a = await publicPage('/a', { legalName: 'Exempel Tak AB' });
      const b = await publicPage('/b', { legalName: 'Annat Tak AB' });
      const open = await question('profile.legalName');
      expect(open).toMatchObject({
        state: 'open',
        choices: ['Exempel Tak AB', 'Annat Tak AB'],
      });
      await takeBack(b);
      expect(await question('profile.legalName')).toMatchObject({ state: 'skipped' });
      await takeBack(a);
      expect((await profile()).legalName).toBeUndefined();
      // Nobody answered it: the next reading finds that it is still not known.
      await readAgain();
      expect(await question('profile.legalName')).toMatchObject({ state: 'open', id: open.id });
    });

    it('leaves it open at once when both values go with one page', async () => {
      const { legalName: _, ...rest } = LEGAL;
      await website({ '/': rest });
      const a = await publicPage('/a', { legalName: 'Exempel Tak AB' });
      await ask({ key: 'profile.legalName', choices: ['Exempel Tak AB', 'Exempel AB'] });
      await takeBack(a);
      const [first] = (await listQuestions(t.db)).questions;
      expect(first).toMatchObject({ key: 'profile.legalName', state: 'open', choices: [] });
    });

    it('is not brought back by the reading of the website that is still going', async () => {
      const [, b] = (await world(P1, P2)) as [string, string];
      expect((await question('profile.phone')).choices).toEqual([P1, P2]);
      await requestCrawl(t.db, t.actor(), { id: source });
      // Taken back after the finds were joined, just before the change that ends the reading.
      let taken = false;
      const stop = registerPreCommitCheck(async (change) => {
        if (change.action !== 'knowledge.crawl.finish' || taken) return;
        taken = true;
        await takeBack(b);
      });
      await run(source);
      stop();
      expect(taken).toBe(true);
      expect(await question('profile.phone')).toMatchObject({ state: 'skipped', choices: [P1] });
      expect((await profile()).phone?.value).toBe(P1);
    });

    it('is not brought back by a reading that ends while the removal is under way', async () => {
      const [, b] = (await world(P1, P2, P3)) as [string, string];
      await requestCrawl(t.db, t.actor(), { id: source });
      // Somebody holds the question lock: the removal waits for it with its work done, and the end
      // of the reading comes while nothing of that work can be seen.
      const holder = await held(lockQuestions);
      const first = holder.pid;
      const removal = takeBack(b);
      const second = await waiterFor([first]);
      const reading = run(source);
      await waiterFor([first, second]);
      holder.end();
      await Promise.all([holder.change, removal, reading]);
      expect((await question('profile.phone')).choices).toEqual([P1, P3]);
    });

    it('beside readings that end and people who answer waits for none for ever', async () => {
      const [a, b] = (await world(P1, P2, P3)) as [string, string];
      await requestCrawl(t.db, t.actor(), { id: source });
      const at = await question('profile.phone');
      const got = await Promise.allSettled([
        run(source),
        takeBack(a),
        answer(at, P4),
        takeBack(b),
        ask({ key: 'profile.phone', choices: [P3, P4] }),
        ask({ key: 'fact.pricing' }),
      ]);
      const failed = got.flatMap((one) => (one.status === 'rejected' ? [one.reason] : []));
      for (const error of failed) expect(error).toBeInstanceOf(KnowledgeConflictError);
      const now = await question('profile.phone');
      if (got[2].status === 'fulfilled') {
        expect(now).toMatchObject({ state: 'answered', answer: P4 });
        expect((await profile()).phone).toMatchObject({ value: P4, from: 'answer' });
      } else expect(JSON.stringify(now.choices)).not.toMatch(/465 00 4[12]/);
    });
  });
});
