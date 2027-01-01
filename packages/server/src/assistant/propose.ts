// What stands before an action the assistant uses or proposes (docs/design/part-46.md D4; track TAS1):
// whether the user may use it at all, the members of its input that only the server makes, and the
// checks of a proposal of it (`checkAction`, called by `proposeChecks` of `../ai/actions.ts` in a turn).
import type { JsonValue } from '@erp/api-contract';
import {
  type ActionRequest,
  type Checked,
  createInput,
  type InTurn,
  noAction,
  proposeChecks,
  requestOf,
  updateInput,
  workflowInput,
} from '../ai/actions.ts';
import { mayHoldCut } from '../ai/clip.ts';
import { failure } from '../ai/parts.ts';
import type { TenantContext } from '../middleware/context.ts';
import { gateProcedure, passesGate } from '../middleware/gate.ts';
import { inputSchemaOf } from './card.ts';
import { ruleOf } from './rules/index.ts';
import {
  contractProcedures,
  type OfferedAction,
  offeredAction,
  outsideAssistant,
  schemaIssues,
} from './run.ts';

type Members = Record<string, unknown>;
const isMembers = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The action of `path`, when the user passes at its gate now; else null, and a caller tells nobody
 * whether it is unknown, never offered or not theirs.
 */
export function allowedAction(ctx: TenantContext, path: string): OfferedAction | null {
  const action = outsideAssistant(ctx) ? null : offeredAction(path);
  return action && passesGate(ctx, action.meta) ? action : null;
}

/** The members of the input of `path` that no model gives: the server makes them. */
export const serverMade = (path: string): readonly string[] =>
  path === 'records.create' ? ['commandId', 'id'] : ['commandId'];

/** The members a proposal of `path` must hold though the contract does not ask for them (`needs`). */
const neededOf = (path: string): Readonly<Record<string, string>> => {
  const rule = ruleOf(path);
  return (rule && 'needs' in rule && rule.needs) || {};
};

/**
 * The schema of the input of `path` as a model is given it: without what the server makes, and with
 * what a proposal needs as required.
 */
export function givenSchema(path: string, schema: JsonValue): JsonValue {
  if (!isMembers(schema)) return schema;
  const made = serverMade(path);
  const { properties, required } = schema;
  const needed = isMembers(properties)
    ? Object.keys(neededOf(path)).filter((name) => Object.hasOwn(properties, name))
    : [];
  // The forms of an input that has more than one.
  const forms = Object.fromEntries(
    ['anyOf', 'oneOf', 'allOf'].flatMap((key) => {
      const all = schema[key];
      return Array.isArray(all) ? [[key, all.map((one) => givenSchema(path, one))]] : [];
    }),
  );
  return {
    ...schema,
    ...forms,
    ...(isMembers(properties) && {
      properties: Object.fromEntries(
        Object.entries(properties).filter(([name]) => !made.includes(name)),
      ),
    }),
    ...((Array.isArray(required) || needed.length > 0) && {
      required: [
        ...(Array.isArray(required) ? required : []).filter((n) => !made.includes(String(n))),
        ...needed,
      ],
    }),
  } as JsonValue;
}

/** Whether the contract names a member `commandId` in the input of `path`. */
function takesCommandId(path: string): boolean {
  const schema = contractProcedures().get(path)?.input;
  return isMembers(schema) && isMembers(schema.properties) && 'commandId' in schema.properties;
}

/** The stored input of an action as it is checked, shown and run: with the proposal's own command id. */
export const inputToRun = (path: string, input: unknown, commandId: string): unknown =>
  isMembers(input) && takesCommandId(path) ? { ...input, commandId } : input;

const refused = (output: unknown): Checked => ({ ok: false, output });

/**
 * The refusal of an input with a member that the server makes; undefined when it has none. The tools
 * leave these out of the schemas a model is given.
 */
export function refusalOfMade(path: string, input: object) {
  const issues = serverMade(path)
    .filter((name) => Object.hasOwn(input, name))
    .map((name) => ({ path: name, code: 'made_by_server' }));
  if (issues.length === 0) return undefined;
  return failure('invalid_input', 'the server makes these members itself: leave them out', issues);
}

/** The refusal of an input without a member that a proposal needs; undefined when it has them all. */
function refusalOfMissing(path: string, input: object) {
  const missing = Object.entries(neededOf(path)).filter(
    ([name]) => (input as Members)[name] === undefined,
  );
  if (missing.length === 0) return undefined;
  const where = missing.map(([name, from]) => `${name} is ${from}`).join('; ');
  const issues = missing.map(([name]) => ({ path: name, code: 'required' }));
  return failure('invalid_input', `the proposal needs more: ${where}`, issues);
}

/** The actions that are a change of another kind: one change is proposed one way, whatever the tool. */
const ofOwnKind = (path: string, input: unknown) => {
  switch (path) {
    case 'records.create':
      return createInput.strict().safeParse(input);
    case 'records.update':
      return updateInput.strict().safeParse(input);
    case 'workflows.start':
      return workflowInput.strict().safeParse(input);
    default:
      return undefined;
  }
};
const TOOL_OF: Readonly<Record<string, string>> = {
  'records.create': 'propose_create',
  'records.update': 'propose_update',
  'workflows.start': 'propose_workflow',
};

/** The open creates of the turn whose record an input names, in a value or as a key. */
function namedUnsaved(input: unknown, { unsaved }: InTurn): string[] {
  const found = new Set<string>();
  const look = (text: string) => {
    const waiting = unsaved.get(text.trim().toLowerCase());
    if (waiting) found.add(waiting.proposalId);
  };
  const walk = (value: unknown): void => {
    if (typeof value === 'string') look(value);
    if (typeof value !== 'object' || value === null) return;
    for (const [key, each] of Object.entries(value)) {
      look(key);
      walk(each);
    }
  };
  walk(input);
  return [...found];
}

const NOT_ITS_INPUT = 'the input does not match the schema of the action (find_actions gives it)';

/**
 * Whether the user could use an action of the assistant's list with this input now: it is theirs, its
 * gate lets it pass, and the contract takes the input. What is right for its own rules only its run
 * says; what the input names, the card (`InTurn.card`).
 */
export async function checkAction(
  ctx: TenantContext,
  { procedure, input }: ActionRequest,
  turn: InTurn,
  commandId: string,
): Promise<Checked> {
  const action = allowedAction(ctx, procedure);
  // A read is run, never proposed.
  if (action === null || action.rule.class === 'read') return refused(noAction());
  const made = refusalOfMade(procedure, input);
  if (made) return refused(made);
  const missing = refusalOfMissing(procedure, input);
  if (missing) return refused(missing);

  const own = ofOwnKind(procedure, input);
  if (own?.success) {
    return proposeChecks(ctx, requestOf(TOOL_OF[procedure] as string, own.data), turn, commandId);
  }
  if (own) {
    return refused(failure('invalid_input', NOT_ITS_INPUT, schemaIssues(own.error.issues)));
  }

  if (mayHoldCut(input)) {
    const message =
      'a text looks like one the tools cut: never send that back. If you wrote it, leave the sign "…" out';
    return refused(failure('cut_value', message));
  }
  const gate = await gateProcedure({ ...ctx }, action.meta);
  if (gate) {
    const hidden = gate.code === 'NOT_FOUND' || gate.code === 'FORBIDDEN';
    return refused(hidden ? noAction() : failure(gate.code, 'the action is refused now'));
  }
  const full = inputToRun(procedure, input, commandId);
  const { issues } = ((await inputSchemaOf(procedure)?.['~standard'].validate(full)) ?? {}) as {
    issues?: Parameters<typeof schemaIssues>[0];
  };
  if (issues) return refused(failure('invalid_input', NOT_ITS_INPUT, schemaIssues(issues)));
  const dependsOn = namedUnsaved(input, turn);
  return { ok: true, action: { kind: 'action', procedure, input }, read: [], dependsOn };
}
