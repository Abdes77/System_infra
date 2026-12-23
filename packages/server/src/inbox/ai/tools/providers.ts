// The named tool providers of an AI turn of the inbox (TSCH2S05b; autobuild/SPEC.md Q37.53). A
// provider adds its own tools to the kept ones of `turnTools` (its `extra`); `decideTurn` of
// `../reply/generate.ts` asks each provider of the list and passes the union on. A later part
// (TINB4's lead fields, TKNW2's knowledge) adds its provider to `TURN_TOOL_PROVIDERS`.
//
// `ProvidedTurn` holds what the server knows of the turn: the job's tenant and connection, the
// claim's mode, the conversation and lead of the context, the features of the run's one runtime
// row. Nothing in it comes from the model.
import type { TenantDb } from '@erp/db';
import type { ToolSet } from 'ai';
import { scheduleTools } from './schedule.ts';

/** The turn's lead, as its record holds it. */
export interface TurnLeadRecord {
  readonly id: string;
  readonly name: string | null;
  readonly email: string | null;
  readonly phone: string | null;
}

/** One turn as a provider sees it. */
export interface ProvidedTurn {
  readonly tenantId: string;
  readonly db: TenantDb;
  /** The features of the runtime row the run read. */
  readonly features: readonly string[];
  readonly conversationId: string;
  readonly lead: TurnLeadRecord;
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
}

export interface TurnToolProvider {
  readonly name: string;
  /** The tools this turn gets; null for none. */
  tools(turn: ProvidedTurn): Promise<ToolSet | null>;
}

export const TURN_TOOL_PROVIDERS: readonly TurnToolProvider[] = [scheduleTools];

/** The union of the providers' tools; a name two of them give throws. */
export async function providedTools(
  turn: ProvidedTurn,
  providers: readonly TurnToolProvider[] = TURN_TOOL_PROVIDERS,
): Promise<ToolSet> {
  const all: ToolSet = {};
  for (const provider of providers) {
    const tools = (await provider.tools(turn)) ?? {};
    for (const [name, tool] of Object.entries(tools)) {
      if (Object.hasOwn(all, name)) {
        throw new Error(`inbox ai: provider "${provider.name}" gives the tool "${name}" twice`);
      }
      all[name] = tool;
    }
  }
  return all;
}
