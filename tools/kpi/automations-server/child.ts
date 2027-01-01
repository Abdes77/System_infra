// What every child process of tools/kpi/automations-server.mjs shares: it answers what the parent
// asks, one line of the channel each, and ends when the parent is gone.
import { type AutomationDef, defineAutomation } from '../../../packages/automations/src/index.ts';
import { newId } from '../../../packages/db/src/id.ts';
import type { Change, TenantWriteTx } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import { contentSha256 } from '../../../packages/server/src/automations/hash.ts';

const send = (message: object) =>
  new Promise<void>((resolve) => {
    if (!process.send) resolve();
    else process.send(message, undefined, undefined, () => resolve());
  });

/** Answers every request of the parent (`ask` of host.mjs); several may be open at once. */
export function serve<T>(answer: (request: T) => Promise<unknown>): void {
  process.on('disconnect', () => process.exit(0));
  process.on('message', async ({ id, request }: { id: number; request: T }) => {
    try {
      await send({ id, reply: (await answer(request)) ?? null });
    } catch (error) {
      await send({ id, error: error instanceof Error ? (error.stack ?? error.message) : 'error' });
    }
  });
  void send({ ready: true });
}

/** `work` for every item, `atOnce` at a time, each lane taking the next one. */
export async function parallel<T>(
  items: readonly T[],
  atOnce: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await work(items[next++] as T);
  };
  await Promise.all(Array.from({ length: atOnce }, lane));
}

/** A write of the tool. Its event is due a day later, so it is no work for the queue. */
export const change = <T>(
  action: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  events: Change<T>['events'] = () => [
    { topic: action, payload: {}, availableAt: new Date(Date.now() + 86_400_000) },
  ],
): Change<T> => ({
  actor: { userId: null, staffId: null, requestId: `kpi:${newId()}` },
  action,
  object: { kind: 'kpi', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply,
  audit: () => ({}),
  events,
});

// ---------- the automations measured ----------

/** Two texts of up to 8,000 characters, one limit, two figures. `text` begins the first one. */
function definition(key: string, text: string): AutomationDef {
  return defineAutomation({
    key,
    format: 1,
    unit: 'case',
    parts: [
      { key: 'prompt', purpose: 'What is asked', kind: 'text', maxChars: 8000 },
      { key: 'wording', purpose: 'How it is said', kind: 'text', maxChars: 8000 },
    ],
    base: { prompt: text, wording: 'Plain sentences.' },
    acts: ['store'],
    limits: [
      {
        code: 'other_place',
        kind: 'never',
        act: 'store',
        fact: 'same',
        op: 'is',
        why: 'Fixed when the run begins.',
        value: { fixed: true },
      },
    ],
    figures: [
      { key: 'opened', type: 'share', better: 'more', after: 24, early: true },
      { key: 'kept', type: 'share', better: 'more', after: 336, names: 'winner' },
    ],
  });
}

/** What a run must find in the version `number`; version 1 is the text of the code. */
export const textOf = (number: number): string => `Version ${number || 1}.`;

const SENTENCE = ' Say what the business does and for whom, and leave out what it does not state.';
export const PICK_KEYS = [...'abcdefghij'].map((letter) => `kpi.pick_${letter}`);
/**
 * KSI 5: ten automations whose contents have 1.5 to 8 KB, in two equal texts. The first automation,
 * `knowledge.extract`, has 1.3 KB; the longest text that is to become one is the core of the inbox
 * replies with 10 KB, of which a part stays fixed. Every pick checks the whole content, so the size
 * counts: about 0.05 ms of the process for each KB.
 */
export function pickContent(at: number, number: number) {
  const half = SENTENCE.repeat(50)
    .slice(0, Math.min(750 * (at + 1), 4000))
    .trimEnd();
  return { prompt: textOf(number) + half, wording: half.trimStart() };
}
export const pickDefinitions = (): AutomationDef[] =>
  PICK_KEYS.map((key, at) => {
    const def = definition(key, textOf(1));
    return defineAutomation({ ...def, base: pickContent(at, 1) });
  });

/** KSI 11: three automations with five versions. */
export const SWITCH_KEYS = ['kpi.switch_a', 'kpi.switch_b', 'kpi.switch_c'];
export const switchDefinitions = (): AutomationDef[] =>
  SWITCH_KEYS.map((key) => definition(key, textOf(1)));

/** KSI 3: the automation whose act is a row of `tenant.kpi_acts`. */
export const UNIT_KEY = 'kpi.unit_runs';
export const unitDefinition = (): AutomationDef => definition(UNIT_KEY, textOf(1));

/**
 * Writes an automation with `count` versions as they stand after as many moves: the last one in
 * use, the one before it `previous`, number 1 the text of the code. `returned` have come back.
 */
export function plantVersions(
  def: AutomationDef,
  contents: readonly AutomationDef['base'][],
  returned: readonly number[] = [],
): Promise<void> {
  const last = contents.length;
  return withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.automations (key, in_use, previous, base)
       values ($1, $2::int, $3::int, 1)`,
      [def.key, last, last - 1],
    );
    for (const [at, content] of contents.entries()) {
      const number = at + 1;
      const state = number === last ? 'in_use' : returned.includes(number) ? 'returned' : 'kept';
      await c.query(
        `insert into platform.automation_versions
           (key, number, origin, format, content, sha256, state, set_aside)
         values ($1, $2::int, $3, 1, $4::text::jsonb, $5, $6, $7::boolean)`,
        [
          def.key,
          number,
          number === 1 ? 'code' : 'staff',
          JSON.stringify(content),
          contentSha256(content),
          state,
          number === 1,
        ],
      );
    }
  });
}
