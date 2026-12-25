// KSI 11, the parent's side: round for round the process that runs, the process that changes, and
// the one that runs again. The parent keeps its own account of what holds (`holds`) and compares.
//
// No round can pass by luck: the run before the change is made by the same process, for the same
// automation and tenant, at most a second earlier, and must have seen the old state; and the change
// must alter what this run gets (`judgeRound`). Rounds that do not are made again.
import { startChild } from './host.mjs';
import { judgeRound, SWITCH, switchReading } from './verdicts.mjs';

const one = (of) => of[Math.floor(Math.random() * of.length)];

/** The changes of one turn, in any order: three times `put_back`, and every switch on and off. */
function turn() {
  const steps = [['put_back'], ['put_back'], ['put_back']];
  for (const what of ['freeze', 'base']) {
    for (const scope of ['all', 'automation', 'tenant', 'tenant_key']) steps.push([what, scope]);
  }
  return steps
    .map((step) => [Math.random(), step])
    .sort(([a], [b]) => a - b)
    .map(([, step]) => step);
}

/** Which run follows from what was changed so far: only one switch is on at a time. */
export function holds({ inUse, on }, key) {
  const number = on?.base ? 0 : inUse[key];
  return { number, freeze: on?.freeze === true, text: `Version ${number || 1}.` };
}

export async function measureSwitches({ tenants, keys, versions }) {
  const [staff, runner] = await Promise.all([
    startChild('switch-staff.ts'),
    startChild('switch-run.ts'),
  ]);
  const rounds = [];
  let counted = 0;
  const now = { inUse: Object.fromEntries(keys.map((key) => [key, versions])), on: null };

  const round = async (kind, { key, tenantId }, change, then) => {
    const before = { holds: holds(now, key), got: await runner.ask({ key, tenantId }) };
    const seen = performance.now();
    const { committedAt } = await staff.ask(change);
    Object.assign(now, then);
    const got = await runner.ask({ key, tenantId });
    const after = { holds: holds(now, key), got };
    const seenMs = performance.now() - seen;
    const made = { kind, before, after, committedAt, begunAt: got.begunAt, seenMs };
    rounds.push(made);
    if (['follows', 'differs'].includes(judgeRound(made))) counted += 1;
  };

  try {
    // One run each, so that no round waits for the first connections.
    for (const key of keys) await runner.ask({ key, tenantId: tenants[0] });
    while (counted < SWITCH.rounds && rounds.length < 2 * SWITCH.rounds) {
      for (const [what, scope] of turn()) {
        const at = { key: one(keys), tenantId: one(tenants) };
        if (what === 'put_back') {
          const numbers = Array.from({ length: versions }, (_, i) => i + 1);
          const others = numbers.filter((number) => number !== now.inUse[at.key]);
          const number = one(others);
          const inUse = { ...now.inUse, [at.key]: number };
          await round(what, at, { do: what, key: at.key, number }, { inUse });
        } else {
          const change = {
            do: 'switch',
            key: scope === 'all' || scope === 'tenant' ? '' : at.key,
            tenantId: scope.startsWith('tenant') ? at.tenantId : null,
          };
          const kind = `${what} ${scope}`;
          await round(kind, at, { ...change, [what]: true }, { on: { [what]: true } });
          // Always switched off again: a `base` for all would stop the runs of KSI 3 beside it.
          await round(kind, at, { ...change, [what]: false }, { on: null });
        }
      }
    }
  } finally {
    await Promise.all([staff.stop(), runner.stop()]);
  }
  return switchReading(rounds);
}
