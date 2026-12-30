// The model of the stand-in for the assistant's cases (TAS1S12b): it plays the script of one message,
// step by step, through the SDK's own mock model. A step sees what the tools answered before it, so a
// script takes ids, versions and figures from there and not from the expected answer: when the server
// answers something else, the case fails. No vitest import: the command-line runner loads this file.
import { AsyncLocalStorage } from 'node:async_hooks';
import { newId } from '@erp/db/id';
import { MockLanguageModelV4 } from 'ai/test';
import { modelHooks, setMockFixtures } from '../../../src/adapters/model.ts';
import type { AnswerChange } from '../scripts/assistant/permit.ts';

export type Values = Record<string, unknown>;
export type Call = [tool: string, input: unknown];
/** A row as `list_records` answers it. */
export interface Row {
  id: string;
  version: number;
  values: Values;
}

/** What the tools have answered since the message. */
export class Seen {
  constructor(
    /** Every result, in the order of the calls. */
    readonly results: readonly unknown[],
    private readonly fill: <T>(value: T) => T,
  ) {}
  /** The same without the rows that `keep` refuses. */
  only(keep: (row: Row) => boolean): Seen {
    return new Seen([{ rows: this.rows.filter(keep) }], this.fill);
  }
  /** The rows of every list and every `records.get` so far, each once as it was read last. */
  get rows(): Row[] {
    const all = this.results.flatMap((result) => {
      const { rows = [], output } = (result ?? {}) as { rows?: Row[]; output?: Row };
      return output?.id === undefined ? rows : [...rows, output];
    });
    return [...new Map(all.map((row) => [row.id, row])).values()];
  }
  /** The one row with this value; throws when the tools have not given exactly one. */
  row(field: string, value: string): Row {
    const key = this.fill(`{{field.${field}}}`);
    const found = this.rows.filter(({ values }) => values[key] === value);
    if (found.length !== 1) throw new Error(`the tools gave ${found.length} rows of "${value}"`);
    return found[0] as Row;
  }
  /** What a row has in this field. */
  value(row: Row | undefined, field: string): unknown {
    return row?.values[this.fill(`{{field.${field}}}`)];
  }
  /** Money of a row or a total as a person reads it: `900.00 EUR`; `-` without one. */
  money(value: unknown): string {
    const { amount, currency } = (value ?? {}) as { amount?: number; currency?: string };
    return amount === undefined ? '-' : `${(amount / 100).toFixed(2)} ${currency}`;
  }
}

export interface TurnScript {
  /** The calls of each step; a step without calls is left out. */
  steps: ((seen: Seen) => Call[])[];
  says: string | ((seen: Seen) => string);
  /** What the request for a permit is answered; nothing: no change. */
  permit?: readonly AnswerChange[];
}

type Result = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
const answered = (content: Result['content'], calls: boolean): Result => ({
  content,
  finishReason: calls
    ? { raw: 'tool_use', unified: 'tool-calls' }
    : { raw: 'end_turn', unified: 'stop' },
  usage: {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 20, text: 20, reasoning: 0 },
  },
  // A model that is not there: its name says so in every row and report.
  response: { modelId: 'stand-in' },
  warnings: [],
});

/** One message under way: its script, and how far it was played. */
class Play {
  played = 0;
  /** How often a permit was asked for. */
  asked = 0;
  private error: unknown = null;

  constructor(
    private readonly script: TurnScript,
    private readonly fill: <T>(value: T) => T,
  ) {}

  permit(): unknown {
    this.asked += 1;
    return { changes: this.fill(this.script.permit ?? []) };
  }

  /** The next step, or the closing text; `results` is what the tools gave since the message. */
  next(results: readonly unknown[]): Result {
    const { script, fill } = this;
    const step = script.steps[this.played];
    this.played += 1;
    const seen = new Seen(results, fill);
    try {
      if (!step) {
        const text = typeof script.says === 'string' ? script.says : script.says(seen);
        return answered([{ type: 'text', text: fill(text) }], false);
      }
      const calls = step(seen).map(([toolName, input]) => ({
        type: 'tool-call' as const,
        toolCallId: newId(),
        toolName,
        input: JSON.stringify(fill(input)),
      }));
      return answered(calls, true);
    } catch (error) {
      this.error ??= error;
      throw error;
    }
  }

  /** What the script could not do, or why it was not played to its end; null when all went well. */
  problem(): string | null {
    if (this.error) return `the script failed: ${(this.error as Error).message}`;
    const steps = this.script.steps.length + 1;
    return this.played === steps ? null : `the script has ${steps} steps, ${this.played} played`;
  }
}

/** Which message a request of the server belongs to: two worlds run beside each other. */
const playing = new AsyncLocalStorage<Play>();
const playNow = (): Play => {
  const play = playing.getStore();
  if (!play) throw new Error('the stand-in was asked outside a case');
  return play;
};

/** The stand-in of one world. */
export class StandIn {
  constructor(private readonly fill: <T>(value: T) => T) {
    // In the place of every model, until `close`.
    modelHooks.languageModel = new MockLanguageModelV4({
      provider: 'stand-in',
      modelId: 'stand-in',
      doGenerate: async ({ prompt }) => {
        const from = prompt.findLastIndex(({ role }) => role === 'user');
        const results = prompt
          .slice(from + 1)
          .flatMap((message) =>
            message.role === 'tool'
              ? message.content.flatMap((part) =>
                  part.type === 'tool-result' && 'value' in part.output ? [part.output.value] : [],
                )
              : [],
          );
        return playNow().next(results);
      },
    });
    // The request for a permit goes through `askModel`, whose stand-in replays fixtures.
    setMockFixtures([
      {
        match: '',
        steps: [
          {
            get object() {
              return playNow().permit();
            },
          },
        ],
      },
    ]);
  }

  /** Runs `fn`, in which this script is the model. */
  async play<T>(script: TurnScript, fn: () => Promise<T>): Promise<{ got: T; play: Play }> {
    const play = new Play(script, this.fill);
    return { got: await playing.run(play, fn), play };
  }

  close(): void {
    modelHooks.languageModel = null;
    setMockFixtures([]);
  }
}
