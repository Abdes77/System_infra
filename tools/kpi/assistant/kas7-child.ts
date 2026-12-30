// The process that `kas7.mjs` kills: it does what an API process and a worker do with the turns of the
// assistant, one order at a time, each a line of JSON on its input and one on its output. The
// request path, the tools, the store and the job are the product's; the model is the stand-in, which is
// told by each order what it says (`script`).
//
// `at`: the point at which it stops: `kill` sends SIGKILL to itself, `stop` SIGSTOP. Both reach the
// process inside the listener, so it does nothing more at that moment.
import { writeSync } from 'node:fs';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import { type MockStep, setMockFixtures } from '../../../packages/server/src/adapters/model.ts';
import {
  atPoint,
  setTurnPointForTests,
  type TurnPoint,
} from '../../../packages/server/src/assistant/turns/points.ts';
import { turnProposals } from '../../../packages/server/src/assistant/turns/proposals.ts';
import { turnsExpireRun } from '../../../packages/server/src/jobs/assistant-turns-expire.ts';
import {
  type Answer,
  jobContext,
  requestIn,
  type Switch,
  seed,
  serve,
  type World,
} from './child.ts';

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

let world: World;
/** One request of the user, as a browser sends it. */
const request = (who: Switch, path: string, input: unknown): Promise<Answer> =>
  requestIn(world, who, path, input);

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
      await turnsExpireRun(jobContext(world.tenantId, order.turnId));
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

await serve<Order>((order) => {
  listenFor(order.at);
  return obey(order);
});
