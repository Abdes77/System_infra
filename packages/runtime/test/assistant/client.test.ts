// The runner on the real API client: oRPC's client and wire format over a transport of the test.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import type { schemas, TenantContract } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { assistantConversationsKey, createAssistantRunner } from '../../src/assistant/client.ts';
import { endOwnWork } from '../../src/data/index.ts';
import { listKey, recordKey } from '../../src/data/keys.ts';
import { loadAssistantRunner } from '../../src/index.ts';

const TENANT = newId();
const OTHER_TENANT = newId();
const TYPE_A = newId();
const TYPE_B = newId();

/** What the server does with one call: an answer, a refusal of the API, or no answer at all. */
type Step =
  | { ok: (input: Record<string, unknown>) => unknown }
  | { refuse: string; status?: number; data?: unknown }
  | { lost: true };

interface Call {
  path: string;
  input: Record<string, unknown>;
}

function server(script: Step[]) {
  const calls: Call[] = [];
  const link = new RPCLink({
    url: 'http://app.test/api/rpc',
    fetch: async (request) => {
      const path = new URL(request.url).pathname.replace('/api/rpc/', '').replace('/', '.');
      const { json: input } = (await request.json()) as { json: Record<string, unknown> };
      calls.push({ path, input });
      const step = script.shift();
      if (!step) throw new Error(`a call nothing was said for: ${path}`);
      // The server has the message by now; the answer does not arrive.
      if ('lost' in step) throw new TypeError('Failed to fetch');
      if ('refuse' in step) {
        const status = step.status ?? 400;
        const json = {
          defined: true,
          code: step.refuse,
          status,
          message: step.refuse,
          data: step.data,
        };
        return Response.json({ json, meta: [] }, { status });
      }
      return Response.json({ json: step.ok(input), meta: [] });
    },
  });
  const api: ContractRouterClient<TenantContract> = createORPCClient(link);
  return { api, calls, paths: () => calls.map((call) => call.path) };
}

type Turn = schemas.AssistantTurn;

const answer = (state: Turn['state'], more: Partial<Turn> = {}): Step => ({
  ok: ({ turnId }) => ({ turnId, conversationId: null, state, progress: [], ...more }),
});

const proposal = (state: 'proposed' | 'confirmed', typeId: string) => ({
  kind: 'proposal' as const,
  proposalId: newId(),
  action: 'create' as const,
  typeId,
  changes: [],
  state,
  expiresAt: '2027-01-01T00:00:00.000Z',
});

const validation = (path: string, code: string): Step => ({
  refuse: 'VALIDATION',
  data: { issues: [{ path, code }] },
});

const confirmed = (typeId: string): Step => ({ ok: () => ({ state: 'confirmed', typeId }) });

/** A cache that holds a list of each type, a record, another tenant's list and the conversations. */
function cacheWithReads() {
  const queryClient = new QueryClient();
  const keys = {
    listA: listKey(TENANT, { typeId: TYPE_A }),
    recordA: recordKey(TENANT, TYPE_A, newId()),
    listB: listKey(TENANT, { typeId: TYPE_B }),
    otherTenant: listKey(OTHER_TENANT, { typeId: TYPE_A }),
    conversations: [...assistantConversationsKey(TENANT), 'first'],
  };
  for (const key of Object.values(keys)) queryClient.setQueryData(key, []);
  const stale = () =>
    Object.entries(keys)
      .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
      .map(([name]) => name)
      .sort();
  return { queryClient, stale };
}

function open(script: Step[], o: { features?: string[] } = {}) {
  const transport = server(script);
  const cache = cacheWithReads();
  const turns: Turn[] = [];
  const runner = createAssistantRunner({
    api: transport.api,
    queryClient: cache.queryClient,
    tenantId: TENANT,
    features: o.features ?? ['assistant.core'],
    onTurn: (turn) => turns.push(turn),
    wait: async () => {},
  });
  return { ...transport, ...cache, turns, runner };
}

function opened(script: Step[]) {
  const all = open(script);
  if (!all.runner) throw new Error('no runner');
  return { ...all, runner: all.runner };
}

const message = { conversationId: null, text: 'Add a contact' };
const turnIds = (calls: Call[]) => new Set(calls.map((call) => call.input.turnId));

describe('a turn over the API client', () => {
  it('goes on twice and is one turn', async () => {
    const t = opened([answer('working'), answer('working'), answer('done')]);
    const turn = await t.runner.send({ ...message, lastSeq: 3 });
    expect(turn.state).toBe('done');
    expect(t.paths()).toEqual(['assistant.send', 'assistant.continue', 'assistant.continue']);
    expect(turnIds(t.calls).size).toBe(1);
    expect(t.calls[0]?.input).toMatchObject({ ...message, lastSeq: 3, turnId: turn.turnId });
    expect(t.turns.map((each) => each.state)).toEqual(['working', 'working', 'working', 'done']);
  });

  it('asks for the turn after a connection lost, and does not send the message again', async () => {
    const t = opened([{ lost: true }, answer('done')]);
    expect((await t.runner.send(message)).state).toBe('done');
    expect(t.paths()).toEqual(['assistant.send', 'assistant.turn']);
    expect(turnIds(t.calls).size).toBe(1);
  });
});

describe('what a save reads again', () => {
  it('a confirm: the lists of its type and the conversations, nothing else', async () => {
    const t = opened([confirmed(TYPE_A)]);
    const proposalId = newId();
    await t.runner.confirm({ proposalId, cardHash: 'hash-1' });
    expect(t.calls).toEqual([
      { path: 'ai.actionConfirm', input: { proposalId, cardHash: 'hash-1' } },
    ]);
    expect(t.stale()).toEqual(['conversations', 'listA', 'recordA']);
  });

  it('an answer with a saved proposal reads its type, an open one reads nothing', async () => {
    const parts = [proposal('confirmed', TYPE_B), proposal('proposed', TYPE_A)];
    const done = {
      seq: 4,
      parts,
      stopped: 'done' as const,
      createdAt: '2027-01-01T00:00:00.000Z',
    };
    const t = opened([answer('done', { message: done })]);
    await t.runner.send(message);
    expect(t.stale()).toEqual(['conversations', 'listB']);
  });

  it('confirmAll sends each hash, stops at a refusal and names it', async () => {
    const t = opened([confirmed(TYPE_A), validation('proposalId', 'card_changed')]);
    const list = [1, 2, 3].map((n) => ({ proposalId: newId(), cardHash: `hash-${n}` }));
    expect(await t.runner.confirmAll(list)).toEqual({ failed: list[1]?.proposalId });
    expect(t.calls.map((call) => call.input)).toEqual(list.slice(0, 2));
    expect(t.stale()).toEqual(['conversations', 'listA', 'recordA']);
  });

  it('confirmAll of all of them', async () => {
    const t = opened([confirmed(TYPE_A), confirmed(TYPE_B)]);
    const list = [{ proposalId: newId(), cardHash: 'a' }, { proposalId: newId() }];
    expect(await t.runner.confirmAll(list)).toEqual({});
    expect(t.calls.map((call) => call.input)).toEqual(list);
    expect(t.stale()).toEqual(['conversations', 'listA', 'listB', 'recordA']);
  });

  it('a confirm whose answer was lost is not sent again by itself; pressed again it reads', async () => {
    const t = opened([{ lost: true }, confirmed(TYPE_A)]);
    const p = { proposalId: newId(), cardHash: 'hash-1' };
    await expect(t.runner.confirm(p)).rejects.toMatchObject({ code: 'UNKNOWN' });
    expect(t.calls).toHaveLength(1);
    expect(t.stale()).toEqual([]);
    await t.runner.confirm(p);
    expect(t.calls.map((call) => call.input)).toEqual([p, p]);
    expect(t.stale()).toEqual(['conversations', 'listA', 'recordA']);
  });

  it('a confirm refused because somebody changed the record shows their row', async () => {
    const at = '2027-01-01T00:00:00.000Z';
    const row = (typeId: string, version: number) => ({
      id: newId(),
      typeId,
      ownerId: null,
      createdAt: at,
      createdBy: null,
      updatedAt: at,
      updatedBy: null,
      version,
      values: {},
    });
    const [mine, other] = [row(TYPE_A, 1), row(TYPE_A, 1)];
    const current = { ...mine, version: 2 };
    const t = opened([{ refuse: 'CONFLICT', status: 409, data: { current } }]);
    const list = listKey(TENANT, { typeId: TYPE_A });
    const elsewhere = listKey(OTHER_TENANT, { typeId: TYPE_A });
    for (const key of [list, elsewhere]) {
      t.queryClient.setQueryData(key, { pages: [{ rows: [mine, other] }], pageParams: [null] });
    }
    await expect(
      t.runner.confirm({ proposalId: newId(), cardHash: 'hash-1' }),
    ).rejects.toMatchObject({ code: 'CONFLICT', current: { version: 2 } });
    expect(t.queryClient.getQueryData(list)).toMatchObject({
      pages: [{ rows: [current, other] }],
    });
    expect(t.queryClient.getQueryData(elsewhere)).toMatchObject({
      pages: [{ rows: [mine, other] }],
    });
  });

  it('a dismiss reads nothing', async () => {
    const t = opened([{ ok: () => ({ state: 'dismissed' }) }]);
    const proposalId = newId();
    await t.runner.dismiss(proposalId);
    expect(t.calls).toEqual([{ path: 'ai.actionDismiss', input: { proposalId } }]);
    expect(t.stale()).toEqual([]);
  });
});

describe('a refusal', () => {
  it.each(['feature_off', 'empty', 'user_day'])('%s of TURN_REFUSALS is the code', async (code) => {
    const t = opened([validation('', code)]);
    await expect(t.runner.send(message)).rejects.toMatchObject({
      code,
      issues: [{ path: '', code }],
    });
    expect(t.paths()).toEqual(['assistant.send']);
  });

  it('AI_UNAVAILABLE stays itself', async () => {
    const t = opened([{ refuse: 'AI_UNAVAILABLE', status: 503, data: { reason: 'provider' } }]);
    await expect(t.runner.send(message)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(t.paths()).toEqual(['assistant.send']);
  });

  it('another VALIDATION keeps its issue', async () => {
    const t = opened([validation('proposalId', 'card_changed')]);
    await expect(t.runner.confirm({ proposalId: newId() })).rejects.toMatchObject({
      code: 'VALIDATION',
      issues: [{ path: 'proposalId', code: 'card_changed' }],
    });
    expect(t.stale()).toEqual([]);
  });

  it.each(['goOn', 'cancel'] as const)(
    'on continue: thrown without a cancel, and %s ends the turn',
    async (way) => {
      const t = opened([
        answer('working'),
        { refuse: 'AI_UNAVAILABLE', status: 503, data: { reason: 'provider' } },
        answer(way === 'goOn' ? 'done' : 'cancelled'),
      ]);
      await expect(t.runner.send(message)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
      expect(t.paths()).toEqual(['assistant.send', 'assistant.continue']);
      expect(t.turns.at(-1)?.state).toBe('working');
      const turnId = t.turns[0]?.turnId ?? '';
      const turn = await t.runner[way](turnId);
      expect(turn.state).toBe(way === 'goOn' ? 'done' : 'cancelled');
      expect(t.paths()[2]).toBe(way === 'goOn' ? 'assistant.continue' : 'assistant.cancel');
      expect(turnIds(t.calls)).toEqual(new Set([turnId]));
    },
  );
});

describe('a turn that stays `working` after an error of its first call', () => {
  it('AI_UNAVAILABLE on send: the server has the turn, and goOn takes it up', async () => {
    const t = opened([
      { refuse: 'AI_UNAVAILABLE', status: 503, data: { reason: 'provider' } },
      answer('done'),
    ]);
    await expect(t.runner.send(message)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(t.turns.map((turn) => turn.state)).toEqual(['working']);
    expect((await t.runner.goOn(t.turns[0]?.turnId ?? '')).state).toBe('done');
    expect(t.paths()).toEqual(['assistant.send', 'assistant.continue']);
    expect(turnIds(t.calls).size).toBe(1);
  });

  it('a connection that stays lost: the message went out once, and goOn takes the turn up', async () => {
    const t = opened([
      ...Array.from({ length: 8 }, () => ({ lost: true }) as const),
      answer('done'),
    ]);
    await expect(t.runner.send(message)).rejects.toMatchObject({ code: 'UNKNOWN' });
    expect(t.paths()).toEqual([
      'assistant.send',
      ...Array.from({ length: 6 }, () => 'assistant.turn'),
      'assistant.cancel',
    ]);
    expect(t.turns.at(-1)?.state).toBe('working');
    expect((await t.runner.goOn(t.turns[0]?.turnId ?? '')).state).toBe('done');
    expect(turnIds(t.calls).size).toBe(1);
  });

  it('a message that never arrived is sent again under the same id', async () => {
    const t = opened([{ lost: true }, { refuse: 'NOT_FOUND', status: 404 }, answer('done')]);
    expect((await t.runner.send(message)).state).toBe('done');
    expect(t.paths()).toEqual(['assistant.send', 'assistant.turn', 'assistant.send']);
    expect(t.calls[2]?.input).toEqual(t.calls[0]?.input);
  });
});

describe('who it is for', () => {
  it('gives nothing and asks nothing without assistant.core', () => {
    const t = open([], { features: ['ai.chat', 'ai.actions'] });
    expect(t.runner).toBeNull();
    expect(t.calls).toEqual([]);
  });

  it('asks nothing once somebody else is signed in', async () => {
    const t = opened([]);
    endOwnWork();
    await expect(t.runner.confirm({ proposalId: newId() })).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(t.calls).toEqual([]);
  });
});

describe('loading', () => {
  it('`loadAssistantRunner` gives the runner, speakable and the typed parts', async () => {
    const loaded = await loadAssistantRunner();
    expect(loaded.createAssistantRunner).toBe(createAssistantRunner);
    expect(loaded.speakable).toBeTypeOf('function');
    expect(loaded.createTypedParts).toBeTypeOf('function');
  });

  it('the start of the app does not import the runner', () => {
    const src = join(import.meta.dirname, '../../src');
    // Every import that stays in the built code, but the dynamic ones.
    const statics =
      /^(?:import|export)\s+(?!type\s)(?:[^'";]*?\sfrom\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm;
    const reached = new Set<string>();
    const visit = (file: string) => {
      if (reached.has(file)) return;
      reached.add(file);
      for (const found of readFileSync(file, 'utf8').matchAll(statics)) {
        const next = join(dirname(file), found[1] as string);
        expect(existsSync(next), next).toBe(true);
        visit(next);
      }
    };
    visit(join(src, 'index.ts'));
    const names = [...reached].map((file) => relative(src, file));
    // The walk sees the start: the data layer is in it.
    expect(names).toContain('data/RuntimeDataProvider.tsx');
    expect(names.filter((name) => name.startsWith('assistant/'))).toEqual([]);
  });
});
