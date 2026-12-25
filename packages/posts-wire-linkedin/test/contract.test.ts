// @vitest-environment node
// The shared cases of `@erp/posts`, run by the real wire against a small LinkedIn (`rest/front.ts`) before
// the pretended network, which refuses what the rule file refuses and loses, repeats and delays answers. Two
// cases do not fit LinkedIn and are left out by name; what they mean to prove stands here in LinkedIn's way.
import { NOTHING_PREPARED, type PostForm, type SendPlan, type WireRequest } from '@erp/posts';
import { wireCases } from '@erp/posts/stand-in/contract';
import { describe, expect, it } from 'vitest';
import { Sending } from '../../posts/src/stand-in/sending.ts';
import type { FrontOptions } from './rest/front.ts';
import { FORMS, planFor, type RestStage, stageOf } from './rest/stage.ts';

/** By their full names, each with the reason. A third one is not allowed. */
const LEFT_OUT: Readonly<Record<string, string>> = {
  'text: a removed post is gone, and a second removal does not find it':
    'LinkedIn answers the second removal with 204 again: "Post deletions are idempotent."',
  'video: sign_in at each call before it':
    'A part of a video carries no token, so a 401 to it is an address that ended, not a sign-in.',
};
const ALL = wireCases(() => stageOf());
const RUN = ALL.filter(({ name }) => !Object.hasOwn(LEFT_OUT, name));

const SECOND = 1_000;
const HOUR = 3_600_000;
const LINK = { url: 'https://ours.example.com/a?utm_source=post&x=(1)', title: 'Our [page] #1' };
/** Every reserved sign of the format, hashtags of both kinds, and what looks like the format itself. */
const WORDS =
  'Boats | {a} @b [c](urn:li:organization:1) <d> \\ * _ ~ #boats #sea2027, a#b # {hashtag|\\#|no}\n\nHé 🛶 50 %';

const at = (ms: number) => new Date(ms).toISOString();
const standing = (one: Sending) =>
  (one.stage as RestStage).network.standing(at(one.now + HOUR), one.stage.account);
/** The post goes out; its id, as the 201 names it. */
function sent(one: Sending): string {
  one.prepare();
  const [first] = one.send();
  const said = first === undefined ? null : one.readSent(first.response);
  if (!said?.ok || said.value.externalId === null) throw new Error(JSON.stringify(said));
  expect(said.value.state).toBe('accepted');
  return said.value.externalId;
}
const lookedAt = (one: Sending, externalId: string | null) => {
  const { wire } = one.stage;
  const plan = { ...one.plan, externalId };
  const [first] = one.ask(wire.look(plan, one.done, null));
  if (first === undefined) throw new Error('no answer to a look');
  return wire.readLook(first.response, plan, one.done, null);
};
const publicOne = (form: PostForm = 'text') => {
  const one = new Sending(stageOf(), form);
  const id = sent(one);
  one.pass(HOUR);
  return { one, id };
};

describe('the shared cases, against a small LinkedIn', () => {
  it.each(RUN)('$name', ({ run }) => run());
});

describe('which of the shared cases run', () => {
  const names = ALL.map(({ name }) => name);

  it('all but the two that do not fit LinkedIn, and both of these exist', () => {
    expect(names.filter((name) => Object.hasOwn(LEFT_OUT, name)).sort()).toEqual([
      'text: a removed post is gone, and a second removal does not find it',
      'video: sign_in at each call before it',
    ]);
    expect(Object.keys(LEFT_OUT)).toHaveLength(2);
    expect(RUN).toHaveLength(names.length - 2);
    expect(new Set(names).size).toBe(names.length);
  });

  it('the pages of accounts are among them, and every form', () => {
    const run = RUN.map(({ name }) => name);
    expect(run).toContain('text: every account is found, on all pages');
    for (const form of FORMS) expect(run).toContain(`${form}: goes out once and is found`);
  });
});

describe('in place of the two', () => {
  it.each(FORMS)(
    '%s: a removed post is gone, and a second removal answers as the first',
    (form) => {
      const { one, id } = publicOne(form);
      const { wire } = one.stage;
      const r = wire.remove?.(one.plan.account, id) as WireRequest;
      for (const time of ['first', 'second']) {
        const [answer] = one.ask(r);
        expect(answer?.response.status, time).toBe(204);
        expect(answer && wire.errorOf(answer.response, r), time).toBeNull();
        expect(standing(one)).toEqual([]);
      }
      expect(lookedAt(one, id)).toMatchObject({ ok: false, error: { class: 'not_found' } });
    },
  );

  it('a removal of what never stood there is no proof that anything is gone', () => {
    const { one } = publicOne();
    const { wire } = one.stage;
    const r = wire.remove?.(one.plan.account, 'urn:li:share:7000000000000000999') as WireRequest;
    const [answer] = one.ask(r);
    expect(answer && wire.errorOf(answer.response, r)).toMatchObject({ class: 'refused' });
    expect(standing(one)).toHaveLength(1);
  });

  it('a dead sign-in at each call of a video: a part begins it anew, the others say sign_in', () => {
    const calls = new Sending(stageOf(), 'video').prepare();
    const said: string[] = [];
    for (let n = 0; n < calls; n += 1) {
      const stage = stageOf();
      const one = new Sending(stage, 'video');
      for (let i = 0; i <= n; i += 1) {
        one.pass(SECOND);
        const r = one.next() as WireRequest;
        if (i === n) stage.network.fault({ kind: 'sign_in', op: 'prepare' });
        const [first] = one.ask(r);
        const read = first && stage.wire.readPrepare(first.response, one.plan, one.done);
        if (i < n) {
          if (!read?.ok) throw new Error(JSON.stringify(read));
          if (read.value.kind === 'wait') one.pass(read.value.ms);
          else one.done = read.value;
          continue;
        }
        if (!read || read.ok) throw new Error(`believed: ${JSON.stringify(read)}`);
        const what = r.uploadOf === undefined ? 'call' : 'part';
        said.push(`${what} ${read.error.class} ${read.error.code}`);
        if (read.error.class === 'not_found') one.done = NOTHING_PREPARED;
      }
      one.stands(0, `after a 401 at call ${n + 1}`);
      sent(one);
      one.stands(1, `after a 401 at call ${n + 1}`);
    }
    const [call, part] = ['call sign_in signed_out', 'part not_found upload_gone'];
    // The start, three parts, the end; then the state is asked for until the video is ready.
    expect(said.slice(0, 5)).toEqual([call, part, part, part, call]);
    expect(said.length).toBeGreaterThan(6);
    expect(new Set(said.slice(5))).toEqual(new Set([call]));
  });
});

describe('what comes late has not happened before', () => {
  const late = (op: 'edit' | 'remove', form: PostForm) => {
    const { one, id } = publicOne(form);
    const { wire, network } = one.stage;
    const { account } = one.plan;
    const r = op === 'edit' ? wire.edit?.(account, id, 'Changed') : wire.remove?.(account, id);
    network.fault({ kind: 'acts_late', op, ms: 60 * SECOND });
    expect(one.ask(r as WireRequest)).toEqual([]);
    return { one, id, r: r as WireRequest };
  };
  const listedBy = (one: Sending) => {
    const said = lookedAt(one, null);
    if (!said.ok || said.value.state !== 'candidates') throw new Error(JSON.stringify(said));
    return said.value.posts.map(({ externalId, text }) => `${externalId} ${text}`);
  };

  it.each(FORMS)(
    '%s: a removal: until then the post is found, by its id and in the list',
    (form) => {
      const { one, id, r } = late('remove', form);
      one.pass(59 * SECOND);
      expect(lookedAt(one, id)).toMatchObject({ ok: true, value: { state: 'published' } });
      expect(listedBy(one)).toEqual([`${id} ${one.plan.text}`]);
      one.pass(SECOND);
      expect(lookedAt(one, id)).toMatchObject({ ok: false, error: { class: 'not_found' } });
      expect(listedBy(one)).toEqual([]);
      expect(one.ask(r)[0]?.response.status).toBe(204);
    },
  );

  it('a change: until then the list shows the old words', () => {
    const { one, id } = late('edit', 'text');
    one.pass(59 * SECOND);
    expect(listedBy(one)).toEqual([`${id} ${one.plan.text}`]);
    one.pass(SECOND);
    expect(listedBy(one)).toEqual([`${id} Changed`]);
  });
});

it('a post nobody spoke to has an empty list; under a comment that is gone the list is unclear', () => {
  const { one, id } = publicOne();
  const { wire, network } = one.stage as RestStage;
  const { account } = one.plan;
  const listed = (under: string | null) => {
    const { list } = wire.comments ?? {};
    if (list === undefined) throw new Error('no list of comments');
    const [first] = one.ask(list.request(account, id, under, null));
    if (first === undefined) throw new Error('no answer to a list');
    return {
      status: first.response.status,
      ...list.read(first.response, account, id, under, null),
    };
  };
  const none = { ok: true, value: { items: [], next: null } };
  expect(listed(null)).toEqual({ status: 404, ...none });
  const now = at(one.now);
  const author = { ref: 'person-1', name: 'Ada' };
  const { externalId } = network.comment(id, { text: 'Nice', author, now });
  expect(listed(externalId)).toEqual({ status: 200, ...none });
  network.removeComment(externalId, now);
  expect(listed(externalId)).toMatchObject({ status: 404, ok: false, error: { class: 'unclear' } });
});

interface Variant {
  name: string;
  form: PostForm;
  more: Partial<SendPlan>;
}
const VARIANTS: readonly Variant[] = [
  ...FORMS.map((form) => ({ name: form, form, more: {} })),
  { name: 'text with a link', form: 'text', more: { link: LINK } },
  { name: 'picture with a link', form: 'picture', more: { link: LINK } },
];

describe('a post that LinkedIn takes and never publishes', () => {
  const failing: Partial<FrontOptions> = { failsAfterMs: 60 * SECOND };

  it.each(VARIANTS)('$name: not yet, then refused, and never published', ({ form, more }) => {
    const one = new Sending(stageOf(failing), form);
    one.plan = { ...one.plan, ...more };
    const id = sent(one);
    const states: string[] = [];
    const listed: string[] = [];
    for (const ms of [0, 59 * SECOND, SECOND, HOUR]) {
      one.pass(ms);
      const [byId, byList] = [lookedAt(one, id), lookedAt(one, null)];
      if (!byId.ok || !byList.ok) throw new Error(JSON.stringify([byId, byList]));
      states.push(byId.value.state);
      if (byList.value.state !== 'candidates') throw new Error(byList.value.state);
      listed.push(...byList.value.posts.map(({ externalId, state }) => `${state} ${externalId}`));
      expect(standing(one)).toEqual([]);
    }
    expect(states).toEqual(['not_yet', 'not_yet', 'refused', 'refused']);
    expect(listed).toEqual(
      ['working', 'working', 'refused', 'refused'].map((state) => `${state} ${id}`),
    );
  });
});

describe('what stands there is what was sent', () => {
  it.each(VARIANTS)('$name: words, link, title, files and alternative texts', ({ form, more }) => {
    const one = new Sending(stageOf(), form);
    const title = form === 'video' ? 'A film (short)' : null;
    one.plan = { ...one.plan, text: WORDS, title, ...more };
    const { plan } = one;
    const id = sent(one);
    one.pass(HOUR);
    const [post, ...others] = standing(one);
    expect(others).toEqual([]);
    expect(post).toMatchObject({ id, text: WORDS, link: plan.link, title });
    expect(post?.media.map(({ mediaId, kind, alt }) => ({ mediaId, kind, alt }))).toEqual(
      plan.media.map(({ mediaId, kind, alt }) => ({ mediaId, kind, alt })),
    );
    // And it is known again, by its words and its link, among those that stand there.
    const seen = lookedAt(one, null);
    expect(seen).toMatchObject({
      ok: true,
      value: { posts: [{ externalId: id, state: 'public', text: WORDS }] },
    });
    if (plan.link !== null) expect(JSON.stringify(seen)).toContain(JSON.stringify(plan.link.url));
  });

  it('a changed text, sign for sign', () => {
    const { one, id } = publicOne();
    const { wire } = one.stage;
    const r = wire.edit?.(one.plan.account, id, WORDS) as WireRequest;
    const [answer] = one.ask(r);
    expect(answer && wire.errorOf(answer.response, r)).toBeNull();
    expect(standing(one)[0]?.text).toBe(WORDS);
  });

  it('a second post of the same words is never taken for refused when LinkedIn calls it a duplicate', () => {
    const one = new Sending(stageOf({ refusesDuplicates: true }), 'text');
    sent(one);
    one.pass(SECOND);
    const [again] = one.send();
    expect(again?.response.status).toBe(422);
    expect(again && one.readSent(again.response)).toMatchObject({
      ok: false,
      error: { class: 'unclear' },
    });
    one.stands(1, 'after a duplicate');
  });
});

it('the plans of the stage are those of the forms, and leave nothing to the wire', () => {
  for (const form of FORMS) expect(stageOf().plan(form)).toEqual(planFor(form));
});
