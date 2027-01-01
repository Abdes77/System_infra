// @vitest-environment node
// TAS1S11a: the runner of a turn, with a scripted port.
import type { AssistantSend, AssistantTurn } from '@erp/api-contract';
import { describe, expect, it } from 'vitest';
import {
  type AssistantPort,
  createAssistantRunner,
  speakable,
} from '../../src/assistant/runner.ts';

const TURN = '0192f0c0-0000-7000-8000-000000000001';
const CONVERSATION = '0192f0c0-0000-7000-8000-0000000000c1';

const turn = (over: Partial<AssistantTurn> = {}): AssistantTurn => ({
  turnId: TURN,
  conversationId: CONVERSATION,
  state: 'done',
  progress: [],
  ...over,
});
const working = (retryAfterMs?: number) =>
  turn({ state: 'working', ...(retryAfterMs === undefined ? {} : { retryAfterMs }) });
const proposal = (proposalId: string, state: string, typeId?: string) =>
  ({
    kind: 'proposal',
    proposalId,
    action: 'create',
    state,
    expiresAt: '2027-01-01T00:00:00Z',
    ...(typeId ? { typeId } : {}),
  }) as NonNullable<AssistantTurn['message']>['parts'][number];
const answer = (seq: number, parts: NonNullable<AssistantTurn['message']>['parts'] = []) => ({
  seq,
  parts,
  stopped: 'done' as const,
  createdAt: '2027-01-01T00:00:00Z',
});

const refusal = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });
const lost = () => new TypeError('fetch failed');

type Method = keyof AssistantPort;
type Step = unknown | ((input: unknown) => unknown);

/** A port that answers each method from its own list; an `Error` in a list is thrown. */
function scripted(script: Partial<Record<Method, Step[]>>) {
  const calls: [Method, unknown][] = [];
  const reply = (method: Method) => async (input: unknown) => {
    calls.push([method, input]);
    const list = script[method] ?? [];
    if (!list.length) throw new Error(`Nothing scripted for ${method}`);
    let next = list.shift();
    if (typeof next === 'function') next = (next as (i: unknown) => unknown)(input);
    const value = await next;
    if (value instanceof Error) throw value;
    return value;
  };
  const port = Object.fromEntries(
    (['send', 'continue', 'turn', 'cancel', 'confirm', 'dismiss'] as const).map((m) => [
      m,
      reply(m),
    ]),
  ) as unknown as AssistantPort;
  port.changed = async (typeIds) => {
    calls.push(['changed', typeIds]);
  };
  const of = (method: Method) => calls.filter(([m]) => m === method).map(([, input]) => input);
  return { port, calls, of, names: () => calls.map(([m]) => m) };
}

function setup(script: Partial<Record<Method, Step[]>>, wait?: (ms: number) => Promise<void>) {
  const port = scripted(script);
  const told: AssistantTurn[] = [];
  const waits: number[] = [];
  let ids = 0;
  const runner = createAssistantRunner(port.port, {
    newId: () => {
      ids += 1;
      return TURN;
    },
    onTurn: (t) => told.push(t),
    wait:
      wait ??
      (async (ms) => {
        waits.push(ms);
      }),
  });
  return { ...port, runner, told, waits, ids: () => ids };
}

const question = { conversationId: CONVERSATION, text: 'Hi' } as const;
const tick = () => new Promise((done) => setTimeout(done, 0));
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('going on', () => {
  it('is done at once, and tells the id before the answer', async () => {
    const s = setup({ send: [turn()] });
    await expect(s.runner.send(question)).resolves.toEqual(turn());
    expect(s.names()).toEqual(['send']);
    expect(s.told).toEqual([working(), turn()]);
    expect(s.of('send')[0]).toEqual({ ...question, turnId: TURN });
  });

  it('goes on six times and then cancels', async () => {
    const stopped = turn({ state: 'cancelled' });
    const s = setup({
      send: [working()],
      continue: Array.from({ length: 6 }, () => working()),
      cancel: [stopped],
    });
    await expect(s.runner.send(question)).resolves.toEqual(stopped);
    expect(s.names()).toEqual(['send', ...Array(6).fill('continue'), 'cancel']);
    expect(s.told.at(-1)).toEqual(stopped);
    expect(s.waits).toEqual([]);
  });

  it('goOn makes at most six calls', async () => {
    const s = setup({
      continue: Array.from({ length: 6 }, () => working()),
      cancel: [turn({ state: 'cancelled' })],
    });
    await s.runner.goOn(TURN);
    expect(s.of('continue')).toHaveLength(6);
    expect(s.of('cancel')).toHaveLength(1);
  });

  it('waits for a held turn without counting it', async () => {
    const s = setup({
      send: [working(5000)],
      continue: [working(4000), ...Array.from({ length: 6 }, () => working()), turn()],
      cancel: [turn({ state: 'cancelled' })],
    });
    // Two waits and then six counted goings on; the seventh answer is `working` again.
    await s.runner.send(question);
    expect(s.waits).toEqual([5000, 4000]);
    expect(s.of('continue')).toHaveLength(8);
    expect(s.of('cancel')).toHaveLength(0);
  });

  it('gives up when the waits are more than 60 seconds', async () => {
    const s = setup({
      send: [working(25_000)],
      continue: [working(25_000), working(10_001)],
      cancel: [turn({ state: 'cancelled' })],
    });
    await expect(s.runner.send(question)).resolves.toMatchObject({ state: 'cancelled' });
    expect(s.waits).toEqual([25_000, 25_000]);
    expect(s.names()).toEqual(['send', 'continue', 'continue', 'cancel']);
  });

  it('asks a busy server again to cancel, inside the 60 seconds', async () => {
    const stopped = turn({ state: 'cancelled' });
    const busy = () => refusal('TENANT_BUSY', { retryAfterSeconds: 2 });
    const six = () => Array.from({ length: 6 }, () => working());
    const s = setup({ send: [working()], continue: six(), cancel: [busy(), stopped] });
    await expect(s.runner.send(question)).resolves.toEqual(stopped);
    expect(s.waits).toEqual([2000]);

    const error = busy();
    const over = setup({ send: [working(59_000)], continue: six().concat(working()) });
    over.port.cancel = async () => {
      throw error;
    };
    await expect(over.runner.send(question)).rejects.toBe(error);
    expect(over.waits).toEqual([59_000]);
  });

  it('uses the whole 60 seconds', async () => {
    const s = setup({ send: [working(30_000)], continue: [working(30_000), turn()] });
    await expect(s.runner.send(question)).resolves.toEqual(turn());
    expect(s.waits).toEqual([30_000, 30_000]);
  });

  it('waits after a refusal that says later, and sends again with the same id', async () => {
    const s = setup({ send: [refusal('RATE_LIMITED', { retryAfterSeconds: 3 }), turn()] });
    await expect(s.runner.send(question)).resolves.toEqual(turn());
    expect(s.waits).toEqual([3000]);
    expect(s.of('send').map((i) => (i as AssistantSend).turnId)).toEqual([TURN, TURN]);
  });

  it.each(['VALIDATION', 'FORBIDDEN', 'AI_UNAVAILABLE', 'NOT_FOUND'])(
    'throws %s as it is, and asks once',
    async (code) => {
      const error = refusal(code);
      const s = setup({ send: [error] });
      await expect(s.runner.send(question)).rejects.toBe(error);
      expect(s.names()).toEqual(['send']);
    },
  );
});

describe('a lost connection', () => {
  it('asks for the turn when the server took the message, and does not send again', async () => {
    const s = setup({ send: [lost()], turn: [working()], continue: [turn()] });
    await expect(s.runner.send(question)).resolves.toEqual(turn());
    expect(s.names()).toEqual(['send', 'turn', 'continue']);
    expect(s.of('turn')).toEqual([{ turnId: TURN }]);
    expect(s.ids()).toBe(1);
  });

  it('sends again with the same id when the server does not know the turn', async () => {
    const s = setup({ send: [lost(), turn()], turn: [refusal('NOT_FOUND')] });
    await expect(s.runner.send(question)).resolves.toEqual(turn());
    expect(s.names()).toEqual(['send', 'turn', 'send']);
    const [first, second] = s.of('send');
    expect(second).toEqual(first);
    expect(s.ids()).toBe(1);
  });

  it('does not send again for a turn the server has answered before', async () => {
    const error = refusal('NOT_FOUND');
    const s = setup({ send: [working()], continue: [lost()], turn: [error] });
    await expect(s.runner.send(question)).rejects.toBe(error);
    expect(s.of('send')).toHaveLength(1);
  });

  it('takes a gateway error without a known code as lost', async () => {
    const s = setup({ send: [refusal('GATEWAY_TIMEOUT')], turn: [turn()] });
    await expect(s.runner.send(question)).resolves.toEqual(turn());
    expect(s.names()).toEqual(['send', 'turn']);
  });

  it('cancels when the connection stays away, and throws when that is lost too', async () => {
    const error = lost();
    const s = setup({
      send: [error],
      turn: Array.from({ length: 6 }, () => lost()),
      cancel: [lost()],
    });
    await expect(s.runner.send(question)).rejects.toThrow('fetch failed');
    expect(s.of('turn')).toHaveLength(6);
    expect(s.of('cancel')).toHaveLength(1);
  });

  it('answers what cancel gives when it gets through', async () => {
    const s = setup({
      send: [lost()],
      turn: Array.from({ length: 6 }, () => lost()),
      cancel: [turn({ state: 'cancelled' })],
    });
    await expect(s.runner.send(question)).resolves.toMatchObject({ state: 'cancelled' });
  });
});

describe('cancel', () => {
  const stopped = turn({ state: 'cancelled' });

  it('while the message is on its way: the late answer is not reported', async () => {
    const late = deferred<AssistantTurn>();
    const s = setup({ send: [late.promise], cancel: [stopped] });
    const sent = s.runner.send(question);
    await expect(s.runner.cancel(TURN)).resolves.toEqual(stopped);
    await expect(sent).resolves.toEqual(stopped);
    late.resolve(turn());
    await tick();
    expect(s.told).toEqual([working(), stopped]);
    expect(s.names()).toEqual(['send', 'cancel']);
  });

  it('before the server has the message: cancels again once it has arrived', async () => {
    const late = deferred<AssistantTurn>();
    const s = setup({ send: [late.promise], cancel: [refusal('NOT_FOUND'), stopped] });
    const sent = s.runner.send(question);
    const cancelled = s.runner.cancel(TURN);
    await tick();
    late.resolve(working());
    await expect(cancelled).resolves.toEqual(stopped);
    await expect(sent).resolves.toEqual(stopped);
    expect(s.names()).toEqual(['send', 'cancel', 'cancel']);
  });

  it('of a message that never arrived is done', async () => {
    const late = deferred<Error>();
    const s = setup({
      send: [late.promise],
      cancel: [refusal('NOT_FOUND'), refusal('NOT_FOUND')],
    });
    const sent = s.runner.send(question);
    const cancelled = s.runner.cancel(TURN);
    late.resolve(lost());
    await expect(cancelled).resolves.toMatchObject({ state: 'cancelled', turnId: TURN });
    await expect(sent).resolves.toMatchObject({ state: 'cancelled' });
    expect(s.of('turn')).toHaveLength(0);
  });

  it('during a continue', async () => {
    const late = deferred<AssistantTurn>();
    const s = setup({ send: [working()], continue: [late.promise], cancel: [stopped] });
    const sent = s.runner.send(question);
    await tick();
    await s.runner.cancel(TURN);
    await expect(sent).resolves.toEqual(stopped);
    late.resolve(working());
    await tick();
    expect(s.names()).toEqual(['send', 'continue', 'cancel']);
  });

  it.each([
    ['a held turn', { send: [working(5000)] }],
    ['a busy server', { send: [refusal('TENANT_BUSY', { retryAfterSeconds: 5 })] }],
    ['a lost connection', { send: [lost()] }],
  ])('during the wait for %s', async (_, script) => {
    const s = setup({ ...script, cancel: [stopped] }, () => new Promise<void>(() => {}));
    const sent = s.runner.send(question);
    await tick();
    await s.runner.cancel(TURN);
    await expect(sent).resolves.toEqual(stopped);
    await tick();
    expect(s.names()).toEqual(['send', 'cancel']);
  });

  it('during a `turn` after a lost connection', async () => {
    const late = deferred<AssistantTurn>();
    const s = setup({ send: [lost()], turn: [late.promise], cancel: [stopped] });
    const sent = s.runner.send(question);
    await tick();
    await s.runner.cancel(TURN);
    await expect(sent).resolves.toEqual(stopped);
    late.resolve(turn());
    await tick();
    expect(s.told).toEqual([working(), stopped]);
  });

  it('that fails for a known turn is thrown by both', async () => {
    const late = deferred<AssistantTurn>();
    const error = lost();
    const s = setup({ send: [working()], continue: [late.promise], cancel: [error, error] });
    const sent = s.runner.send(question);
    await tick();
    const cancelled = s.runner.cancel(TURN);
    late.resolve(working());
    await expect(cancelled).rejects.toBe(error);
    await expect(sent).rejects.toBe(error);
  });

  it('while the runner gives up: answers what the cancel of the user gives', async () => {
    const own = deferred<Error>();
    const s = setup({ send: [working(60_001)], cancel: [own.promise, stopped] });
    const sent = s.runner.send(question);
    await tick();
    const cancelled = s.runner.cancel(TURN);
    own.resolve(lost());
    await expect(cancelled).resolves.toEqual(stopped);
    await expect(sent).resolves.toEqual(stopped);
    expect(s.told.filter((t) => t.state === 'cancelled')).toHaveLength(1);
  });

  it('that a busy server refuses is asked again after the wait it names', async () => {
    const waits: number[] = [];
    const s = setup(
      {
        send: [working(5000)],
        cancel: [refusal('TENANT_BUSY', { retryAfterSeconds: 2 }), stopped],
      },
      (ms) => {
        waits.push(ms);
        return ms === 5000 ? new Promise<void>(() => {}) : Promise.resolve();
      },
    );
    const sent = s.runner.send(question);
    await tick();
    await expect(s.runner.cancel(TURN)).resolves.toEqual(stopped);
    await expect(sent).resolves.toEqual(stopped);
    expect(waits).toEqual([5000, 2000]);
  });

  it('without a turn under way is passed on', async () => {
    const s = setup({ cancel: [stopped] });
    await expect(s.runner.cancel(TURN)).resolves.toEqual(stopped);
    expect(s.told).toEqual([stopped]);
  });

  it('goOn while the turn is under way answers the same', async () => {
    const late = deferred<AssistantTurn>();
    const s = setup({ send: [late.promise] });
    const sent = s.runner.send(question);
    const again = s.runner.goOn(TURN);
    late.resolve(turn());
    expect(await again).toBe(await sent);
    expect(s.names()).toEqual(['send']);
  });
});

describe('confirming', () => {
  const list = [{ proposalId: 'p1', cardHash: 'h1' }, { proposalId: 'p2' }, { proposalId: 'p3' }];

  it('passes the card hash and reads the type again once', async () => {
    const s = setup({ confirm: [{ typeId: 't1' }] });
    await s.runner.confirm(list[0] as (typeof list)[number]);
    expect(s.of('confirm')).toEqual([{ proposalId: 'p1', cardHash: 'h1' }]);
    expect(s.of('changed')).toEqual([['t1']]);
  });

  it('reads nothing again for a confirm without a type', async () => {
    const s = setup({ confirm: [{}] });
    await s.runner.confirm({ proposalId: 'p1' });
    expect(s.of('changed')).toEqual([]);
  });

  it('throws the refusal of a single confirm', async () => {
    const error = refusal('VALIDATION');
    const s = setup({ confirm: [error] });
    await expect(s.runner.confirm({ proposalId: 'p1' })).rejects.toBe(error);
    expect(s.of('changed')).toEqual([]);
  });

  it('confirmAll goes in order and reads each type once', async () => {
    const s = setup({ confirm: [{ typeId: 't1' }, { typeId: 't2' }, { typeId: 't1' }] });
    await expect(s.runner.confirmAll(list)).resolves.toEqual({});
    expect(s.of('confirm')).toEqual(list);
    expect(s.of('changed')).toEqual([['t1', 't2']]);
  });

  it('confirmAll stops at a refusal in the middle and names it', async () => {
    const s = setup({ confirm: [{ typeId: 't1' }, refusal('CONFLICT'), { typeId: 't3' }] });
    await expect(s.runner.confirmAll(list)).resolves.toEqual({ failed: 'p2' });
    expect(s.of('confirm')).toHaveLength(2);
    expect(s.of('changed')).toEqual([['t1']]);
  });

  it('reads the types of the confirmed proposals of an answer, once', async () => {
    const parts = [
      proposal('p1', 'confirmed', 't1'),
      proposal('p2', 'proposed', 't2'),
      proposal('p3', 'confirmed', 't1'),
      proposal('p4', 'confirmed'),
      proposal('p5', 'failed', 't5'),
    ];
    const done = turn({ message: answer(2, parts) });
    const s = setup({ send: [done], continue: [done] });
    await s.runner.send(question);
    await s.runner.goOn(TURN);
    expect(s.of('changed')).toEqual([['t1']]);
  });

  it('does not read again what `confirm` has read', async () => {
    const s = setup({
      confirm: [{ typeId: 't1' }],
      send: [turn({ message: answer(2, [proposal('p1', 'confirmed', 't1')]) })],
    });
    await s.runner.confirm({ proposalId: 'p1' });
    await s.runner.send(question);
    expect(s.of('changed')).toEqual([['t1']]);
  });

  it('reads the types of what a cancel names', async () => {
    const s = setup({
      cancel: [
        turn({ state: 'cancelled', message: answer(2, [proposal('p1', 'confirmed', 't')]) }),
      ],
    });
    await s.runner.cancel(TURN);
    expect(s.of('changed')).toEqual([['t']]);
  });

  it('dismisses', async () => {
    const s = setup({ dismiss: [{ state: 'dismissed' }] });
    await s.runner.dismiss('p1');
    expect(s.of('dismiss')).toEqual([{ proposalId: 'p1' }]);
  });
});

describe('speakable', () => {
  const statement = 'S'.repeat(400);

  it('gives the texts in order and the whole statement last, on its own', () => {
    const parts = [
      { kind: 'text' as const, text: 'One.' },
      proposal('p1', 'proposed'),
      { kind: 'text' as const, text: '' },
      { kind: 'text' as const, text: 'Two.' },
    ];
    expect(speakable(turn({ message: answer(1, parts), statement }))).toEqual([
      'One.',
      'Two.',
      statement,
    ]);
  });

  it('is empty without an answer', () => {
    expect(speakable(turn({ state: 'cancelled' }))).toEqual([]);
  });
});

describe('what was heard', () => {
  const said = (seq: number, conversationId = CONVERSATION) =>
    turn({ conversationId, message: answer(seq), statement: 'Create it?' });
  const spokenOf = (input: unknown) => (input as AssistantSend).spoken;
  const speak = { ...question, spokenPart: true } as const;

  it('is null until a statement was played to its end', async () => {
    const s = setup({ send: [said(2), turn()] });
    await s.runner.send(question);
    await s.runner.send(speak);
    expect(spokenOf(s.of('send')[1])).toEqual({ heardSeq: null });
  });

  it('is the highest seq heard, equal to the last or older', async () => {
    const s = setup({ send: [said(2), turn(), said(4), turn(), turn(), turn()] });
    await s.runner.send(question);
    s.runner.heard(2);
    await s.runner.send({ ...speak, lastSeq: 2 });
    await s.runner.send(question);
    // 4 was not played to its end: older than the last.
    await s.runner.send({ ...speak, lastSeq: 4 });
    s.runner.heard(4);
    s.runner.heard(2);
    await s.runner.send(speak);
    const sends = s.of('send');
    expect(spokenOf(sends[1])).toEqual({ heardSeq: 2 });
    expect(spokenOf(sends[3])).toEqual({ heardSeq: 2 });
    expect(spokenOf(sends[4])).toEqual({ heardSeq: 4 });
  });

  it('counts for its own conversation only', async () => {
    const s = setup({ send: [said(6), turn(), turn()] });
    await s.runner.send(question);
    s.runner.heard(6);
    await s.runner.send({ ...speak, conversationId: TURN });
    await s.runner.send({ ...speak, conversationId: null });
    const sends = s.of('send');
    expect(spokenOf(sends[1])).toEqual({ heardSeq: null });
    expect(spokenOf(sends[2])).toEqual({ heardSeq: null });
  });

  it('F-TAS1-06: the same seq of another conversation, answered meanwhile, was not heard', async () => {
    const OTHER = '00000000-0000-7000-8000-0000000000ff';
    const s = setup({ send: [said(2), said(2, OTHER), turn(), turn(), turn(), turn()] });
    await s.runner.send(question);
    await s.runner.send({ ...question, conversationId: OTHER });
    // Without its conversation nobody can say which one it was: neither.
    s.runner.heard(2);
    await s.runner.send(speak);
    await s.runner.send({ ...speak, conversationId: OTHER });
    s.runner.heard(2, CONVERSATION);
    await s.runner.send(speak);
    await s.runner.send({ ...speak, conversationId: OTHER });
    expect(s.of('send').slice(2).map(spokenOf)).toEqual([
      { heardSeq: null },
      { heardSeq: null },
      { heardSeq: 2 },
      { heardSeq: null },
    ]);
  });

  it('leaves a message typed whole without `spoken`', async () => {
    const s = setup({ send: [said(2), turn(), turn()] });
    await s.runner.send(question);
    s.runner.heard(2);
    await s.runner.send(question);
    await s.runner.send({ ...question, spokenPart: false });
    for (const input of s.of('send')) {
      expect(input).not.toHaveProperty('spoken');
      expect(input).not.toHaveProperty('spokenPart');
    }
  });
});
