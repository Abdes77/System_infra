// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/testing/models.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code): the source's switchable model client and scripted customer became a scripted
// `ModelPort` and a scripted `BotPort`, the two stand-ins every test of the package drives.
import type {
  BotPort,
  BotReply,
  BotReplyInput,
  ModelPort,
  ModelPortInput,
  ModelPortTurn,
} from '../ports.ts';

/** One scripted model turn: its fields, an error to throw, or a function of the request. */
export type ScriptedTurn =
  | Partial<ModelPortTurn>
  | Error
  | ((
      input: ModelPortInput,
      call: number,
    ) => Partial<ModelPortTurn> | Error | Promise<Partial<ModelPortTurn> | Error>);

const aborted = (signal: AbortSignal | undefined): Error =>
  signal?.reason instanceof Error ? signal.reason : new Error('The turn was aborted.');

/**
 * A model that replays `turns` in order, one per call (`object` included), and keeps every input
 * it was given. A call after the last turn throws: a test states every turn it expects.
 */
export function scriptedModel(
  turns: readonly ScriptedTurn[],
  label = 'scripted-model',
): ModelPort & { readonly inputs: ModelPortInput[] } {
  const queue = [...turns];
  const inputs: ModelPortInput[] = [];
  return {
    label,
    inputs,
    async turn(input) {
      inputs.push(input);
      if (input.signal?.aborted) throw aborted(input.signal);
      const next = queue.shift();
      if (next === undefined) throw new Error(`${label}: no scripted turn left`);
      const step = typeof next === 'function' ? await next(input, inputs.length) : next;
      if (step instanceof Error) throw step;
      return {
        text: step.text ?? '',
        toolCalls: step.toolCalls ?? [],
        tokens: step.tokens ?? 0,
        model: step.model ?? label,
        ...(step.object === undefined ? {} : { object: step.object }),
        ...(step.usage === undefined ? {} : { usage: step.usage }),
      };
    },
  };
}

/** One scripted bot answer: a text, its fields, an error to throw, or a function of the request. */
export type ScriptedReply =
  | string
  | (Partial<BotReply> & { readonly text?: string })
  | Error
  | ((input: BotReplyInput) => BotReply | Error | Promise<BotReply | Error>);

/**
 * A bot that answers with `replies` in order and keeps every request it was given (the
 * conversation copied). After the last reply it sends nothing (`text` empty).
 */
export function scriptedBot(
  replies: readonly ScriptedReply[],
  label = 'scripted-bot',
): BotPort & { readonly inputs: BotReplyInput[] } {
  const queue = [...replies];
  const inputs: BotReplyInput[] = [];
  return {
    label,
    inputs,
    async reply(input) {
      inputs.push({ ...input, conversation: [...input.conversation] });
      if (input.signal?.aborted) throw aborted(input.signal);
      const next = queue.shift();
      if (next === undefined) return { text: '', actions: [] };
      const step = typeof next === 'function' ? await next(input) : next;
      if (step instanceof Error) throw step;
      if (typeof step === 'string') return { text: step, actions: [] };
      return { ...step, text: step.text ?? '', actions: step.actions ?? [] };
    },
  };
}
