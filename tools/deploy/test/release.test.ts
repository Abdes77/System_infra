// tools/deploy/release.mjs: which commit may go live. `main` is a line of commits, GitHub is a
// stand-in that knows it (deployments, compare), and a release is what job `deploy` does: ask,
// then record right before the first deploy command.
import { describe, expect, it } from 'vitest';
import { ENVIRONMENT, runRelease } from '../release.mjs';

/** The commits of main in order, and one of another history. */
const commit = (n: number) => String(n).padStart(40, '0');
const [A, B, C, D] = [commit(1), commit(2), commit(3), commit(4)];
const ELSEWHERE = 'f'.repeat(40);

interface Deployment {
  id: number;
  sha: string;
  environment: string;
  payload: unknown;
}

function world(options: { shuffled?: boolean; textPayload?: boolean; notes?: string } = {}) {
  const deployments: Deployment[] = [];
  const statuses: string[] = [];
  const calls: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  const fail: (number | Error)[] = [];
  const fetch = async (url: string, init: { method: string; body?: string }) => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace('/repos/o/r', '');
    calls.push(`${init.method} ${path}`);
    const failure = fail.shift();
    if (failure instanceof Error) throw failure;
    if (failure) return new Response('{}', { status: failure });
    if (path === '/deployments' && init.method === 'GET') {
      const all = deployments.filter((d) => d.environment === searchParams.get('environment'));
      if (!options.shuffled) all.reverse();
      const [size, page] = [Number(searchParams.get('per_page')), Number(searchParams.get('page'))];
      return Response.json(all.slice((page - 1) * size, page * size));
    }
    if (path === '/deployments') {
      const body = JSON.parse(init.body ?? '');
      bodies.push(body);
      const payload = options.textPayload ? JSON.stringify(body.payload) : body.payload;
      const made = { id: deployments.length + 1, sha: options.notes ?? body.ref, ...body, payload };
      deployments.push(made);
      return Response.json(made, { status: 201 });
    }
    const status = /^\/deployments\/(\d+)\/statuses$/.exec(path);
    if (status && init.method === 'GET') {
      const own = statuses.flatMap((s, i) => {
        const [id, state] = s.split(' ');
        return id === status[1] ? [{ id: i + 1, state }] : [];
      });
      return Response.json(options.shuffled ? own : own.reverse());
    }
    if (status) {
      statuses.push(`${status[1]} ${JSON.parse(init.body ?? '').state}`);
      return Response.json({}, { status: 201 });
    }
    const pair = /^\/compare\/(\w+)\.\.\.(\w+)$/.exec(path);
    const [base = '', head = ''] = pair?.slice(1) ?? [];
    const place =
      base === head
        ? 'identical'
        : [base, head].includes(ELSEWHERE)
          ? 'diverged'
          : head > base
            ? 'ahead'
            : 'behind';
    return Response.json({ status: place });
  };
  const run = async (command: string, sha: string, more: Record<string, string> = {}) => {
    const out: string[] = [];
    const lines: string[] = [];
    const code = await runRelease([command], {
      env: {
        GITHUB_TOKEN: 'token-of-the-job',
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_SHA: sha,
        GITHUB_API_URL: 'https://api.example.test',
        ...more,
      },
      fetch: fetch as unknown as typeof globalThis.fetch,
      log: (line: string) => lines.push(line),
      output: (line: string) => out.push(line),
      pauseMs: 0,
    });
    expect(lines.join('\n')).not.toContain('token-of-the-job');
    return { code, out, text: lines.join('\n') };
  };
  /** Job `deploy` of `sha`: `live` when it reached the deploy commands. */
  const deploy = async (sha: string, rollbackTo = ''): Promise<'live' | 'overtaken' | 'red'> => {
    const more = { ROLLBACK_TO: rollbackTo };
    const asked = await run('ask', sha, more);
    if (asked.code !== 0) return 'red';
    if (asked.out.includes('overtaken=true')) {
      expect(asked.out).toEqual(['go=false', 'overtaken=true']);
      return 'overtaken';
    }
    expect(asked.out).toEqual(['go=true', 'overtaken=false']);
    return (await run('record', sha, more)).code === 0 ? 'live' : 'red';
  };
  const live = () => deployments.at(-1)?.sha;
  return { deployments, statuses, calls, bodies, fail, run, deploy, live };
}

describe('which commit may go live', () => {
  it('the first release, each newer one, and the live one again', async () => {
    const w = world();
    for (const sha of [A, B, B, D]) expect(await w.deploy(sha)).toBe('live');
    expect(w.live()).toBe(D);
  });

  it('a late or repeated run of an older commit leaves the newer one live and is not red', async () => {
    const w = world();
    expect(await w.deploy(B)).toBe('live');
    expect(await w.deploy(A)).toBe('overtaken');
    expect(await w.deploy(A)).toBe('overtaken');
    expect(w.live()).toBe(B);
    await w.run('end', B, { DEPLOYMENT_ID: '1', JOB_STATUS: 'success' });
    // On the page of the run, not only in the log of the step.
    expect((await w.run('ask', A)).text).toBe(
      `::notice::release: ${A} does not go live: a newer commit was noted as released before it: ${B}`,
    );
  });

  it('of two quick merges the last one is live in every order, and the first when the last never deploys', async () => {
    for (const order of [
      [A, B, C],
      [A, C, B],
      [B, C, A],
      [C, B, A],
    ]) {
      const w = world();
      for (const sha of order) await w.deploy(sha);
      expect(w.live()).toBe(C);
    }
    // C is the head of main already, and its tests are red: B goes live all the same.
    const w = world();
    await w.deploy(A);
    expect(await w.deploy(B)).toBe('live');
  });

  it('a newer release that stopped half-way still counts: an older one does not mix with it', async () => {
    const w = world();
    await w.deploy(B);
    expect((await w.run('end', B, { DEPLOYMENT_ID: '1', JOB_STATUS: 'failure' })).code).toBe(0);
    expect(w.statuses).toEqual(['1 failure']);
    expect(await w.deploy(A)).toBe('overtaken');
    expect(await w.deploy(B)).toBe('live');
  });

  it.each([
    [[], 'has not said how it ended'],
    [['success', 'cancelled'], 'ended with failure'],
    [['failure'], 'ended with failure'],
  ])('warns when the commit that overtook it may not be live (%j)', async (ends, words) => {
    for (const shuffled of [true, false]) {
      const w = world({ shuffled });
      await w.deploy(B);
      for (const JOB_STATUS of ends) await w.run('end', B, { DEPLOYMENT_ID: '1', JOB_STATUS });
      const { code, text } = await w.run('ask', A);
      expect(code).toBe(0);
      expect(text).toMatch(/^::warning::release: /);
      expect(text).toContain(`the release of ${B} ${words}`);
      expect(text).toContain(`run its job deploy again`);
    }
  });

  it('refuses a commit of another history, and records nothing, unless the variable names it', async () => {
    const w = world();
    await w.deploy(B);
    expect(await w.deploy(ELSEWHERE)).toBe('red');
    expect(w.live()).toBe(B);
    expect(await w.deploy(ELSEWHERE, ELSEWHERE)).toBe('live');
    expect(await w.deploy(B)).toBe('red');
  });

  it('is asked again right before the deploy commands', async () => {
    const w = world();
    expect((await w.run('ask', A)).out).toContain('go=true');
    await w.deploy(B);
    const late = await w.run('record', A);
    expect(late.code).toBe(1);
    expect(late.out).toEqual([]);
    expect(w.live()).toBe(B);
  });
});

describe('a rollback on purpose', () => {
  it.each([{}, { textPayload: true }])(
    'goes to the commit the variable names (%o); the one taken back does not return by a late run, a newer one does',
    async (options) => {
      const w = world(options);
      await w.deploy(A);
      await w.deploy(C);
      expect(await w.deploy(A)).toBe('overtaken');
      expect(await w.deploy(A, A)).toBe('live');
      // Without the variable: late runs of what was taken back, and of a commit between.
      expect(await w.deploy(C)).toBe('overtaken');
      expect(await w.deploy(B)).toBe('overtaken');
      expect((await w.run('ask', C)).text).toContain(`it was rolled back to ${A}`);
      expect(await w.deploy(A)).toBe('live');
      expect(await w.deploy(C)).toBe('overtaken');
      expect(await w.deploy(D)).toBe('live');
      expect(await w.deploy(C)).toBe('overtaken');
      expect(w.live()).toBe(D);
    },
  );

  it('can be rolled back further, and forward again to the commit that was taken back', async () => {
    const w = world();
    await w.deploy(C);
    expect(await w.deploy(B, B)).toBe('live');
    expect(await w.deploy(A, A)).toBe('live');
    expect(await w.deploy(C)).toBe('overtaken');
    expect(await w.deploy(C, C)).toBe('live');
    expect(await w.deploy(D)).toBe('live');
  });

  it('holds every other commit while the variable is set, a newer one too, and says so', async () => {
    const w = world();
    await w.deploy(B);
    await w.deploy(A, A);
    expect(await w.deploy(C, A)).toBe('red');
    expect((await w.run('ask', C, { ROLLBACK_TO: A })).text).toContain(
      `RELEASE_ROLLBACK_TO names ${A}`,
    );
    expect(w.live()).toBe(A);
  });

  it('refuses a variable that is no full commit id', async () => {
    const w = world();
    await w.deploy(B);
    for (const value of [A.slice(0, 7), 'main', '*']) expect(await w.deploy(A, value)).toBe('red');
    expect(w.live()).toBe(B);
  });
});

describe('GitHub', () => {
  it('is asked for a deployment of exactly this commit, with nothing merged into it', async () => {
    const w = world();
    const { out } = await w.run('record', A);
    expect(out).toEqual(['id=1']);
    expect(w.bodies).toEqual([
      expect.objectContaining({
        ref: A,
        environment: ENVIRONMENT,
        auto_merge: false,
        required_contexts: [],
      }),
    ]);
  });

  it('is read to the end of its list, in whatever order it gives it', async () => {
    for (const shuffled of [true, false]) {
      const w = world({ shuffled });
      for (let i = 0; i < 230; i++) {
        w.deployments.push({
          id: i + 1,
          sha: i === 229 ? C : A,
          environment: ENVIRONMENT,
          payload: {},
        });
      }
      w.deployments.push({ id: 999, sha: D, environment: 'Preview', payload: {} });
      expect(await w.deploy(B)).toBe('overtaken');
    }
  });

  it('that gives no clear answer lets nothing go live; a short fault is asked again', async () => {
    const w = world();
    await w.deploy(A);
    w.fail.push(500, new Error('reset'));
    expect((await w.run('ask', B)).code).toBe(0);
    for (const failures of [[500, 502, 503], [403], [404]]) {
      w.fail.push(...failures);
      const { code, out, text } = await w.run('ask', B);
      expect([code, out]).toEqual([1, []]);
      expect(text).toMatch(/^::error::release: GitHub answered \d+ to GET/);
    }
  });

  it('that notes another commit than the one asked for lets nothing go live', async () => {
    const w = world({ notes: B });
    const { code, out } = await w.run('record', A);
    expect([code, out]).toEqual([1, []]);
  });

  it('is told once: a write that failed may have been done', async () => {
    const w = world();
    await w.deploy(A);
    w.calls.length = 0;
    // The list and the comparison answer; the note does not.
    w.fail.push(0, 0, 502);
    expect((await w.run('record', B)).code).toBe(1);
    expect(w.calls.filter((c) => c === 'POST /deployments')).toHaveLength(1);
    expect(w.live()).toBe(A);
  });

  it('wants its settings, and one known command', async () => {
    const w = world();
    expect((await w.run('ask', A, { GITHUB_TOKEN: '' })).code).toBe(1);
    expect((await w.run('ask', 'main')).code).toBe(1);
    expect((await w.run('end', A, { DEPLOYMENT_ID: '' })).code).toBe(1);
    expect((await w.run('deploy', A)).code).toBe(2);
    expect(w.live()).toBeUndefined();
  });
});
