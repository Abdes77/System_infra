// The seams between the parts of the texts (TAB6S11): one wording on its way through all of them, on
// the real modules and the database: the staff's check, into use, read by the function the mails ask,
// laid over a billing mail, and back to the mail as it is built in. Each part has tests of its own;
// here is only what one hands to the next. Everything lies in one transaction that is rolled back.
// That a tenant's process may call the function is shown in ../isolation/text-versions.test.ts.
import { authDb, type PlatformApi, type SqlRunner, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Json, TestVersion } from '@erp/experiments';
import { canonicalJson } from '@erp/workflow';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { textsInUseOf } from '../../../db/src/platform-api.ts';
import { textApply } from '../../../server-admin/src/experiments/texts.ts';
import { adminTestApp } from '../../../server-admin/src/testing.ts';
import { billingNoticeMessage, type Words } from '../../src/emails/index.ts';
import {
  BUILT_IN_REF,
  builtInSum,
  builtInTexts,
  faultsOfTexts,
  TEXT_GROUPS,
  type TextContent,
  type TextGroup,
  textFacts,
  textInUse,
} from '../../src/experiments/index.ts';
import { TEXT_CASES } from './text-cases/cases.ts';
import type { GoldenMail } from './text-cases/golden.ts';
import golden from './text-cases/golden-mails.json' with { type: 'json' };

const [TRIAL, FAILED] = TEXT_GROUPS as readonly [TextGroup, TextGroup];
/** Letters only: a run of digits could be a telephone number. */
const RUN = newId()
  .slice(-10)
  .replace(/\d/g, (digit) => 'ghijklmnop'[Number(digit)] as string);

interface Version {
  ref: string;
  content: TextContent;
}
const staff = adminTestApp({
  session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
});
/** What the staff page asks before it makes a test; the answer came through HTTP as JSON. */
async function checked(group: TextGroup, texts: Words): Promise<Version> {
  const { status, data } = await staff.call('experiments.texts.check', { group: group.key, texts });
  expect(status).toBe(200);
  expect(data).toMatchObject({ faults: [] });
  return (data as { version: Version }).version;
}
/** The version as a test of the engine keeps it. */
const kept = ({ ref, content }: Version): TestVersion => ({
  key: 'b',
  ref,
  content: content as unknown as Json,
  droppedAt: null,
  dropCode: null,
});

class RolledBack extends Error {}
async function inTx(fn: (tx: SqlRunner) => Promise<void>): Promise<void> {
  await authDb('admin')
    .transaction(async (tx) => {
      // What another run may have in use; seen by this transaction alone.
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
const answer = async (tx: SqlRunner) =>
  (await tx.query('select * from platform_api.texts_in_use()')).map(textsInUseOf);
const inUse = async (tx: SqlRunner, group: TextGroup): Promise<Version> =>
  (await textInUse(
    { texts_in_use: () => answer(tx) } as PlatformApi,
    group.key,
  )) as unknown as Version;

/** The billing mail of the group in these words, as the golden one is made. */
async function mail(group: TextGroup, words: Words | undefined): Promise<GoldenMail> {
  const { subject, html, text } = await billingNoticeMessage('payer@example.test', {
    kind: group === TRIAL ? 'trial_ending' : 'payment_failed',
    workspace: 'Acme',
    link: 'https://acme.example.test/settings/billing',
    date: new Date('2026-12-30T10:30:00.000Z'),
    words,
  });
  return { subject, html, text: text ?? '' };
}
const goldenOf = (group: TextGroup) =>
  (golden.mails as Record<string, GoldenMail>)[
    `${group.key.replace('mail.', '')}, link and date`
  ] as GoldenMail;

/** Another wording of every key of the group, each with the marks it must keep. */
const wording = (group: TextGroup): Words =>
  Object.fromEntries(
    Object.entries(builtInTexts(group)).map(([key, text]) => [
      key,
      { sv: `Annat ${RUN}: ${text}`, en: `Other ${RUN}: ${text}` },
    ]),
  );

beforeAll(() => setDbRole('admin'));
afterAll(async () => {
  setDbRole('client');
  // Nothing of this file was ever committed.
  const left = await withConn('admin', 'platform', (c) =>
    c.query('select 1 from platform.text_versions where texts::text like $1', [`%${RUN}%`]),
  );
  expect(left).toEqual([]);
});

describe('a wording on its way from the check to the mail and back', () => {
  it.each(TEXT_GROUPS.map((group) => [group.key, group] as const))(
    '%s: the same ref, sum and words at each place, and the golden mail again at the end',
    (_key, group) =>
      inTx(async (tx) => {
        const other = group === TRIAL ? FAILED : TRIAL;
        expect(await mail(group, (await inUse(tx, group)).content.texts)).toEqual(goldenOf(group));

        const version = await checked(group, wording(group));
        expect(version.content).toEqual({
          group: group.key,
          texts: wording(group),
          builtIn: builtInSum(group),
        });
        const change = await textApply.apply(tx, {
          subject: group.key,
          version: kept(version),
          testId: null,
        });

        // The function: the words alone, after their way through jsonb.
        const [row, ...more] = await answer(tx);
        expect(more).toEqual([]);
        expect(row?.groupKey).toBe(group.key);
        expect(row?.versionId).toBe((change.after as { versionId: string }).versionId);
        expect(canonicalJson(row?.texts)).toBe(canonicalJson(version.content.texts));
        const [stored] = await tx.query(
          'select sha256 from platform.text_versions where id = $1::uuid',
          [row?.versionId],
        );
        expect(stored?.sha256).toBe(version.ref);

        // What the kind says is in use is version `a` of the next test, and holds to every limit.
        const used = await inUse(tx, group);
        expect(used.ref).toBe(version.ref);
        expect(canonicalJson(used.content)).toBe(canonicalJson(version.content));
        for (const act of ['use', 'send']) {
          expect(textFacts(used, act, { group: group.key }, []).faults).toEqual([]);
        }

        // The mail: every part in the new words, with the marks filled in as in the built-in ones.
        const sent = await mail(group, used.content.texts);
        const before = goldenOf(group);
        expect(sent.subject).toBe(`Other ${RUN}: ${before.subject}`);
        // Five parts, the preview twice; none of them in Swedish.
        expect(sent.html.split(`Other ${RUN}: `)).toHaveLength(7);
        expect(sent.html).not.toContain('Annat');
        // Without them it is the golden mail, but for the spaces that fill up the preview.
        expect(
          sent.text.replaceAll(new RegExp(`other ${RUN}: `, 'gi'), '').replace(/\s+/g, ' '),
        ).toBe(before.text.replace(/\s+/g, ' '));

        // The two groups never mix.
        expect(await inUse(tx, other)).toMatchObject({ ref: BUILT_IN_REF, content: { texts: {} } });
        expect(await mail(other, used.content.texts)).toEqual(goldenOf(other));
        await expect(
          textApply.apply(tx, { subject: other.key, version: kept(version), testId: null }),
        ).rejects.toMatchObject({ code: 'invalid' });

        expect(await textApply.undo(tx, { subject: group.key, ...change })).toBe('done');
        expect(await answer(tx)).toEqual([]);
        const back = await inUse(tx, group);
        expect(back).toEqual({
          ref: BUILT_IN_REF,
          content: { group: group.key, texts: {}, builtIn: builtInSum(group) },
        });
        expect(await mail(group, back.content.texts)).toEqual(goldenOf(group));
      }),
  );

  it('both groups in use at once: each mail has its own words', () =>
    inTx(async (tx) => {
      const changes = [];
      for (const group of TEXT_GROUPS) {
        const version = kept(await checked(group, wording(group)));
        changes.push(await textApply.apply(tx, { subject: group.key, version, testId: null }));
      }
      expect((await answer(tx)).map(({ groupKey }) => groupKey)).toEqual(
        TEXT_GROUPS.map(({ key }) => key).sort(),
      );
      const words = await Promise.all(
        TEXT_GROUPS.map(async (group) => (await inUse(tx, group)).content.texts),
      );
      for (const [i, group] of TEXT_GROUPS.entries()) {
        expect(Object.keys(words[i] as Words).sort()).toEqual([...group.keys].sort());
        expect((await mail(group, words[i])).subject).toBe(
          `Other ${RUN}: ${goldenOf(group).subject}`,
        );
        expect(await mail(group, words[1 - i])).toEqual(goldenOf(group));
      }
      // One group taken back leaves the other as it is.
      expect(
        await textApply.undo(tx, {
          subject: FAILED.key,
          ...(changes[1] as (typeof changes)[number]),
        }),
      ).toBe('done');
      expect((await answer(tx)).map(({ groupKey }) => groupKey)).toEqual([TRIAL.key]);
    }));

  it('a content of 16,384 bytes goes all the way and fits the table', () =>
    inTx(async (tx) => {
      const { content } = TEXT_CASES.find(({ id }) => id === 'T24') as { content: TextContent };
      expect(Buffer.byteLength(JSON.stringify(content))).toBe(16_384);
      const version = await checked(TRIAL, content.texts);
      await textApply.apply(tx, { subject: TRIAL.key, version: kept(version), testId: null });
      const [size] = await tx.query<{ bytes: number }>(
        'select octet_length(texts::text) as bytes from platform.text_versions where sha256 = $1',
        [version.ref],
      );
      expect(size?.bytes).toBeLessThanOrEqual(20_000);
      const used = await inUse(tx, TRIAL);
      expect(canonicalJson(used)).toBe(canonicalJson(version));
      expect(faultsOfTexts(used.content)).toEqual([]);
    }));
});
