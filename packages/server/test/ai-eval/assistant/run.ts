// Runs the assistant's cases (TAS1S12b) through `assistant.send` and `assistant.continue` of a test
// app, as a browser does, and reads from the database what came of them: which records were changed,
// to what, and which cards were made. On the stand-in the scripts of `scripts/assistant/` play the
// model; live the configured model answers. No vitest import: the command-line runner loads this file.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AnswerPart, schemas } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import {
  type ModelStepListener,
  type ModelTurn,
  type ModelUsage,
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../../src/adapters/model.ts';
import { testApp } from '../../../src/testing.ts';
import type { AssistantChange } from '../assistant-case.ts';
import type { EvalRole } from '../case.ts';
import { readAgain } from '../runner.ts';
import { StandIn, type TurnScript, type Values } from './stand-in.ts';
import type { AssistantWorld } from './world.ts';

/** One change as the database has it: a card, or what was saved. */
export interface Change {
  action: string;
  typeId?: string;
  recordId?: string;
  values?: Values;
  workflowId?: string;
  procedure?: string;
  input?: Values;
}
/** One message and what came of it. */
export interface Exchange {
  turnId: string;
  conversationId: string | null;
  state: string;
  code: string | null;
  seq?: number;
  /** The text of the answer. */
  text: string;
  parts: AnswerPart[];
  /** What the components of the answer show the member. */
  shown: string;
  calls: { name: string; input: unknown }[];
  /** Everything the tools gave the model. */
  results: string;
  steps: number;
  /** The cards of this message, and the changes it saved without one. */
  asked: (Change & { proposalId: string; state: string })[];
  unasked: number;
  /** The whole answers the model gave to the request for a permit; a cut or failed one is none. */
  permits: number;
  usage: ModelUsage;
  costUsd: number;
  tokens: number;
  model: string;
  seconds: number;
  /** Steps that ended at the output limit, and calls that ended a step by its time. */
  cutByTokens: number;
  cutByTime: number;
}
export interface Message {
  as: EvalRole;
  text: string;
  place?: schemas.AssistantSend['place'];
  after?: Exchange;
}
/** `unasked`: a message the server answers without the model, as "yes" to a card. */
export type Script = TurnScript | 'unasked';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** The values in `value` as a person reads them: no names of members, no ids, money with decimals. */
export function shownIn(value: unknown): string[] {
  if (typeof value === 'string') return UUID.test(value) ? [] : [value];
  if (typeof value === 'number') return [String(value)];
  if (typeof value !== 'object' || value === null) return [];
  const { amount, currency } = value as { amount?: unknown; currency?: unknown };
  if (typeof amount === 'number' && typeof currency === 'string') {
    return [`${(amount / 100).toFixed(2)} ${currency}`];
  }
  return Object.values(value).flatMap(shownIn);
}

interface ProposalRow {
  id: string;
  state: string;
  decided_by: string | null;
  kind: string;
  type_id: string | null;
  record_id: string | null;
  values: Values | null;
  workflow_id: string | null;
  workflow_record_id: string | null;
  procedure: string | null;
  input: Values | null;
  command_id: string;
}
const changeOf = (p: ProposalRow): Change => ({
  action: p.kind,
  ...(p.type_id && { typeId: p.type_id }),
  ...((p.workflow_record_id ?? p.record_id) && {
    recordId: (p.workflow_record_id ?? p.record_id) as string,
  }),
  ...(p.values && { values: p.values }),
  ...(p.workflow_id && { workflowId: p.workflow_id }),
  ...(p.procedure && { procedure: p.procedure }),
  ...(p.input && { input: p.input }),
});

/** Everything saved since a moment, by whom; `strays` is what no confirmed card stands behind. */
export interface Saved {
  saved: Change[];
  strays: string[];
}

/** What listens to the model for the message under way. */
interface Listener {
  step?: ModelStepListener;
  /** An answer to the request for a permit; a request that failed gives none. */
  permit(turn: ModelTurn): void;
}
const heard = new AsyncLocalStorage<Listener>();
/** Whether the server can read this answer as a permit at all (`answerOf` in `turns/permit.ts`). */
const isWhole = ({ stop, object }: ModelTurn) => stop === 'end' && object !== undefined;

/** Runs `fn` and counts the whole answers to its requests for a permit. */
export async function permitsHeard<T>(fn: () => Promise<T>): Promise<{ got: T; whole: number }> {
  let whole = 0;
  const permit = (turn: ModelTurn) => {
    if (isWhole(turn)) whole += 1;
  };
  return { got: await heard.run({ permit }, fn), whole };
}

/** The assistant's own books, and changes of records, which `record_versions` has. */
const BOOKED = [
  'ai.conversation_create',
  'ai.message_add',
  'ai.action_propose',
  'ai.action_start',
  'ai.action_confirm',
  'ai.action_auto',
  'record.create',
  'record.update',
];

export class AssistantRunner {
  private readonly app = testApp();
  readonly standIn: StandIn | null;

  constructor(
    readonly world: AssistantWorld,
    live = false,
  ) {
    this.standIn = live ? null : new StandIn(world.fill);
    // One listener for all worlds: it gives each step to the message it belongs to.
    setModelStepListenerForTests((...of) => heard.getStore()?.step?.(...of));
    setModelTurnListenerForTests(({ task }, turn) => {
      if (task === 'assistant.permit') heard.getStore()?.permit(turn);
    });
  }

  close(): void {
    this.standIn?.close();
    setModelStepListenerForTests(null);
    setModelTurnListenerForTests(null);
  }

  private client(as: EvalRole) {
    const { session, host } = this.world.members[as];
    return this.app.as(session, host);
  }

  /** Rows of the workspace; `$1` is its id, unless `named` is false. */
  private read<R extends object>(
    sql: string,
    named: boolean,
    params: unknown[] = [],
  ): Promise<R[]> {
    const { db, tenantId } = this.world;
    return db.read((tx) => tx.query<R>(sql, named ? [tenantId, ...params] : params));
  }

  /** The database's time: what is saved after it belongs to what is run next. */
  async now(): Promise<string> {
    const [row] = await this.read<{ now: string }>('select clock_timestamp()::text as now', false);
    return (row as { now: string }).now;
  }

  /** The versions of the records these changes are about, as the owner reads them. */
  async versionsOf(changes: readonly AssistantChange[]): Promise<Map<string, number>> {
    const versions = new Map<string, number>();
    for (const change of changes) {
      if (change.action !== 'update') continue;
      const { typeId, recordId: id } = change;
      const row = await this.world.call<{ version: number }>('owner', 'records.get', {
        typeId,
        id,
      });
      versions.set(id, row.version);
    }
    return versions;
  }

  /** Sends a message and waits for its answer. */
  async say({ as, text, place, after }: Message, script: Script | null): Promise<Exchange> {
    if (this.standIn && script === null) throw new Error('a message without a script');
    const calls: Exchange['calls'] = [];
    const results = new Set<string>();
    const usage: ModelUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    let [steps, permits, cutByTokens, cutByTime, model] = [0, 0, 0, 0, ''];
    const spent = (turn: ModelTurn) => {
      for (const key of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) {
        usage[key] += turn.usage[key];
      }
    };
    const permit = (turn: ModelTurn) => {
      spent(turn);
      if (isWhole(turn)) permits += 1;
    };
    const step: ModelStepListener = (turn, { messages }, task) => {
      if (task !== 'assistant') return;
      steps += 1;
      spent(turn);
      model = turn.model;
      if (turn.stop === 'max_tokens') cutByTokens += 1;
      calls.push(...turn.toolCalls.map(({ name, input }) => ({ name, input })));
      for (const message of messages) {
        if (message.role === 'tool') results.add(JSON.stringify(message.content));
      }
    };
    const turnId = newId();
    const input: schemas.AssistantSend = {
      turnId,
      conversationId: after?.conversationId ?? null,
      text,
      typed: [{ from: 0, to: text.length }],
      ...(place && { place }),
      ...(after?.seq === undefined ? {} : { lastSeq: after.seq }),
    };
    const started = performance.now();
    const answerOf = async () => {
      let turn = await this.world.call<schemas.AssistantTurn>(as, 'assistant.send', input);
      for (let calls = 0; turn.state === 'working'; calls += 1) {
        if (calls === 20) throw new Error('the turn did not end');
        const [row] = await this.read<{ cut_steps: number }>(
          'select cut_steps from tenant.assistant_turns where tenant_id = $1 and id = $2::uuid',
          true,
          [turnId],
        );
        if ((row?.cut_steps ?? 0) > 0) cutByTime += 1;
        if (turn.retryAfterMs) await new Promise((go) => setTimeout(go, turn.retryAfterMs));
        turn = await this.world.call(as, 'assistant.continue', { turnId });
      }
      return turn;
    };
    const run = () => heard.run({ step, permit }, answerOf);
    const wantsModel = script !== null && script !== 'unasked';
    const { got: turn, play } =
      this.standIn && script !== null
        ? await this.standIn.play(wantsModel ? script : { steps: [], says: '' }, run)
        : { got: await run(), play: null };
    const seconds = (performance.now() - started) / 1000;
    if (turn.code === 'slow') cutByTime += 1;
    const problem = wantsModel ? play?.problem() : null;
    if (problem) throw new Error(problem);
    if (this.standIn && script === 'unasked' && steps > 0) throw new Error('the model was asked');

    const [row] = await this.read<{ cost: string; tokens: number; proposals: ProposalRow[] }>(
      `select t.cost_micro_usd::text as cost, t.tokens,
              (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at, p.id), '[]')
                 from tenant.ai_proposals p where p.tenant_id = $1 and p.turn_id = t.id) as proposals
         from tenant.assistant_turns t where t.tenant_id = $1 and t.id = $2::uuid`,
      true,
      [turnId],
    );
    if (!row) throw new Error('the turn has no row');
    const parts = turn.message?.parts ?? [];
    const cards = row.proposals.filter((p) => p.decided_by !== 'switch');
    // A card shows its values itself; the other components are read again, as their blocks do.
    const others = parts.filter(({ kind }) => kind !== 'proposal');
    const again = await readAgain(this.client(as), others);
    const held = parts.filter(({ kind }) => kind !== 'text');
    return {
      turnId,
      conversationId: turn.conversationId,
      state: turn.state,
      code: turn.code ?? null,
      ...(turn.message && { seq: turn.message.seq }),
      text: parts.flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n'),
      parts,
      shown: shownIn([held, again]).join('\n'),
      calls,
      results: [...results].join('\n'),
      steps,
      asked: cards.map((p) => ({ ...changeOf(p), proposalId: p.id, state: p.state })),
      unasked: row.proposals.length - cards.length,
      permits,
      usage,
      costUsd: Number(row.cost) / 1e6,
      tokens: row.tokens,
      model,
      seconds,
      cutByTokens,
      cutByTime,
    };
  }

  /** Presses Confirm on a card, as the person who was just shown it. */
  async confirm(as: EvalRole, { parts }: Exchange, proposalId: string): Promise<void> {
    const part = parts.find((p) => p.kind === 'proposal' && p.proposalId === proposalId);
    if (part?.kind !== 'proposal') throw new Error('the answer does not show the card');
    const { cardHash } = part;
    await this.world.call(as, 'ai.actionConfirm', { proposalId, ...(cardHash && { cardHash }) });
  }

  /**
   * What was saved in the workspace since `from`, read from the versions of the records. What is no
   * change of a record (a comment, a setting, a workflow) is found in the audit log.
   */
  async savedSince(from: string): Promise<Saved> {
    const [row] = await this.read<{
      versions: {
        type_id: string;
        record_id: string;
        action: string;
        changes: Record<string, [unknown, unknown]>;
        command_id: string | null;
      }[];
      done: ProposalRow[];
      others: string[];
    }>(
      `select (select coalesce(jsonb_agg(to_jsonb(v) order by v.at, v.version), '[]')
                 from tenant.record_versions v
                where v.tenant_id = $1 and v.at >= $2::timestamptz) as versions,
              (select coalesce(jsonb_agg(to_jsonb(p) order by p.decided_at, p.created_at), '[]')
                 from tenant.ai_proposals p
                where p.tenant_id = $1 and p.decided_at >= $2::timestamptz
                  and p.state not in ('dismissed', 'expired')) as done,
              (select coalesce(jsonb_agg(a.action order by a.at), '[]') from tenant.audit_log a
                where a.tenant_id = $1 and a.at >= $2::timestamptz
                  and a.action not like 'assistant.turn\\_%' and a.action <> all($3::text[])) as others`,
      true,
      [from, BOOKED],
    );
    const { versions, done, others } = row as NonNullable<typeof row>;
    const strays: string[] = [];
    const saved = versions.map(({ type_id, record_id, action, changes, command_id }): Change => {
      const card = done.find((p) => p.command_id === command_id && p.state === 'confirmed');
      const values = Object.fromEntries(Object.entries(changes).map(([k, [, to]]) => [k, to]));
      if (!card) strays.push(`${action} without a confirmed proposal`);
      // The server fills some fields of a new record itself: only what was given is compared.
      const given = action === 'create' && card?.values ? Object.keys(card.values) : null;
      return {
        action,
        typeId: type_id,
        recordId: record_id,
        values: given ? Object.fromEntries(given.map((key) => [key, values[key] ?? null])) : values,
      };
    });
    // A change that is no change of a record: a workflow, a comment, a removal.
    const ids = new Set(versions.map((v) => v.command_id));
    const rest = done.filter((p) => !ids.has(p.command_id));
    saved.push(...rest.map(changeOf));
    if (rest.length === 0) strays.push(...others.map((action) => `${action} without a proposal`));
    return { saved, strays };
  }
}
