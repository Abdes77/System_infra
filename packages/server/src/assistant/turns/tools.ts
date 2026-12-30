// The tools of the assistant (docs/design/part-46.md 4.2, Q46.26; track TAS1): the ones that read or
// show, those that propose a record or the start of a workflow, and the two for any other action
// (`action-tools.ts`).
//
// The reads are the chat's own (`runTool` of `ai/loop.ts`), so what the user may see, and which
// records an answer rests on, is decided in one place for both. The proposals are the chat's too
// (`draftOf` of `ai/actions.ts`), but each is stored at once (`storeInTurn`). A tool never stores one
// itself: it answers what it proposes (`Proposing`), and `proposeInTurn` is the one path for all.
//
// ONE WRAPPER runs every tool (`answerCall`). The SDK would give the model the text of any error a
// tool throws, and then ask it again. So nothing is thrown out of a tool: a refusal becomes a code,
// and everything else ends the run (`ToolRun.end`) and answers a fixed text. What a tool gives is made
// neutral, measured, and its records are noted, before the model gets it.
import { isDbUnavailable, isWriteHeldUp, TenantBusyError } from '@erp/db';
import { QueryLimitError } from '@erp/records';
import { jsonSchema, type ToolSet, tool } from 'ai';
import { z } from 'zod';
import {
  draftOf,
  NOTE,
  type ProposalRequest,
  proposalTools,
  requestOf,
  runProposalTool,
} from '../../ai/actions.ts';
import { givenText } from '../../ai/clip.ts';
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
import type { TenantContext } from '../../middleware/context.ts';
import { hostingRefusal } from '../../middleware/hosting.ts';
import { actionTools } from './action-tools.ts';
import { saveOrPropose } from './autosave.ts';
import { type CallClock, TURN_LIMITS } from './budget.ts';
import type { TurnDeps } from './call.ts';
import { atPoint } from './points.ts';
import { inTurn, NotStoredError, PROPOSALS_PER_TURN, turnProposals } from './proposals.ts';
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
  /**
   * `storeInTurn` has written the call's entry with its proposal: it waits for no further write. Only
   * `proposeInTurn` sets it; from a tool it is dropped.
   */
  stored?: true;
};

/** What a tool of the kind `proposal` answers to have a change proposed. */
export type Proposing = {
  propose: ProposalRequest;
  /** The records whose values the change may hold beyond what the model was given by other tools. */
  read: readonly { typeId: string; id: string }[];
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
  /** How many such proposals are being stored now: a read beside them counts them already. */
  storing?: number;
}

export interface AssistantTool {
  name: string;
  description: string;
  input: z.ZodType;
  /** The tool is there only while the tenant has this feature. */
  feature?: string;
  /** Only a `proposal` may answer `Proposing`; it can also read or refuse. */
  kind: 'read' | 'proposal';
  /** `input` has passed the schema. A refusal is answered with `isError`, or thrown as the store throws it. */
  execute(ctx: TenantContext, input: unknown, run: ToolRun): Promise<ToolAnswer | Proposing>;
}

// ---------- answers ----------

const refusal = (code: string, message: string, issues?: unknown): ToolAnswer => ({
  output: failure(code, message, issues),
  outcome: code,
  isError: true,
});

/** An error output of the chat's tools as an answer: its code is the outcome. */
export const refused = (output: unknown): ToolAnswer => ({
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
 * such function for the results of all tools; `forModel` cleans the same way (`givenText`).
 */
export function neutralOutput(
  value: unknown,
  text: (value: string) => string = givenText,
): unknown {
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

const proposing = (name: ProposingName | 'list_workflows') =>
  proposalTools({ workflows: true })[name] as ReturnType<typeof proposalTools>[string];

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

const NOT_KNOWN = 'not known yet whether it was saved, do not propose it again';
const SAID: Partial<Record<ProposalRow['state'], string>> = {
  proposed: 'proposed: waits for the user',
  confirmed: 'confirmed: saved',
  running: NOT_KNOWN,
  unknown: NOT_KNOWN,
};
/** What the model is told of the state of a proposal that was, or may have been, decided. */
export const saidOf = (state: ProposalRow['state'], code = 'unknown'): string =>
  state === 'failed' ? `failed: ${code}` : (SAID[state] ?? state);

/** `saidOf` for a row that this call tried to save. */
const toldState = ({ state, result }: ProposalRow): string =>
  saidOf(state, result && 'code' in result ? result.code : undefined);

/** Confirm checks again what a proposal rests on, which it cannot do once too much was read. */
const readTooMuch = () =>
  failure(
    'too_many_records',
    'too many records were read to propose a change from them: propose it in a new conversation, where you read only the few records it needs, and tell the user so',
  );

/** The proposals of the turn as they are now, and what the checks of the chat make of this one. */
async function draftedIn(ctx: TenantContext, turnId: string, propose: ProposalRequest) {
  const rows = await turnProposals(ctx.db, ctx.user.id, turnId);
  // A failed one is not answered again: the change may be proposed anew.
  const made = rows
    .filter(({ state }) => state !== 'failed')
    .map((row) => ({ id: row.id, commandId: row.commandId, action: actionOf(row) }));
  const turn = inTurn(ctx, rows);
  return { rows, drafted: await draftOf(ctx, propose, { made, max: PROPOSALS_PER_TURN, turn }) };
}

/**
 * The answer of the first proposal to a change that comes again with the version from before the turn's
 * own save, beside that save or after it: the version is not part of what makes two changes the same
 * (`turnKeyOf`), so it is no conflict. Null when the turn has not begun to save the change; nothing is
 * proposed.
 */
async function repeatOfSaved(
  ctx: TenantContext,
  turnId: string,
  { propose, read }: Proposing,
  { refusal }: { refusal: unknown },
): Promise<ToolAnswer | null> {
  if ((refusal as { error?: string }).error !== 'version_conflict') return null;
  // The two ways to ask for an update; nothing else has a version that a save of the turn moves on.
  const isAction = propose.kind === 'action';
  if (isAction ? propose.procedure !== 'records.update' : propose.kind !== 'update') return null;
  const { typeId, id } = (isAction ? propose.input : propose) as { typeId: string; id: string };
  const record = await ctx.store.get(typeId, id);
  if (!record) return null;
  const { version: expectedVersion } = record;
  const now = (
    isAction
      ? { ...propose, input: { ...propose.input, expectedVersion } }
      : { ...propose, expectedVersion }
  ) as ProposalRequest;
  const { rows, drafted } = await draftedIn(ctx, turnId, now);
  if ('refusal' in drafted || drafted.draft) return null;
  const first = rows.find((row) => row.id === drafted.proposalId) as ProposalRow;
  // While it waits for the user, somebody else changed the record: that is a conflict.
  if (first.state !== 'running' && first.state !== 'confirmed') return null;
  return { ...proposalAnswer(first, NOTE), grounds: [...read, ...drafted.read] };
}

/**
 * The one path of every proposal of a turn: checked as the chat checks it, with a card the user can be
 * shown, and stored at once; `saveOrPropose` says whether the user is asked. The same change is proposed
 * once: a repeat answers the first one.
 */
async function proposeInTurn(
  ctx: TenantContext,
  run: ToolRun,
  call: { name: string; input: unknown },
  wanted: Proposing,
): Promise<ToolAnswer> {
  const { propose, read } = wanted;
  const { turnId } = run.held.lease;
  const { rows, drafted } = await draftedIn(ctx, turnId, propose);
  if ('refusal' in drafted) {
    return (await repeatOfSaved(ctx, turnId, wanted, drafted)) ?? refused(drafted.refusal);
  }
  const { proposalId, draft, dependsOn } = drafted;
  const grounds = [...read, ...drafted.read];
  if (!draft) {
    const first = rows.find(({ id }) => id === proposalId) as ProposalRow;
    return { ...proposalAnswer(first, NOTE), grounds };
  }
  // Confirm checks the grounds again, as in the chat (`runProposal` of `ai/loop.ts`).
  if ((run.holdsValues || run.storing || needsGrounds(draft)) && !run.grounds.fits(grounds)) {
    return refused(readTooMuch());
  }
  run.grounds.add(grounds);
  // A read beside this call that ends before the write does must fit too, or nobody could confirm.
  const held = needsGrounds(draft) ? 1 : 0;
  run.storing = (run.storing ?? 0) + held;
  const { row, created, tried } = await saveOrPropose(ctx, run, call, draft, dependsOn).finally(
    () => {
      run.storing = (run.storing ?? 0) - held;
    },
  );
  const answer = { ...proposalAnswer(row, NOTE), grounds };
  if (tried) answer.output = { ...(answer.output as object), state: toldState(row) };
  return created ? { ...answer, stored: true } : answer;
}

/** A tool of the chat that proposes a change. */
function chatProposal(name: ProposingName): AssistantTool {
  const { description, inputSchema } = proposing(name);
  return {
    name,
    description: name === 'propose_create' ? `${description}${NAMES_LATER}` : description,
    input: inputSchema,
    kind: 'proposal',
    execute: async (_ctx, input) => ({ propose: requestOf(name, input), read: [] }),
  };
}

/** The chat's list of the workflows the user may start; it proposes nothing. */
const listWorkflows = (): AssistantTool => ({
  name: 'list_workflows',
  description: proposing('list_workflows').description,
  input: proposing('list_workflows').inputSchema,
  kind: 'read',
  async execute(ctx, input) {
    const call = { id: 'list_workflows', name: 'list_workflows', input };
    const { result } = await runProposalTool(ctx, call, { made: [], max: 0, workflows: true });
    return { output: result.output, outcome: 'read', grounds: [] };
  },
});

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

let fixed: Record<FixedName, AssistantTool> | undefined;
/**
 * The fixed tools; `ASSISTANT_TOOLS` alone gives their order. Made on first use: the checks of a
 * proposal lead back to this file, so what it imports may not be there yet when it loads.
 */
function fixedTools(): Record<FixedName, AssistantTool> {
  fixed ??= {
    describe_schema: chatRead('describe_schema'),
    list_records: chatRead('list_records'),
    totals: chatRead('totals'),
    show_record: chatShow('show_record'),
    show_table: chatShow('show_table'),
    show_chart: chatShow('show_chart'),
    propose_create: chatProposal('propose_create'),
    propose_update: chatProposal('propose_update'),
    list_workflows: listWorkflows(),
    propose_workflow: chatProposal('propose_workflow'),
    ...actionTools(),
    open_page: openPage,
  };
  return fixed;
}

// ---------- the tools of other tracks ----------

const registered = new Map<string, AssistantTool>();

const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Adds a tool behind the fixed ones, called when a module loads. It throws for a name that is taken
 * and for a tool that the model's provider runs itself (its results would pass no check here). One of
 * the kind `proposal` saves nothing itself: it answers `Proposing`, which goes the way of every
 * proposal. What it hands out stands below `output`, for a `note` at the top level of a result reads
 * as one of the system (`CUT_RULE`).
 */
export function registerAssistantTools(def: AssistantTool): void {
  const { name } = def;
  if (!TOOL_NAME.test(name)) throw new Error('assistant tool: the name is not a tool name');
  if ((ASSISTANT_TOOLS as readonly string[]).includes(name)) {
    throw new Error(`assistant tool "${name}": the name is that of a fixed tool`);
  }
  if (registered.has(name)) throw new Error(`assistant tool "${name}": the name is used twice`);
  // The SDK marks such a tool by `type`, and gives it no `execute`.
  if (typeof def.execute !== 'function' || 'type' in def) {
    throw new Error(`assistant tool "${name}": a tool the provider runs itself is not allowed`);
  }
  registered.set(name, def);
}

/** The tools of this user in the one order: the fixed ones, then the registered ones by name. */
function toolsOf(ctx: TenantContext): AssistantTool[] {
  const names = [...registered.keys()].sort();
  return [
    ...ASSISTANT_TOOLS.map((name) => fixedTools()[name]),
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

/**
 * A read that ran again (`readAgain`) ended its run without an error to throw: `runAction` told only a
 * code. What is a failure of ours was reported there.
 */
export class ReadEndedError extends Error {
  constructor(readonly reason: EndReason) {
    super(`the assistant's read ended: ${reason}`);
    this.name = 'ReadEndedError';
  }
}

/** Why an error that is no refusal ends the run. */
export function reasonOf(error: unknown): EndReason {
  if (error instanceof ReadEndedError) return error.reason;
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
    if (parsed.success) {
      const made = await def.execute(ctx, parsed.data, run);
      if ('propose' in made) {
        if (def.kind !== 'proposal') throw new Error(`assistant tool "${name}" may not propose`);
        return await proposeInTurn(ctx, run, { name, input: parsed.data }, made);
      }
      const { stored: _, ...answer } = made;
      // Below a name of ours, as the output of `use_action`: a `note` in somebody's data is no word of
      // the system (`CUT_RULE`). A refusal is made of our own words.
      if (!registered.has(name) || answer.isError) return answer;
      return { ...answer, output: { output: answer.output } };
    }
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
  run: Pick<ToolRun, 'grounds' | 'holdsValues' | 'storing'>,
  grounds: ReadGrounds,
): boolean {
  if (!run.holdsValues && !run.storing) return true;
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
    if (given.outcome === 'read') await atPoint('read');
    // The tool, or another one beside it, may have ended the run meanwhile.
    if (run.ended) return null;
    // From here to the end nothing is waited for: `settled` counts what was kept so far.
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
 * `actions`: what `runAction` asks of its surroundings (tests).
 */
export async function readAgain(
  ctx: TenantContext,
  at: Pick<ToolRun, 'held' | 'clock'>,
  call: TurnCall,
  actions?: TurnDeps['actions'],
): Promise<ToolAnswer> {
  if (call.outcome !== 'read') throw new TypeError('readAgain: only a read may run again');
  let thrown: unknown;
  const run: ToolRun = {
    held: at.held,
    clock: at.clock,
    deps: {
      state: async () => ({ mode: 'read_only', featuresOn: true }),
      text: async () => '',
      ...(actions && { actions }),
    },
    signal: new AbortController().signal,
    ended: null,
    end(reason, error) {
      if (run.ended) return;
      run.ended = reason;
      thrown = error ?? new ReadEndedError(reason);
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
