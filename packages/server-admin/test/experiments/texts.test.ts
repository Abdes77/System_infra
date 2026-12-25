// `textApply` (TAB6S05a, Q43.603, Q43.607): a wording is put into use and taken back exactly to what
// was there before. The words in use are one row per group for all test files, so every case runs in
// one transaction that is rolled back; two changes at once are in texts-race.test.ts.
import { authDb, type PlatformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Json, TestVersion } from '@erp/experiments';
import {
  BUILT_IN_REF,
  columnsOf,
  type TextContent,
  type TextGroup,
  textGroup,
  textInUse,
  textVersion,
} from '@erp/server/experiments';
import { afterAll, describe, expect, it } from 'vitest';
import { textsInUseOf } from '../../../db/src/platform-api.ts';
import { platformRow } from '../../../server/test/experiments/platform-tests.ts';
import { textApply } from '../../src/experiments/texts.ts';

const TRIAL = 'mail.trial_ending';
const FAILED = 'mail.payment_failed';
const HEADING = 'billingMail.trial_ending.heading';
/** Letters only: a run of digits could be a telephone number. */
const RUN = Array.from(newId().replaceAll('-', '').slice(-10), (c) =>
  String.fromCharCode(97 + Number.parseInt(c, 16)),
).join('');
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
/** The built-in words, as a `before` or an `after` names them. */
const BUILT_IN = { versionId: null, at: expect.stringMatching(TIME) };

class RolledBack extends Error {}
/** One transaction of the staff process, rolled back; the pointers start at the built-in words. */
async function inTx(fn: (tx: SqlRunner) => Promise<void>): Promise<void> {
  await authDb('admin')
    .transaction(async (tx) => {
      // What a broken run of texts-race.test.ts may have left; usually no row.
      await tx.query(
        'update platform.texts_in_use set version_id = null where version_id is not null',
      );
      await fn(tx);
      throw new RolledBack();
    })
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error;
    });
}

const versionOf = (ref: string, content: unknown): TestVersion => ({
  key: 'b',
  ref,
  content: content as Json,
  droppedAt: null,
  dropCode: null,
});
const made = (group: string, texts: TextContent['texts']): TestVersion => {
  const { ref, content } = textVersion(textGroup(group) as TextGroup, texts);
  return versionOf(ref, content);
};
/** A wording of the trial mail whose heading holds `words`. */
const wording = (words: string) => made(TRIAL, { [HEADING]: { en: `Your trial ${RUN} ${words}` } });

const put = (tx: SqlRunner, version: TestVersion, testId: string | null = null, subject = TRIAL) =>
  textApply.apply(tx, { subject, version, testId });
const idOf = (state: Json): string => (state as { versionId: string }).versionId;

/** What the mails read: the function of the platform, asked in the same transaction. */
const inUse = (tx: SqlRunner, subject = TRIAL) =>
  textInUse(
    {
      texts_in_use: async () =>
        (await tx.query('select * from platform_api.texts_in_use()')).map(textsInUseOf),
    } as PlatformApi,
    subject,
  );
const pointer = async (tx: SqlRunner, group = TRIAL) =>
  (
    await tx.query<{ version_id: string | null; rev: number }>(
      'select version_id::text as version_id, rev from platform.texts_in_use where group_key = $1',
      [group],
    )
  )[0];
/** The wordings of this run: another run on this database may commit others meanwhile. */
const versions = (tx: SqlRunner) =>
  tx.query('select * from platform.text_versions where texts::text like $1 order by id', [
    `%${RUN}%`,
  ]);
/** What this run stored, and the pointer of the one group it moves. */
const stored = async (tx: SqlRunner) =>
  JSON.stringify([
    await versions(tx),
    await tx.query('select * from platform.texts_in_use where group_key = $1', [TRIAL]),
  ]);
const originOf = async (tx: SqlRunner, id: string) =>
  (await tx.query('select origin from platform.text_versions where id = $1::uuid', [id]))[0]
    ?.origin;

/** What a refusal says; every one of them is `invalid` and names no text. */
async function refusal(work: Promise<unknown>): Promise<unknown> {
  const error = await work.then(
    () => null,
    (e: unknown) => e as { code: string; message: string; issues: unknown },
  );
  expect(error).toMatchObject({ code: 'invalid', message: 'invalid' });
  expect(JSON.stringify(error?.issues)).not.toContain(RUN);
  return error?.issues;
}

afterAll(async () => {
  // Nothing of this file was ever committed.
  const left = await withConn('admin', 'platform', (c) =>
    c.query('select 1 from platform.text_versions where texts::text like $1', [`%${RUN}%`]),
  );
  expect(left).toEqual([]);
});

describe('apply', () => {
  it('puts a wording into use over the built-in words', () =>
    inTx(async (tx) => {
      const version = wording('ends soon');
      const { before, after } = await put(tx, version);
      expect(before).toEqual(BUILT_IN);
      expect(idOf(after)).toMatch(/^[0-9a-f-]{36}$/);
      expect(await inUse(tx)).toEqual({ ref: version.ref, content: version.content });
      const [row] = await tx.query(
        `select group_key, texts, sha256, origin from platform.text_versions where id = $1::uuid`,
        [idOf(after)],
      );
      expect(row).toEqual({
        group_key: TRIAL,
        texts: (version.content as unknown as TextContent).texts,
        sha256: version.ref,
        origin: 'staff',
      });
      // The other group is as it was.
      expect(await inUse(tx, FAILED)).toMatchObject({ ref: BUILT_IN_REF });
    }));

  it('puts a wording into use over another one', () =>
    inTx(async (tx) => {
      const first = await put(tx, wording('ends soon'));
      const rev = (await pointer(tx))?.rev as number;
      const second = await put(tx, wording('is nearly over'));
      expect(second.before).toEqual(first.after);
      expect(second.after).not.toEqual(first.after);
      expect(await pointer(tx)).toEqual({ version_id: idOf(second.after), rev: rev + 1 });
      expect((await inUse(tx))?.ref).toBe(wording('is nearly over').ref);
    }));

  it('puts the built-in words into use, and stores none', () =>
    inTx(async (tx) => {
      const nothing = await put(tx, made(TRIAL, {}));
      expect(nothing).toEqual({ before: BUILT_IN, after: BUILT_IN });
      const { after } = await put(tx, wording('ends soon'));
      const rows = await versions(tx);
      expect(await put(tx, made(TRIAL, {}))).toEqual({ before: after, after: BUILT_IN });
      expect(await versions(tx)).toEqual(rows);
      expect(await inUse(tx)).toEqual(textVersion(textGroup(TRIAL) as TextGroup, {}));
    }));

  it('stores the same words once, however their keys are ordered', () =>
    inTx(async (tx) => {
      const texts = { en: `Your trial ${RUN} ends`, sv: `Provperioden ${RUN} tar slut` };
      const first = await put(tx, made(TRIAL, { [HEADING]: texts }));
      const turned = { [HEADING]: { sv: texts.sv, en: texts.en } };
      const again = await put(tx, made(TRIAL, turned));
      expect(again.before).toEqual(first.after);
      expect(idOf(again.after)).toBe(idOf(first.after));
      await put(tx, made(TRIAL, {}));
      expect(idOf((await put(tx, made(TRIAL, turned))).after)).toBe(idOf(first.after));
      expect(await versions(tx)).toHaveLength(1);
    }));

  // A text with `$1` is an amount of money and refused; as a key it is among the refusals below.
  it('keeps quotes, a dollar and a backslash in a text to the letter', () =>
    inTx(async (tx) => {
      const text = `Don't miss '${RUN}'; -- "$a" and \\ $$::text`;
      const version = made(TRIAL, { [HEADING]: { en: text } });
      await put(tx, version);
      const words = (await inUse(tx))?.content.texts;
      expect(words).toEqual({ [HEADING]: { en: text } });
      expect((await inUse(tx))?.ref).toBe(version.ref);
    }));

  it('stores the words it checked, whatever becomes of the object it was given', () =>
    inTx(async (tx) => {
      const texts = { [HEADING]: { en: `Your trial ${RUN} ends` } };
      const version = made(TRIAL, texts);
      const { ref } = version;
      // The caller goes on with its object while the first statement waits for the pointer.
      const slow: SqlRunner = {
        ...tx,
        query: (text, params) => {
          (texts[HEADING] as { en: string }).en = `${RUN} see example.com`;
          version.ref = BUILT_IN_REF;
          return tx.query(text, params);
        },
      };
      await put(slow, version);
      const words = { [HEADING]: { en: `Your trial ${RUN} ends` } };
      expect(await inUse(tx)).toMatchObject({ ref, content: { texts: words } });
      expect(await versions(tx)).toMatchObject([{ sha256: ref, texts: words }]);
    }));

  it('gives the time of each change, later than the one before it', () =>
    inTx(async (tx) => {
      const { after } = await put(tx, wording('ends soon'));
      // As if the clock had been set back since.
      await tx.query(
        `update platform.texts_in_use set updated_at = '2999-12-31T23:59:59.999999Z'
          where group_key = $1`,
        [TRIAL],
      );
      const next = await put(tx, wording('is nearly over'));
      expect(next.before).toEqual({ ...(after as object), at: '2999-12-31T23:59:59.999999Z' });
      expect(next.after).toMatchObject({ at: '3000-01-01T00:00:00.000000Z' });
    }));

  const good = wording('ends soon');
  const content = good.content as unknown as TextContent;
  const REFUSED: [string, TestVersion, string, unknown][] = [
    ['the content of another group', made(FAILED, {}), TRIAL, 'version.content text_group'],
    ['a subject that is no group', good, 'mail.sign_in_code', 'subject text_group'],
    [
      'a text with a link',
      made(TRIAL, { [HEADING]: { en: `${RUN} see example.com` } }),
      TRIAL,
      'version.content text_link',
    ],
    [
      "a key outside the group that holds ' and $1",
      made(TRIAL, { [`${RUN}'; $1`]: { en: 'Your trial ends soon' } }),
      TRIAL,
      'version.content text_key',
    ],
    ['no content', versionOf(good.ref, null), TRIAL, 'version.content text_shape'],
    [
      'the ref of another wording',
      versionOf(wording('is over').ref, content),
      TRIAL,
      'version.ref text_ref',
    ],
    [
      'the ref of the built-in words',
      versionOf(BUILT_IN_REF, content),
      TRIAL,
      'version.ref text_ref',
    ],
    [
      'the built-in words under another ref',
      versionOf(good.ref, made(TRIAL, {}).content),
      TRIAL,
      'version.ref text_ref',
    ],
    ['a stand-in ref', versionOf(`proposal:${newId()}`, content), TRIAL, 'version.ref text_ref'],
  ];
  it.each(REFUSED)('refuses %s and writes nothing', (_say, version, subject, issue) =>
    inTx(async (tx) => {
      const before = await stored(tx);
      const statements: string[] = [];
      const watched: SqlRunner = {
        ...tx,
        query: (text, params) => {
          statements.push(text);
          return tx.query(text, params);
        },
      };
      const [path, code] = String(issue).split(' ');
      expect(await refusal(put(watched, version, null, subject))).toEqual([{ path, code }]);
      expect(statements).toEqual([]);
      expect(await stored(tx)).toBe(before);
    }),
  );

  it.each([
    ['ai', 'ai'],
    ['staff', 'staff'],
    ['kind', 'staff'],
  ] as const)('a wording of a test of origin %s is stored as %s', (origin, kept) =>
    inTx(async (tx) => {
      const row = platformRow({ origin, ...(origin === 'staff' ? { staffId: newId() } : {}) });
      const { names, marks, params } = columnsOf(row);
      await tx.query(
        `insert into platform.experiments (${names.join(', ')}) values (${marks.join(', ')})`,
        params,
      );
      const { after } = await put(tx, wording('ends soon'), row.id);
      expect(await originOf(tx, idOf(after))).toBe(kept);
      // The same words again, by staff: a wording that was stored is never changed.
      await put(tx, wording('ends soon'));
      expect(await originOf(tx, idOf(after))).toBe(kept);
    }),
  );

  it('a wording without a test, and of a test nobody knows, is of the staff', () =>
    inTx(async (tx) => {
      const alone = await put(tx, wording('ends soon'), null);
      expect(await originOf(tx, idOf(alone.after))).toBe('staff');
      const unknown = await put(tx, wording('is nearly over'), newId());
      expect(await originOf(tx, idOf(unknown.after))).toBe('staff');
    }));
});

describe('undo', () => {
  it('puts the built-in words back, once', () =>
    inTx(async (tx) => {
      const change = await put(tx, wording('ends soon'));
      const rev = (await pointer(tx))?.rev as number;
      expect(await textApply.undo(tx, { subject: TRIAL, ...change })).toBe('done');
      expect(await pointer(tx)).toEqual({ version_id: null, rev: rev + 1 });
      expect((await inUse(tx))?.ref).toBe(BUILT_IN_REF);
      const before = await stored(tx);
      expect(await textApply.undo(tx, { subject: TRIAL, ...change })).toBe('changed_since');
      expect(await stored(tx)).toBe(before);
    }));

  it('puts the wording before back, also after the built-in words', () =>
    inTx(async (tx) => {
      const first = wording('ends soon');
      const { after } = await put(tx, first);
      for (const next of [wording('is nearly over'), made(TRIAL, {})]) {
        const change = await put(tx, next);
        expect(await textApply.undo(tx, { subject: TRIAL, ...change })).toBe('done');
        expect(await inUse(tx)).toEqual({ ref: first.ref, content: first.content });
        expect((await pointer(tx))?.version_id).toBe(idOf(after));
      }
    }));

  it('leaves the same words that somebody put into use again by hand', () =>
    inTx(async (tx) => {
      const undo = (change: { before: Json; after: Json }) =>
        textApply.undo(tx, { subject: TRIAL, ...change });
      const change = await put(tx, wording('ends soon'));
      const back = await put(tx, made(TRIAL, {}));
      const byHand = await put(tx, wording('ends soon'));
      expect(idOf(byHand.after)).toBe(idOf(change.after));
      const before = await stored(tx);
      expect(await undo(change)).toBe('changed_since');
      expect(await stored(tx)).toBe(before);
      // Each change, taken back in its turn.
      for (const last of [byHand, back, change]) expect(await undo(last)).toBe('done');
      expect((await inUse(tx))?.ref).toBe(BUILT_IN_REF);
      // Put into use again after its return: that return was the only one.
      await put(tx, wording('ends soon'));
      expect(await undo(change)).toBe('changed_since');
    }));

  it('two who put the same words into use: only the later one can take them back first', () =>
    inTx(async (tx) => {
      const [one, two] = [await put(tx, wording('ends soon')), await put(tx, wording('ends soon'))];
      const undo = (change: typeof one) => textApply.undo(tx, { subject: TRIAL, ...change });
      expect(await undo(one)).toBe('changed_since');
      expect(await undo(two)).toBe('done');
      expect((await inUse(tx))?.ref).toBe(wording('ends soon').ref);
      expect(await undo(one)).toBe('done');
      expect((await inUse(tx))?.ref).toBe(BUILT_IN_REF);
    }));

  it('two changes are taken back in the other order only', () =>
    inTx(async (tx) => {
      const one = await put(tx, wording('ends soon'));
      const two = await put(tx, wording('is nearly over'));
      const undo = (change: typeof one) => textApply.undo(tx, { subject: TRIAL, ...change });
      expect(await undo(one)).toBe('changed_since');
      expect(await undo(two)).toBe('done');
      expect((await inUse(tx))?.ref).toBe(wording('ends soon').ref);
      expect(await undo(one)).toBe('done');
      expect((await inUse(tx))?.ref).toBe(BUILT_IN_REF);
      expect(await undo(two)).toBe('changed_since');
    }));

  it('takes back a change whose record went through jsonb', () =>
    inTx(async (tx) => {
      await put(tx, wording('ends soon'));
      const change = await put(tx, wording('is nearly over'));
      const [record] = await tx.query<{ before: Json; after: Json }>(
        'select $1::text::jsonb as before, $2::text::jsonb as after',
        [JSON.stringify(change.before), JSON.stringify(change.after)],
      );
      expect(record).toEqual(change);
      const { before, after } = record as typeof change;
      expect(await textApply.undo(tx, { subject: TRIAL, before, after })).toBe('done');
      expect((await inUse(tx))?.ref).toBe(wording('ends soon').ref);
    }));

  it('leaves what somebody else put into use since, a wording or the built-in words', () =>
    inTx(async (tx) => {
      const change = await put(tx, wording('ends soon'));
      for (const next of [wording('is nearly over'), made(TRIAL, {})]) {
        await put(tx, next);
        const before = await stored(tx);
        expect(await textApply.undo(tx, { subject: TRIAL, ...change })).toBe('changed_since');
        expect(await stored(tx)).toBe(before);
      }
    }));

  it('answers changed_since for a group that has no row, and refuses a state it did not give', () =>
    inTx(async (tx) => {
      const { before, after } = await put(tx, wording('ends soon'));
      const nowhere = { subject: `mail.${RUN}`, before, after };
      expect(await textApply.undo(tx, nowhere)).toBe('changed_since');
      const { versionId, at } = after as { versionId: string; at: string };
      const states = [null, {}, 'text', { versionId }, { at }, { versionId: `${RUN}'`, at }];
      for (const time of ['', 'now', '2026-01-02', '2026-13-01T00:00:00.000000Z', 7, null]) {
        states.push({ versionId, at: time } as (typeof states)[number]);
      }
      for (const bad of states as Json[]) {
        expect(await refusal(textApply.undo(tx, { subject: TRIAL, before: bad, after }))).toEqual([
          { path: 'before', code: 'invalid' },
        ]);
        expect(await refusal(textApply.undo(tx, { subject: TRIAL, before, after: bad }))).toEqual([
          { path: 'after', code: 'invalid' },
        ]);
      }
      expect((await pointer(tx))?.version_id).toBe(idOf(after));
    }));
});

describe('a transaction that breaks', () => {
  it('leaves nothing, whichever statement it breaks at', () =>
    inTx(async (tx) => {
      const before = await stored(tx);
      /** Applies on a connection that dies before statement `at`; the number of statements it ran. */
      const breaking = async (at: number) => {
        let ran = 0;
        await tx.query('savepoint attempt');
        const dying: SqlRunner = {
          ...tx,
          query: (text, params) => {
            if (ran === at) throw new Error('the connection is gone');
            ran += 1;
            return tx.query(text, params);
          },
        };
        const answer = await put(dying, wording('ends soon')).catch((e: Error) => e.message);
        await tx.query('rollback to savepoint attempt');
        expect(await stored(tx)).toBe(before);
        return answer;
      };
      let at = 0;
      while ((await breaking(at)) === 'the connection is gone') at += 1;
      // Two for the pointer, two for the wording, one that moves the pointer.
      expect(at).toBe(5);
    }));

  it('leaves nothing for another connection to see', async () => {
    const version = wording('was never sent');
    await inTx(async (tx) => {
      await put(tx, version);
      expect((await inUse(tx))?.ref).toBe(version.ref);
    });
    const left = await withConn('admin', 'platform', (c) =>
      c.query('select 1 from platform.text_versions where sha256 = $1', [version.ref]),
    );
    expect(left).toEqual([]);
  });
});
