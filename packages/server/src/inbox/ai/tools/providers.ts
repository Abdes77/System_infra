// The named tool providers of an AI turn of the inbox (TSCH2S05b; autobuild/SPEC.md Q37.53). A
// provider adds its own tools to the kept ones of `turnTools` (its `extra`); `decideTurn` of
// `../reply/generate.ts` asks each provider of the list and passes the union on. A later part
// (TINB4's lead fields, TKNW2's knowledge) adds its provider to `TURN_TOOL_PROVIDERS`. A provider
// may name a prompt part, which the system prompt gets in the turns that have its tools.
//
// `ProvidedTurn` holds what the server knows of the turn: the job's tenant and connection, the
// claim's mode, the conversation and lead of the context, the features of the run's one runtime
// row. Nothing in it comes from the model.
import type { TenantDb } from '@erp/db';
import type { ToolSet } from 'ai';
import type { PromptPart } from '../prompt/build.ts';
import type { RunMeetings } from '../reply/meeting.ts';
import { scheduleTools } from './schedule.ts';

/** The turn's lead, as its record holds it. */
export interface TurnLeadRecord {
  readonly id: string;
  readonly name: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  /**
   * Asked again by a tool each time it runs (`leadIsTheirs`): a message may have come, or somebody
   * may have joined the lead, since the turn began. False: the tool does nothing.
   */
  readonly stillTheirs: () => Promise<boolean>;
}

/** One turn as a provider sees it. */
export interface ProvidedTurn {
  readonly tenantId: string;
  readonly db: TenantDb;
  /** The features of the runtime row the run read. */
  readonly features: readonly string[];
  readonly conversationId: string;
  /**
   * Null when it is not known that this lead's person writes: somebody who only typed another
   * person's address, or put it into an email's Reply-To or From, is on that person's lead
   * (`leadIsTheirs` of `../../lead-scope.ts`). A tool that reads or changes something of the lead is
   * not given then.
   */
  readonly lead: TurnLeadRecord | null;
  /** The mode of the claim: a draft waits for a member, so its turn may change nothing. */
  readonly mode: 'draft' | 'auto';
  readonly now: Date;
  /**
   * What a tool adds to take back what it did in this turn; run when the guard refuses the reply.
   * Each answers the sentence the customer's handover notice gets, or null.
   */
  readonly onReplyRefused: (() => Promise<string | null>)[];
  /**
   * Errors a tool did not expect. The AI SDK would only tell the model of them; `decideTurn`
   * throws the first one after the model is done, so the run fails and is tried again.
   */
  readonly failures: unknown[];
  /** Where the booking tools say what they did, for the job: also when the turn is lost or throws. */
  readonly meetings?: RunMeetings;
}

export interface TurnToolProvider {
  readonly name: string;
  /** What the system prompt says about the tools, in the turns that get them. */
  readonly promptPart?: PromptPart;
  /** The tools this turn gets; null for none. */
  tools(turn: ProvidedTurn): Promise<ToolSet | null>;
}

export const TURN_TOOL_PROVIDERS: readonly TurnToolProvider[] = [scheduleTools];

/**
 * The union of the providers' tools, and the prompt parts of those that gave any; a tool name two
 * of them give throws.
 */
export async function providedForTurn(
  turn: ProvidedTurn,
  providers: readonly TurnToolProvider[] = TURN_TOOL_PROVIDERS,
): Promise<{ tools: ToolSet; parts: PromptPart[] }> {
  const all: ToolSet = {};
  const parts: PromptPart[] = [];
  for (const provider of providers) {
    const given = Object.entries((await provider.tools(turn)) ?? {});
    for (const [name, tool] of given) {
      if (Object.hasOwn(all, name)) {
        throw new Error(`inbox ai: provider "${provider.name}" gives the tool "${name}" twice`);
      }
      all[name] = tool;
    }
    if (given.length > 0 && provider.promptPart) parts.push(provider.promptPart);
  }
  return { tools: all, parts };
}

/** The tools alone of `providedForTurn`. */
export async function providedTools(
  turn: ProvidedTurn,
  providers: readonly TurnToolProvider[] = TURN_TOOL_PROVIDERS,
): Promise<ToolSet> {
  return (await providedForTurn(turn, providers)).tools;
}
