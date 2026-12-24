// The alert of the missing canary (TLFCS23): what the app's key asks of the bucket, that only a clear
// "not there" is told, that no bucket tells nothing, and how the alert opens and closes. The rule of
// the engine cases has a code of this file, so that no other file meets its alert.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { FINDER_CANARY_KEY, finderCanaryMissing } from '@erp/server/adapters';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { FINDER_CANARY_RULE, finderCanaryRule } from '../../src/fleet/finder-canary.ts';

afterEach(() => vi.unstubAllEnvs());

const bucketWith = (answer: () => Promise<unknown>) => {
  const sent: { name: string; input: unknown }[] = [];
  return {
    sent,
    async send(command: unknown) {
      const given = command as { constructor: { name: string }; input: unknown };
      sent.push({ name: given.constructor.name, input: given.input });
      return answer();
    },
  };
};
const holding = (...keys: string[]) =>
  bucketWith(async () => ({ Contents: keys.map((Key) => ({ Key })) }));

describe('finderCanaryMissing', () => {
  it('asks once, for one name, and is true only when the canary itself is not there', async () => {
    vi.stubEnv('FILES_S3_BUCKET', 'erp-files-test');
    const there = holding(FINDER_CANARY_KEY);
    expect(await finderCanaryMissing({ client: there })).toBe(false);
    expect(there.sent).toEqual([
      {
        name: 'ListObjectsV2Command',
        input: { Bucket: 'erp-files-test', Prefix: 't/finder-canary', MaxKeys: 1 },
      },
    ]);
    expect(await finderCanaryMissing({ client: holding() })).toBe(true);
    expect(await finderCanaryMissing({ client: bucketWith(async () => ({ KeyCount: 0 })) })).toBe(
      true,
    );
    expect(await finderCanaryMissing({ client: holding('t/finder-canary-2') })).toBe(true);
  });

  it('without a bucket nothing is asked: null', async () => {
    vi.stubEnv('FILES_S3_BUCKET', ' ');
    const client = holding();
    expect(await finderCanaryMissing({ client })).toBe(null);
    expect(client.sent).toEqual([]);
    expect(await finderCanaryMissing()).toBe(null);
    expect(await FINDER_CANARY_RULE.evaluate({ now: new Date() })).toEqual([]);
  });

  it('a refusal, a failure and no answer are errors that name nothing, not "missing"', async () => {
    vi.stubEnv('FILES_S3_BUCKET', 'erp-files-test');
    const failing = (name: string, status?: number) =>
      bucketWith(() =>
        Promise.reject(
          Object.assign(new Error('https://erp-files-test/t/secret'), {
            name,
            ...(status ? { $metadata: { httpStatusCode: status } } : {}),
          }),
        ),
      );
    const never = bucketWith(() => new Promise(() => {}));
    for (const client of [
      failing('AccessDenied', 403),
      failing('NoSuchBucket', 404),
      failing('SlowDown', 503),
      failing('TimeoutError'),
      never,
    ]) {
      const said = await finderCanaryMissing({ client, timeoutMs: 20 }).then(String, String);
      expect(said).toMatch(/store_failed|look for the canary failed/);
      expect(said).not.toMatch(/erp-files-test|secret/);
    }
  });
});

describe('the alert', () => {
  const code = `finder_canary_${newId().replaceAll('-', '').slice(-10)}`;
  afterAll(() =>
    withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.alerts where rule = $1', [code]),
    ),
  );

  it('opens when the file is missing, stays while nobody can tell, and closes when it is back', async () => {
    let state: boolean | null | 'down' = null;
    const real = finderCanaryRule(async () => {
      if (state === 'down') throw new Error('no answer');
      return state;
    });
    const rule = {
      ...real,
      code,
      evaluate: async (ctx: Parameters<typeof real.evaluate>[0]) =>
        (await real.evaluate(ctx)).map((c) => ({ ...c, key: code })),
    };
    const run = async (now: typeof state) => {
      state = now;
      const { opened, updated, resolved } = await evaluateRules({
        rules: [rule],
        now: new Date(),
        deps: { env: {} },
      });
      return { opened, updated, resolved };
    };
    const nothing = { opened: 0, updated: 0, resolved: 0 };
    expect(await run(null)).toEqual(nothing);
    expect(await run('down')).toEqual(nothing);
    expect(await run(true)).toEqual({ ...nothing, opened: 1 });
    expect(await run('down')).toEqual(nothing);
    expect(await run(true)).toEqual({ ...nothing, updated: 1 });
    expect(await run(false)).toEqual({ ...nothing, resolved: 1 });
  });
});
