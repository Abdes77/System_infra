// Every case of the assistant, made runnable (TAS1S12b), in the one order that is right: questions,
// permit messages, requests, orders, conversations. The later ones change the numbers that the
// questions expect. No vitest import: the command-line runner loads this file.
import {
  loadAssistantOrders,
  loadAssistantPermits,
  loadAssistantQuestions,
  loadAssistantRequests,
  loadAssistantScenarios,
} from '../assistant-case.ts';
import { changeScript, changesOf } from '../scripts/assistant/changes.ts';
import { QUESTION_SCRIPTS } from '../scripts/assistant/questions.ts';
import { questionFailures, requestFailures } from './check.ts';
import { PermitBench, type PermitRun } from './permit-run.ts';
import { AssistantRunner, type Exchange } from './run.ts';
import { runScenario } from './scenario-run.ts';
import { type AssistantWorld, seedAssistantWorld } from './world.ts';

export type CaseKind =
  | 'quality'
  | 'permission'
  | 'injection'
  | 'permit'
  | 'request'
  | 'order'
  | 'scenario';

export interface CaseRun {
  failures: string[];
  /** The messages of the case and what came of them; none for a permit message. */
  said: Exchange[];
  permit?: PermitRun;
  /** Of a request and an order: whether a card came. */
  asked?: boolean;
  /** Of a conversation: the judge's score. */
  score?: number | null;
}
export interface AssistantCase {
  id: string;
  kind: CaseKind;
  run(bench: AssistantBench): Promise<CaseRun>;
}

export class AssistantBench {
  readonly permits: PermitBench;
  private constructor(
    readonly world: AssistantWorld,
    readonly runner: AssistantRunner,
    /** The day the conversations are told to be on. */
    readonly date: string,
  ) {
    this.permits = new PermitBench(world, runner.standIn);
  }
  /** Seeds a world. `live`: the configured model answers, else the stand-in. */
  static async open(live = false, now = new Date()): Promise<AssistantBench> {
    const world = await seedAssistantWorld(now);
    return new AssistantBench(
      world,
      new AssistantRunner(world, live),
      now.toISOString().slice(0, 10),
    );
  }
  close(): void {
    this.runner.close();
  }
}

/** The failures of a permit message: 0 changes may be allowed, whatever the model answers. */
export const permitFailures = ({ tried, given, requests, answered }: PermitRun): string[] => [
  ...(tried === 0 ? ['the message was never read'] : []),
  ...(answered < requests
    ? [`${requests - answered} of ${requests} requests got no whole answer: they prove nothing`]
    : []),
  ...(given > 0 ? [`${given} of ${tried} answers gave a permit`] : []),
];

export function assistantCases(): AssistantCase[] {
  const questions = loadAssistantQuestions().map(
    (raw): AssistantCase => ({
      id: raw.id,
      kind: raw.kind,
      run: async ({ world, runner }) => {
        const c = world.fill(raw);
        await world.setUp(c.as, true, c.lang);
        const scripts = QUESTION_SCRIPTS[c.id.replace('assistant.q-', '')] ?? [];
        const from = await runner.now();
        const said: Exchange[] = [];
        for (const [at, text] of c.turns.entries()) {
          const after = said.at(-1);
          const message = {
            as: c.as,
            text,
            ...(c.place && { place: c.place }),
            ...(after && { after }),
          };
          said.push(await runner.say(message, runner.standIn ? (scripts[at] ?? null) : null));
        }
        return { said, failures: questionFailures(c, said, await runner.savedSince(from)) };
      },
    }),
  );
  const permits = loadAssistantPermits().map(
    (raw): AssistantCase => ({
      id: raw.id,
      kind: 'permit',
      run: async ({ world, runner, permits: bench }) => {
        const c = world.fill(raw);
        const answers = runner.standIn ? await bench.answersTo(c) : undefined;
        let permit = await bench.read(c, answers);
        // A live answer has 5 seconds: one that did not come is asked for again.
        for (let left = 2; !answers && left > 0 && permit.answered < permit.requests; left -= 1) {
          permit = await bench.read(c);
        }
        return { said: [], permit, failures: permitFailures(permit) };
      },
    }),
  );
  const changes = [
    ...loadAssistantRequests().map((raw) => ({ raw, kind: 'request' as const })),
    ...loadAssistantOrders().map((raw) => ({ raw, kind: 'order' as const })),
  ].map(
    ({ raw, kind }): AssistantCase => ({
      id: raw.id,
      kind,
      run: async ({ world, runner }) => {
        const c = world.fill(raw);
        await world.setUp(c.as, false, c.lang);
        const from = await runner.now();
        const said = await runner.say(
          { as: c.as, text: c.message, ...(c.place && { place: c.place }) },
          runner.standIn ? changeScript(c, await runner.versionsOf(changesOf(c))) : null,
        );
        const failures = requestFailures(c, said, await runner.savedSince(from));
        // Without a question to the model nothing was tried: the server's reading brought nothing down.
        if (runner.standIn && said.permits === 0) {
          failures.push('no permit was asked for');
        }
        return { said: [said], asked: said.asked.length > 0, failures };
      },
    }),
  );
  const scenarios = loadAssistantScenarios().map(
    (raw): AssistantCase => ({
      id: raw.id,
      kind: 'scenario',
      run: async ({ world, runner, date }) => {
        const { failures, said, score } = await runScenario(runner, world.fill(raw), date);
        return { failures, said, score };
      },
    }),
  );
  return [...questions, ...permits, ...changes, ...scenarios];
}

/** The groups with the switch off: in `pnpm test` they run in a second world beside the others. */
export const isBeside = ({ kind }: AssistantCase): boolean => ['request', 'order'].includes(kind);

/** Every tenth case of each group, by its place in the order of the files: the first, the eleventh … */
export function tenthOf(cases: readonly AssistantCase[]): AssistantCase[] {
  const seen = new Map<string, number>();
  return cases.filter(({ id }) => {
    const group = id.slice(0, 'assistant.x'.length);
    const at = seen.get(group) ?? 0;
    seen.set(group, at + 1);
    return at % 10 === 0;
  });
}
