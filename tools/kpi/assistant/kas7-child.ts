// The process that `kas7.mjs` kills: it does what an API process and a worker do with the turns of the
// assistant, one order at a time, each a line of JSON on its input and one on its output. The
// request path, the tools, the store and the job are the product's; the model is the stand-in, which is
// told by each order what it says (`script`).
//
// `at`: the point at which it stops: `kill` sends SIGKILL to itself, `stop` SIGSTOP. Both reach the
// process inside the listener, so it does nothing more at that moment.
import { writeSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { newId } from '../../../packages/db/src/id.ts';
import { commitChange, getTenantDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import { type MockStep, setMockFixtures } from '../../../packages/server/src/adapters/model.ts';
import {
  atPoint,
  setTurnPointForTests,
  type TurnPoint,
} from '../../../packages/server/src/assistant/turns/points.ts';
import {
  TURNS_EXPIRE_JOB,
  turnProposals,
} from '../../../packages/server/src/assistant/turns/proposals.ts';
import { turnsExpireRun } from '../../../packages/server/src/jobs/assistant-turns-expire.ts';
import { testApp } from '../../../packages/server/src/testing.ts';
import { grant } from '../../../packages/server/test/ai/support.ts';
import {
  fieldId,
  permitWorld,
  typeId,
} from '../../../packages/server/test/assistant/permit-support.ts';
import { asOwner } from '../../../packages/server/test/assistant/turns-support.ts';

export type Switch = 'on' | 'off';

/** The workspace, made once and copied for every lane. */
interface World {
  tenantId: string;
  host: string;
  /** Who has the switch on ("ask before saving") and who has it off. */
  users: Record<Switch, { userId: string; cookie: string }>;
  ids: { deal: string; company: string; project: string; stage: string; name: string };
}

/** What the model says in one call: the tools of each step, then a text. */
interface Script {
  steps: { read?: ('schema' | 'list' | 'totals')[]; propose?: boolean }[];
  text: string;
  /** The change it proposes. */
  change?: { name: string; input: unknown };
  /** It does not propose again what it has been told of: its next words would be another change. */
  once?: boolean;
  /** What it answers when it is asked which change the message orders. */
  permit?: Record<string, unknown>;
}

type Order = { at?: { point: TurnPoint; how: 'kill' | 'stop'; nth?: number } } & (
  | { do: 'seed'; deals: string[] }
  | { do: 'use'; world: World }
  | { do: 'send'; who: Switch; message: Record<string, unknown>; script: Script }
  | { do: 'continue'; who: Switch; turnId: string; script: Script }
  | { do: 'cancel'; who: Switch; turnId: string }
  | { do: 'press'; who: Switch; proposalId: string; cardHash?: string }
  | { do: 'job'; turnId?: string }
  | { do: 'later'; turnId: string; day?: boolean }
);

const write = (value: unknown) => writeSync(1, `${JSON.stringify(value)}\n`);

// ---------- the point ----------

function listenFor(at: Order['at']): void {
  let left = at?.nth ?? 1;
  setTurnPointForTests((point) => {
    if (!at || point !== at.point) return;
    left -= 1;
    if (left !== 0) return;
    writeSync(1, `AT ${point} ${at.how}\n`);
    process.kill(process.pid, at.how === 'kill' ? 'SIGKILL' : 'SIGSTOP');
    // The signal is on its way to one of the threads: this one does nothing before it is there.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, at.how === 'kill' ? 60_000 : 50);
  });
}

// ---------- the workspace ----------

let world: World;
const FEATURES = ['ai.chat', 'ai.history', 'ai.actions', 'assistant.core', 'assistant.autosave'];

async function seed(names: string[]): Promise<unknown> {
  const made = await permitWorld();
  const { ctx, user } = made.as.all;
  const { tenantId } = user;
  await grant(tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  const second = made.as.seller;
  await asOwner(
    tenantId,
    `insert into tenant.assistant_settings (tenant_id, user_id, ask_before_saving)
     values ($1::uuid, $2::uuid, false)`,
    [second.user.userId],
  );
  const deals: Record<string, string> = {};
  for (const name of names) deals[name] = await made.add('deal', name);
  const userOf = ({ ctx: of, user: { userId } }: typeof second) => ({
    userId,
    cookie: of.headers.get('cookie') ?? '',
  });
  const { host } = new URL(ctx.headers.get('origin') ?? '');
  const users = { on: userOf(made.as.all), off: userOf(second) };
  const ids = {
    deal: typeId('deal'),
    company: typeId('company'),
    stage: fieldId('deal.Stage'),
    project: typeId('project'),
    name: fieldId('project.Name'),
  };
  return { world: { tenantId, host, users, ids }, deals };
}

const app = testApp();
/** One request of the user, as a browser sends it. */
async function request(who: Switch, path: string, input: unknown): Promise<Answer> {
  const { cookie } = world.users[who];
  const { status, data } = await app.as({ cookie }, world.host).call(path, input);
  return status === 200 ? { ok: data } : { refused: (data as { code: string }).code, data, status };
}
type Answer = { ok: unknown } | { refused: string; data: unknown; status: number };

// ---------- the model ----------

/** Installs what the model says; `n` counts its steps, whatever the conversation before them. */
async function play(who: Switch, turnId: string, script: Script): Promise<void> {
  const { ids, users, tenantId } = world;
  const { change, once, permit } = script;
  const known = await turnProposals(getTenantDb(tenantId), users[who].userId, turnId);
  const mayPropose = change && !(once && known.length > 0);
  // The companies are few: a total over more records than a turn can note allows no change any more.
  const inputs = {
    schema: ['describe_schema', {}],
    list: ['list_records', { typeId: ids.deal, limit: 3 }],
    totals: ['totals', { typeId: ids.company, measures: [{ fn: 'count' }] }],
  } as const;
  const steps = script.steps
    .map(
      ({ read = [], propose }): MockStep => ({
        toolCalls: [
          ...read.map((key) => ({ name: inputs[key][0], input: inputs[key][1] })),
          ...(propose && mayPropose ? [change] : []),
        ],
      }),
    )
    .filter(({ toolCalls }) => toolCalls?.length);
  const said = [...steps, { text: script.text }];
  let n = 0;
  // Read while the provider's side of the step runs (`scriptedStep`): that is the point `model`.
  const conversation = new Proxy(said, {
    get(target, key, self) {
      if (typeof key !== 'string' || !/^\d+$/.test(key)) return Reflect.get(target, key, self);
      void atPoint('model');
      n += 1;
      return target[n - 1];
    },
  });
  setMockFixtures([
    { match: 'The message:', steps: [{ object: { changes: permit ? [permit] : [] } }] },
    { match: '', steps: conversation },
  ]);
}

// ---------- the orders ----------

const jobContext = (turnId?: string) => {
  const db = getTenantDb(world.tenantId);
  return {
    job: TURNS_EXPIRE_JOB,
    tenantId: world.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${TURNS_EXPIRE_JOB}:kas7`,
    commit: (change: Parameters<typeof commitChange>[1]) => commitChange(db, change),
    ...(turnId === undefined
      ? {}
      : {
          event: {
            id: newId(),
            topic: `job.${TURNS_EXPIRE_JOB}`,
            payload: { turnId },
            createdAt: new Date(),
          },
        }),
  } as unknown as Parameters<typeof turnsExpireRun>[0];
};

/**
 * Time has gone by for a turn, so that nobody waits: its lease is over and nobody has used it for ten
 * minutes; with `day` it is past its day. A cancelled turn of the user takes no place any more.
 */
const later = ({ turnId, day }: { turnId: string; day?: boolean }) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [world.tenantId]);
    await c.query(
      `update tenant.assistant_turns
          set lease_until = case when lease_until is null then null else now() - interval '10 minutes' end,
              updated_at = now() - interval '10 minutes',
              expires_at = case when $3::boolean then now() - interval '1 minute' else expires_at end
        where tenant_id = $1::uuid and (id = $2::uuid or state = 'cancelled')`,
      [world.tenantId, turnId, day === true],
    );
    await c.query('commit');
  });

async function obey(order: Order): Promise<unknown> {
  switch (order.do) {
    case 'seed':
      return seed(order.deals);
    case 'use':
      world = order.world;
      // The first request loads what every later one has.
      await request('on', 'me.get', {});
      return {};
    case 'later':
      await later(order);
      return {};
    case 'job':
      await turnsExpireRun(jobContext(order.turnId));
      return {};
    case 'send': {
      const { who, message, script } = order;
      await play(who, String(message.turnId), script);
      return turnOf(await request(who, 'assistant.send', message));
    }
    case 'continue': {
      const { who, turnId, script } = order;
      await play(who, turnId, script);
      return turnOf(await request(who, 'assistant.continue', { turnId }));
    }
    case 'cancel':
      return turnOf(await request(order.who, 'assistant.cancel', { turnId: order.turnId }));
    case 'press': {
      const { who, proposalId, cardHash } = order;
      return request(who, 'ai.actionConfirm', { proposalId, cardHash });
    }
  }
}

const turnOf = (answer: Answer) => ('ok' in answer ? { turn: answer.ok } : answer);

write({ ready: process.pid });
for await (const line of createInterface({ input: process.stdin })) {
  const order = JSON.parse(line) as Order;
  listenFor(order.at);
  // A failure of this process itself ends it, and with it the whole run.
  write(await obey(order));
}
process.exit(0);
