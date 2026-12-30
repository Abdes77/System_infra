// @vitest-environment node
// The live tool against a made-up LinkedIn (`linkedin-net.ts`): what keeps the page clean and secrets
// unprinted. Everything goes through a `send` of the test, never `fetch`. The questions have a file of their
// own, `live-linkedin-questions.test.ts`.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { WireRequest } from '../../../packages/posts/src/index.ts';
import { linkedin } from '../../../packages/posts-wire-linkedin/src/index.ts';
import { liveCheck, sendOf } from '../live-linkedin.mjs';
import {
  BYTES,
  bodyOf,
  type Call,
  CODE,
  envOf,
  files,
  type Hook,
  isCounted,
  isDelete,
  isEdit,
  isList,
  isLook,
  isNewComment,
  isPublish,
  isRoles,
  isSpoken,
  isUpload,
  type Json,
  json,
  nth,
  PAGE,
  PERSON,
  pretended,
  problem,
  removeFiles,
  START,
  TOKEN,
} from './linkedin-net.ts';

const FILES = files();
const ENV = envOf(FILES);
afterAll(removeFiles);
afterEach(() => void vi.restoreAllMocks());
const MINUTE = 60_000;
const YES = [`--yes=${PAGE}`, '--part=1'];
const fake = () => pretended(ENV);
type Fake = ReturnType<typeof fake>;

function nothingSecret(g: Fake) {
  const text = g.said();
  const secrets = [TOKEN, 'planted', 'Paula', 'Plantedname', 'dms-uploads', 'sau=', 'https://'];
  for (const secret of secrets) expect(text).not.toContain(secret);
}
/** The posts the run made, by the ids LinkedIn's answers named. */
const deletedPaths = (g: Fake) => g.calls.filter(isDelete).map((c) => c.path);
/** The entries of a list that `keep` leaves. */
const listed = (
  act: () => { status: number; body: Uint8Array },
  change: (rows: Json[]) => Json[],
) => {
  const told = act() as Parameters<typeof bodyOf>[0];
  const body = bodyOf(told);
  return json(told.status, { ...body, elements: change(body.elements) });
};

describe('a whole run', () => {
  it('[good run] makes, looks, changes and leaves nothing but what was there', async () => {
    const g = fake();
    const own = g.foreign('Our own news.');
    let before = '';
    g.state.hook = (call) => {
      if (isPublish(call) && before === '') before = g.said();
      return undefined;
    };
    expect(await g.part(1)).toBe(0);
    expect(g.standing().map(({ id }) => id)).toEqual([own]);
    expect(before).toContain(`the code of this run: ${CODE}`);
    expect(before).toContain('may be deleted by hand');
    expect(g.said()).toContain(`the page: ${PAGE} "Page of ${PAGE}"`);
    expect(g.said()).toContain(`nothing of this run stands on the page (code ${CODE})`);
    expect(g.said()).toContain('changed, and the list shows the new text');
    expect(g.counted()).toBeLessThanOrEqual(100);
    expect(g.said()).toContain(`calls to LinkedIn: ${g.counted()}`);
    nothingSecret(g);
  });

  it('[good run] every text, a changed one too, says what it is and carries the code', async () => {
    const g = fake();
    await g.part(1);
    const texts = [
      ...g.calls.filter(isPublish).map((c) => c.body.commentary),
      ...g.calls.filter(isEdit).map((c) => c.body.patch.$set.commentary),
    ];
    expect(texts.length).toBeGreaterThan(8);
    for (const text of texts) {
      expect(text).toMatch(new RegExp(`^Test, please ignore\\. Code ${CODE}, post \\d+\\.`));
    }
  });

  it('[good run] the first post is looked at by its id and found in the list', async () => {
    const g = fake();
    await g.part(1);
    const first = g.calls.findIndex(isPublish);
    expect(isLook(g.calls[first + 1] as Call)).toBe(true);
    expect(isList(g.calls[first + 2] as Call)).toBe(true);
  });

  it('[good run] after the last delete it reads the list at once and after 60 seconds', async () => {
    const g = fake();
    await g.part(1);
    const last = g.calls.findLastIndex(isDelete);
    const after = g.calls.slice(last + 1);
    expect(after.map(isList)).toEqual([true, true]);
    expect((after[1] as Call).at - (after[0] as Call).at).toBe(MINUTE);
  });
});

describe('before anything is sent', () => {
  it('[no --yes] lists what it would do and what is missing, and sends nothing', async () => {
    const env = { ...ENV, POSTS_LIVE_LINKEDIN_TOKEN: '', POSTS_LIVE_LINKEDIN_VIDEO: undefined };
    for (const args of [[], ['--part=2']]) {
      const g = pretended(env);
      expect(await g.check(args)).toBe(0);
      expect(g.calls).toEqual([]);
      expect(g.said()).toContain('missing: POSTS_LIVE_LINKEDIN_TOKEN, POSTS_LIVE_LINKEDIN_VIDEO');
      expect(g.said()).toContain('part 2');
      expect(g.said().includes('part 1,')).toBe(args.length === 0);
    }
  });

  it('[--yes] bare, with another number, without a part or with a strange one: 2', async () => {
    for (const args of [
      ['--yes', '--part=1'],
      ['--yes=', '--part=1'],
      ['--yes=1000002', '--part=1'],
      [`--yes=${PAGE} `, '--part=1'],
      [`--yes=${PAGE}`],
      [`--yes=${PAGE}`, '--part'],
      [`--yes=${PAGE}`, '--part=3'],
      [...YES, '--part=2'],
      [...YES, `--yes=${PAGE}`],
    ]) {
      const g = fake();
      expect(await g.check(args), args.join(' ')).toBe(2);
      expect(g.calls).toEqual([]);
    }
  });

  it('[arguments] an unknown one is not repeated: it may be the token', async () => {
    const g = pretended({});
    expect(await g.check([...YES, TOKEN])).toBe(2);
    expect(g.said()).toContain('an argument is not known');
    nothingSecret(g);
  });

  it('[variables] each missing one ends with 2 and is named', async () => {
    for (const name of Object.keys(ENV)) {
      const g = pretended({ ...ENV, [name]: undefined });
      expect(await g.part(1)).toBe(2);
      expect(g.calls).toEqual([]);
      expect(g.said()).toContain(`missing: ${name}`);
    }
  });

  it('[variables] a value that cannot be used ends with 2, and in CI nothing runs', async () => {
    const small = join(FILES.dir, 'small.mp4');
    writeFileSync(small, '0000ftypmp42');
    const cases: [string, string][] = [
      ['POSTS_LIVE_LINKEDIN_TOKEN', `${TOKEN}\nmore`],
      ['POSTS_LIVE_LINKEDIN_PICTURE', FILES.video],
      ['POSTS_LIVE_LINKEDIN_PICTURE', join(FILES.dir, 'none.jpg')],
      ['POSTS_LIVE_LINKEDIN_VIDEO', FILES.picture],
      ['POSTS_LIVE_LINKEDIN_VIDEO', small],
      ['CI', 'true'],
    ];
    for (const [name, value] of cases) {
      const g = pretended({ ...ENV, [name]: value });
      expect(await g.part(1), name).toBe(2);
      expect(g.calls).toEqual([]);
      expect(g.said()).toContain(name);
      expect(g.said()).not.toContain(value);
    }
    const env = { ...ENV, POSTS_LIVE_LINKEDIN_ORGANIZATION_ID: 'urn:1' };
    const g = pretended(env);
    expect(await g.check(['--yes=urn:1', '--part=1'])).toBe(2);
    expect(g.calls).toEqual([]);
  });

  it('[defaults] nothing has one', async () => {
    const whole: Json = {
      send: async () => null,
      env: ENV,
      args: [],
      now: () => new Date(START),
      sleep: async () => {},
      say: () => {},
      code: CODE,
      stop: new AbortController().signal,
    };
    for (const name of Object.keys(whole)) {
      await expect(liveCheck({ ...whole, [name]: undefined } as never)).rejects.toThrow(TypeError);
    }
  });

  it('[program] without variables it prints the plan and ends with 0', () => {
    const tool = fileURLToPath(new URL('../live-linkedin.mjs', import.meta.url));
    const env = { PATH: process.env.PATH ?? '' };
    const { status, stdout, stderr } = spawnSync(process.execPath, [tool], {
      env,
      encoding: 'utf8',
    });
    expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
    expect(stdout).toContain('missing: POSTS_LIVE_LINKEDIN_ORGANIZATION_ID');
  });
});

describe('the page', () => {
  const roles =
    (change: (row: Json) => Json): Hook =>
    (call, act) =>
      isRoles(call) ? listed(act, (rows) => rows.map(change)) : undefined;
  const without: Hook = (call, act) =>
    isRoles(call) ? listed(act, (rows) => rows.slice(1)) : undefined;
  const isFacts = (c: Call) => c.path === '/rest/organizationsLookup' && !c.query.includes(',');

  it('[wrong page] not in the list, or not to be posted for: 2 and nothing made', async () => {
    for (const [hook, words] of [
      [without, 'is not among those of this sign-in'],
      [roles((row) => ({ ...row, role: 'ANALYST' })), '(role_missing)'],
    ] as const) {
      const g = fake();
      g.state.hook = hook;
      expect(await g.part(1)).toBe(2);
      expect(g.calls.every((c) => c.method === 'GET')).toBe(true);
      expect(g.said()).toContain(words);
    }
  });

  it('[unreadable] the list, the names or the facts: 2 and nothing made', async () => {
    const isNames = (c: Call) => c.path === '/rest/organizationsLookup' && c.query.includes(',');
    for (const test of [isRoles, isNames, isFacts]) {
      for (const told of [problem(403), problem(429), json(200, {}), 'throw'] as const) {
        const g = fake();
        g.state.hook = (call) => (test(call) ? told : undefined);
        expect(await g.part(1)).toBe(2);
        expect(g.calls.every((c) => c.method === 'GET')).toBe(true);
        nothingSecret(g);
      }
    }
  });

  it('[another page] a request that names another organisation is never sent', async () => {
    const other = '1000002';
    const swap = (r: WireRequest): WireRequest => ({
      ...r,
      url: r.url.replaceAll(PAGE, other),
      ...(typeof r.body === 'string' ? { body: r.body.replaceAll(PAGE, other) } : {}),
      ...(r.account === undefined ? {} : { account: other }),
    });
    for (const name of ['look', 'publish', 'prepare', 'edit', 'remove', 'facts'] as const) {
      const real = linkedin[name] as (...of: never[]) => WireRequest | null;
      vi.spyOn(linkedin, name).mockImplementation(((...of: never[]) => {
        const request = real(...of);
        return request && swap(request);
      }) as never);
      const g = fake();
      const code = await g.part(1);
      vi.restoreAllMocks();
      expect(code, name).toBe(name === 'facts' ? 2 : 1);
      const texts = g.calls.map(({ request }) => JSON.stringify([request.account, request.body]));
      expect(texts.join(), name).not.toContain(other);
      expect(g.said()).toContain('foreign_request');
    }
  });

  it('[another page] nor one the tool writes itself', async () => {
    const { notices } = linkedin.comments as Required<NonNullable<typeof linkedin.comments>>;
    const real = notices.request;
    const g = fake();
    vi.spyOn(notices, 'request').mockImplementation((account, since, page) => {
      const request = real(account, since, page);
      // The second one is built into the tool's own request for a piece of the list.
      const isFirst = g.calls.every((c) => !c.path.endsWith('Notifications'));
      return isFirst ? request : { ...request, url: request.url.replace(PAGE, '1000002') };
    });
    expect(await g.part(2)).toBe(1);
    expect(g.count((c) => c.query.includes('1000002') && c.path.endsWith('Notifications'))).toBe(0);
    expect(g.mine()).toEqual([]);
  });

  it('[another page] nor one that the wire says nothing about', async () => {
    const { notices } = linkedin.comments as Required<NonNullable<typeof linkedin.comments>>;
    const [real, accountOf] = [notices.request, linkedin.accountOf];
    const isOther = (r: WireRequest) =>
      r.url.includes('1000002') && r.url.includes('Notifications');
    vi.spyOn(linkedin, 'accountOf').mockImplementation((r) => (isOther(r) ? null : accountOf(r)));
    const g = fake();
    vi.spyOn(notices, 'request').mockImplementation((account, since, page) => {
      const request = real(account, since, page);
      const isFirst = g.calls.every((c) => !c.path.endsWith('Notifications'));
      return isFirst ? request : { ...request, url: request.url.replace(PAGE, '1000002') };
    });
    expect(await g.part(2)).toBe(1);
    expect(g.said()).toContain('nothing more is made (foreign_request)');
    expect(g.calls.some(({ request }) => isOther(request))).toBe(false);
  });

  it('[another post] a change or a delete of a post that is none of the run is never sent', async () => {
    for (const name of ['edit', 'remove'] as const) {
      const g = fake();
      const own = g.foreign('Our own news.');
      const real = linkedin[name] as (...of: unknown[]) => WireRequest;
      vi.spyOn(linkedin, name).mockImplementation(((
        account: unknown,
        _id: string,
        ...of: unknown[]
      ) => real(account, own, ...of)) as never);
      expect(await g.part(1)).toBe(1);
      vi.restoreAllMocks();
      expect(g.count((c) => c.method !== 'GET' && c.path.includes(own))).toBe(0);
      expect(g.standing().map(({ id }) => id)).toContain(own);
    }
  });

  it('[another post] nor is an answer to a comment of others, or one without our words', async () => {
    const { answer } = linkedin.comments as NonNullable<typeof linkedin.comments>;
    const real = answer.request;
    const other = 'urn:li:comment:(urn:li:activity:6999999999999999999,6999999999999999998)';
    for (const change of [
      (...[account, to, text]: Parameters<typeof real>) =>
        real(account, { ...to, comment: other }, text),
      (...[account, to]: Parameters<typeof real>) => real(account, to, 'Other words.'),
    ]) {
      vi.spyOn(answer, 'request').mockImplementation(change);
      const g = fake();
      const code = await g.part(2);
      vi.restoreAllMocks();
      expect(code).toBe(1);
      expect(g.said()).toContain('nothing more is made (foreign_request)');
      expect(g.calls.filter(isSpoken).every(isNewComment)).toBe(true);
      expect(g.mine()).toEqual([]);
    }
  });

  it('[uploads] a file goes to no address but the one LinkedIn handed out for it', async () => {
    const real = linkedin.prepare;
    vi.spyOn(linkedin, 'prepare').mockImplementation((t, done) => {
      const request = real(t, done);
      if (request?.uploadOf === undefined) return request;
      return { ...request, url: 'https://www.linkedin.com/dms-uploads/another' };
    });
    const g = fake();
    const code = await g.part(1);
    vi.restoreAllMocks();
    expect(code).toBe(1);
    expect(g.count(isUpload)).toBe(0);
    expect(g.said()).toContain('nothing more is made (foreign_request)');
    expect(g.mine()).toEqual([]);
  });
});

describe('when something goes wrong', () => {
  it('[in the middle] broken looks, a refused post and a broken upload: all deleted', async () => {
    const isLater = nth(isPublish, 4);
    const isBroken = nth(isUpload, 2);
    const g = fake();
    g.state.hook = (call) => {
      if (isLater(call)) return problem(400, 'INVALID_VALUE');
      if (isBroken(call)) return problem(500);
      return isLook(call) && g.count(isPublish) > 6 ? problem(500) : undefined;
    };
    expect(await g.part(1)).toBe(0);
    expect(g.mine()).toEqual([]);
    expect(g.count(isPublish)).toBeGreaterThan(5);
  });

  it('[delete refused] exit 1 with its id and the code, and the others are deleted', async () => {
    const g = fake();
    g.state.hook = (call) =>
      isDelete(call) && call.path.endsWith('001') ? problem(403, 'ACCESS_DENIED') : undefined;
    expect(await g.part(1)).toBe(1);
    const [left, ...more] = g.mine();
    expect(more).toEqual([]);
    expect(g.said()).toContain(`a post may still stand: ${left?.id} code ${CODE} (no_right)`);
  });

  it('[delete refused] of a post that no list shows any longer: still exit 1', async () => {
    const g = fake();
    g.state.hook = (call, act) => {
      if (isDelete(call) && call.path.endsWith('001')) {
        act();
        return problem(403, 'ACCESS_DENIED');
      }
      return undefined;
    };
    expect(await g.part(1)).toBe(1);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain('a post may still stand: urn:li:share:7000000000000000001');
  });

  it('[deleted, it was said] a 204 while the post still stands', async () => {
    const isMine = (c: Call) => isDelete(c) && c.path.endsWith('001');
    const once = nth(isMine, 1);
    const g = fake();
    g.state.hook = (call) => (once(call) ? json(204, '') : undefined);
    expect(await g.part(1)).toBe(0);
    expect(g.mine()).toEqual([]);

    const always = fake();
    always.state.hook = (call) => (isMine(call) ? json(204, '') : undefined);
    expect(await always.part(1)).toBe(1);
    expect(always.mine()).toHaveLength(1);
    expect(always.said()).toContain(`7000000000000000001 code ${CODE} (still_there)`);
  });

  it('[lost answer] of a post that the list shows: it goes on, and the post is deleted', async () => {
    for (const lost of ['throw', problem(500), json(201, {}), json(400, 'no error')] as const) {
      const isLost = nth(isPublish, 3);
      const g = fake();
      g.state.hook = (call, act) => {
        if (!isLost(call)) return undefined;
        act();
        return lost;
      };
      expect(await g.part(1)).toBe(0);
      expect(g.mine()).toEqual([]);
      expect(g.said()).toContain('no clear answer, the list of the page is read');
      expect(g.count(isPublish)).toBeGreaterThan(5);
    }
  });

  it('[lost answer] a post that shows only in the second list after the deletes', async () => {
    const isLost = nth(isPublish, 3);
    const g = fake();
    let hidden = '';
    g.state.hook = (call, act) => {
      if (isLost(call)) {
        hidden = act().headers['x-restli-id'] as string;
        return 'throw';
      }
      const lists = g.calls.slice(g.calls.findLastIndex(isDelete)).filter(isList).length;
      const isTime = g.count(isDelete) > 0 && lists >= 2;
      if (!isList(call) || isTime) return undefined;
      return listed(act, (rows) => rows.filter(({ id }) => id !== hidden));
    };
    expect(await g.part(1)).toBe(0);
    expect(hidden).not.toBe('');
    expect(deletedPaths(g).at(-1)).toBe(`/rest/posts/${hidden}`);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain('nothing more is made (lost)');
  });

  it('[lost answer] a post that never shows: nothing more is made, exit 1, the code', async () => {
    for (const lost of ['throw', problem(503), json(429, 'no error')] as const) {
      const isLost = nth(isPublish, 3);
      const g = fake();
      g.state.hook = (call) => (isLost(call) ? lost : undefined);
      expect(await g.part(1)).toBe(1);
      expect(g.count(isPublish)).toBe(3);
      expect(g.mine()).toEqual([]);
      expect(g.said()).toContain(`a post may still appear: look for the code ${CODE}`);
      expect(g.said()).toContain('ids known: urn:li:share:7000000000000000001');
    }
  });

  it('[foreign posts] one without the code of this run is left alone', async () => {
    const g = fake();
    const own = [
      g.foreign('Test, please ignore. Code other000, post 1.'),
      g.foreign('Test, please ignore.'),
    ];
    expect(await g.part(1)).toBe(0);
    expect(g.standing().map(({ id }) => id)).toEqual(own);
    for (const id of own) expect(deletedPaths(g)).not.toContain(`/rest/posts/${id}`);
  });

  it('[any state] an entry with the code is deleted, also where the wire reads no list', async () => {
    const isLost = nth(isPublish, 3);
    const g = fake();
    let odd = '';
    g.state.hook = (call, act) => {
      if (isLost(call)) {
        odd = act().headers['x-restli-id'] as string;
        return 'throw';
      }
      if (!isList(call)) return undefined;
      return listed(act, (rows) =>
        rows.map((row) => (row.id === odd ? { ...row, lifecycleState: 'ARCHIVED' } : row)),
      );
    };
    expect(await g.part(1)).toBe(0);
    expect(deletedPaths(g)).toContain(`/rest/posts/${odd}`);
    expect(g.mine()).toEqual([]);
  });

  it('[another author] an entry with the code that is not ours is named and not touched', async () => {
    const g = fake();
    const odd = 'urn:li:share:6999999999999999999';
    g.state.hook = (call, act) => {
      if (!isList(call) || g.count(isPublish) === 0) return undefined;
      const author = 'urn:li:organization:1000002';
      return listed(act, (rows) => [
        ...rows,
        ...rows.slice(0, 1).map((row) => ({ ...row, id: odd, author })),
        ...(rows.length === 0 ? [{ id: odd, author, commentary: CODE }] : []),
      ]);
    };
    expect(await g.part(1)).toBe(1);
    expect(deletedPaths(g)).not.toContain(`/rest/posts/${odd}`);
    expect(g.said()).toContain(`an entry with the code ${CODE} is not one the tool can delete`);
  });

  it('[never listed] a first post that no list shows: no second one is made', async () => {
    const g = fake();
    g.state.hook = (call, act) => (isList(call) ? listed(act, () => []) : undefined);
    expect(await g.part(1)).toBe(0);
    expect(g.count(isPublish)).toBe(1);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain('nothing more is made (not_in_list)');
  });

  it('[unreadable list] at the end: exit 1, although all was deleted', async () => {
    const g = fake();
    g.state.hook = (call) =>
      isList(call) && g.count((c) => c.path.includes('images')) > 0 ? problem(500) : undefined;
    expect(await g.part(1)).toBe(1);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain(`the list of the page cannot be read (unclear), code ${CODE}`);
  });

  it('[stopped] while a post is under way: its answer is awaited, nothing more is made', async () => {
    const isThird = nth(isPublish, 3);
    const g = fake();
    g.state.hook = (call) => {
      if (isThird(call)) g.stop.abort();
      return undefined;
    };
    expect(await g.part(1)).toBe(0);
    expect(g.count(isPublish)).toBe(3);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain('nothing more is made (stopped)');
    expect(g.answered('state_after_201_article')).toBe('unclear (not_tried)');
  });

  it('[stopped] an answer that never comes is waited for 60 seconds, then the end finds it', async () => {
    const isThird = nth(isPublish, 3);
    const g = fake();
    g.state.hook = (call, act) => {
      if (!isThird(call)) return undefined;
      act();
      g.stop.abort();
      return 'never';
    };
    expect(await g.part(1)).toBe(0);
    const at = g.calls.findLastIndex(isPublish);
    expect((g.calls[at + 1] as Call).at - (g.calls[at] as Call).at).toBe(MINUTE);
    expect(g.mine()).toEqual([]);
  });

  it('[stopped] before the first post: nothing is made', async () => {
    const g = fake();
    g.state.hook = (call) => {
      if (isRoles(call)) g.stop.abort();
      return undefined;
    };
    expect(await g.part(1)).toBe(2);
    expect(g.calls).toHaveLength(1);
  });
});

describe('the calls of a day', () => {
  it('[429] in the middle: nothing more is made, and all is deleted', async () => {
    const isIt = nth(isLook, 3);
    const g = fake();
    g.state.hook = (call) => (isIt(call) ? problem(429) : undefined);
    expect(await g.part(1)).toBe(0);
    expect(g.said()).toContain('nothing more is made (rate)');
    const after = g.calls.slice(g.calls.findIndex(isLook));
    expect(after.filter(isUpload)).toEqual([]);
    expect(g.mine()).toEqual([]);
  });

  it('[429] to a delete: again after 60 seconds, three times, then printed with its id', async () => {
    const g = fake();
    g.state.hook = (call) =>
      isDelete(call) && call.path.endsWith('001') ? problem(429) : undefined;
    expect(await g.part(1)).toBe(1);
    const at = g.calls.filter((c) => isDelete(c) && c.path.endsWith('001')).map((c) => c.at);
    const waits = at.slice(1, 4).map((time, i) => time - (at[i] as number));
    expect(waits).toEqual([MINUTE, MINUTE, MINUTE]);
    // Those are the waits of the delete itself, not the rounds of the end.
    const between = g.calls.filter((c) => c.at > (at[0] as number) && c.at < (at[3] as number));
    expect(between.filter(isList)).toEqual([]);
    expect(g.said()).toContain('a post may still stand: urn:li:share:7000000000000000001');
    expect(g.mine()).toHaveLength(1);
  });

  it('[100 calls] and then 429 for ever: everything is deleted', async () => {
    // Every post stays at work for ever, so each way uses all the looks it may.
    const slow: Hook = (call, act) => {
      if (!isLook(call)) return undefined;
      const told = act();
      if (told.status !== 200) return told;
      return json(200, { ...bodyOf(told), lifecycleState: 'PUBLISH_REQUESTED' });
    };
    for (const part of [1, 2] as const) {
      for (const isSlow of [false, true]) {
        const g = fake();
        g.state.hook = (call, act) => {
          if (isCounted(call) && g.counted() > 100) return problem(429);
          return isSlow ? slow(call, act) : undefined;
        };
        expect(await g.part(part)).toBe(0);
        expect(g.mine()).toEqual([]);
        expect(g.counted()).toBeLessThanOrEqual(100);
        expect(g.said().includes('nothing more is made (calls)')).toBe(isSlow && part === 1);
      }
    }
  });
});

describe('the calls of a day, when answers are lost', () => {
  it('[100 calls] every post is lost and found late: everything is deleted all the same', async () => {
    for (const part of [1, 2] as const) {
      // The same words again are taken here: refused and unanswered they would never show.
      const g = pretended(ENV, { refusesDuplicates: false, picturesTakeMs: 18_000 });
      let since = 0;
      let hidden = '';
      g.state.hook = (call, act) => {
        if (isCounted(call) && g.counted() > 100) return problem(429);
        if (isPublish(call)) {
          hidden = act().headers['x-restli-id'] ?? hidden;
          since = g.state.time;
          return 'throw';
        }
        if (isLook(call) && act().status === 200) {
          return json(200, { ...bodyOf(act()), lifecycleState: 'PUBLISH_REQUESTED' });
        }
        if (!isList(call) || g.state.time >= since + 2 * MINUTE) return undefined;
        return listed(act, (rows) => rows.filter(({ id }) => id !== hidden));
      };
      expect(await g.part(part)).toBe(0);
      expect(g.mine()).toEqual([]);
      expect(g.counted()).toBeLessThanOrEqual(100);
      // When the end begins, two deletes for each post and ten calls for the lists are left.
      const rest = g.calls.findLastIndex((c) => !isDelete(c) && !isList(c)) + 1;
      const first = g.calls.findIndex((c, at) => at >= rest && isDelete(c)) - 1;
      const used = g.calls.slice(0, first).filter(isCounted).length;
      expect(used + 2 * g.count(isPublish) + 10).toBeLessThanOrEqual(100);
    }
  });
});

describe('what is printed', () => {
  const KINDS: Record<string, (c: Call) => boolean> = {
    roles: isRoles,
    lookup: (c) => c.path === '/rest/organizationsLookup',
    publish: isPublish,
    look: isLook,
    list: isList,
    edit: isEdit,
    delete: isDelete,
    start: (c) => c.query === '?action=initializeUpload',
    finish: (c) => c.query === '?action=finalizeUpload',
    upload: isUpload,
    status: (c) => c.method === 'GET' && /\/(images|videos)/.test(c.path),
    comment: isNewComment,
    answer: (c) => isSpoken(c) && !isNewComment(c),
    comments: (c) => c.method === 'GET' && c.path.includes('socialActions'),
    notices: (c) => c.path.endsWith('Notifications'),
    people: (c) => c.path === '/v2/people',
    figures: (c) => c.path.endsWith('ShareStatistics'),
  };

  it('[nothing secret] from errors thrown at each kind of request, whatever they hold', async () => {
    for (const [kind, test] of Object.entries(KINDS)) {
      for (const part of [1, 2] as const) {
        const g = fake();
        g.state.hook = (call) => (test(call) ? 'throw' : undefined);
        await g.part(part);
        nothingSecret(g);
        // What stands there is named.
        for (const { id } of g.mine()) expect(g.said(), kind).toContain(id);
      }
    }
  });

  it('[nothing secret] in the name of the page, the only one that is printed', async () => {
    const g = fake();
    g.state.hook = (call, act) => {
      if (call.path !== '/rest/organizationsLookup') return undefined;
      const body = bodyOf(act());
      const localizedName = `A "page" ${TOKEN} ${FILES.picture} https://www.linkedin.com/x`;
      const results = { ...body.results, [PAGE]: { id: Number(PAGE), localizedName } };
      return json(200, { ...body, results });
    };
    await g.part(1);
    expect(g.said()).toContain('A \\"page\\" [hidden] [hidden] [an address]');
    nothingSecret(g);
  });

  it('[nothing secret] from refusals whose words hold them, and from good answers', async () => {
    for (const test of Object.values(KINDS)) {
      for (const part of [1, 2] as const) {
        const g = fake();
        g.state.hook = (call) => (test(call) ? problem(400, `${TOKEN}`) : undefined);
        await g.part(part);
        nothingSecret(g);
      }
    }
  });

  it('[nothing secret] from errors thrown outside of `send`', async () => {
    const words = `failed with ${TOKEN} for ${PERSON} at https://www.linkedin.com/dms-uploads/x`;
    const planted = () => {
      const error = new Error(words, { cause: new Error(words) });
      error.stack = words;
      throw error;
    };
    vi.spyOn(linkedin, 'readLook').mockImplementation(planted);
    const g = fake();
    expect(await g.part(1)).toBe(1);
    nothingSecret(g);
    expect(g.said()).toContain('tool_error');
    // The ids that LinkedIn's answers named are deleted all the same.
    expect(g.mine()).toEqual([]);
    vi.restoreAllMocks();

    const early = fake();
    expect(await early.part(1, { now: planted })).toBe(1);
    expect(early.calls).toEqual([]);
    expect(early.said()).toContain('stopped (tool_error)');
    nothingSecret(early);
  });

  it('[closed output] a `say` that throws keeps nothing from being deleted', async () => {
    const g = fake();
    const say = () => {
      throw new Error('write EPIPE');
    };
    expect(await g.part(1, { say })).toBe(0);
    expect(g.mine()).toEqual([]);
  });
});

describe('the way out of the program', () => {
  const post = {
    method: 'POST',
    url: 'https://api.linkedin.com/rest/posts',
    body: '{}',
    secrets: [],
  };
  const asked = { ...post, headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' } };
  const upload = {
    method: 'PUT',
    url: 'https://www.linkedin.com/dms-uploads/one',
    headers: {},
    bodyOf: { mediaId: 'video', from: 4, to: 8 },
    secrets: [],
    uploadOf: 'part.0',
  };

  it('puts the token in, takes no redirect and cuts the bytes out of the file', async () => {
    const seen: [URL, Json][] = [];
    const send = sendOf(ENV, async (url: URL, init: Json) => {
      seen.push([url, init]);
      return new Response('{"a":1}', { status: 201, headers: { 'X-RestLi-Id': 'one' } });
    });
    const told = await send(asked);
    expect(told?.status).toBe(201);
    expect(told?.headers['x-restli-id']).toBe('one');
    expect(new TextDecoder().decode(told?.body)).toBe('{"a":1}');
    await send(upload);
    const [[, first], [, second]] = seen as [[URL, Json], [URL, Json]];
    expect(first.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(first.redirect).toBe('error');
    expect(first.signal).toBeInstanceOf(AbortSignal);
    expect(second.headers).toEqual({});
    expect(new TextDecoder().decode(second.body)).toBe('ftyp');
  });

  it('reaches no other host, and answers nothing in the place of an error', async () => {
    let count = 0;
    const send = sendOf(ENV, async () => {
      count += 1;
      throw new Error(TOKEN);
    });
    for (const url of [
      'http://api.linkedin.com/rest/posts',
      'https://api.linkedin.com:8443/rest/posts',
      'https://api.linkedin.com.example/rest/posts',
      'https://www.linkedin.com/rest/posts',
      'nonsense',
    ]) {
      expect(await send({ ...asked, url })).toBeNull();
    }
    expect(await send({ ...upload, url: 'https://api.linkedin.com/rest/posts' })).toBeNull();
    expect(count).toBe(0);
    expect(await send(asked)).toBeNull();
    expect(count).toBe(1);
    const { video } = BYTES;
    const beyond = { ...upload, bodyOf: { mediaId: 'video', from: video - 1, to: video + 1 } };
    expect(await send(beyond)).toBeNull();
    expect(count).toBe(1);
  });
});
