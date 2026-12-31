// The turns of the assistant on the real API client (track TAS1, Q46.40): the port of the runner
// (`runner.ts`) over the oRPC client and the query cache of this browser. No look and no text:
// the screen is TAS7's. Loaded only when it is used (`loadAssistantRunner` in ../index.ts).
import type { schemas, TenantContract } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import type { ContractRouterClient } from '@orpc/contract';
import type { QueryClient } from '@tanstack/react-query';
import { ownCache, rereadType } from '../data/cache.ts';
import { RuntimeDataError, toDataError } from '../data/errors.ts';
import { replaceRow } from '../data/optimistic.ts';
import { askFor } from '../data/own.ts';
import {
  type AssistantPort,
  type AssistantRunner,
  createAssistantRunner as runOn,
} from './runner.ts';

export { type AssistantRunner, speakable } from './runner.ts';
export { createTypedParts, TYPED_INSERT_MAX } from './typedParts.ts';

type Api = ContractRouterClient<TenantContract>;

/** The part of the tenant API the runner calls; the app's client is one. */
export interface AssistantApi {
  assistant: Pick<Api['assistant'], 'send' | 'continue' | 'turn' | 'cancel'>;
  ai: Pick<Api['ai'], 'actionConfirm' | 'actionDismiss'>;
}

export interface AssistantRunnerOptions {
  api: AssistantApi;
  /** The query cache of the runtime: the one of `RuntimeDataProvider`. */
  queryClient: QueryClient;
  /** `me.tenant.id` and `me.features`. */
  tenantId: string;
  features: readonly string[];
  /** Every state of a turn, for the screen. */
  onTurn(turn: schemas.AssistantTurn): void;
  newId?(): string;
  wait?(ms: number): Promise<void>;
}

/**
 * The start of the key of the list of the user's conversations (`ai.conversationList`): a screen
 * that keeps the list in the query cache keys it under this, and a save reads it again.
 */
export const assistantConversationsKey = (tenantId: string) =>
  ['assistantConversations', tenantId] as const;

/** Every code of `TURN_REFUSALS`; the type keeps it whole, without loading the schemas. */
const TURN_CODES: Readonly<Record<schemas.TurnRefusal, true>> = {
  feature_off: true,
  assistant_off: true,
  support_session: true,
  preview: true,
  conversation_closed: true,
  conversation_full: true,
  user_day: true,
  tenant_day: true,
  empty: true,
};

/**
 * What a caller of the runner is told: the API's code, or for a `VALIDATION` with an issue of
 * `TURN_REFUSALS` the code of that issue. The other issues stay on the error.
 */
function toTurnError(error: unknown): RuntimeDataError {
  const failure = toDataError(error);
  const refusal =
    failure.code === 'VALIDATION'
      ? failure.issues?.find((issue) => Object.hasOwn(TURN_CODES, issue.code))
      : undefined;
  if (!refusal) return failure;
  const detail = failure.issues ? { issues: failure.issues } : {};
  return new RuntimeDataError(refusal.code, failure.message, undefined, detail);
}

const told = <T>(answer: Promise<T>): Promise<T> =>
  answer.catch((error: unknown) => {
    throw toTurnError(error);
  });

/**
 * The runner for the signed-in user; null without the feature `assistant.core`, and then nothing
 * is ever asked. Make one per signed-in user and workspace: its calls are given up once somebody
 * else is signed in.
 *
 * `send` takes `lastSeq`, the `seq` of the last answer **on the screen**: only the caller knows
 * it, and without it a "yes" confirms nothing.
 *
 * A refusal that would be the same a second time (`AI_UNAVAILABLE` above all) is thrown without a
 * cancel, and the turn stays `working`: on any later step of a turn, and for `AI_UNAVAILABLE` on its
 * first one too, for the server has stored the message by then. So it does when the connection stays
 * lost, the cancel included. Whoever uses the runner offers `goOn(turnId)` or `cancel(turnId)` then;
 * the `turnId` is in the turn `onTurn` was given. (The codes of `TURN_REFUSALS` on `send` leave no
 * turn to go on with.)
 *
 * A `confirm` whose answer was lost may have saved: the same call again is answered the same, saves
 * nothing more and reads the type again.
 */
export function createAssistantRunner(o: AssistantRunnerOptions): AssistantRunner | null {
  if (!o.features.includes('assistant.core')) return null;
  const { api, queryClient, tenantId } = o;
  const cache = ownCache(queryClient);
  const ask = askFor(cache);
  // The errors pass as they come: the runner reads their `code` and `data`.
  const port: AssistantPort = {
    send: (input) => ask(() => api.assistant.send(input)),
    continue: (input) => ask(() => api.assistant.continue(input)),
    turn: (input) => ask(() => api.assistant.turn(input)),
    cancel: (input) => ask(() => api.assistant.cancel(input)),
    // The server refuses a proposal of a turn that comes without the hash of its card.
    confirm: async ({ proposalId, cardHash }) => {
      try {
        return await ask(() =>
          api.ai.actionConfirm({ proposalId, ...(cardHash === undefined ? {} : { cardHash }) }),
        );
      } catch (error) {
        // Somebody else changed the record: as after the chat's confirm, their row is shown.
        const { code, current } = toDataError(error);
        if (code === 'CONFLICT' && current) replaceRow(cache, tenantId, current);
        throw error;
      }
    },
    dismiss: (input) => ask(() => api.ai.actionDismiss(input)),
    async changed(typeIds) {
      for (const typeId of typeIds) rereadType(queryClient, cache, tenantId, typeId);
      await cache.invalidateQueries({ queryKey: assistantConversationsKey(tenantId) });
    },
  };
  const runner = runOn(port, {
    newId: o.newId ?? newId,
    onTurn: o.onTurn,
    ...(o.wait ? { wait: o.wait } : {}),
  });
  return {
    send: (q) => told(runner.send(q)),
    goOn: (turnId) => told(runner.goOn(turnId)),
    cancel: (turnId) => told(runner.cancel(turnId)),
    confirm: (p) => told(runner.confirm(p)),
    confirmAll: (list) => runner.confirmAll(list),
    dismiss: (proposalId) => told(runner.dismiss(proposalId)),
    heard: (seq, conversationId) => runner.heard(seq, conversationId),
  };
}
