// @vitest-environment node
// The pretended networks as a sender meets them: every form each network takes, every fault, the three ways
// of a second publishing, and a restart in the middle. What they refuse is in `judge.test.ts`.
import { describe, expect, it } from 'vitest';
import { NOTHING_PREPARED } from '../../src/limits.ts';
import { rulesOf } from '../../src/rules/index.ts';
import { NETWORKS, type Network } from '../../src/rules.ts';
import { wireCases } from '../../src/stand-in/contract.ts';
import {
  createPretendedNetwork,
  type FaultKind,
  type PretendedOptions,
  pretendedWire,
} from '../../src/stand-in/index.ts';
import type { LookAnswer, SendPlan, WireAnswer, WireRequest } from '../../src/wire.ts';
import { ACCOUNT, FORMS, later, NETWORK_FORMS, NOW, planOf, sendTo } from './sample.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const fresh = (network: Network, options: PretendedOptions = {}) =>
  createPretendedNetwork(rulesOf(network), options);
const token = 'token-1';

const accounts = ['page-1', 'page-2', 'page-3'].map((externalId) => ({ ...ACCOUNT, externalId }));
const stageOf = (network: Network, options: PretendedOptions) => () => ({
  wire: pretendedWire(network),
  network: fresh(network, { accounts, ...options }),
  accounts: accounts.map((one) => one.externalId),
  account: 'page-1',
  token,
  plan: (form: Parameters<typeof planOf>[1]) => planOf(network, form),
});

describe('the cases for every wire', () => {
  const all = NETWORKS.flatMap((network) =>
    [{}, { worksForMs: 7 * MINUTE, listedAfterMs: MINUTE }].flatMap((options) =>
      wireCases(stageOf(network, options)).map((one) => ({
        name: `${network}${options.worksForMs ? ', slowly' : ''}, ${one.name}`,
        run: one.run,
      })),
    ),
  );
  it.each(all)('$name', ({ run }) => run());

  it('are there for every form a network takes, each under a name of its own', () => {
    expect(new Set(all.map((one) => one.name)).size).toBe(all.length);
    for (const network of NETWORKS) {
      const cases = wireCases(stageOf(network, {}));
      expect(new Set(cases.map((one) => one.name.split(':')[0]))).toEqual(new Set(FORMS[network]));
    }
  });

  // A case that cannot fail proves nothing.
  const wire = pretendedWire('x');
  const failing = (change: object, more: object = {}) =>
    wireCases(() => ({ ...stageOf('x', {})(), wire: { ...wire, ...change }, ...more }))
      .filter((one) => {
        try {
          one.run();
          return false;
        } catch {
          return true;
        }
      })
      .map((one) => one.name);
  it('find a wire that sends no key', () => {
    const publish: typeof wire.publish = (t, done) => {
      const { 'idempotency-key': _key, ...headers } = wire.publish(t, done, '').headers;
      return { ...wire.publish(t, done, ''), headers };
    };
    expect(failing({ publish })).toContain('text: the same sending twice');
  });
  it('find a wire that believes a 5xx did nothing', () => {
    const readPublish: typeof wire.readPublish = (r, t, done) =>
      r.status >= 500
        ? { ok: false, error: { class: 'refused', code: 'server', retryAfterMs: null } }
        : wire.readPublish(r, t, done);
    const names = failing({ readPublish });
    expect(names).toContain('text: server_after at the sending');
    expect(names).toContain('text: answers that say nothing');
  });
  it('find a network that knows no faults, and one that loses the post', () => {
    // `network` with one function of its own; a copy of the object would have none of the others.
    const failure = (name: string, more: (network: ReturnType<typeof fresh>) => object) => {
      const staged = () => {
        const network = fresh('x');
        const { handle, fault, standing } = network;
        const own = {
          handle: handle.bind(network),
          fault: fault.bind(network),
          standing: standing.bind(network),
        };
        return { ...stageOf('x', {})(), network: { ...own, ...more(network) } };
      };
      const one = wireCases(staged).find((each) => each.name === name);
      if (one === undefined) throw new Error(`no case ${name}`);
      try {
        one.run();
        return null;
      } catch (error) {
        return (error as Error).message;
      }
    };
    const [out, lost] = ['text: goes out once and is found', 'text: lost_before at the sending'];
    expect([failure(out, () => ({})), failure(lost, () => ({}))]).toEqual([null, null]);
    expect(failure(lost, () => ({ fault: () => undefined }))).toBe(
      'lost_before: 1 answers instead of 0',
    );
    expect(failure(out, () => ({ standing: () => [] }))).toBe(
      '0 posts stand there after the sending, not 1',
    );
  });
});

describe('what stands there after a fault at the sending', () => {
  const KINDS: Record<FaultKind, [now: number, after: number]> = {
    lost_before: [0, 0],
    server_before: [0, 0],
    rate: [0, 0],
    sign_in: [0, 0],
    lost_after: [1, 1],
    server_after: [1, 1],
    unreadable_after: [1, 1],
    late: [1, 1],
    twice: [1, 1],
    acts_late: [0, 1],
  };
  it.each(Object.entries(KINDS) as [FaultKind, [number, number]][])('%s', (kind, [now, after]) => {
    for (const [network, form] of NETWORK_FORMS) {
      const net = fresh(network);
      net.fault({ kind, op: 'publish', ms: 90_000 });
      const wire = pretendedWire(network);
      const t = planOf(network, form);
      let done = NOTHING_PREPARED;
      for (let r = wire.prepare(t, done); r !== null; r = wire.prepare(t, done)) {
        const [answer] = net.handle(r, { now: NOW, token });
        const said = answer && wire.readPrepare(answer.response, t, done);
        if (!said?.ok || said.value.kind !== 'prepared') throw new Error(JSON.stringify(said));
        done = said.value;
      }
      net.handle(wire.publish(t, done, 'key-1'), { now: NOW, token });
      const counts = [0, 89_999, 90_000].map((ms) => net.standing(later(ms)).length);
      expect([network, form, ...counts]).toEqual([network, form, now, now, after]);
    }
  });
});

describe('faults', () => {
  const text = (net: ReturnType<typeof fresh>, now = NOW, key = 'key-1') =>
    net.handle(pretendedWire('x').publish(planOf('x', 'text'), NOTHING_PREPARED, key), {
      now,
      token,
    });

  it('an answer that is late says by how much, and two come twice', () => {
    const net = fresh('x');
    net.fault({ kind: 'late', ms: 1_234 });
    net.fault({ kind: 'twice' });
    expect(text(net).map((one) => one.afterMs)).toEqual([1_234]);
    const [a, b, ...more] = text(net, NOW, 'key-2');
    expect([a, more]).toEqual([b, []]);
    expect(net.standing(NOW)).toHaveLength(2);
  });

  it('skip lets so many go by, times gives it so often, and the older fault goes first', () => {
    const net = fresh('x');
    net.fault({ kind: 'rate', op: 'publish', skip: 1, times: 2 });
    net.fault({ kind: 'server_before', op: 'publish', skip: 3 });
    net.fault({ kind: 'lost_before', op: 'look' });
    const status = [1, 2, 3, 4, 5].map((n) => text(net, NOW, `key-${n}`)[0]?.response.status);
    expect(status).toEqual([201, 429, 429, 500, 201]);
    const look = pretendedWire('x').look(planOf('x', 'text'), NOTHING_PREPARED, null);
    expect(net.handle(look, { now: NOW, token })).toEqual([]);
    expect(net.handle(look, { now: NOW, token })).toHaveLength(1);
  });

  it('whoever repeats after one look doubles what acts late', () => {
    const net = fresh('facebook');
    const wire = pretendedWire('facebook');
    const t = { ...planOf('facebook', 'text'), sentAt: NOW };
    net.fault({ kind: 'acts_late', ms: 10 * MINUTE });
    expect(net.handle(wire.publish(t, NOTHING_PREPARED, ''), { now: NOW, token })).toEqual([]);
    const now = later(5 * MINUTE);
    const [seen] = net.handle(wire.look(t, NOTHING_PREPARED, null), { now, token });
    expect(seen && wire.readLook(seen.response, t, NOTHING_PREPARED, null)).toEqual({
      ok: true,
      value: { state: 'candidates', posts: [], next: null },
    });
    net.handle(wire.publish(t, NOTHING_PREPARED, ''), { now, token });
    // Looking ahead changes nothing.
    expect(net.standing(later(10 * MINUTE)).map((one) => one.at)).toEqual([
      now,
      later(10 * MINUTE),
    ]);
    expect(net.standing(now)).toHaveLength(1);
  });

  it('a late act with the same key at X doubles nothing', () => {
    const net = fresh('x');
    net.fault({ kind: 'acts_late', ms: MINUTE });
    text(net);
    text(net, later(1_000));
    expect(net.standing(later(HOUR))).toHaveLength(1);
  });
});

describe('a second publishing', () => {
  const twice = (network: Network, secondPublish?: PretendedOptions['secondPublish']) => {
    const net = fresh(network, secondPublish === undefined ? {} : { secondPublish });
    const t = planOf(network, 'video');
    const { done } = sendTo(net, network, t);
    const wire = pretendedWire(network);
    const [again] = net.handle(wire.publish(t, done, 'key-2'), { now: later(1_000), token });
    const said = again && wire.readPublish(again.response, t, done);
    return [said?.ok ? said.value.state : said?.error.code, net.standing(later(HOUR)).length];
  };
  it.each(['instagram', 'facebook', 'youtube'] as const)('of a draft at %s, in three ways', (n) => {
    expect(twice(n, 'same')).toEqual(['published', 1]);
    expect(twice(n, 'refused')).toEqual(['already_public', 1]);
    expect(twice(n, 'doubles')).toEqual(['published', 2]);
  });
  it('doubles at Instagram and Facebook and is the same at YouTube unless told otherwise', () => {
    expect([twice('instagram'), twice('facebook'), twice('youtube')]).toEqual([
      ['published', 2],
      ['published', 2],
      ['published', 1],
    ]);
  });
  it('makes a new post at the networks that are looked at, however alike', () => {
    for (const n of ['facebook', 'linkedin', 'google_business'] as const) {
      const net = fresh(n);
      sendTo(net, n, planOf(n, 'text'));
      sendTo(net, n, planOf(n, 'text'));
      expect(new Set(net.standing(NOW).map((one) => one.id)).size).toBe(2);
    }
    expect(twice('tiktok')).toEqual(['accepted', 2]);
  });
  it('with the same key is one post for 24 hours and a new one after', () => {
    const net = fresh('x');
    const at = (ms: number) => sendTo(net, 'x', planOf('x', 'text', { now: later(ms) }));
    at(0);
    at(DAY - 1);
    expect(net.standing(later(DAY))).toHaveLength(1);
    at(DAY);
    expect(net.standing(later(DAY)).map((one) => one.key)).toEqual(['key-1', 'key-1']);
  });
});

describe('drafts, lists and time', () => {
  it('keeps a draft for 24 hours, seen by nobody', () => {
    for (const [network, options] of [
      ['instagram', {}],
      ['youtube', {}],
      ['tiktok', {}],
    ] as const) {
      const net = fresh(network, options);
      net.fault({ kind: 'server_before', op: 'publish' });
      const t = planOf(network, 'video');
      const { done } = sendTo(net, network, t);
      expect(net.drafts(NOW, 'page-1')).toEqual([{ id: done.draftId }]);
      expect(net.drafts(NOW, 'other')).toEqual([]);
      expect(done.keptUntil).toBe(later(DAY));
      const wire = pretendedWire(network);
      const look = (now: string) => {
        const [seen] = net.handle(wire.look(t, done, null), { now, token });
        const said = seen && wire.readLook(seen.response, t, done, null);
        return said?.ok ? said.value.state : said?.error.code;
      };
      expect(look(later(DAY - 1))).toBe(network === 'tiktok' ? 'not_yet' : 'not_public');
      expect(look(later(DAY))).toBe('draft_gone');
      expect(net.drafts(later(DAY))).toEqual([]);
      const [late] = net.handle(wire.publish(t, done, ''), { now: later(DAY), token });
      const said = late && wire.readPublish(late.response, t, done);
      expect(said?.ok === false && said.error.class).toBe('not_found');
      expect(net.standing(later(2 * DAY))).toEqual([]);
    }
  });

  it('makes the children of a row first, and waits for what takes time', () => {
    const net = fresh('instagram', { worksForMs: 150_000 });
    const { calls, now, done } = sendTo(net, 'instagram', planOf('instagram', 'pictures'));
    expect(calls.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
      'POST /files',
      'POST /files',
      'POST /files',
      'POST /drafts',
      ...Array(4).fill('GET /drafts/draft-4/ready'),
      'POST /drafts/draft-4/publish',
    ]);
    expect([now, done.draftId]).toEqual([later(180_000), 'draft-4']);
  });

  it('cuts a video into the parts of its rules and shows each upload address', () => {
    const ranges = (network: Network) =>
      sendTo(fresh(network), network, planOf(network, 'video'))
        .calls.filter((r) => r.uploadOf !== undefined)
        .map((r) => [r.bodyOf?.from, r.bodyOf?.to]);
    expect(ranges('youtube')).toEqual([
      [0, 4_980_736],
      [4_980_736, 9_961_472],
      [9_961_472, 11_000_000],
    ]);
    expect(ranges('tiktok')).toEqual([
      [0, 5_500_000],
      [5_500_000, 11_000_000],
    ]);
    expect(ranges('linkedin')).toEqual([
      [0, 4_194_304],
      [4_194_304, 8_388_608],
      [8_388_608, 11_000_000],
    ]);
  });

  it('lists a new post only after its time, pages by three, and names what is ours', () => {
    const net = fresh('facebook', { listedAfterMs: 2 * MINUTE });
    const wire = pretendedWire('facebook');
    const link = 'https://ours.example.com/a?utm_campaign=abc123';
    for (let n = 1; n <= 7; n += 1) {
      sendTo(net, 'facebook', planOf('facebook', 'text', { text: `Post ${n} ${link}` }));
    }
    const t = { ...planOf('facebook', 'text'), sentAt: NOW, linkCode: 'abc123', appId: 'app-1' };
    const list = (now: string) => {
      const ids: string[][] = [];
      let step: string | null = null;
      do {
        const [seen] = net.handle(wire.look(t, NOTHING_PREPARED, step), { now, token });
        const said: WireAnswer<LookAnswer> | undefined =
          seen && wire.readLook(seen.response, t, NOTHING_PREPARED, step);
        if (!said?.ok || said.value.state !== 'candidates') throw new Error(JSON.stringify(said));
        ids.push(said.value.posts.map((one) => one.externalId));
        for (const one of said.value.posts) {
          expect([one.link, one.ours, one.at, one.state]).toEqual([link, true, NOW, 'public']);
        }
        step = said.value.next;
      } while (step !== null);
      return ids;
    };
    expect(list(later(2 * MINUTE - 1))).toEqual([[]]);
    expect(list(later(2 * MINUTE))).toEqual([
      ['post-7', 'post-6', 'post-5'],
      ['post-4', 'post-3', 'post-2'],
      ['post-1'],
    ]);
    expect(net.standing(NOW)).toHaveLength(7);
    // A look goes back to 2 minutes before the sending.
    t.sentAt = later(2 * MINUTE + 1);
    expect(list(later(HOUR))).toEqual([[]]);
  });

  it('asks for a post it knows by its id, and shows one that was taken only when it is public', () => {
    const net = fresh('google_business', { worksForMs: 5 * MINUTE });
    const wire = pretendedWire('google_business');
    const t = planOf('google_business', 'text');
    expect(sendTo(net, 'google_business', t).said).toBe('accepted');
    const look = (now: string, externalId: string) => {
      const known = { ...t, externalId };
      const [seen] = net.handle(wire.look(known, NOTHING_PREPARED, null), { now, token });
      return seen && wire.readLook(seen.response, known, NOTHING_PREPARED, null);
    };
    expect(look(NOW, 'post-1')).toEqual({ ok: true, value: { state: 'not_yet' } });
    expect(net.standing(later(5 * MINUTE - 1))).toEqual([]);
    expect(look(later(5 * MINUTE), 'post-1')).toMatchObject({ value: { state: 'published' } });
    expect(net.standing(later(5 * MINUTE))[0]?.at).toBe(later(5 * MINUTE));
    expect(look(NOW, 'post-2')).toMatchObject({ error: { class: 'not_found' } });
  });

  it('names the address of an offer in its list, by which the offer is known again', () => {
    const link = 'https://ours.example.com/a?utm_campaign=abc123';
    const offer = { topic: 'offer', heading: 'Sale', from: '2027-01-04', to: '2027-01-05' };
    const t = planOf('google_business', 'text', { options: { ...offer, redeem_at: link } });
    const { net } = sendTo(fresh('google_business'), 'google_business', t);
    const wire = pretendedWire('google_business');
    const [seen] = net.handle(wire.look(t, NOTHING_PREPARED, null), { now: later(HOUR), token });
    expect(seen && wire.readLook(seen.response, t, NOTHING_PREPARED, null)).toMatchObject({
      value: { state: 'candidates', posts: [{ link }] },
    });
  });

  it('tells what stands there as it came', () => {
    const net = fresh('linkedin');
    const link = { url: 'https://ours.example.com/a', title: 'A boat' };
    const t = planOf('linkedin', 'picture', { text: 'See https://ours.example.com/b', link });
    sendTo(net, 'linkedin', t);
    expect(net.standing(NOW)).toEqual([
      {
        id: 'post-2',
        account: 'page-1',
        text: 'See https://ours.example.com/b',
        title: null,
        link,
        media: [
          {
            mediaId: 'p1',
            kind: 'picture',
            format: 'jpeg',
            width: 1080,
            height: 1080,
            bytes: 400_000,
            seconds: null,
            alt: 'A boat',
            // LinkedIn has no field for the mark.
            ai: null,
          },
        ],
        options: {},
        at: NOW,
        key: null,
        edited: false,
      },
    ]);
    expect(net.standing(NOW, 'other')).toEqual([]);
    expect(net.standing(later(-1))).toEqual([]);
  });

  it('answers the one page of accounts there is', () => {
    const other = {
      ...ACCOUNT,
      externalId: 'page-2',
      parentExternalId: 'page-1',
      token: 'token-2',
    };
    const net = fresh('instagram', { accounts: [ACCOUNT, other] });
    const wire = pretendedWire('instagram');
    const list = (one: string) => {
      const [answer] = net.handle(wire.accounts(null), { now: NOW, token: one });
      return answer && wire.readAccounts(answer.response, null);
    };
    const { token: _token, ...account } = other;
    expect(list('token-2')).toEqual({
      ok: true,
      value: {
        items: [{ ...account, network: 'instagram', detail: null, blocked: null }],
        next: null,
      },
    });
    net.endSignIn('page-2');
    expect(list('token-2')).toMatchObject({ error: { class: 'sign_in' } });
    expect(list(token)).toMatchObject({ ok: true });
    expect(() => net.endSignIn('page-3')).toThrow(TypeError);
  });
});

describe('a restart and the same calls', () => {
  const run = (network: Network, form: Parameters<typeof planOf>[1], isRenewed: boolean) => {
    const options = { worksForMs: 90_000, listedAfterMs: 1_000 };
    const first = fresh(network, options);
    first.fault({ kind: 'late', op: 'publish' });
    first.fault({ kind: 'twice', op: 'prepare', skip: 1 });
    let n = 0;
    const sent = sendTo(first, network, planOf(network, form), 'key-1', (net) => {
      if (!isRenewed) return net;
      n += 1;
      const next = fresh(network, options);
      next.load(JSON.parse(JSON.stringify(net.save())));
      return next;
    });
    if (isRenewed) expect(n).toBe(sent.calls.length);
    return {
      calls: sent.calls,
      answers: sent.answers.map((r) => [r.status, r.headers, new TextDecoder().decode(r.body)]),
      said: sent.said,
      state: JSON.stringify(sent.net.save()),
      standing: sent.net.standing(later(HOUR)),
    };
  };
  it.each(NETWORK_FORMS)('%s, %s: saved and loaded at every call it ends the same', (n, form) => {
    const whole = run(n, form, false);
    expect(whole.standing).toHaveLength(1);
    expect(run(n, form, true)).toEqual(whole);
    expect(run(n, form, false)).toEqual(whole);
  });

  it('keeps faults, late acts and dead tokens over a restart', () => {
    const net = fresh('x');
    const wire = pretendedWire('x');
    const publish = (key: string) => wire.publish(planOf('x', 'text'), NOTHING_PREPARED, key);
    net.fault({ kind: 'acts_late', ms: MINUTE });
    net.fault({ kind: 'rate' });
    net.handle(publish('key-1'), { now: NOW, token });
    net.endSignIn('page-1');
    const again = fresh('x');
    again.load(JSON.parse(JSON.stringify(net.save())));
    expect(again.handle(publish('key-2'), { now: NOW, token })[0]?.response.status).toBe(429);
    // The token died before the late act took place.
    expect(again.standing(later(HOUR))).toEqual([]);
    expect(again.handle(publish('key-2'), { now: NOW, token })[0]?.response.status).toBe(401);
    // Signed in anew, with another token.
    const renewed = fresh('x', { accounts: [{ ...ACCOUNT, token: 'token-2' }] });
    renewed.load(again.save());
    const [answer] = renewed.handle(publish('key-2'), { now: NOW, token: 'token-2' });
    expect(answer?.response.status).toBe(201);
  });

  it('what was saved is no part of the network any more, and another network does not take it', () => {
    const net = fresh('x');
    const saved = net.save() as { posts: unknown[] };
    saved.posts.push('strange');
    expect(net.standing(NOW)).toEqual([]);
    expect(() => fresh('facebook').load(net.save())).toThrow(TypeError);
    for (const x of [null, 1, 'x', [], {}]) expect(() => net.load(x)).toThrow(TypeError);
  });
});

describe('the wire of a pretended network', () => {
  it.each(NETWORKS)('%s: names its account in the address, and never two', (network) => {
    const wire = pretendedWire(network);
    const [form = 'text'] = FORMS[network];
    for (const externalId of ['page-1', '..', 'urn:li:organization:5', 'a/b?c&account=d', 'å']) {
      const t: SendPlan = {
        ...planOf(network, form),
        account: { ...planOf(network, form).account, externalId },
      };
      const r = wire.prepare(t, NOTHING_PREPARED) ?? wire.publish(t, NOTHING_PREPARED, 'k');
      expect(wire.accountOf(r)).toBe(externalId);
      expect(wire.accountOf({ ...r, account: externalId })).toBe(externalId);
      expect(() => wire.accountOf({ ...r, account: 'another' })).toThrow(TypeError);
      expect(() => wire.accountOf({ ...r, url: `${r.url}&account=another` })).toThrow(TypeError);
      expect(new URL(r.url).host).toBe(`${network}.pretended.invalid`);
    }
    expect(wire.accountOf(wire.accounts(null))).toBeNull();
    expect(wire.uploadHosts).toEqual([`upload.${network}.pretended.invalid`]);
  });

  it('believes only a refusal in words of the network', () => {
    const { errorOf } = pretendedWire('x');
    const body = (x: unknown) =>
      new TextEncoder().encode(typeof x === 'string' ? x : JSON.stringify(x));
    const said = (status: number, x: unknown, headers = {}) =>
      errorOf({ status, headers, body: body(x) });
    expect(said(200, '')).toBeNull();
    expect(said(400, { refused: 'empty' })).toEqual({
      class: 'refused',
      code: 'empty',
      retryAfterMs: null,
    });
    expect(said(429, { refused: 'rate' }, { 'retry-after': '60' })?.retryAfterMs).toBe(60_000);
    const unclear: [number, unknown][] = [
      [408, ''],
      [302, ''],
      [100, ''],
      [400, '<html>'],
      [401, '<html>'],
      [404, '<html>'],
      [429, '<html>'],
      [418, { refused: 'empty' }],
      [400, { refused: 'Words of the network' }],
      [500, { refused: 'empty' }],
    ];
    expect(unclear.map(([status, x]) => said(status, x)?.class)).toEqual(
      unclear.map(() => 'unclear'),
    );
  });

  it('sends the key, the mark for AI and the address of a file only where the network has them', () => {
    const media = [{ ...(planOf('x', 'picture').media[0] ?? {}), ai: true }] as SendPlan['media'];
    const body = (network: Network) => {
      const net = fresh(network);
      const { calls } = sendTo(net, network, planOf(network, 'picture', { media }));
      const file = calls
        .map((r) => (typeof r.body === 'string' ? JSON.parse(r.body) : {}))
        .map((x) => x.files?.[0] ?? x)
        .find((x) => x.name === 'p1');
      const isKeyed = calls.some((r: WireRequest) => 'idempotency-key' in r.headers);
      return [file.ai, file.url !== null, isKeyed];
    };
    expect(body('x')).toEqual([true, false, true]);
    expect(body('instagram')).toEqual([true, true, false]);
    expect(body('facebook')).toEqual([null, true, false]);
    expect(body('linkedin')).toEqual([null, false, false]);
  });
});
