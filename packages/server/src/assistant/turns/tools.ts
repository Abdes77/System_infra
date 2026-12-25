// The tools of the assistant (docs/design/part-46.md 4.2, Q46.26; track TAS1): the ones that read or
// show, and those that propose a record or the start of a workflow. The two for any other action come
// in TAS1S05; their places in the order are kept.
//
// The reads are the chat's own (`runTool` of `ai/loop.ts`), so what the user may see, and which
// records an answer rests on, is decided in one place for both. The proposals are the chat's too
// (`runProposalTool` of `ai/actions.ts`), but each is stored at once (`storeInTurn`).
//
// ONE WRAPPER runs every tool (`answerCall`). The SDK would give the model the text of any error a
// tool throws, and then ask it again. So nothing is thrown out of a tool: a refusal becomes a code,
// and everything else ends the run (`ToolRun.end`) and answers a fixed text. What a tool gives is made
// neutral, measured, and its records are noted, before the model gets it.
import { isDbUnavailable, isWriteHeldUp, TenantBusyError } from '@erp/db';
import { QueryLimitError } from '@erp/records';
import { jsonSchema, type ToolSet, tool } from 'ai';
import { z } from 'zod';
import { proposalTools, runProposalTool } from '../../ai/actions.ts';
import { collectGrounds, type GroundsCollector } from '../../ai/grounds.ts';
import { type Noting, needsGrounds, runTool, TOOLS, tooManyRecords } from '../../ai/loop.ts';
import {
  type AnswerPart,
  type ComponentPart,
  checkDisplayCall,
  DISPLAY_TOOLS,
  failure,
  MAX_DISPLAY_PARTS,
  storeFailure,
} from '../../ai/parts.ts';
import { actionOf, type ProposalRow } from '../../ai/proposals.ts';
import { neutral } from '../../knowledge/model.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { hostingRefusal } from '../../middleware/hosting.ts';
import { type CallClock, TURN_LIMITS } from './budget.ts';
import type { TurnDeps } from './call.ts';
import {
  inTurn,
  NotStoredError,
  PROPOSALS_PER_TURN,
  storeInTurn,
  turnProposals,
} from './proposals.ts';
import {
  type Lease,
  type NewCall,
  type TurnCall,
  TurnFullError,
  TurnLostError,
  type TurnRow,
} from './store.ts';

/** The one order, for every user and turn: the prompt cache holds only while order and texts stay the same. */
export const ASSISTANT_TOOLS = [
  'describe_schema',
  'list_records',
  'totals',
  'show_record',
  'show_table',
  'show_chart',
  'propose_create',
  'propose_update',
  'list_workflows',
  'propose_workflow',
  'find_actions',
  'use_action',
  'open_page',
] as const;
type FixedName = (typeof ASSISTANT_TOOLS)[number];

/** The most bytes of one result, and of all results of one step, as the JSON the model gets. */
export const TOOL_RESULT_MAX_BYTES = 60_000;
export const STEP_RESULTS_MAX_BYTES = 200_000;

/** The answer of every tool once the run has ended; the model never reads it. */
export const STOPPED_TEXT = 'stopped';

/** What a tool shows after the answer's text: a component of the chat, or a page to open. */
export type ShownPart = ComponentPart | Extract<AnswerPart, { kind: 'page' }>;

export type ToolAnswer = {
  output: unknown;
  /** What `calls` keeps of it: `read`, `shown`, or the code of a refusal. Never data. */
  outcome: string;
  isError?: boolean;
  part?: ShownPart;
  /**
   * The records whose values the answer holds; `[]` when it holds none. Left out by a successful
   * answer it counts as `overflow`: nobody can say later whether the answer may still be shown.
   */
  grounds?: readonly { typeId: string; id: string }[] | 'overflow';
  /** `storeInTurn` has written the call's entry with its proposal: it waits for no further write. */
  stored?: true;
};

/** Why a run ends inside a tool. */
export type EndReason = 'lost' | 'cancelled' | 'off' | 'busy' | 'limit' | 'calls_full' | 'error';

/** Lives for the whole call, outside the factory of the tools: a second run of it starts from here. */
export interface ToolRun {
  /** `row` as last written. */
  held: { lease: Lease; row: TurnRow };
  clock: CallClock;
  /** What the call asks of its surroundings: the stop of the staff, the features, texts. */
  deps: TurnDeps;
  signal: AbortSignal;
  ended: EndReason | null;
  /** Sets `ended` (the first reason stays) and aborts the run. */
  end(reason: EndReason, error?: unknown): void;
  /** The calls answered since the last write; written, and emptied, before the next model request. */
  waiting: { call: NewCall; answer: ToolAnswer }[];
  /** The parts of the calls in `waiting`; written and emptied with them, `held.row` then has them. */
  shown: ShownPart[];
  /** What the wrapper has given the model in this run: calls answered, and the bytes of the results. */
  given: { calls: number; bytes: number };
  /** Of the whole turn: the history given to the model and earlier calls included. */
  grounds: GroundsCollector;
  /** The turn has a proposal that is no workflow start, rows of earlier calls included. */
  holdsValues: boolean;
}

export interface AssistantTool {
  name: string;
  description: string;
  input: z.ZodType;
  /** The tool is there only while the tenant has this feature. */
  feature?: string;
  kind: 'read' | 'proposal';
  /** `input` has passed the schema. A refusal is answered with `isError`, or thrown as the store throws it. */
  execute(ctx: TenantContext, input: unknown, run: ToolRun): Promise<ToolAnswer>;
}

// ---------- answers ----------

const refusal = (code: string, message: string, issues?: unknown): ToolAnswer => ({
  output: failure(code, message, issues),
  outcome: code,
  isError: true,
});

/** An error output of the chat's tools as an answer: its code is the outcome. */
const refused = (output: unknown): ToolAnswer => ({
  output,
  outcome: (output as { error: string }).error,
  isError: true,
});

/** `output` of a refused read, the same for a type the user may not read and one that does not exist. */
function hiddenAlike(output: unknown): unknown {
  const { error } = output as { error: string };
  return error === 'forbidden' || error === 'not_found'
    ? failure('forbidden', 'there is no such record type, or the user may not read it')
    : output;
}

/**
 * What the model gets of a value: plain JSON with every text through `text`, keys included. The one
 * such function for the results of all tools.
 */
export function neutralOutput(value: unknown, text: (value: string) => string = neutral): unknown {
  const walk = (at: unknown): unknown => {
    if (typeof at === 'string') return text(at);
    if (Array.isArray(at)) return at.map(walk);
    if (typeof at !== 'object' || at === null) return at;
    return Object.fromEntries(Object.entries(at).map(([key, v]) => [text(key), walk(v)]));
  };
  // Through JSON first: a date or an object with `toJSON` becomes the text the model would get.
  return walk(JSON.parse(JSON.stringify(value) ?? 'null'));
}

// ---------- the fixed tools ----------

/** A tool of the chat that reads, run by the chat's own runner with a collector of its own. */
function chatRead(name: 'describe_schema' | 'list_records' | 'totals'): AssistantTool {
  const { description, inputSchema } = TOOLS[name] as (typeof TOOLS)[string];
  return {
    name,
    description,
    input: inputSchema,
    kind: 'read',
    async execute(ctx, input) {
      const noting: Noting = {
        grounds: collectGrounds(),
        stored: true,
        // Told to the model by the result's own `note`.
        cut: { open: new Set(), lost: false },
        // No draft, so nothing is held back here; the schema says what the user may write.
        proposals: { all: collectGrounds(), drafts: [], max: 0, workflows: false },
      };
      const { output, isError } = await runTool(ctx, { id: name, name, input }, noting);
      if (isError) return refused(hiddenAlike(output));
      const { grounds, overflow } = noting.grounds.result();
      const rows = Object.entries(grounds).flatMap(([typeId, ids]) =>
        ids.map((id) => ({ typeId, id })),
      );
      return { output, outcome: 'read', grounds: overflow ? 'overflow' : rows };
    },
  };
}

/** How many components the answer has so far: those stored with the turn and those that wait. */
const componentsOf = ({ held, shown }: ToolRun): number =>
  [...held.row.parts, ...shown].filter((part) => part.kind !== 'proposal' && part.kind !== 'page')
    .length;

/** A tool of the chat that shows records, checked as the chat checks it. */
function chatShow(name: 'show_record' | 'show_table' | 'show_chart'): AssistantTool {
  const { description, inputSchema } = DISPLAY_TOOLS[name] as (typeof DISPLAY_TOOLS)[string];
  return {
    name,
    description,
    input: inputSchema,
    kind: 'read',
    async execute(ctx, input, run) {
      const call = { id: name, name, input };
      const { result, part } = await checkDisplayCall(ctx, call, componentsOf(run));
      if (!part) return refused(result.output);
      return { output: result.output, outcome: 'shown', part, grounds: [] };
    },
  };
}

type ProposingName = 'propose_create' | 'propose_update' | 'propose_workflow';
const PROPOSING = proposalTools({ workflows: true });

/** What only a turn can do, so the chat's text does not say it. */
const NAMES_LATER =
  ' Give all values of the new record at once: it cannot be changed before it is saved. The result has the recordId it will have; a later proposal of this answer may use that id as the value of a link, or as the recordId of propose_workflow.';

/** What the model is told of a proposal: a repeat answers the first one as it is now. */
export function proposalAnswer(row: ProposalRow, note: unknown): ToolAnswer {
  const state = row.state === 'proposed' && row.pastExpiry ? 'expired' : row.state;
  const open = state === 'proposed';
  const named = row.kind === 'create' && (open || state === 'confirmed');
  return {
    output: {
      proposed: true,
      proposalId: row.id,
      ...(named ? { recordId: row.recordId } : {}),
      ...(open ? { note } : { state }),
    },
    outcome: row.id,
  };
}

/** A tool of the chat that proposes a change: checked as the chat checks it, stored at once. */
function chatProposal(name: ProposingName): AssistantTool {
  const { description, inputSchema } = PROPOSING[name] as (typeof PROPOSING)[string];
  return {
    name,
    description: name === 'propose_create' ? `${description}${NAMES_LATER}` : description,
    input: inputSchema,
    kind: 'proposal',
    async execute(ctx, input, run) {
      const rows = await turnProposals(ctx.db, ctx.user.id, run.held.lease.turnId);
      // A failed one is not answered again: the change may be proposed anew.
      const made = rows
        .filter(({ state }) => state !== 'failed')
        .map((row) => ({ id: row.id, commandId: row.commandId, action: actionOf(row) }));
      const so = { made, max: PROPOSALS_PER_TURN, workflows: true, turn: inTurn(rows) };
      const ran = await runProposalTool(ctx, { id: name, name, input }, so);
      const { result, draft, read, dependsOn = [] } = ran;
      if (result.isError) return refused(result.output);
      const { proposalId, note } = result.output as { proposalId: string; note: string };
      if (!draft) {
        const first = rows.find(({ id }) => id === proposalId) as ProposalRow;
        return { ...proposalAnswer(first, note), grounds: read };
      }
      // Confirm checks the grounds again, as in the chat (`runProposal` of `ai/loop.ts`).
      if ((run.holdsValues || needsGrounds(draft)) && !run.grounds.fits(read)) {
        return refused(tooManyRecords());
      }
      run.grounds.add(read);
      const { row, created } = await storeInTurn(ctx, run, { name, input }, draft, { dependsOn });
      const answer = { ...proposalAnswer(row, note), grounds: read };
      return created ? { ...answer, stored: true } : answer;
    },
  };
}

/** The chat's list of the workflows the user may start; it proposes nothing. */
const listWorkflows: AssistantTool = {
  name: 'list_workflows',
  description: PROPOSING.list_workflows?.description as string,
  input: PROPOSING.list_workflows?.inputSchema as z.ZodType,
  kind: 'read',
  async execute(ctx, input) {
    const call = { id: 'list_workflows', name: 'list_workflows', input };
    const { result } = await runProposalTool(ctx, call, { made: [], max: 0, workflows: true });
    return { output: result.output, outcome: 'read', grounds: [] };
  },
};

const openPageInput = z.object({ pageId: z.string(), recordId: z.uuid().optional() });
const openPage: AssistantTool = {
  name: 'open_page',
  description:
    'Shows a link to a page of the workspace after your answer; the user opens it by pressing it. Input: the page id from the workspace block of your instructions and, for a page of one record, the record id.',
  input: openPageInput,
  kind: 'read',
  async execute(ctx, input) {
    const { pageId, recordId } = input as z.infer<typeof openPageInput>;
    if (!ctx.config.pages.some((page) => page.id === pageId)) {
      return refusal('not_found', 'there is no such page');
    }
    const part = { kind: 'page' as const, pageId, ...(recordId ? { recordId } : {}) };
    return { output: { shown: true }, outcome: 'shown', part, grounds: [] };
  },
};

/** The fixed tools there are; `ASSISTANT_TOOLS` alone gives their order. */
const FIXED: Partial<Record<FixedName, AssistantTool>> = {
  describe_schema: chatRead('describe_schema'),
  list_records: chatRead('list_records'),
  totals: chatRead('totals'),
  show_record: chatShow('show_record'),
  show_table: chatShow('show_table'),
  show_chart: chatShow('show_chart'),
  propose_create: chatProposal('propose_create'),
  propose_update: chatProposal('propose_update'),
  list_workflows: listWorkflows,
  propose_workflow: chatProposal('propose_workflow'),
  open_page: openPage,
};

// ---------- the tools of other tracks ----------

const registered = new Map<string, AssistantTool>();

const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Adds a tool behind the fixed ones, called when a module loads. It throws for a name that is taken,
 * for a tool that the model's provider runs itself (its results would pass no check here), and for
 * the kind `proposal`: such a tool may only hand an action to the one path of proposals, which
 * TAS1S05 adds, and until then it could only save by a way of its own.
 */
export function registerAssistantTools(def: AssistantTool): void {
  const { name, kind } = def;
  if (!TOOL_NAME.test(name)) throw new Error('assistant tool: the name is not a tool name');
  if ((ASSISTANT_TOOLS as readonly string[]).includes(name)) {
    throw new Error(`assistant tool "${name}": the name is that of a fixed tool`);
  }
  if (registered.has(name)) throw new Error(`assistant tool "${name}": the name is used twice`);
  // The SDK marks such a tool by `type`, and gives it no `execute`.
  if (typeof def.execute !== 'function' || 'type' in def) {
    throw new Error(`assistant tool "${name}": a tool the provider runs itself is not allowed`);
  }
  if (kind !== 'read') {
    throw new Error(`assistant tool "${name}": there is no path of proposals for it`);
  }
  registered.set(name, def);
}

/** The tools of this user in the one order: the fixed ones, then the registered ones by name. */
function toolsOf(ctx: TenantContext): AssistantTool[] {
  const names = [...registered.keys()].sort();
  return [
    ...ASSISTANT_TOOLS.map((name) => FIXED[name]),
    ...names.map((name) => registered.get(name)),
  ].filter(
    (def): def is AssistantTool =>
      def !== undefined && (def.feature === undefined || ctx.features.includes(def.feature)),
  );
}

// ---------- the one wrapper ----------

interface Step {
  /** The bytes the model was given in it. */
  bytes: number;
  /** Its calls count among those of the turn; not when a read runs again. */
  counts: boolean;
}

/** The calls in `waiting` that count: all but those refused because the turn has no more. */
export const countedCalls = ({ waiting }: Pick<ToolRun, 'waiting'>): number =>
  waiting.filter(({ call }) => call.outcome !== 'limit_calls').length;

/** Why an error that is no refusal ends the run. */
export function reasonOf(error: unknown): EndReason {
  if (error instanceof TurnLostError) return error.why === 'cancelled' ? 'cancelled' : 'lost';
  if (error instanceof TurnFullError) return 'calls_full';
  const busy =
    error instanceof TenantBusyError ||
    isWriteHeldUp(error) ||
    hostingRefusal(error) !== null ||
    isDbUnavailable(error);
  return busy ? 'busy' : 'error';
}

/** The refusal an error stands for; undefined when it stands for none. Its own text is not given. */
function refusalOf(error: unknown): ToolAnswer | undefined {
  if (error instanceof NotStoredError) return refused(error.output);
  if (error instanceof QueryLimitError) {
    return refusal('query_limit', 'there are too many records for this query: use another filter');
  }
  const output = storeFailure(error);
  if (output === undefined) return undefined;
  const { issues, ...rest } = hiddenAlike(output) as { issues?: Record<string, unknown>[] };
  if (!issues) return refused(rest);
  return refused({ ...rest, issues: issues.map(({ path, code }) => ({ path, code })) });
}

/** Checks the input and runs the tool; throws what is no refusal. */
async function perform(
  ctx: TenantContext,
  run: ToolRun,
  name: string,
  input: unknown,
): Promise<ToolAnswer> {
  const def = toolsOf(ctx).find((offered) => offered.name === name);
  if (!def) return refusal('unknown_tool', `there is no tool "${name}"`);
  try {
    const parsed = await def.input.safeParseAsync(input);
    if (parsed.success) return await def.execute(ctx, parsed.data, run);
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return refusal('invalid_input', 'the input does not match the tool', issues);
  } catch (error) {
    const answer = refusalOf(error);
    if (!answer) throw error;
    return answer;
  }
}

type ReadGrounds = NonNullable<ToolAnswer['grounds']>;

/**
 * Whether the model may have what rests on these records. Once a proposal holds values only what
 * the grounds can take: confirm checks them again, and past their bound they cannot be checked
 * (`pastBound` of `ai/loop.ts`).
 */
export function mayGive(
  run: Pick<ToolRun, 'grounds' | 'holdsValues'>,
  grounds: ReadGrounds,
): boolean {
  if (!run.holdsValues) return true;
  return grounds !== 'overflow' && (grounds.length === 0 || run.grounds.fits(grounds));
}

/** Notes the records behind what the model was given. */
export function noteGiven(collector: GroundsCollector, grounds: ReadGrounds): void {
  if (grounds === 'overflow') collector.markOverflow();
  else collector.add(grounds);
}

/** The answer as the model may have it: neutral, within the bounds, and with grounds that can be kept. */
function settled(run: ToolRun, step: Step, given: ToolAnswer): ToolAnswer {
  const { isError, part, ...rest } = given;
  const output = neutralOutput(given.output);
  // A stored proposal stands whatever comes: its answer is ids and a note, and is never held back.
  if (given.stored) return { ...given, output };
  const bytes = Buffer.byteLength(JSON.stringify(output));
  // Never cut: half a list looks like a whole one.
  if (bytes > TOOL_RESULT_MAX_BYTES || step.bytes + bytes > STEP_RESULTS_MAX_BYTES) {
    return refusal(
      'too_large',
      bytes > TOOL_RESULT_MAX_BYTES
        ? 'the result is too large: ask with a smaller limit or a filter'
        : 'the results of this step are too large together: ask again with a smaller limit or a filter',
    );
  }
  // A refusal gives no data and shows nothing.
  if (isError) return { output, outcome: rest.outcome, isError };
  // Counted again here, where nothing is waited for before the part is kept: calls that ran beside
  // each other all began with the same count, and a registered tool asks nobody.
  if (part && part.kind !== 'page' && componentsOf(run) >= MAX_DISPLAY_PARTS) {
    return refusal('too_many_parts', `at most ${MAX_DISPLAY_PARTS} parts per answer`);
  }
  const grounds = rest.grounds ?? 'overflow';
  if (!mayGive(run, grounds)) return refused(tooManyRecords());
  return { output, outcome: rest.outcome, grounds, ...(part ? { part } : {}) };
}

/** Runs one call; see the head of this file. Null when the run has ended: the model gets no answer. */
async function answerCall(
  ctx: TenantContext,
  run: ToolRun,
  name: string,
  input: unknown,
  step: Step,
): Promise<ToolAnswer | null> {
  if (run.ended) return null;
  let answer: ToolAnswer;
  try {
    const full = step.counts && run.held.row.toolCalls + countedCalls(run) >= TURN_LIMITS.toolCalls;
    const given = full
      ? refusal('limit_calls', 'no tool call is left for this message: answer with what you have')
      : await perform(ctx, run, name, input);
    // The tool, or another one beside it, may have ended the run meanwhile.
    if (run.ended) return null;
    answer = settled(run, step, given);
  } catch (error) {
    run.end(reasonOf(error), error);
    return null;
  }
  const bytes = Buffer.byteLength(JSON.stringify(answer.output));
  step.bytes += bytes;
  run.given.calls += 1;
  run.given.bytes += bytes;
  if (answer.grounds) noteGiven(run.grounds, answer.grounds);
  if (answer.part) run.shown.push(answer.part);
  if (!answer.stored) run.waiting.push({ call: { name, input, outcome: answer.outcome }, answer });
  return answer;
}

/** The tools for one run of the model. */
export function assistantTools(ctx: TenantContext, run: ToolRun): ToolSet {
  // The SDK gives all calls of one step the same array of messages, and those of the next another.
  let of: unknown;
  let step: Step = { bytes: 0, counts: true };
  return Object.fromEntries(
    toolsOf(ctx).map(({ name, description, input: schema }) => [
      name,
      tool({
        description,
        // Without a check of the SDK, whose refusal would be a raw text: `perform` checks.
        inputSchema: jsonSchema<unknown>(z.toJSONSchema(schema, { io: 'input' }) as never),
        execute: async (input, { messages }) => {
          if (messages !== of) [of, step] = [messages, { bytes: 0, counts: true }];
          return (await answerCall(ctx, run, name, input, step))?.output ?? STOPPED_TEXT;
        },
      }),
    ]),
  );
}

/**
 * A `read` entry once more, with the rights of now, in a `ToolRun` of its own of which nothing is
 * written; what would end that run is thrown. The caller notes the grounds (`mayGive`, `noteGiven`).
 * To a tool that asks for the mode the assistant is `read_only`: nothing is saved by a read.
 */
export async function readAgain(
  ctx: TenantContext,
  at: Pick<ToolRun, 'held' | 'clock'>,
  call: TurnCall,
): Promise<ToolAnswer> {
  if (call.outcome !== 'read') throw new TypeError('readAgain: only a read may run again');
  let thrown: unknown;
  const run: ToolRun = {
    held: at.held,
    clock: at.clock,
    deps: { state: async () => ({ mode: 'read_only', featuresOn: true }), text: async () => '' },
    signal: new AbortController().signal,
    ended: null,
    end(reason, error) {
      if (run.ended) return;
      run.ended = reason;
      thrown = error ?? new Error(`the assistant's read ended: ${reason}`);
    },
    waiting: [],
    shown: [],
    given: { calls: 0, bytes: 0 },
    grounds: collectGrounds(),
    holdsValues: false,
  };
  const step: Step = { bytes: 0, counts: false };
  const answer = await answerCall(ctx, run, call.name, call.input, step);
  if (!answer) throw thrown;
  return answer;
}
