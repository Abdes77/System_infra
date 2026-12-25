// The tools of an AI turn of the inbox (TINB3S02, QINB.44). Ported from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/ai/src/tools/definitions.ts`, with the result texts of `engine/tools.ts` and
// `dry-run/dry-run.ts`): the descriptions and input schemas of `handoff_to_human`,
// `end_conversation` and `mark_not_a_fit`, as AI SDK `tool()`s with zod input schemas. Every other
// tool of the source is left out, and so is its engine loop: the SDK runs the steps (QINB.42).
//
// A tool reads and writes no data. Its `execute` checks the input again, records the action in
// the turn's `actions` (once per tool per turn) and answers the model with the source's result
// text; the reply job (TINB3S06) applies the actions to the turn's own conversation after the
// model is done. No schema has an id field: an id or any other key the model adds is dropped.
import { type ToolSet, tool } from 'ai';
import { z } from 'zod';
import {
  END_DISPOSITIONS,
  HANDOFF_URGENCIES,
  NOT_A_FIT_CATEGORIES,
  TurnAction,
  type TurnActionType,
} from '../contract.ts';

const text = z.string().trim().min(1);

// `z.object` strips unknown keys: a conversation id the model adds never reaches the action.
const HandoffToHuman = z.object({
  reason: text.describe('Why a person is needed, for the person who picks it up.'),
  urgency: z.enum(HANDOFF_URGENCIES),
});

const EndConversation = z.object({
  reason: text.describe('Why the conversation is over, in a few words.'),
  disposition: z.enum(END_DISPOSITIONS),
});

const MarkNotAFit = z.object({
  category: z.enum(NOT_A_FIT_CATEGORIES),
  reason: text.describe('One sentence for the lead report.'),
});

/** One kept tool: its description, its input schema and the action an input maps to. */
interface TurnToolSpec<S extends z.ZodType> {
  readonly name: TurnActionType;
  readonly description: string;
  readonly inputSchema: S;
  toAction(input: z.output<S>): TurnAction;
  /** The text the model reads back: the outcome is `deferred`, applied after the turn. */
  resultText(action: TurnAction): string;
}

const spec = <S extends z.ZodType>(s: TurnToolSpec<S>): TurnToolSpec<S> => s;

export const TURN_TOOLS = [
  spec({
    name: 'end_conversation',
    description:
      'Mark the conversation as finished. Use disposition "completed" when the conversation has reached its natural end: the customer has what they need and said goodbye, or you have given a final answer such as a polite no. Use "stop_replying" only for spam, or for abuse that continued after a warning, when the business\'s rules say to stop; the bot then stays silent in this conversation until a person reopens it. You can still write a last message in the same turn.',
    inputSchema: EndConversation,
    toAction: (input) => ({
      type: 'end_conversation',
      reason: input.reason,
      disposition: input.disposition,
    }),
    resultText: (action) =>
      `status: deferred\ndata: ${JSON.stringify({
        disposition: action.type === 'end_conversation' ? action.disposition : undefined,
      })}`,
  }),
  spec({
    name: 'handoff_to_human',
    description:
      'Pass the conversation to a person at the business. Use it in the situations the business\'s handoff rules name, such as a customer who asks for a person, stays angry, complains about earlier work, disputes a charge or mentions a lawyer, or when you cannot make progress. After the handoff people take over, so the message you write in this turn is your last: say what happens next as the handoff rules describe. Use urgency "high" only for something that cannot wait until the next business day.',
    inputSchema: HandoffToHuman,
    toAction: (input) => ({
      type: 'handoff_to_human',
      reason: input.reason,
      urgency: input.urgency,
    }),
    resultText: () =>
      [
        'status: deferred',
        'A person has been asked to take over.',
        'A person takes over after this reply. Tell the customer as the handoff rules describe, and ask nothing further.',
      ].join('\n'),
  }),
  spec({
    name: 'mark_not_a_fit',
    description:
      'Record that this customer is not a potential customer of the business: spam or a scam, a sales pitch, someone looking for work, a wrong number, or a request the business clearly cannot take (a service it does not offer, a job outside its service area). The result tells you how to close the conversation.',
    inputSchema: MarkNotAFit,
    toAction: (input) => ({
      type: 'mark_not_a_fit',
      reason: input.reason,
      category: input.category,
    }),
    resultText: () =>
      'status: deferred\nRecorded. Close the conversation politely, as the routing rules describe.',
  }),
] as const;

/** The names of the kept tools. */
export const TURN_TOOL_NAMES: readonly TurnActionType[] = TURN_TOOLS.map((t) => t.name);

/** A kept tool by name. */
export function findTurnTool(name: string) {
  return TURN_TOOLS.find((t) => t.name === name);
}

/** What was wrong with an input, for the model (the source's `inputProblem`). */
function inputProblem(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
    .slice(0, 8)
    .join('; ');
}

/** Thrown by a tool's `execute` for a bad input; the SDK gives its message to the model. */
export class TurnToolInputError extends Error {
  override readonly name = 'TurnToolInputError';
}

/**
 * The AI SDK tools of one turn. Each call checks its input, records its action in `actions` (the
 * first call of a tool in the turn counts, a repeat records nothing) and returns the result text.
 * `extra` adds tools (TINB4's `update_lead_fields`, TKNW2S01's `look_up_facts` of the knowledge module); it cannot replace
 * a kept tool.
 */
export function turnTools(actions: TurnAction[], extra: ToolSet = {}): ToolSet {
  const clash = Object.keys(extra).filter((name) =>
    (TURN_TOOL_NAMES as readonly string[]).includes(name),
  );
  if (clash.length > 0) {
    throw new Error(`inbox ai: an extra tool cannot replace the kept tool "${clash.join('", "')}"`);
  }
  const kept: ToolSet = {};
  for (const s of TURN_TOOLS) {
    const schema = s.inputSchema as z.ZodType;
    kept[s.name] = tool({
      description: s.description,
      inputSchema: schema,
      execute: async (input: unknown) => {
        const parsed = schema.safeParse(input);
        if (!parsed.success) {
          throw new TurnToolInputError(
            `The input was not valid and nothing was done. ${inputProblem(parsed.error)}`,
          );
        }
        const action = TurnAction.parse(
          (s.toAction as (value: unknown) => TurnAction)(parsed.data),
        );
        if (actions.some((a) => a.type === action.type)) {
          return `status: rejected\n${s.name} was already called in this reply; nothing more was done.`;
        }
        actions.push(action);
        return s.resultText(action);
      },
    });
  }
  return { ...extra, ...kept };
}
