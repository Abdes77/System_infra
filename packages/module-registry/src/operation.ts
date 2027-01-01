// A named act of a module (design part 60, 4.1): the procedure a button runs, what it asks for,
// what it says first and what is read again after it. A page holds only the name.
import { f, MODULE_PATTERN } from '@erp/settings-registry';
import {
  checkFields,
  checkKey,
  checkOneOf,
  type PartField,
  type PartFields,
  type PartValues,
  partName,
  refuse,
  takesMany,
} from './check.ts';
import { PART_NAME_PATTERN } from './names.ts';

/** The question asked before an operation runs, in the operation's own words. */
interface OperationConfirm {
  readonly titleKey: string;
  readonly textKey: string;
  readonly tone?: 'danger';
  /**
   * The person types a text before the button works: the title of the row, or, on an operation
   * without `row`, the operation's label.
   */
  readonly typed?: true;
  /** A view of kind `one` that is given the args and is drawn in the question. */
  readonly preview?: string;
}

/** What the runtime knows besides the args: the row's version and the id of this press. */
interface OperationContext {
  readonly version?: number;
  readonly commandId?: string;
}

interface OperationBase<A extends PartFields> {
  readonly module: string;
  readonly name: string;
  /** The path of the procedure it runs. */
  readonly procedure: string;
  readonly labelKey: string;
  readonly helpKey?: string;
  readonly args: A;
  /** `idArg` takes the id of the row the operation is offered on; `version` sends the row's version. */
  readonly row?: { readonly idArg: string; readonly version?: true };
  /** The arg that takes many ids at once: a list. */
  readonly batchArg?: string;
  /** The input has a member `commandId`. */
  readonly commandId?: true;
  readonly confirm?: OperationConfirm;
  /** Nobody could regret it: never asked first. Not together with `confirm`. */
  readonly quiet?: true;
  /** What is read again afterwards: views by name, and `records:<type key>`. */
  readonly refresh: readonly string[];
  readonly doneKey: string;
  /**
   * What a refusal is told with: `CODE`, `CODE:<issue code>` (of a `VALIDATION`) or `CODE:<reason>` (of a
   * `CONFLICT` and its like) → catalog key, as `problemOf` of `@erp/ui/problem` reads it. The more exact
   * line wins; without a line the general words are said.
   */
  readonly errors?: Readonly<Record<string, string>>;
  readonly result?: 'none' | 'secret' | 'redirect' | 'file' | 'row';
  /** For `redirect` only, and needed there: the exact hosts the answer's address may name. */
  readonly redirectHosts?: readonly string[];
  /** No longer served: a page that names it draws "not available". The name stays taken. */
  readonly retired?: true;
}

/** A declared operation: frozen, with what code adds. */
export interface ModuleOperationSpec<A extends PartFields = PartFields> extends OperationBase<A> {
  /** `<module>.<name>`: how a page names it. */
  readonly fullName: string;
  /** The input of the procedure. Pure. */
  toInput(args: PartValues<A>, context: OperationContext): unknown;
  /** The declaration brings its own `toInput`: a catalogue in JSON cannot hold it and says so. */
  readonly ownInput?: true;
}

// The host name rule of the settings; it lower-cases, so a host must come back as it was.
const HOST = f.text({ format: 'domain', minLength: 1, maxLength: 253 }).schema;
const isHost = (value: unknown) => HOST.safeParse(value).data === value && value !== undefined;

const RECORDS = 'records:';
const isPartName = (value: unknown) => typeof value === 'string' && PART_NAME_PATTERN.test(value);
// The key of a record type has the shape of a settings module's name (a test compares them).
const isRecords = (value: unknown) =>
  typeof value === 'string' &&
  value.startsWith(RECORDS) &&
  MODULE_PATTERN.test(value.slice(RECORDS.length));

function checkConfirm(part: string, confirm: OperationConfirm): OperationConfirm {
  checkKey(part, 'titleKey of confirm', confirm.titleKey);
  checkKey(part, 'textKey of confirm', confirm.textKey);
  checkOneOf(part, 'tone of confirm', confirm.tone, ['danger']);
  checkOneOf(part, 'typed of confirm', confirm.typed, [true]);
  if (confirm.preview !== undefined && !isPartName(confirm.preview)) {
    refuse(`${part}: preview of confirm names "${String(confirm.preview)}", which is not a view.`);
  }
  return Object.freeze({ ...confirm });
}

/** Checks `result` with `redirectHosts`: each needs the other. */
function checkResult(part: string, result: unknown, hosts: readonly string[] | undefined): void {
  checkOneOf(part, 'result', result, ['none', 'secret', 'redirect', 'file', 'row']);
  if (result !== 'redirect') {
    if (hosts !== undefined) refuse(`${part}: redirectHosts needs result "redirect".`);
    return;
  }
  if (hosts === undefined || hosts.length === 0) {
    refuse(`${part}: result "redirect" needs redirectHosts.`);
  }
  for (const host of hosts) {
    if (!isHost(host)) refuse(`${part}: "${String(host)}" is not a plain lower-case host name.`);
  }
}

/** Declares an operation. Throws a `ModulePartError` on a broken rule. */
export function defineOperation<const A extends PartFields>(
  spec: Omit<OperationBase<A>, 'row' | 'batchArg'> & {
    readonly row?: { readonly idArg: NoInfer<keyof A & string>; readonly version?: true };
    readonly batchArg?: NoInfer<keyof A & string>;
    /** Pure. Default: the args as they are, with `version` and `commandId` where declared. */
    toInput?(args: PartValues<A>, context: OperationContext): unknown;
  },
): ModuleOperationSpec<A> {
  const part = partName(spec.module, spec.name);
  if (typeof spec.procedure !== 'string' || spec.procedure.trim() === '') {
    refuse(`${part}: procedure is empty.`);
  }
  checkKey(part, 'labelKey', spec.labelKey);
  if (spec.helpKey !== undefined) checkKey(part, 'helpKey', spec.helpKey);
  checkKey(part, 'doneKey', spec.doneKey);
  for (const [code, key] of Object.entries(spec.errors ?? {})) {
    checkKey(part, `the text of error "${code}"`, key);
  }
  checkOneOf(part, 'commandId', spec.commandId, [true]);
  checkOneOf(part, 'quiet', spec.quiet, [true]);
  checkOneOf(part, 'retired', spec.retired, [true]);

  const args = checkFields(part, 'arg', spec.args);
  const { row, batchArg, confirm, toInput } = spec;
  if (row !== undefined) {
    if (!Object.hasOwn(args, row.idArg)) {
      refuse(`${part}: idArg of row names "${String(row.idArg)}", which is not an arg.`);
    }
    if (takesMany((args[row.idArg] as PartField).field)) {
      refuse(`${part}: idArg of row names "${row.idArg}", which takes many ids and not one.`);
    }
    checkOneOf(part, 'version of row', row.version, [true]);
  }
  if (batchArg !== undefined && !Object.hasOwn(args, batchArg)) {
    refuse(`${part}: batchArg names "${String(batchArg)}", which is not an arg.`);
  }
  if (batchArg !== undefined && !takesMany((args[batchArg] as PartField).field)) {
    refuse(`${part}: batchArg names "${batchArg}", which does not take many ids.`);
  }
  if (toInput !== undefined && typeof toInput !== 'function') {
    refuse(`${part}: toInput must be a function.`);
  }
  if (spec.quiet && confirm !== undefined) refuse(`${part}: quiet and confirm exclude each other.`);
  if (!Array.isArray(spec.refresh)) refuse(`${part}: refresh must be a list.`);
  for (const entry of spec.refresh) {
    if (!isPartName(entry) && !isRecords(entry)) {
      refuse(
        `${part}: refresh names "${String(entry)}", which is neither a view nor records:<type key>.`,
      );
    }
  }
  checkResult(part, spec.result, spec.redirectHosts);

  // What the default `toInput` adds; an arg of that name would be lost without a word.
  const adds = { version: row?.version === true, commandId: spec.commandId === true };
  for (const name of ['version', 'commandId'] as const) {
    if (toInput === undefined && adds[name] && Object.hasOwn(args, name)) {
      refuse(`${part}: the arg "${name}" would be replaced by the ${name} the input gets.`);
    }
  }

  return Object.freeze({
    module: spec.module,
    name: spec.name,
    fullName: part,
    procedure: spec.procedure,
    labelKey: spec.labelKey,
    ...(spec.helpKey !== undefined && { helpKey: spec.helpKey }),
    args,
    toInput:
      toInput ??
      ((values: PartValues<A>, { version, commandId }: OperationContext) => ({
        ...values,
        ...(adds.version && { version }),
        ...(adds.commandId && { commandId }),
      })),
    ...(toInput && { ownInput: true as const }),
    ...(row && { row: Object.freeze({ ...row }) }),
    ...(batchArg !== undefined && { batchArg }),
    ...(spec.commandId && { commandId: spec.commandId }),
    ...(confirm && { confirm: checkConfirm(part, confirm) }),
    ...(spec.quiet && { quiet: spec.quiet }),
    refresh: Object.freeze([...spec.refresh]),
    doneKey: spec.doneKey,
    ...(spec.errors && { errors: Object.freeze({ ...spec.errors }) }),
    ...(spec.result && { result: spec.result }),
    ...(spec.redirectHosts && { redirectHosts: Object.freeze([...spec.redirectHosts]) }),
    ...(spec.retired && { retired: spec.retired }),
  });
}
