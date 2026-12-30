// What a checklist document is and how answers are judged (design part 50, 4.1; autobuild/SPEC.md
// Q50.101, Q50.105, Q50.123). Pure: the browser and the server run these same functions, so there is
// no `node:` module, no clock and no hash here.
import type { LocalizedText } from '@erp/i18n/text';
import { canonicalJson } from '@erp/workflow/canonical';
import { z } from 'zod';

export type { LocalizedText };

export type ItemKind = 'check' | 'choice' | 'number' | 'text' | 'date' | 'photo';
export interface ChecklistDoc {
  format: 1;
  sections: ChecklistSection[];
}
export interface ChecklistSection {
  key: string;
  label: LocalizedText;
  items: ChecklistItem[];
}
export interface ChecklistItem {
  key: string;
  kind: ItemKind;
  label: LocalizedText;
  help: LocalizedText | null;
  required: boolean;
  options?: { key: string; label: LocalizedText }[];
  number?: {
    min: string | null;
    max: string | null;
    decimals: 0 | 1 | 2 | 3;
    measure: LocalizedText | null;
  };
  /** The number is also the unit's reading (`addUnitReading`). */
  reading?: 'usage';
  photos?: { least: number; most: number };
  photoWhen?: ('remark' | 'fail')[];
  noteWhen?: ('remark' | 'fail')[];
  /** Default true: "not applicable" with a note finishes the item, whatever its kind. */
  mayNotApply?: boolean;
}

/** Design part 50, section 12: what concerns checklists. Numbers per company are limit keys. */
export const CHECKLIST_LIMITS = Object.freeze({
  templateSections: 30,
  sectionItems: 60,
  templateItems: 300,
  /** Of the canonical text of the document, in UTF-8. */
  templateBytes: 200 * 1024,
  templatesPerCompany: 200,
  choiceOptionsLeast: 2,
  choiceOptions: 30,
  itemPhotos: 20,
  checklistPhotos: 300,
  /** Characters (code points). */
  textChars: 4000,
  noteChars: 2000,
  saveBytes: 256 * 1024,
  saveAnswers: 100,
  savePhotos: 100,
  /** Records one checklist hangs on. */
  subjects: 10,
  /** Records of one start. */
  startRecords: 200,
});

// ---------- the schema of a document ----------

/** As `localizedTextSchema` of @erp/config: `en` is always there, 1 to 200 characters each. */
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const LABEL_MAX = 200;
const label = z
  .record(z.string(), z.string())
  .refine(
    (t) =>
      Object.hasOwn(t, 'en') &&
      Object.entries(t).every(
        ([lang, text]) => LANGUAGE.test(lang) && text !== '' && [...text].length <= LABEL_MAX,
      ),
  );

/** The key of a section, an item or an option (the pattern of configuration keys). */
const key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);

// A decimal number as text: no exponent, no leading zeros, at most 15 whole digits.
const DECIMAL = /^(-?)(0|[1-9]\d{0,14})(?:\.(\d{1,20}))?$/;

/** The digits after the point without trailing zeros, and the value in thousandths. */
function readDecimal(text: string): { places: number; thousandths: bigint } | null {
  const parts = DECIMAL.exec(text);
  if (!parts) return null;
  const [, sign = '', whole = '', fraction = ''] = parts;
  const digits = fraction.replace(/0+$/, '');
  // More than three places never passes a limit of decimals, so their value is not needed.
  const value = BigInt(whole + digits.slice(0, 3).padEnd(3, '0'));
  return { places: digits.length, thousandths: sign === '-' ? -value : value };
}

const bound = z.string().nullable();
const notFine = z.array(z.enum(['remark', 'fail'])).max(2);
const count = z.number().int().min(0).max(CHECKLIST_LIMITS.itemPhotos);

const item = z.strictObject({
  key,
  kind: z.enum(['check', 'choice', 'number', 'text', 'date', 'photo']),
  label,
  help: label.nullable(),
  required: z.boolean(),
  options: z
    .array(z.strictObject({ key, label }))
    .min(CHECKLIST_LIMITS.choiceOptionsLeast)
    .max(CHECKLIST_LIMITS.choiceOptions)
    .optional(),
  number: z
    .strictObject({
      min: bound,
      max: bound,
      decimals: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
      measure: label.nullable(),
    })
    .optional(),
  reading: z.literal('usage').optional(),
  photos: z.strictObject({ least: count, most: count }).optional(),
  photoWhen: notFine.optional(),
  noteWhen: notFine.optional(),
  mayNotApply: z.boolean().optional(),
});

const section = z.strictObject({
  key,
  label,
  items: z.array(item).min(1).max(CHECKLIST_LIMITS.sectionItems),
});

type Path = (string | number)[];
type Report = (path: Path, code: string) => void;

function checkUnique(list: { key: string }[], path: Path, report: Report): void {
  const seen = new Set<string>();
  list.forEach((entry, i) => {
    if (seen.has(entry.key)) report([...path, i, 'key'], 'duplicate_key');
    seen.add(entry.key);
  });
}

/** What the members of an item say about each other. */
function checkItem(it: z.infer<typeof item>, path: Path, report: Report): void {
  const only = (member: keyof typeof it, kind: ItemKind) => {
    if (it[member] !== undefined && it.kind !== kind) report([...path, member], 'not_for_kind');
  };
  only('options', 'choice');
  only('number', 'number');
  only('reading', 'number');
  only('photoWhen', 'check');
  only('noteWhen', 'check');
  if (it.kind === 'choice' && !it.options) report([...path, 'options'], 'needed');
  if (it.kind === 'number' && !it.number) report([...path, 'number'], 'needed');
  if (it.options) checkUnique(it.options, [...path, 'options'], report);
  for (const member of ['photoWhen', 'noteWhen'] as const) {
    const states = it[member];
    if (states && new Set(states).size !== states.length) report([...path, member], 'duplicate');
  }
  if (it.photos && it.photos.least > it.photos.most) {
    report([...path, 'photos', 'least'], 'above_most');
  }
  // An item that asks for a photo must allow one.
  const asks = it.kind === 'photo' || (it.photoWhen?.length ?? 0) > 0;
  if (asks && it.photos?.most === 0) report([...path, 'photos', 'most'], 'no_photo_allowed');
  if (it.number) {
    const { min, max, decimals } = it.number;
    const read = (member: 'min' | 'max', text: string | null) => {
      if (text === null) return null;
      const value = readDecimal(text);
      if (!value) report([...path, 'number', member], 'invalid_number');
      else if (value.places > decimals) report([...path, 'number', member], 'too_many_decimals');
      return value;
    };
    const low = read('min', min);
    const high = read('max', max);
    if (low && high && low.thousandths > high.thousandths) {
      report([...path, 'number', 'min'], 'above_max');
    }
  }
}

export const checklistDocSchema: z.ZodType<ChecklistDoc> = z
  .strictObject({
    format: z.literal(1),
    sections: z.array(section).min(1).max(CHECKLIST_LIMITS.templateSections),
  })
  .superRefine((doc, ctx) => {
    const report: Report = (path, code) => ctx.addIssue({ code: 'custom', path, params: { code } });
    checkUnique(doc.sections, ['sections'], report);
    const itemKeys = new Set<string>();
    let items = 0;
    doc.sections.forEach((s, i) => {
      s.items.forEach((it, j) => {
        const path = ['sections', i, 'items', j];
        items += 1;
        // Item keys are one space for the whole document: answers name an item by its key alone.
        if (itemKeys.has(it.key)) report([...path, 'key'], 'duplicate_key');
        itemKeys.add(it.key);
        checkItem(it, path, report);
      });
    });
    if (items > CHECKLIST_LIMITS.templateItems) report(['sections'], 'too_many_items');
    else if (new TextEncoder().encode(canonicalJson(doc)).length > CHECKLIST_LIMITS.templateBytes) {
      report([], 'too_large');
    }
  });

/** Where and what is wrong. Never a message and never a value, so that it may go into a log. */
export interface Issue {
  path: string;
  code: string;
}

export class ChecklistDocError extends Error {
  readonly issues: Issue[];

  constructor(issues: Issue[]) {
    super('checklist_doc_invalid');
    this.name = 'ChecklistDocError';
    this.issues = issues;
  }
}

const LANGUAGE_MAPS: readonly PropertyKey[] = ['label', 'help', 'measure'];

/** The place of an issue, at most down to a language map: the members of a map are typed by a person. */
function placeOf(path: readonly PropertyKey[]): string {
  const map = path.findIndex((part) => LANGUAGE_MAPS.includes(part));
  return (map === -1 ? path : path.slice(0, map + 1)).map(String).join('.');
}

/** The document that `input` holds, or `ChecklistDocError`. */
export function parseChecklistDoc(input: unknown): ChecklistDoc {
  const result = checklistDocSchema.safeParse(input);
  if (result.success) return result.data;
  throw new ChecklistDocError(
    result.error.issues.map((issue) => ({
      path: placeOf(issue.path),
      code: (issue.code === 'custom' && (issue.params?.code as string)) || issue.code,
    })),
  );
}

/** The text of which S03 makes the SHA-256: one text per document whatever its member order. */
export function checklistSha256Input(doc: ChecklistDoc): string {
  return canonicalJson(doc);
}

// ---------- answers ----------

export type AnswerState = 'ok' | 'remark' | 'fail' | 'not_applicable';
/** The key of an option, a decimal number, a text or a day `YYYY-MM-DD`: numbers travel as text. */
export type AnswerValue = string;
export interface Answer {
  state: AnswerState | null;
  value: AnswerValue | null;
  note: string | null;
}

const isBlank = (text: string | null | undefined) => !text || text.trim() === '';
const tooLong = (text: string, max: number) => text.length > max && [...text].length > max;
const day = z.iso.date();

/** The code of what is wrong with `value` for this item, `null` when it fits. */
function valueCode(it: ChecklistItem, value: unknown): string | null {
  if (it.kind === 'check' || it.kind === 'photo') return 'value_not_allowed';
  if (typeof value !== 'string') return 'invalid_type';
  if (isBlank(value)) return 'empty';
  switch (it.kind) {
    case 'choice':
      return it.options?.some((o) => o.key === value) ? null : 'unknown_option';
    case 'text':
      return tooLong(value, CHECKLIST_LIMITS.textChars) ? 'too_long' : null;
    case 'date':
      return day.safeParse(value).success ? null : 'invalid_date';
    case 'number': {
      const read = readDecimal(value);
      if (!read) return 'invalid_number';
      if (read.places > (it.number?.decimals ?? 0)) return 'too_many_decimals';
      const min = it.number?.min == null ? null : readDecimal(it.number.min);
      const max = it.number?.max == null ? null : readDecimal(it.number.max);
      if (min && read.thousandths < min.thousandths) return 'too_small';
      if (max && read.thousandths > max.thousandths) return 'too_big';
      return null;
    }
  }
}

/** What is wrong with an answer to this item; empty when it may be stored. */
export function checkAnswer(item: ChecklistItem, answer: Answer): Issue[] {
  const issues: Issue[] = [];
  const report = (path: keyof Answer, code: string) => issues.push({ path, code });
  const { state, value, note } = answer;
  if (state === 'not_applicable') {
    if (item.mayNotApply === false) report('state', 'may_not_apply');
    else if (typeof note !== 'string' || isBlank(note)) report('note', 'note_needed');
    if (value !== null) report('value', 'value_not_allowed');
  } else {
    if (state !== null) {
      if (!['ok', 'remark', 'fail'].includes(state)) report('state', 'invalid_value');
      else if (item.kind !== 'check') report('state', 'not_for_kind');
    }
    if (value !== null) {
      const code = valueCode(item, value);
      if (code) report('value', code);
    }
  }
  if (note !== null) {
    if (typeof note !== 'string') report('note', 'invalid_type');
    else if (tooLong(note, CHECKLIST_LIMITS.noteChars)) report('note', 'too_long');
  }
  return issues;
}

// ---------- what is missing ----------

/** The states of a file's scan (`fileStatusSchema` of the API contract). */
export type PhotoScan = 'uploading' | 'scanning' | 'clean' | 'infected' | 'failed';
export interface ChecklistPhoto {
  itemKey: string;
  /** The reason it was set aside; `null` while it is not. */
  setAside: string | null;
  scan: PhotoScan;
}
/** The stored answer of an item; `rival` while a second answer waits to be chosen or left. */
export interface ItemAnswer extends Answer {
  itemKey: string;
  rival?: boolean;
}
export interface Missing {
  itemKey: string;
  missing: 'answer' | 'note' | 'photo' | 'two_answers';
}

/**
 * What still stands between the checklist and "complete", in the order of the document.
 * `photos` are all photos of the checklist, unfiltered. With `photosPossible: false` (no file
 * store, or attachments off) photos ask for nothing (Q50.123).
 *
 * The least number of photos of an item holds when the item is required or has been begun (answered,
 * or with a photo). A required photo item asks for at least one.
 */
export function incomplete(
  doc: ChecklistDoc,
  answers: readonly ItemAnswer[],
  photos: readonly ChecklistPhoto[],
  { photosPossible }: { photosPossible: boolean },
): Missing[] {
  const byItem = new Map(answers.map((a) => [a.itemKey, a]));
  const counting = new Map<string, number>();
  for (const photo of photos) {
    if (photo.setAside !== null || photo.scan === 'infected' || photo.scan === 'failed') continue;
    counting.set(photo.itemKey, (counting.get(photo.itemKey) ?? 0) + 1);
  }
  const out: Missing[] = [];
  for (const it of doc.sections.flatMap((s) => s.items)) {
    const answer = byItem.get(it.key);
    const add = (missing: Missing['missing']) => out.push({ itemKey: it.key, missing });
    if (answer?.rival) add('two_answers');
    const state = answer?.state ?? null;
    if (state === 'not_applicable' && it.mayNotApply !== false) {
      if (isBlank(answer?.note)) add('note');
      continue;
    }
    const answered =
      it.kind === 'check'
        ? state !== null && state !== 'not_applicable'
        : it.kind !== 'photo' && !isBlank(answer?.value);
    const fine = state !== 'remark' && state !== 'fail';
    if (it.kind !== 'photo' && it.required && !answered) add('answer');
    if (!fine && it.noteWhen?.includes(state) && isBlank(answer?.note)) add('note');
    if (!photosPossible) continue;
    const have = counting.get(it.key) ?? 0;
    let need = it.required || answered || have > 0 ? (it.photos?.least ?? 0) : 0;
    const asked = (it.kind === 'photo' && it.required) || (!fine && it.photoWhen?.includes(state));
    if (asked) need = Math.max(need, 1);
    if (have < need) add('photo');
  }
  return out;
}

// ---------- keys across versions ----------

type Option = NonNullable<ChecklistItem['options']>[number];

/** Same labels, after trimming, in every language both have, and at least one language in common. */
function sameMeaning(a: Option, b: Option): boolean {
  const shared = Object.keys(a.label).filter((lang) => Object.hasOwn(b.label, lang));
  return (
    shared.length > 0 && shared.every((lang) => a.label[lang]?.trim() === b.label[lang]?.trim())
  );
}

/**
 * Whether the keys of `next` that `old` knows still mean what they meant (Q50.101): an item keeps
 * its kind (its label may be reworded), an option of an item keeps its labels. Publishing asks this
 * against every published version, so a removed option key never returns with another meaning.
 * Paths name the place in `next`.
 */
export function sameKeys(old: ChecklistDoc, next: ChecklistDoc): Issue[] {
  const before = new Map(old.sections.flatMap((s) => s.items).map((it) => [it.key, it]));
  const issues: Issue[] = [];
  next.sections.forEach((s, i) => {
    s.items.forEach((it, j) => {
      const was = before.get(it.key);
      if (!was) return;
      const path = `sections.${i}.items.${j}`;
      if (was.kind !== it.kind) {
        issues.push({ path: `${path}.kind`, code: 'kind_changed' });
        return;
      }
      it.options?.forEach((option, k) => {
        const earlier = was.options?.find((o) => o.key === option.key);
        if (earlier && !sameMeaning(earlier, option)) {
          issues.push({ path: `${path}.options.${k}.key`, code: 'option_reused' });
        }
      });
    });
  });
  return issues;
}
