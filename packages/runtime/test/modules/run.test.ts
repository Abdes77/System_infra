// The run of an operation (design part 60, 4.3; Q60.41): the nine things it does, in their order, what
// ends it before anything is called, whose run it is, which version it sends, what it says, and KB5:
// one press never has two effects, whatever becomes of the answers.
import { setImmediate as turn } from 'node:timers/promises';
import type { ModulesAccess, OperationOutcome } from '@erp/blocks';
import { defineOperation } from '@erp/module-registry';
import type { CatalogueOperation } from '@erp/module-registry/catalogue';
import { toast } from '@erp/ui';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import * as fc from 'fast-check';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache, endOwnWork, leaveTo } from '../../src/data/cache.ts';
import { operationsStore } from '../../src/data/modules-operations.ts';
import type { RunParts } from '../../src/data/modules-run.ts';
import { openablePages } from '../../src/index.ts';
import { deferred, FakeApiError, meOf } from '../data/helpers.tsx';
import { button, click, config, nav, node, page, scopeOf } from '../render/helpers.tsx';
import {
  blocks,
  COMMAND,
  COMPANY,
  type Drawn,
  drawPage,
  type Message,
  messages,
  OURS,
  operation,
  ROW,
  TEXT,
  tabOf,
  texts,
} from './run-helpers.tsx';

const declared = vi.hoisted(() => ({ operations: [] as unknown[] }));
vi.mock('@erp/module-registry', async (original) => ({
  ...(await original<object>()),
  MODULE_PARTS: [{ module: 'things', views: [], operations: declared.operations }],
}));

const DONE = { status: 'done' };
const CANCELLED = { status: 'cancelled' };
const UNAVAILABLE = { status: 'unavailable' };
const UNKNOWN = { status: 'unknown' };

let shown: Message[];
let warned: ReturnType<typeof vi.spyOn>;
let drawn: Drawn | undefined;
beforeEach(() => {
  shown = messages();
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await drawn?.app.unmount();
  drawn = undefined;
  blocks.clear();
  declared.operations.length = 0;
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});
const draw = async (...of: Parameters<typeof drawPage>) => {
  drawn = await drawPage(...of);
  return drawn;
};
const warnings = () => warned.mock.calls.map((call: unknown[]) => String(call[0])).join('\n');
const callOf = (answer: () => unknown = () => null) =>
  vi.fn(async (_procedure: string, _input: unknown) => answer());
const refusedWith = (error: unknown) => callOf(() => Promise.reject(error));
/** An error as the client of the API rejects with. */
const answerOf = (code: string, status?: number, data?: object) =>
  Object.assign(new FakeApiError(code, data), status === undefined ? {} : { status });
/** The member of an action that follows an operation. */
// biome-ignore lint/suspicious/noThenProperty: it is the name the format has for it (part-60 4.4)
const followedBy = (follows: object) => ({ then: follows });
const until = (what: () => void) => vi.waitFor(what);

describe('the order of a run', () => {
  const FULL = operation('full', {
    ...ROW,
    ...COMMAND,
    quiet: undefined,
    confirm: { titleKey: 'test:title', textKey: 'test:text' },
    refresh: ['things.all', 'records:thing'],
    errors: { FORBIDDEN: 'workflows:startErrors.forbidden' },
  });

  it('form, question, call, reading again, words and what follows, each once', async () => {
    const log: string[] = [];
    const call = callOf(() => void log.push('call'));
    const parts: RunParts = {
      form: async ({ names, values }) => {
        log.push(`form ${names.join()}`);
        return { ...values, note: 'typed' };
      },
      question: async ({ values }) => {
        log.push(`question ${JSON.stringify(values)}`);
        return true;
      },
    };
    const tab = tabOf(call, [FULL], { parts });
    tab.around.modules = { reread: (views) => void log.push(`views ${views.join()}`) };
    vi.spyOn(tab.client, 'invalidateQueries').mockImplementation(async (filters) => {
      log.push(`records ${JSON.stringify(filters?.queryKey)}`);
    });
    const outcome = await tab.run(
      'things.full',
      { id: 'a' },
      {
        ask: ['note'],
        event: { id: 'a', version: 3 },
        after: (row) => log.push(`then ${JSON.stringify(row)} after ${shown.at(-1)?.text}`),
      },
    );
    expect(outcome).toEqual(DONE);
    expect(log.filter((line) => !line.startsWith('records'))).toEqual([
      'form note',
      'question {"id":"a","note":"typed"}',
      'call',
      'views things.all',
      `then {} after ${TEXT.done}`,
    ]);
    const records = log.findIndex((line) => line.startsWith('records'));
    expect(log[records]).toContain('type-thing');
    expect(records).toBeGreaterThan(log.indexOf('call'));
    expect(records).toBeLessThan(log.length - 1);
    expect(call).toHaveBeenCalledExactlyOnceWith('things.full.procedure', {
      id: 'a',
      note: 'typed',
      version: 3,
      commandId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(texts(shown)).toEqual([TEXT.done]);
  });

  it('the first thing that is wrong ends it, and nothing after it happens', async () => {
    // Everything is wrong at first; then one thing after the other is put right.
    const form = vi.fn<NonNullable<RunParts['form']>>(async () => null);
    const question = vi.fn<NonNullable<RunParts['question']>>(async () => false);
    let refusal: Error | null = answerOf('FORBIDDEN', 403);
    const call = callOf(() => {
      if (refusal) throw refusal;
    });
    const after = vi.fn();
    const tab = tabOf(call, [FULL], { parts: { form, question } });
    tab.around.preview = true;
    onlineManager.setOnline(false);
    let args: Record<string, unknown> = { version: 1 };
    let facts = { ours: false, general: false };
    const press = async () => {
      shown.length = 0;
      const outcome = await tab.on(facts)('things.full', args, {
        event: { id: 'a', version: 3 },
        after,
      });
      return [outcome.status, ...texts(shown)];
    };

    // 1: the same button under way says nothing, also in a preview.
    const first = press();
    const same = tab.on(facts)('things.full', args, { event: { id: 'a', version: 3 } });
    await expect(same).resolves.toEqual(CANCELLED);
    expect(await first).toEqual(['refused', TEXT.preview]);
    // 2
    expect(await press()).toEqual(['refused', TEXT.preview]);
    tab.around.preview = false;
    expect(await press()).toEqual(['unavailable', TEXT.unavailable]);
    facts = COMPANY;
    // 3
    expect(await press()).toEqual(['refused', TEXT.offline]);
    onlineManager.setOnline(true);
    // 4
    expect(await press()).toEqual(['unavailable', TEXT.unavailable]);
    expect(warnings()).toContain('"version"');
    expect(form).not.toHaveBeenCalled();
    args = {};
    expect(await press()).toEqual(['cancelled']);
    expect(form).toHaveBeenCalledTimes(1);
    expect(question).not.toHaveBeenCalled();
    form.mockImplementation(async () => ({ id: 'a' }));
    // 5
    expect(await press()).toEqual(['cancelled']);
    expect(question).toHaveBeenCalledTimes(1);
    expect(call).not.toHaveBeenCalled();
    question.mockImplementation(async () => true);
    // 6 to 8
    expect(await press()).toEqual(['refused', 'You are not allowed to run this workflow.']);
    expect(call).toHaveBeenCalledTimes(1);
    expect(after).not.toHaveBeenCalled();
    refusal = null;
    // 9
    expect(await press()).toEqual(['done', TEXT.done]);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('1: a second press while the first is under way is `cancelled` without a word', async () => {
    const answer = deferred<null>();
    const call = callOf(() => answer.promise);
    const tab = tabOf(call, [operation('a')]);
    const first = tab.run('things.a', { id: 'x', note: 'n' });
    // At once, while the code of the run is loaded; from another page; with the args in another order.
    await expect(tab.run('things.a', { id: 'x', note: 'n' })).resolves.toEqual(CANCELLED);
    await expect(tab.on(OURS)('things.a', { note: 'n', id: 'x' })).resolves.toEqual(CANCELLED);
    await until(() => expect(call).toHaveBeenCalledTimes(1));
    await expect(tab.run('things.a', { id: 'x', note: 'n' })).resolves.toEqual(CANCELLED);
    expect(shown).toEqual([]);
    // Another button: other args, or another row.
    const other = tab.run('things.a', { id: 'y', note: 'n' });
    const row = { id: 'r', values: {} };
    const ofRow = tab.run('things.a', { id: 'x', note: 'n' }, { row });
    await until(() => expect(call).toHaveBeenCalledTimes(3));
    answer.resolve(null);
    expect(await Promise.all([first, other, ofRow])).toEqual([DONE, DONE, DONE]);
    await expect(tab.run('things.a', { id: 'x', note: 'n' })).resolves.toEqual(DONE);
  });

  it('1: the guard is held through what follows, and by a page that is drawn anew', async () => {
    const answer = deferred<null>();
    const call = vi.fn(() => answer.promise);
    const action = { do: 'runOperation', operation: 'things.a', args: { id: { value: 'x' } } };
    const { app } = await draw([operation('a')], action, { call });
    await click(button('Run'));
    await until(() => expect(call).toHaveBeenCalledTimes(1));
    await app.go('/p/beside');
    expect(button('Run')).toBeUndefined();
    await app.go('/p/home');
    await click(button('Run'));
    await act(async () => void (await turn()));
    expect(call).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve(null));
    await until(() => expect(texts(shown)).toEqual([TEXT.done]));
  });

  it('3: loses its connection while the question stands: nothing is sent', async () => {
    const call = callOf();
    const question = async () => {
      onlineManager.setOnline(false);
      return true;
    };
    const tab = tabOf(call, [FULL], { parts: { question } });
    const outcome = await tab.run('things.full', { id: 'a' }, { version: 1 });
    expect(outcome).toMatchObject({ status: 'refused', error: { code: 'OFFLINE' } });
    expect(texts(shown)).toEqual([TEXT.offline]);
    expect(call).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown', 'things.nothing', {}],
    ['named as a member of every object', 'constructor', {}],
    ['whose feature is off', 'things.a', { feature: 'extra' }],
    ['whose grant is not held', 'things.a', { grant: 'g.one' }],
    ['that is retired', 'things.a', { retired: true }],
  ] as const)('an operation %s is not available', async (_what, name, more) => {
    const call = callOf();
    const tab = tabOf(call, [operation('a', more)]);
    expect(await tab.run(name, { id: 'a' })).toEqual(UNAVAILABLE);
    expect(texts(shown)).toEqual([TEXT.unavailable]);
    expect(call).not.toHaveBeenCalled();
  });

  it('a grant taken away while the question stands: nothing is called', async () => {
    const call = callOf();
    const tab = tabOf(call, [{ ...FULL, grant: 'g.one' }], { me: { grants: { 'g.one': true } } });
    tab.around.parts = {
      question: async () => {
        tab.says({ grants: {} });
        return true;
      },
    };
    expect(await tab.run('things.full', { id: 'a' }, { version: 1 })).toEqual(UNAVAILABLE);
    expect(call).not.toHaveBeenCalled();
  });

  it('a catalogue that does not come: not available, and the next press asks for it again', async () => {
    const call = callOf();
    const tab = tabOf(call, []);
    const load = vi.fn(async () => [operation('a')]).mockRejectedValueOnce(new Error('no chunk'));
    tab.around.operations = operationsStore(load);
    expect(await tab.run('things.a', { id: 'a' })).toEqual(UNAVAILABLE);
    expect(await tab.run('things.a', { id: 'a' })).toEqual(DONE);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the form, for a required arg without a value', {}, {}, {}],
    ['the form, for a required arg bound to null', {}, { id: null }, {}],
    ['the form, for an arg that is asked', {}, { id: 'a' }, { ask: ['id'] }],
    [
      'the question of `confirm`',
      { confirm: { titleKey: 'a:b', textKey: 'a:b' } },
      { id: 'a' },
      {},
    ],
    ['the question of one that is not quiet', { quiet: undefined }, { id: 'a' }, {}],
    ['what shows a secret', { result: 'secret' }, { id: 'a' }, {}],
    ['what goes on to an address', { result: 'redirect' }, { id: 'a' }, {}],
  ] as const)('without %s it does not run', async (_what, more, args, opts) => {
    const call = callOf();
    const tab = tabOf(call, [operation('a', more as Partial<CatalogueOperation>)]);
    expect(await tab.run('things.a', args, opts as object)).toEqual(UNAVAILABLE);
    expect(texts(shown)).toEqual([TEXT.unavailable]);
    expect(call).not.toHaveBeenCalled();
  });

  it('a part that fails before the call ends it, and does not reject', async () => {
    const call = callOf();
    const question = () => Promise.reject(new Error('broken'));
    const tab = tabOf(call, [FULL], { parts: { question } });
    expect(await tab.run('things.full', { id: 'a' }, { version: 1 })).toEqual(UNAVAILABLE);
    expect(call).not.toHaveBeenCalled();
    // The guard is free again.
    tab.around.parts = { question: async () => true };
    expect(await tab.run('things.full', { id: 'a' }, { version: 1 })).toEqual(DONE);
  });

  it('what fails after the call changes nothing of its outcome', async () => {
    const tab = tabOf(callOf(), [operation('a', { refresh: ['things.all'] })]);
    const broken = () => {
      throw new Error('broken');
    };
    tab.around.modules = { reread: broken };
    expect(await tab.run('things.a', { id: 'a' }, { after: broken })).toEqual(DONE);
    expect(texts(shown)).toEqual([TEXT.done]);
  });
});

describe('what is sent', () => {
  it('is the copy of the press, whatever becomes of what was handed over', async () => {
    const call = callOf();
    const question = vi.fn<NonNullable<RunParts['question']>>(async () => true);
    const tab = tabOf(call, [operation('a', { ...ROW, quiet: undefined })], {
      parts: { question },
    });
    const args = { id: 'a', note: { deep: ['one'] } };
    const row = { id: 'a', version: 4, values: { name: 'A' } };
    const running = tab.run('things.a', args, { row });
    args.id = 'b';
    args.note.deep[0] = 'two';
    Object.assign(args, { extra: 1 });
    row.version = 9;
    row.values.name = 'B';
    await expect(running).resolves.toEqual(DONE);
    expect(question.mock.calls[0]?.[0]).toMatchObject({
      values: { id: 'a', note: { deep: ['one'] } },
      row: { id: 'a', version: 4, values: { name: 'A' } },
    });
    expect(call.mock.calls[0]?.[1]).toEqual({ id: 'a', note: { deep: ['one'] }, version: 4 });
  });

  it('what cannot be copied is not sent', async () => {
    const call = callOf();
    const tab = tabOf(call, [operation('a')]);
    for (const args of [{ id: () => 'a' }, { id: 1n }, null]) {
      await expect(tab.run('things.a', args as never)).resolves.toEqual(UNAVAILABLE);
    }
    expect(call).not.toHaveBeenCalled();
  });

  it('has neither version nor command where the operation declares none', async () => {
    const call = callOf();
    const tab = tabOf(call, [operation('a')]);
    await tab.run('things.a', { id: 'a' }, { version: 3, event: { id: 'a', version: 3 } });
    expect(call.mock.calls[0]?.[1]).toEqual({ id: 'a' });
  });

  const STRANGERS = ['extra', 'version', 'commandId', 'constructor', 'toString', '__proto__'];
  it.each(STRANGERS)('an arg it does not declare stops it: %s, by a block', async (name) => {
    const { call, block } = await draw([operation('a', { ...ROW, ...COMMAND })], {});
    const args = JSON.parse(`{"id":"a","${name}":"x"}`);
    const outcome = await act(async () => block('things.a', args, { version: 1 }));
    expect(outcome).toEqual(UNAVAILABLE);
    expect(warnings()).toContain(`"${name}"`);
    expect(texts(shown)).toEqual([TEXT.unavailable]);
    expect(call).not.toHaveBeenCalled();
  });
  it.each(
    STRANGERS.flatMap((name) => [
      ['args', name, `{"args":{"id":{"value":"a"},"${name}":{"value":"x"}}}`] as const,
      ['ask', name, `{"args":{"id":{"value":"a"}},"ask":["${name}"]}`] as const,
    ]),
  )('an arg it does not declare stops it: in `%s` of a page, %s', async (_where, name, more) => {
    const action = { do: 'runOperation', operation: 'things.a', ...JSON.parse(more) };
    const form = vi.fn(async () => ({ id: 'a' }));
    const { call } = await draw([operation('a', COMMAND)], action, { parts: { form } });
    await click(button('Run'));
    await until(() => expect(texts(shown)).toEqual([TEXT.unavailable]));
    expect(warnings()).toContain(`"${name}"`);
    expect(form).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  });

  it('what a form adds that is not declared is not sent', async () => {
    const call = callOf();
    const form = async () => ({ id: 'a', version: 9, extra: 1 });
    const tab = tabOf(call, [operation('a')], { parts: { form } });
    expect(await tab.run('things.a', {})).toEqual(DONE);
    expect(call.mock.calls[0]?.[1]).toEqual({ id: 'a' });
  });

  describe('by the `toInput` of the declaration', () => {
    const declare = (toInput: (args: never, context: object) => unknown) =>
      declared.operations.push(
        defineOperation({
          module: 'things',
          name: 'own',
          procedure: 'things.own.procedure',
          labelKey: 'a:b',
          args: {},
          commandId: true,
          refresh: [],
          doneKey: 'a:b',
          toInput,
        }),
      );
    const OWN = operation('own', { ...COMMAND, toInput: true });

    it('is given the args, the version and the command, and nothing else', async () => {
      declare((args, context) => ({ input: { args, context } }));
      const call = callOf();
      const tab = tabOf(call, [OWN]);
      expect(await tab.run('things.own', { id: 'a' }, { version: 2 })).toEqual(DONE);
      expect(call.mock.calls[0]?.[1]).toEqual({
        input: { args: { id: 'a' }, context: { commandId: expect.any(String) } },
      });
    });

    it('calls nothing when it fails or is not declared', async () => {
      const call = callOf();
      const tab = tabOf(call, [OWN]);
      expect(await tab.run('things.own', { id: 'a' })).toEqual(UNAVAILABLE);
      declare(() => {
        throw new Error('broken');
      });
      expect(await tab.run('things.own', { id: 'a' })).toEqual(UNAVAILABLE);
      expect(call).not.toHaveBeenCalled();
    });
  });
});

describe('the version', () => {
  const row = (id: string, version?: number) => ({ id, values: {}, ...(version && { version }) });
  it.each([
    [
      'that of the options first',
      { version: 1, row: row('a', 2), event: { id: 'a', version: 3 } },
      1,
    ],
    ['that of the options whatever the row', { version: 1, row: row('b', 2) }, 1],
    ['that of the row next', { row: row('a', 2), event: { id: 'a', version: 3 } }, 2],
    ['that of the event last', { event: { id: 'a', version: 3 } }, 3],
    [
      'that of the event beside another row',
      { row: row('b', 2), event: { id: 'a', version: 3 } },
      3,
    ],
    ['none of another row', { row: row('b', 2) }, null],
    ['none of an event of another row', { event: { id: 'b', version: 3 } }, null],
    ['none of an event without an id', { event: { version: 3 } }, null],
    ['none of a row without one', { row: row('a') }, null],
    ['none that is no number', { event: { id: 'a', version: '3' } }, null],
    ['none at all', {}, null],
  ])('%s', async (_what, opts, version) => {
    const call = callOf();
    const tab = tabOf(call, [operation('a', ROW)]);
    const outcome = await tab.run('things.a', { id: 'a' }, opts);
    if (version === null) {
      expect(outcome).toEqual(UNAVAILABLE);
      expect(texts(shown)).toEqual([TEXT.unavailable]);
      expect(call).not.toHaveBeenCalled();
    } else {
      expect(outcome).toEqual(DONE);
      expect(call.mock.calls[0]?.[1]).toEqual({ id: 'a', version });
    }
  });

  it('is not that of the event when the form names another row', async () => {
    const call = callOf();
    const form = async () => ({ id: 'b' });
    const tab = tabOf(call, [operation('a', ROW)], { parts: { form } });
    const opts = { ask: ['id'], event: { id: 'a', version: 3 } };
    expect(await tab.run('things.a', { id: 'a' }, opts)).toEqual(UNAVAILABLE);
    expect(call).not.toHaveBeenCalled();
  });
});

describe('whose run it is', () => {
  const ASKS = operation('a', {
    quiet: undefined,
    ...COMMAND,
    refresh: ['records:thing', 'things.all'],
  });
  const OTHER = { user: { id: 'u2', email: 'b@b.c', name: 'B' } };
  const leaves = [
    ['another person signs in', (tab: ReturnType<typeof tabOf>) => tab.says(OTHER)],
    [
      'another client learns of them',
      (tab: ReturnType<typeof tabOf>) => leaveTo(tab.client, { ...meOf(), ...OTHER }),
    ],
    ['the session ends', () => endOwnWork()],
  ] as const;

  describe.each(leaves)('%s', (_what, leave) => {
    it.each(['form', 'question'] as const)(
      'while the %s stands: nothing is called',
      async (part) => {
        const call = callOf();
        const tab = tabOf(call, [ASKS]);
        tab.around.parts = { form: async () => ({ id: 'a' }), question: async () => true };
        tab.around.parts[part] = async () => {
          leave(tab);
          return { id: 'a' } as never;
        };
        const after = vi.fn();
        expect(await tab.run('things.a', {}, { after })).toEqual(CANCELLED);
        expect(call).not.toHaveBeenCalled();
        expect(shown).toEqual([]);
        expect(after).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['done', () => null],
      ['refused', () => Promise.reject(answerOf('CONFLICT', 409))],
      ['dropped by the client', () => Promise.reject(answerOf('NOT_FOUND', 404))],
      ['unanswered', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('during the call, which is then %s: nothing is said or read', async (_how, end) => {
      const tab = tabOf(
        callOf(() => {
          leave(tab);
          return end();
        }),
        [ASKS],
        { parts: { question: async () => true } },
      );
      const reread = vi.fn();
      tab.around.modules = { reread };
      const read = vi.spyOn(tab.client, 'invalidateQueries');
      const after = vi.fn();
      expect(await tab.run('things.a', { id: 'a' }, { after })).toEqual(UNKNOWN);
      expect(shown).toEqual([]);
      expect(reread).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
      expect(after).not.toHaveBeenCalled();
    });

    it('before `then`: it does not follow', async () => {
      const tab = tabOf(callOf(), [ASKS], { parts: { question: async () => true } });
      tab.around.modules = { reread: () => leave(tab) };
      const after = vi.fn();
      await tab.run('things.a', { id: 'a' }, { after });
      expect(after).not.toHaveBeenCalled();
    });

    it('while *Try again* is offered: it sends nothing', async () => {
      const call = refusedWith(answerOf('BAD_GATEWAY', 502));
      const tab = tabOf(call, [ASKS], { parts: { question: async () => true } });
      expect(await tab.run('things.a', { id: 'a' })).toEqual(UNKNOWN);
      const offer = shown.at(-1);
      expect(offer?.offers).toBe('Try again');
      leave(tab);
      offer?.press();
      await turn();
      expect(call).toHaveBeenCalledTimes(1);
      expect(shown).toHaveLength(1);
    });

    it('a press on what was drawn for the person before starts nothing', async () => {
      const call = callOf();
      const tab = tabOf(call, [operation('a')]);
      leave(tab);
      expect(await tab.run('things.a', { id: 'a' })).toEqual(CANCELLED);
      await turn();
      expect(call).not.toHaveBeenCalled();
      expect(shown).toEqual([]);
    });
  });

  it("*Try again* of one who left is taken away, and nobody else's", async () => {
    const dismiss = vi.spyOn(toast, 'dismiss').mockImplementation(() => {});
    const call = refusedWith(answerOf('BAD_GATEWAY', 502));
    const [leaving, staying] = [0, 1].map(() => tabOf(call, [operation('a', COMMAND)]));
    await leaving?.run('things.a', { id: 'a' });
    await staying?.run('things.a', { id: 'a' });
    const [left, stays] = shown;
    expect([left?.offers, stays?.offers]).toEqual(['Try again', 'Try again']);
    // Only the one client: the other still has the person it had.
    leaveTo(leaving?.client as QueryClient, { ...meOf(), ...OTHER });
    expect(dismiss).toHaveBeenCalledWith(left?.id);
    expect(dismiss).not.toHaveBeenCalledWith(stays?.id);
    expect(stays?.press()).toBe(false);
    await until(() => expect(call).toHaveBeenCalledTimes(3));
  });

  it('*Try again* is taken away when the session ends and the caches are emptied', async () => {
    const dismiss = vi.spyOn(toast, 'dismiss').mockImplementation(() => {});
    const tab = tabOf(refusedWith(answerOf('BAD_GATEWAY', 502)), [operation('a', COMMAND)]);
    await tab.run('things.a', { id: 'a' });
    clearRuntimeCache();
    expect(dismiss).not.toHaveBeenCalledWith(shown[0]?.id);
    endOwnWork();
    clearRuntimeCache();
    expect(dismiss).toHaveBeenCalledWith(shown[0]?.id);
  });

  it('a press while nobody is known starts nothing, also when they are known right after', async () => {
    const call = callOf();
    const tab = tabOf(call, [operation('a')], { me: null });
    const early = tab.run('things.a', { id: 'a' });
    tab.says({});
    expect(await early).toEqual(CANCELLED);
    await turn();
    expect(call).not.toHaveBeenCalled();
    expect(shown).toEqual([]);
    // The same button works from now on.
    expect(await tab.run('things.a', { id: 'a' })).toEqual(DONE);
  });
});

describe('the words', () => {
  const ERRORS = {
    CONFLICT: 'workflows:startErrors.generic',
    'CONFLICT:taken': 'workflows:startErrors.moving',
    VALIDATION: 'workflows:startErrors.not_found',
    'VALIDATION:limit_runs': 'workflows:startErrors.limit_runs',
  };
  const say = (key: string) => i18nText(`workflows:startErrors.${key}`);
  const issue = (code: string) => ({ issues: [{ path: 'id', code }] });
  it.each([
    ['CODE', answerOf('CONFLICT', 409), 'generic'],
    ['CODE of another reason', answerOf('CONFLICT', 409, { reason: 'version' }), 'generic'],
    ['CODE:<reason>', answerOf('CONFLICT', 409, { reason: 'taken' }), 'moving'],
    ['CODE:<issue code>', answerOf('VALIDATION', 400, issue('limit_runs')), 'limit_runs'],
    ['CODE of another issue', answerOf('VALIDATION', 400, issue('else')), 'not_found'],
  ])('`errors` by %s', async (_form, error, key) => {
    const tab = tabOf(refusedWith(error), [operation('a', { errors: ERRORS })]);
    const outcome = await tab.run('things.a', { id: 'a' });
    expect(outcome).toMatchObject({
      status: 'refused',
      error: { code: (error as FakeApiError).code },
    });
    expect(texts(shown)).toEqual([await say(key)]);
  });

  it.each([
    ['FORBIDDEN', TEXT.forbidden],
    ['CONFLICT', TEXT.conflict],
    ['SEAT_LIMIT', TEXT.generic],
    ['constructor', TEXT.generic],
  ])('without a line the general ones: %s', async (code, text) => {
    const tab = tabOf(refusedWith(answerOf(code, 409)), [operation('a')]);
    await tab.run('things.a', { id: 'a' });
    expect(texts(shown)).toEqual([text]);
  });

  it.each(['QUOTA_EXCEEDED', 'TENANT_READ_ONLY', 'UNAUTHENTICATED'])(
    'what the app says itself is not said twice: %s',
    async (code) => {
      const tab = tabOf(refusedWith(answerOf(code, 403)), [operation('a')]);
      expect(await tab.run('things.a', { id: 'a' })).toMatchObject({ status: 'refused' });
      expect(shown).toEqual([]);
    },
  );

  it('the texts of a namespace nobody loaded yet are there at the end', async () => {
    const tab = tabOf(callOf(), [operation('a', { doneKey: 'knowledge:category.hours' })]);
    await tab.run('things.a', { id: 'a' });
    expect(texts(shown)).toEqual([await i18nText('knowledge:category.hours')]);
  });

  it('reads again after `CONFLICT`, and after no other refusal', async () => {
    const entry = operation('a', { refresh: ['things.all'] });
    for (const [code, times] of [
      ['FORBIDDEN', 0],
      ['CONFLICT', 1],
    ] as const) {
      const tab = tabOf(refusedWith(answerOf(code, 409)), [entry]);
      const reread = vi.fn();
      tab.around.modules = { reread };
      await tab.run('things.a', { id: 'a' });
      expect(reread, code).toHaveBeenCalledTimes(times);
    }
  });
});

/** The text of a key of the real catalog. */
async function i18nText(key: string): Promise<string> {
  const { i18n } = await import('../render/helpers.tsx');
  await i18n.loadNamespaces(key.split(':')[0] as string);
  return i18n.t(key);
}

describe('an outcome nobody knows', () => {
  const html = new Error('Cannot parse response body, please check the response body');
  const NOBODY = [
    ['no answer', new TypeError('Failed to fetch')],
    ['a request given up', new DOMException('Aborted', 'AbortError')],
    ['502', answerOf('BAD_GATEWAY', 502)],
    ['504', answerOf('GATEWAY_TIMEOUT', 504)],
    ['500 and above with any code', answerOf('MALFORMED_ORPC_ERROR_RESPONSE', 520)],
    ['a page of HTML', html],
    ['an answer that is no refusal', answerOf('MALFORMED_ORPC_ERROR_RESPONSE', 302)],
    ['INTERNAL_SERVER_ERROR without a status', answerOf('INTERNAL_SERVER_ERROR')],
    ['BAD_GATEWAY without a status', answerOf('BAD_GATEWAY')],
    ['SERVICE_UNAVAILABLE without a status', answerOf('SERVICE_UNAVAILABLE')],
    ['GATEWAY_TIMEOUT without a status', answerOf('GATEWAY_TIMEOUT')],
    ['nothing at all', undefined],
  ] as const;

  it.each(NOBODY)('%s: *Try again* sends the same once more', async (_what, error) => {
    let fails = 2;
    const call = callOf(() => (fails-- > 0 ? Promise.reject(error) : null));
    const entry = operation('a', { ...ROW, ...COMMAND, refresh: ['things.all'] });
    const tab = tabOf(call, [entry]);
    const reread = vi.fn();
    tab.around.modules = { reread };
    const after = vi.fn();
    expect(await tab.run('things.a', { id: 'a' }, { version: 7, after })).toEqual(UNKNOWN);
    expect(texts(shown)).toEqual([TEXT.unknown]);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(shown[0]?.press()).toBe(false);
    await until(() => expect(shown).toHaveLength(2));
    expect(texts(shown)).toEqual([TEXT.unknown, TEXT.unknown]);
    expect(after).not.toHaveBeenCalled();
    shown[1]?.press();
    await until(() => expect(after).toHaveBeenCalledTimes(1));
    expect(texts(shown).at(-1)).toBe(TEXT.done);
    const inputs = call.mock.calls.map(([, input]) => input);
    expect(inputs).toHaveLength(3);
    expect(inputs[0]).toMatchObject({ id: 'a', version: 7, commandId: expect.any(String) });
    expect(inputs[1]).toEqual(inputs[0]);
    expect(inputs[2]).toEqual(inputs[0]);
  });

  it.each(NOBODY)('%s: one that could be done twice is not offered again', async (_what, error) => {
    const tab = tabOf(refusedWith(error), [operation('a', { refresh: ['things.all'] })]);
    const reread = vi.fn();
    tab.around.modules = { reread };
    expect(await tab.run('things.a', { id: 'a' })).toEqual(UNKNOWN);
    expect(texts(shown)).toEqual([TEXT.unknownLook]);
    expect(shown[0]?.offers).toBeUndefined();
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('*Try again* waits for the same button, and stays', async () => {
    const answers = [Promise.reject(html), deferred<null>().promise];
    const call = callOf(() => answers.shift());
    const tab = tabOf(call, [operation('a', COMMAND)]);
    await tab.run('things.a', { id: 'a' });
    void tab.run('things.a', { id: 'a' });
    await until(() => expect(call).toHaveBeenCalledTimes(2));
    expect(shown[0]?.press()).toBe(true);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('*Try again* of one who may not use it any more sends nothing and calls it no refusal', async () => {
    const call = refusedWith(html);
    const entry = operation('a', { ...COMMAND, grant: 'g.one' });
    const tab = tabOf(call, [entry], { me: { grants: { 'g.one': true } } });
    await tab.run('things.a', { id: 'a' });
    tab.says({ grants: {} });
    shown[0]?.press();
    await turn();
    expect(call).toHaveBeenCalledTimes(1);
    expect(texts(shown).at(-1)).toBe(TEXT.unknownLook);
  });

  it('a row that changed by the lost call itself is read again and said to have changed', async () => {
    const answers = [html, answerOf('CONFLICT', 409)];
    const call = callOf(() => Promise.reject(answers.shift()));
    const tab = tabOf(call, [operation('a', { ...ROW, refresh: ['things.all'] })]);
    const reread = vi.fn();
    tab.around.modules = { reread };
    await tab.run('things.a', { id: 'a' }, { version: 1 });
    shown[0]?.press();
    await until(() => expect(shown).toHaveLength(2));
    expect(shown[1]?.text).toBe(TEXT.conflict);
    expect(reread).toHaveBeenCalledTimes(2);
  });
});

describe('a button and a block of a page', () => {
  const action = (more: object = {}) => ({
    do: 'runOperation',
    operation: 'things.a',
    args: { id: { field: 'id' } },
    ...more,
  });
  const cases = [true, false].flatMap((ours) =>
    [true, false].flatMap((general) =>
      [true, false].flatMap((quiet) =>
        (['button', 'block'] as const).map((by) => ({ ours, general, quiet, by })),
      ),
    ),
  );
  it.each(cases)('by a $by: ours $ours, key $general, quiet $quiet', async (one) => {
    const { ours, general, quiet, by } = one;
    const question = vi.fn(async () => true);
    const entry = operation('a', quiet ? {} : { quiet: undefined });
    const { call, block } = await draw([entry], action(), {
      payload: { id: 'x' },
      ours,
      features: general ? ['core', 'blocks.general'] : ['core'],
      parts: { question },
    });
    if (by === 'button') await click(button('Run'));
    else await act(async () => void (await block('things.a', { id: 'x' })));
    await until(() => expect(shown).toHaveLength(1));
    const runs = ours || general;
    expect(texts(shown)).toEqual([runs ? TEXT.done : TEXT.unavailable]);
    expect(call).toHaveBeenCalledTimes(runs ? 1 : 0);
    expect(question).toHaveBeenCalledTimes(!ours && general && !quiet ? 1 : 0);
  });

  it('a block cannot say more of a run than its row and version', async () => {
    const { call, block } = await draw([operation('a', ROW)], action());
    const after = vi.fn();
    const claims = { event: { id: 'x', version: 1 }, ask: [], after, ours: true };
    const outcome = await act(async () => block('things.a', { id: 'x' }, claims as never));
    expect(outcome).toEqual(UNAVAILABLE);
    await act(async () => void (await block('things.a', { id: 'x' }, { version: 1 })));
    expect(call).toHaveBeenCalledTimes(1);
    expect(after).not.toHaveBeenCalled();
    expect(await block('things.a', { id: 'x' }, null as never)).toEqual(UNAVAILABLE);
  });

  it('`then` reads the answer, the page and the person, and nothing of the event', async () => {
    const vars = ['field', 'value', 'person', 'page'].map(
      (name) => ({ name, type: 'text', initial: 'before' }) as const,
    );
    const operands = {
      field: { field: 'id' },
      value: { value: 'v' },
      person: { var: 'user.id' },
      page: { var: 'vars.value' },
    };
    for (const [name, value] of Object.entries(operands)) {
      await draw([operation('a')], action(followedBy({ do: 'setVariable', name, value })), {
        payload: { id: 'x' },
        vars,
      });
      await click(button('Run'));
      const expected = { field: null, value: 'v', person: 'u1', page: 'before' }[name];
      await until(() => act(async () => expect(scopeOf('s').vars[name]).toBe(expected)));
      await drawn?.app.unmount();
      drawn = undefined;
    }
  });

  it('`then` reads the page as it is when it runs, not as it was at the press', async () => {
    const answer = deferred<null>();
    const call = vi.fn(() => answer.promise);
    const copies = { do: 'setVariable', name: 'copy', value: { var: 'vars.source' } };
    const changes = { do: 'setVariable', name: 'source', value: { value: 'after' } };
    await draw([operation('a')], action(followedBy(copies)), {
      payload: { id: 'x' },
      call,
      vars: [
        { name: 'source', type: 'text', initial: 'before' },
        { name: 'copy', type: 'text', initial: 'none' },
      ],
      beside: [node('button', { label: 'Change' }, { on: { press: changes as never } })],
    });
    await click(button('Run'));
    await until(() => expect(call).toHaveBeenCalledTimes(1));
    await click(button('Change'));
    expect(scopeOf('s').vars).toEqual({ source: 'after', copy: 'none' });
    await act(async () => answer.resolve(null));
    await until(() => act(async () => expect(scopeOf('s').vars.copy).toBe('after')));
  });

  it('`then` opens a page after a run that ended well, and not after a refusal', async () => {
    const next = { do: 'openPage', pageId: 'beside', params: { from: { field: 'id' } } };
    const call = vi.fn(async () => null).mockRejectedValueOnce(answerOf('FORBIDDEN', 403));
    const { app } = await draw([operation('a')], action(followedBy(next)), {
      payload: { id: 'x' },
      call,
    });
    await click(button('Run'));
    await until(() => expect(texts(shown)).toEqual([TEXT.forbidden]));
    expect(app.navigate).not.toHaveBeenCalled();
    await click(button('Run'));
    await until(() => expect(app.navigate).toHaveBeenCalledExactlyOnceWith('/p/beside'));
  });

  it.each([
    ['no operation', { operation: undefined }],
    ['`ask` that is no list', { ask: 'id' }],
    ['another operation after it', followedBy({ do: 'runOperation', operation: 'things.a' })],
    ['a change of records after it', followedBy({ do: 'createRecord', typeId: 't', values: {} })],
  ])('a malformed action is ignored with a warning: %s', async (_what, more) => {
    const { call } = await draw([operation('a')], action(more), { payload: { id: 'x' } });
    await click(button('Run'));
    await act(async () => void (await turn()));
    expect(warnings()).toContain('action ignored');
    expect(call).not.toHaveBeenCalled();
    expect(shown).toEqual([]);
  });

  it('views are read again by what other parts of the runtime gave, when they did', async () => {
    const reread = vi.fn();
    const modules = { view: () => null, reread } as unknown as ModulesAccess;
    await draw([operation('a', { refresh: ['things.all'] })], action(), {
      payload: { id: 'x' },
      modules,
    });
    await click(button('Run'));
    await until(() => expect(reread).toHaveBeenCalledExactlyOnceWith(['things.all']));
  });

  it('a page that only `then` names opens', () => {
    const press = action(followedBy({ do: 'openDrawer', pageId: 'after' })) as never;
    const pages = [
      page('home', 'Home', node('button', { label: 'Run' }, { on: { press } })),
      page('after', 'After', node('scope', {})),
      page('hidden', 'Hidden', node('scope', {})),
    ];
    expect([...openablePages(config(pages, [nav('n', 'Home', 'home')]))]).toEqual([
      'home',
      'after',
    ]);
  });
});

describe('KB5: one press never has two effects', () => {
  const RUNS = 500;
  const SEED = 60_41;
  const FAULTS = ['no answer', '502', '504', 'HTML', 'INTERNAL_SERVER_ERROR'] as const;
  const errors: Record<(typeof FAULTS)[number], () => Error> = {
    'no answer': () => new TypeError('Failed to fetch'),
    '502': () => answerOf('BAD_GATEWAY', 502),
    '504': () => answerOf('GATEWAY_TIMEOUT', 504),
    HTML: () => new Error('Cannot parse response body'),
    INTERNAL_SERVER_ERROR: () => answerOf('INTERNAL_SERVER_ERROR', 500),
  };
  type Input = { id: string; note: string; version?: number; commandId?: string };

  /** Keeps both rules of a real one, and writes down each effect by the press it came from. */
  class Server {
    readonly rows = new Map([
      ['r0', 1],
      ['r1', 1],
    ]);
    readonly commands = new Set<string>();
    readonly effects: { press: string; row: string; version: number | undefined }[] = [];
    readonly calls: string[] = [];
    readonly waiting: { work(): void; settle(error?: Error): void }[] = [];

    call = (_procedure: string, input: unknown) => {
      const sent = input as Input;
      this.calls.push(sent.note);
      return new Promise<null>((resolve, reject) => {
        const settle = (error?: Error) => (error ? reject(error) : resolve(null));
        this.waiting.push({ work: () => this.#work(sent), settle });
      });
    };
    #work({ id, note, version, commandId }: Input) {
      if (commandId !== undefined && this.commands.has(commandId)) return;
      const now = this.rows.get(id) as number;
      if (version !== undefined && version !== now) throw answerOf('CONFLICT', 409);
      if (commandId !== undefined) this.commands.add(commandId);
      this.rows.set(id, now + 1);
      this.effects.push({ press: note, row: id, version });
    }
    /** Ends one waiting call: with its work, or with a fault before or after it. */
    answer(index: number, fault?: { kind: (typeof FAULTS)[number]; after: boolean }) {
      const [one] = this.waiting.splice(index % this.waiting.length, 1);
      if (!one) return;
      if (fault && !fault.after) return one.settle(errors[fault.kind]());
      try {
        one.work();
      } catch (refusal) {
        if (!fault) return one.settle(refusal as Error);
      }
      one.settle(fault && errors[fault.kind]());
    }
  }

  const index = fc.nat({ max: 7 });
  const step = fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        do: fc.constant('press' as const),
        tab: fc.nat({ max: 1 }),
        row: fc.constantFrom('r0', 'r1'),
        clicks: fc.integer({ min: 1, max: 3 }),
      }),
    },
    {
      weight: 6,
      arbitrary: fc.record({
        do: fc.constant('answer' as const),
        index,
        fault: fc.option(fc.record({ kind: fc.constantFrom(...FAULTS), after: fc.boolean() }), {
          nil: undefined,
          freq: 4,
        }),
      }),
    },
    {
      weight: 4,
      arbitrary: fc.record({
        do: fc.constant('again' as const),
        index,
        clicks: fc.integer({ min: 1, max: 2 }),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({ do: fc.constant('look' as const), tab: fc.nat({ max: 1 }) }),
    },
  );
  const settled = async () => {
    for (let i = 0; i < 3; i += 1) await turn();
  };
  // The code of the run and its texts come with the first run, and a few turns do not wait for them:
  // they are there before the first press, so that these cases hold alone too (`-t KB5`).
  beforeAll(async () => {
    await import('../../src/data/modules-run.ts');
    await i18nText('modules:run.unknown');
  });

  it.each([
    ['commandId', COMMAND],
    ['version', ROW],
    ['both', { ...COMMAND, ...ROW }],
    ['neither', {}],
  ] as const)('an operation with %s', { timeout: 20_000 }, async (kind, more) => {
    const entry = operation('a', more);
    const store = operationsStore(async () => [entry]);
    const canAgain = kind !== 'neither';
    const total = { presses: 0, calls: 0, effects: 0, unknown: 0, again: 0, doubled: 0 };

    const property = fc.asyncProperty(
      fc.array(step, { minLength: 4, maxLength: 24, size: 'max' }),
      async (steps) => {
        shown.length = 0;
        const server = new Server();
        const tabs = [0, 1].map(() => {
          const tab = tabOf(server.call, []);
          tab.around.operations = store;
          // What the person sees: the versions as they were read last.
          return { ...tab, seen: new Map(server.rows) };
        });
        const presses: { outcome?: OperationOutcome; row: string; version: number }[] = [];
        /** A fault has to be told as one: with the offer where there may be one, never as a refusal. */
        const answer = async (at: number, fault?: Parameters<Server['answer']>[1]) => {
          if (server.waiting.length === 0) return;
          const before = shown.length;
          server.answer(at, fault);
          await settled();
          expect(shown).toHaveLength(before + 1);
          if (!fault) return;
          total.unknown += 1;
          expect(shown.at(-1)).toMatchObject(
            canAgain
              ? { text: TEXT.unknown, offers: 'Try again' }
              : { text: TEXT.unknownLook, kind: 'error' },
          );
          expect(shown.at(-1)?.offers === undefined).toBe(!canAgain);
        };
        const again = async (message: Message | undefined, clicks: number) => {
          for (let i = 0; i < clicks; i += 1) message?.press();
          await settled();
        };

        for (const one of steps) {
          const tab = tabs[one.do === 'press' || one.do === 'look' ? one.tab : 0];
          if (!tab) throw new Error('no tab');
          if (one.do === 'look') tab.seen = new Map(server.rows);
          if (one.do === 'answer') await answer(one.index, one.fault);
          if (one.do === 'again') {
            const offers = shown.filter(({ offers }) => offers !== undefined);
            if (offers.length > 0) total.again += 1;
            await again(offers[one.index % Math.max(1, offers.length)], one.clicks);
          }
          if (one.do === 'press') {
            const version = tab.seen.get(one.row) as number;
            const press: (typeof presses)[number] = { row: one.row, version };
            const note = `p${presses.push(press) - 1}`;
            const opts = { event: { id: one.row, version } };
            void tab.run('things.a', { id: one.row, note }, opts).then((outcome) => {
              press.outcome = outcome;
            });
            // The same button once more, while the first is under way.
            for (let i = 1; i < one.clicks; i += 1) {
              total.doubled += 1;
              expect(await tab.run('things.a', { id: one.row, note }, opts)).toEqual(CANCELLED);
            }
            await settled();
          }
        }
        // To the end: every answer comes, and whoever was told that nobody knows tries again.
        while (server.waiting.length > 0) await answer(0);
        for (const offer of shown.filter(({ offers }) => offers !== undefined)) {
          await again(offer, 1);
          while (server.waiting.length > 0) await answer(0);
        }

        const count = (list: string[], press: number) =>
          list.filter((p) => p === `p${press}`).length;
        const effects = server.effects.map(({ press }) => press);
        presses.forEach(({ outcome }, press) => {
          expect(outcome, `press ${press} ended`).toBeDefined();
          expect(count(effects, press), `effects of press ${press}`).toBeLessThanOrEqual(1);
          // Tried until there was an answer, and it is done, once.
          if (kind === 'commandId') expect(count(effects, press)).toBe(1);
          if (kind === 'neither') {
            expect(count(server.calls, press), `calls of press ${press}`).toBeLessThanOrEqual(1);
          }
        });
        if ('row' in more) {
          // Of all who saw one version of a row, in both tabs, one had an effect.
          const seen = presses.map(({ row, version }) => `${row} ${version}`);
          const had = server.effects.map(({ row, version }) => `${row} ${version}`);
          expect(had).toHaveLength(new Set(had).size);
          expect(new Set(had)).toEqual(new Set(seen));
        }
        total.presses += presses.length;
        total.calls += server.calls.length;
        total.effects += effects.length;
      },
    );
    // A failure names the seed and the path to it.
    await fc.assert(property, { numRuns: RUNS, seed: SEED });
    expect(total.presses).toBeGreaterThan(RUNS);
    expect(total.unknown).toBeGreaterThan(RUNS / 2);
    expect(total.doubled).toBeGreaterThan(RUNS / 2);
    if (canAgain) expect(total.again).toBeGreaterThan(RUNS / 2);
    console.info(`KB5 ${kind}: ${RUNS} runs, ${JSON.stringify(total)}`);
  });
});
