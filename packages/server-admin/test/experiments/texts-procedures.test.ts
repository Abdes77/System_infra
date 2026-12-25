// `experiments.texts.*` of the staff API (TAB6S05a, Q43.601, Q43.604). The words in use are one row
// per group for all test files, so a case that needs a wording in use lies in a transaction that is
// rolled back, which `texts_in_use` of the handlers then reads.
import { authDb, type SqlRunner, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Json, TestVersion } from '@erp/experiments';
import { faultsOfTexts, TEXT_GROUPS, type TextContent, textVersion } from '@erp/server/experiments';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { textsInUseOf } from '../../../db/src/platform-api.ts';
import { TEXT_CASES } from '../../../server/test/experiments/text-cases/cases.ts';
import { textApply } from '../../src/experiments/texts.ts';
import { adminTestApp } from '../../src/testing.ts';

const shared = vi.hoisted(() => ({ tx: null as SqlRunner | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => ({
      ...real.platformApi(...args),
      ...(shared.tx
        ? {
            texts_in_use: async () =>
              ((await shared.tx?.query('select * from platform_api.texts_in_use()')) ?? []).map(
                textsInUseOf,
              ),
          }
        : {}),
    }),
  };
});

const TRIAL = 'mail.trial_ending';
const FAILED = 'mail.payment_failed';
interface Version {
  ref: string;
  content: TextContent;
}
interface Groups {
  groups: {
    key: string;
    inUse: Version;
    keys: { key: string; part: string; builtIn: string; marks: string[] }[];
  }[];
}
interface Checked {
  faults: { key: string | null; lang: string | null; code: string }[];
  version: Version | null;
}

const staffId = newId();
const appOf = (roleKey: string, permissions?: readonly string[]) =>
  adminTestApp({
    session: { staffId, roleKey, secondFactor: true },
    ...(permissions ? { rolePermissions: async () => permissions } : {}),
  });
const owner = appOf('owner');
async function ok<T>(name: string, input?: unknown, app = owner): Promise<T> {
  const { status, data } = await app.call(`experiments.texts.${name}`, input);
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
}
const check = (group: string, texts: unknown) => ok<Checked>('check', { group, texts });

class RolledBack extends Error {}
/** One transaction, rolled back, which the handlers read the words in use from. */
async function inTx(fn: (tx: SqlRunner) => Promise<void>): Promise<void> {
  await authDb('admin')
    .transaction(async (tx) => {
      // What a broken run of texts-race.test.ts may have left; usually no row.
      await tx.query(
        'update platform.texts_in_use set version_id = null where version_id is not null',
      );
      shared.tx = tx;
      try {
        await fn(tx);
      } finally {
        shared.tx = null;
      }
      throw new RolledBack();
    })
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error;
    });
}
const put = (tx: SqlRunner, subject: string, { ref, content }: Version) => {
  const stored: TestVersion = {
    key: 'b',
    ref,
    content: content as unknown as Json,
    droppedAt: null,
    dropCode: null,
  };
  return textApply.apply(tx, { subject, version: stored, testId: null });
};

beforeAll(() => setDbRole('admin'));
afterAll(() => setDbRole('client'));

describe('experiments.texts.groups', () => {
  it('answers both groups with their keys, marks and built-in words', async () => {
    await inTx(async () => {
      const { groups } = await ok<Groups>('groups');
      expect(groups.map(({ key }) => key)).toEqual([TRIAL, FAILED]);
      groups.forEach(({ key, inUse, keys }, i) => {
        const name = key.replace('mail.', 'billingMail.');
        const parts = ['subject', 'preview', 'heading', 'intro', 'deadline', 'action'];
        expect(keys.map((k) => [k.key, k.part])).toEqual(parts.map((p) => [`${name}.${p}`, p]));
        expect(inUse).toEqual(textVersion(TEXT_GROUPS[i] as (typeof TEXT_GROUPS)[number], {}));
        for (const { builtIn, marks } of keys) {
          expect(builtIn.length).toBeGreaterThan(5);
          expect(marks).toEqual(
            Array.from(builtIn.matchAll(/\{\{(\w+)\}\}/g), ([, mark]) => mark).sort(),
          );
        }
      });
      expect(groups[0]?.keys[0]?.marks).toEqual(['workspace']);
      expect(groups[0]?.keys[4]?.marks).toEqual(['date']);
    });
  });

  it('answers the wording in use of the group that has one', async () => {
    const { version } = await check(TRIAL, {
      'billingMail.trial_ending.heading': { en: 'Only a few days are left' },
    });
    await inTx(async (tx) => {
      await put(tx, TRIAL, version as Version);
      const { groups } = await ok<Groups>('groups');
      expect(groups.map(({ inUse }) => inUse.ref)).toEqual([version?.ref, 'builtin']);
      expect(groups[0]?.inUse).toEqual(version);
      // The built-in words stay the built-in ones.
      expect(groups[0]?.keys[2]?.builtIn).not.toBe('Only a few days are left');
    });
  });
});

describe('experiments.texts.check', () => {
  // Good: all six keys, two languages, as large as a content may be; faulty: no language, no English,
  // links.
  it.each(['T03', 'T10', 'T24', 'T26', 'T37', 'T49'])('answers case %s', async (id) => {
    const found = TEXT_CASES.find((c) => c.id === id);
    if (!found) throw new Error(`no case ${id}`);
    const { group, texts } = found.content as { group: string; texts: TextContent['texts'] };
    const { faults, version } = await check(group, texts);
    expect(faults, found.say).toEqual(found.faults);
    if (found.faults.length > 0) {
      expect(version).toBeNull();
      return;
    }
    expect(version).toEqual({
      ref: expect.stringMatching(/^[0-9a-f]{64}$/),
      content: { group, texts, builtIn: expect.stringMatching(/^[0-9a-f]{64}$/) },
    });
    await inTx(async (tx) => {
      const { after } = await put(tx, group, version as Version);
      expect(after).toMatchObject({ versionId: expect.any(String) });
      // What is in use now may be tested against: it has no fault either.
      const { groups } = await ok<Groups>('groups');
      const inUse = groups.find(({ key }) => key === group)?.inUse as Version;
      expect(inUse).toEqual(version);
      expect(faultsOfTexts(inUse.content)).toEqual([]);
    });
  });

  it('answers the built-in words for no text, and apply takes them', async () => {
    const { faults, version } = await check(FAILED, {});
    expect(faults).toEqual([]);
    expect(version?.ref).toBe('builtin');
    await inTx(async (tx) => {
      expect((await put(tx, FAILED, version as Version)).after).toMatchObject({ versionId: null });
    });
  });

  it('refuses a group that does not exist at `group`, and answers texts of a wrong shape as a fault', async () => {
    for (const group of ['', 'mail.sign_in_code', '__proto__', `${TRIAL} `]) {
      const { status, data } = await owner.call('experiments.texts.check', { group, texts: {} });
      expect(status, group).toBe(422);
      expect(data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'group', code: 'unknown_group' }] },
      });
    }
    for (const texts of [null, [], 'words']) {
      expect(await check(TRIAL, texts)).toEqual({
        faults: [{ key: null, lang: null, code: 'text_shape' }],
        version: null,
      });
    }
  });
});

describe('who may ask', () => {
  const CALLS: [string, unknown][] = [
    ['groups', undefined],
    ['check', { group: TRIAL, texts: {} }],
  ];

  it('support is answered as the owner is, and neither leaves a row of the staff audit', async () => {
    for (const [name, input] of CALLS) {
      expect(await ok(name, input, appOf('support'))).toEqual(await ok(name, input));
    }
    const rows = await withConn('admin', 'platform', (c) =>
      c.query('select 1 from platform.staff_audit where staff_id = $1::uuid', [staffId]),
    );
    expect(rows).toEqual([]);
  });

  it('a role without experiments.read is refused both', async () => {
    const other = appOf('other', ['experiments.manage', 'templates.read', 'tenants.read']);
    for (const [name, input] of CALLS) {
      const { status, data } = await other.call(`experiments.texts.${name}`, input);
      expect(status, name).toBe(403);
      expect(data).toMatchObject({ code: 'FORBIDDEN' });
    }
  });
});
