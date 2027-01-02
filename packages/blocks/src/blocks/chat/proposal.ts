// What the card of a proposed change shows, decided without React: which record or workflow, the
// lines of the fields, and whether the card says all that Confirm would do. No right is computed
// here: the server decides again when it is confirmed.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText } from '@erp/i18n';
import type { RecordRow, FieldValue as StoredValue } from '@erp/records/model';
import type { WidgetField } from '../../fields/format.ts';
import type { AskPart } from '../../hooks.ts';
import type { ValueWords } from './parts/value-words.ts';

export type ProposalPart = Extract<AskPart, { kind: 'proposal' }>;

/** What was read to say the proposal in words. */
export interface CardWords {
  lang: string;
  /** The label of the record the part names; null while or when it is not known. */
  label: string | null;
  /** The words of the proposed values, by field id (the answers of `useValueWords`). */
  proposed: ReadonlyMap<string, ValueWords>;
}

export interface CardLine {
  fieldId: string;
  field: WidgetField;
  name: string;
  /** The record's value now; absent where the state does not show it or the record was not read. */
  now?: { value: StoredValue | null };
  proposed: StoredValue | null;
  /** The value now equals the proposed one. */
  same: boolean;
}

export interface ProposalCardContent {
  /** A key under `records:chat.` and the name it takes, if any; a null name is not available. */
  title: { key: string; name?: string | null };
  chip?: { typeId: string; id: string };
  /** The name of the record; null while or when it is not known. */
  label: string | null;
  lines: CardLine[];
  /** Keys under `records:chat.`. */
  notes: string[];
  complete: boolean;
}

/** What is said only once all that can be read was read. */
export const INCOMPLETE_KEYS: readonly string[] = [
  'proposal.incomplete',
  'proposal.begunIncomplete',
];

/** Whether a proposal can still be confirmed. */
export const isOpen = (part: ProposalPart): boolean => part.state === 'proposed';

/** Whether the card stands the value now beside the proposed one. */
export const showsNow = (part: ProposalPart): boolean =>
  part.action === 'update' &&
  (isOpen(part) || (part.state === 'failed' && part.code === 'conflict'));

/** The reason of a failed proposal, by the code the server stored; any other has the last one. */
const REASONS: Readonly<Record<string, string>> = {
  conflict: 'proposal.error.conflict',
  forbidden: 'proposal.error.forbidden',
  not_found: 'proposal.error.forbidden',
  invalid: 'proposal.error.invalid',
  limit_runs: 'proposal.error.limit',
  quota: 'proposal.error.limit',
  command_used: 'proposal.error.failed',
};
/** The catalog key (under `records:chat.`) of why a proposal failed. */
export const reasonKey = (code = ''): string =>
  (Object.hasOwn(REASONS, code) ? REASONS[code] : undefined) ?? 'proposal.error.failed';

/** Why a card that does not say all has no Confirm. Of a begun one nobody is told to ask again. */
const incompleteKey = (part: ProposalPart): string =>
  part.begun ? 'proposal.begunIncomplete' : 'proposal.incomplete';

const isEmptyValue = (v: unknown): boolean =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

export function sameValue(a: unknown, b: unknown): boolean {
  if (isEmptyValue(a) || isEmptyValue(b)) return isEmptyValue(a) && isEmptyValue(b);
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length && keys.every((k) => sameValue(left[k], right[k]))
  );
}

const inWords = (words: ValueWords | undefined): boolean =>
  words?.status === 'ready' && words.text !== null && words.exact;

export function cardOf(
  part: ProposalPart,
  type: ResolvedRecordType | undefined,
  row: RecordRow | null,
  words: CardWords,
): ProposalCardContent {
  const chip =
    part.recordId === undefined ? undefined : { typeId: part.typeId ?? '', id: part.recordId };
  const open = isOpen(part);
  const named = words.label !== null;
  // One of a turn of the assistant is confirmed by the card the server drew, which is not drawn here.
  const ofTurn = part.card !== undefined;

  // The part of any other action says no more than its state.
  if (part.action === 'action') {
    return {
      title: { key: 'proposal.action' },
      label: null,
      lines: [],
      notes: open ? [incompleteKey(part)] : [],
      complete: false,
    };
  }

  if (part.action === 'workflow') {
    const name = part.workflowName || null;
    const complete = !ofTurn && name !== null && (part.recordId === undefined || named);
    return {
      title: { key: 'proposal.workflow', name },
      ...(chip ? { chip } : {}),
      label: words.label,
      lines: [],
      notes: open && !complete ? [incompleteKey(part)] : [],
      complete,
    };
  }

  const values = Object.entries(part.values ?? {});
  const lines: CardLine[] = [];
  for (const [fieldId, value] of values) {
    const field = type?.fields.find((f) => f.id === fieldId);
    if (!field) continue;
    const proposed = (value ?? null) as StoredValue | null;
    const now =
      showsNow(part) && row ? { value: (row.values[fieldId] ?? null) as StoredValue | null } : null;
    lines.push({
      fieldId,
      field,
      name: pickText(field.name, words.lang),
      proposed,
      ...(now ? { now } : {}),
      same: now !== null && sameValue(now.value, proposed),
    });
  }
  const complete =
    !ofTurn &&
    type !== undefined &&
    values.length > 0 &&
    lines.length === values.length &&
    lines.every((l) => inWords(words.proposed.get(l.fieldId))) &&
    (part.action === 'create' || (part.recordId !== undefined && row !== null && named));
  const notes: string[] = [];
  // Said without saying which.
  if (lines.length < values.length) notes.push('parts.notAvailable');
  if (open && part.action === 'create') notes.push('proposal.defaults');
  if (open && !complete) notes.push(incompleteKey(part));
  return {
    title: { key: `proposal.${part.action}`, name: type ? pickText(type.name, words.lang) : null },
    ...(chip ? { chip } : {}),
    label: words.label,
    lines,
    notes,
    complete,
  };
}
