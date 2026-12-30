// The load of `pnpm kpi:move` (tools/kpi/move.mjs), a child process of its own so that a busy parent
// does not slow it down: `node --import tsx tools/kpi/move-load.mjs '<json options>'`, with
// `{ port, inboxDir, rate, users: [{ name, email, host, listKey? }] }`, one user per tenant.
//
// The requests are those of `createLoad` of tools/rehearse/load.mjs: 30% list, 20% get, 10% me, 10%
// configuration, 10% create and 20% update, at a fixed rate, the tenants in turn. What this file adds
// sits between that load and its sessions (`witness`): it keeps every answer with its time, and a
// ledger of every write. Each create gets its id here, so that also a refused one can be looked for by
// its id. Nothing is judged here: move.mjs does, with the times of the move.
//
// Messages: in `ready` it is signed in and made a few records; `start` begins the load (`started`);
// `progress` tells the answers per tenant every second; `stop` ends it (`stopped`, with the answers and
// the ledger); `readBack` reads each record of the ledger through the API (`found`), after which the
// process ends. It also ends when its parent is gone.
import { fileURLToPath } from 'node:url';
import { newId } from '../../packages/db/src/id.ts';
import { apiSession, keepAliveAgent } from '../rehearse/lib.mjs';
import { createLoad, prepare } from '../rehearse/load.mjs';

const WRITES = new Set(['records.create', 'records.update']);
/** So many records of each type a load reads are made for a tenant before the load. */
const RECORDS_BEFORE = 5;
/** So many reads at once when the ledger is read back. */
const READERS = 4;

const isGood = (status) => status >= 200 && status < 300;

/**
 * The outcome of a write for the ledger: `stored` (answered 2xx), `refused` (an answer that says that
 * nothing was written) or `unknown` (a time-out, a lost connection, an internal error: it may have
 * been stored all the same).
 */
export function outcomeOf({ status, code }) {
  if (isGood(status)) return 'stored';
  if (code === 'TENANT_MOVING' || (status >= 400 && status < 500)) return 'refused';
  return 'unknown';
}

/**
 * The session with the same `call`, which also adds each answer to `answers` (`{ tenant, op, write, at,
 * end, status, code }`; `status` 0 for none) and each write to `ledger` (`{ tenant, typeId, id, op,
 * version, values, outcome, at, end }`; `version` null when it was not stored).
 */
export function witness(session, tenant, { answers, ledger, makeId = newId, now = Date.now }) {
  return {
    ...session,
    async call(op, given = {}) {
      const write = WRITES.has(op);
      const input = op === 'records.create' ? { id: makeId(), ...given } : given;
      const at = now();
      let answer = { status: 0, data: undefined };
      try {
        answer = await session.call(op, input);
        return answer;
      } finally {
        const { status, data } = answer;
        const code = isGood(status) ? null : (data?.code ?? null);
        const end = now();
        answers.push({ tenant, op, write, at, end, status, code });
        if (write) {
          const { typeId, id, values } = input;
          const outcome = outcomeOf({ status, code });
          const version = outcome === 'stored' ? (data?.version ?? null) : null;
          ledger.push({ tenant, typeId, id, op, version, values, outcome, at, end });
        }
      }
    },
  };
}

/** A few companies and deals for a tenant, which `prepare` and the lists of the load read. */
async function firstRecords(session) {
  const resolved = await session.call('config.resolved');
  if (!isGood(resolved.status)) {
    throw new Error(`${session.email}: config.resolved answered ${resolved.status}`);
  }
  const type = (key) => resolved.data.config.recordTypes.find((t) => t.key === key);
  const field = (of, key) => of?.fields.find((f) => f.key === key)?.id;
  const [company, deal] = [type('company'), type('deal')];
  for (let i = 1; i <= RECORDS_BEFORE; i++) {
    const wanted = [
      [company, { [field(company, 'name')]: `Company ${i}` }],
      [deal, { [field(deal, 'name')]: `Deal ${i}`, [field(deal, 'stage')]: 'lead' }],
    ];
    for (const [of, values] of wanted) {
      const made = await session.call('records.create', { typeId: of?.id, values });
      if (!isGood(made.status)) {
        throw new Error(`${session.email}: records.create answered ${made.status}: ${made.text}`);
      }
    }
  }
  return type;
}

/** Each record of `ledger` as the API answers it now: `{ tenant, id, status, row }`; `row` may be null. */
async function readBack(sessions, ledger) {
  const wanted = new Map(ledger.map((w) => [`${w.tenant} ${w.id}`, w]));
  const left = [...wanted.values()];
  const found = [];
  const reader = async () => {
    for (let w = left.pop(); w; w = left.pop()) {
      const { tenant, typeId, id } = w;
      let answer;
      try {
        answer = await sessions.get(tenant).call('records.get', { typeId, id });
      } catch {
        answer = { status: 0 };
      }
      const { status, data } = answer;
      const row =
        isGood(status) && data ? { id: data.id, version: data.version, values: data.values } : null;
      found.push({ tenant, id, status, row });
    }
  };
  await Promise.all(Array.from({ length: READERS }, reader));
  return found;
}

const countBy = (answers) => {
  const out = {};
  for (const { tenant } of answers) out[tenant] = (out[tenant] ?? 0) + 1;
  return out;
};

async function main(options) {
  process.on('disconnect', () => process.exit(1));
  const send = (message) =>
    new Promise((resolve, reject) => {
      process.send(message, (error) => (error ? reject(error) : resolve()));
    });
  // The API names its own keep-alive time, which the agent goes by; this is the shorter one.
  const agent = keepAliveAgent(128, 30_000);
  const answers = [];
  const ledger = [];
  const plain = new Map();
  const states = [];
  for (const { name, email, host, listKey } of options.users) {
    const session = await apiSession(options.port, host, email, options.inboxDir, { agent });
    plain.set(name, session);
    const seen = witness(session, name, { answers, ledger });
    const type = await firstRecords(seen);
    const state = await prepare(seen);
    if (listKey) {
      const listed = type(listKey);
      if (!listed) throw new Error(`${email}: no record type "${listKey}"`);
      state.listedType = listed.id;
    }
    states.push(state);
  }
  // What was asked until now is no load; what was written stays in the ledger.
  answers.length = 0;
  const load = createLoad(states, { rate: options.rate, label: 'Move' });
  let progress;
  const on = {
    async start() {
      load.start();
      progress = setInterval(() => {
        send({ type: 'progress', answered: countBy(answers) }).catch(() => {});
      }, 1000);
      await send({ type: 'started' });
    },
    async stop() {
      clearInterval(progress);
      await load.stop();
      await send({ type: 'stopped', answers, ledger });
    },
    async readBack() {
      await send({ type: 'found', found: await readBack(plain, ledger) });
      process.exit(0);
    },
  };
  process.on('message', (message) => {
    on[message?.type]?.().catch(fail);
  });
  await send({ type: 'ready' });
}

function fail(error) {
  console.error(`the load: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(JSON.parse(process.argv[2] ?? '{}')).catch(fail);
}
