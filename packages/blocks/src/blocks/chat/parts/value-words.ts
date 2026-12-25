// A field's value in words, for the table and the card of an answer, and never an id. `FieldValue`
// prints an id where it has no name (a reference, a person, an option, a unit, a company) and
// draws nothing for `multiReference` and `attachment`, so it cannot be used here.
import { text as pickText, useTranslation } from '@erp/i18n';
import type { FieldValue as StoredValue } from '@erp/records/model';
import {
  filesKey,
  filesText,
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  type WidgetField,
} from '../../../fields/format.ts';
import {
  type LoadStatus,
  type MoneyState,
  useLabels,
  useMoney,
  usePeopleNames,
} from '../../../hooks.ts';

export interface ValueWords {
  status: 'pending' | 'ready';
  /** Null when the value cannot be said. */
  text: string | null;
  /** False when the words do not say which (a number of files, a list with an unreadable record). */
  exact: boolean;
}

const said = (text: string): ValueWords => ({ status: 'ready', text, exact: true });
const unsaid: ValueWords = { status: 'ready', text: null, exact: false };
const waiting: ValueWords = { status: 'pending', text: null, exact: false };
const NONE: readonly string[] = [];

const string = (v: unknown): v is string => typeof v === 'string';
const listOf = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter(string))] : []);
const isMoney = (v: unknown): v is { amount: number; currency: string } =>
  typeof v === 'object' &&
  v !== null &&
  'amount' in v &&
  typeof v.amount === 'number' &&
  'currency' in v &&
  typeof v.currency === 'string';

/** The records a value names, when its field says of which type they are. */
function referredIds(field: WidgetField, value: StoredValue | null | undefined): readonly string[] {
  if (field.targetTypeId === undefined) return NONE;
  if (field.type === 'reference') return string(value) && value !== '' ? [value] : NONE;
  return field.type === 'multiReference' ? listOf(value) : NONE;
}

const personId = (field: WidgetField, value: StoredValue | null | undefined): string | null =>
  field.type === 'user' && string(value) && value !== '' ? value : null;

/** What was read to say a value: names of records, of people and of companies. */
interface Sources {
  labelStatus: LoadStatus;
  labels: Readonly<Record<string, string>>;
  names: Readonly<Record<string, string>>;
  money: MoneyState;
}

export function useValueWords(
  field: WidgetField,
  value: StoredValue | null | undefined,
): ValueWords {
  const { t, i18n } = useTranslation('records');
  const referred = referredIds(field, value);
  const { status: labelStatus, labels } = useLabels(field.targetTypeId ?? '', referred);
  const person = personId(field, value);
  const names = usePeopleNames(person === null ? NONE : [person]);
  const money = useMoney();
  return wordsOf(field, value, { labelStatus, labels, names, money }, t, i18n.language);
}

/**
 * As `useValueWords`, for many values of one field with one read of each kind. A totals read has at
 * most 1,000 groups; names of records are asked 200 at a time (`LABEL_IDS_MAX` of the store).
 */
export function useValuesWords(
  field: WidgetField | undefined,
  values: readonly (StoredValue | null | undefined)[],
): ValueWords[] {
  const { t, i18n } = useTranslation('records');
  const target = field?.targetTypeId ?? '';
  const referred = field ? [...new Set(values.flatMap((v) => referredIds(field, v)))] : [];
  const reads = [
    useLabels(target, referred.slice(0, 200)),
    useLabels(target, referred.slice(200, 400)),
    useLabels(target, referred.slice(400, 600)),
    useLabels(target, referred.slice(600, 800)),
    useLabels(target, referred.slice(800, 1000)),
  ];
  const people = field
    ? [...new Set(values.flatMap((v) => personId(field, v) ?? []))]
    : ([] as string[]);
  const names = usePeopleNames(people);
  const money = useMoney();
  if (!field) return [];
  const sources: Sources = {
    labelStatus: reads.some((r) => r.status === 'pending') ? 'pending' : 'success',
    labels: Object.assign({}, ...reads.map((r) => r.labels)),
    names,
    money,
  };
  return values.map((v) => wordsOf(field, v, sources, t, i18n.language));
}

function wordsOf(
  field: WidgetField,
  value: StoredValue | null | undefined,
  { labelStatus, labels, names, money }: Sources,
  t: (key: string) => string,
  lang: string,
): ValueWords {
  const { type } = field;
  const referred = referredIds(field, value);
  const person = personId(field, value);

  if (
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  ) {
    return said(t('chat.parts.empty'));
  }
  const option = (id: unknown): string | null => {
    const label = field.options?.find((o) => o.id === id)?.label;
    return label ? pickText(label, lang) || null : null;
  };
  switch (type) {
    case 'text':
    case 'longText':
    case 'email':
    case 'phone':
    case 'url':
      return string(value) ? said(value) : unsaid;
    case 'number':
      return typeof value === 'number' ? said(formatNumber(value, lang)) : unsaid;
    case 'money':
      return isMoney(value) ? said(formatMoney(value, lang)) : unsaid;
    case 'date':
      return string(value) ? said(formatDate(value, lang)) : unsaid;
    case 'dateTime':
      return string(value) ? said(formatDateTime(value, lang)) : unsaid;
    case 'boolean':
      return typeof value === 'boolean' ? said(t(value ? 'field.yes' : 'field.no')) : unsaid;
    case 'choice': {
      const label = option(value);
      return label === null ? unsaid : said(label);
    }
    case 'multiChoice': {
      const all = Array.isArray(value) ? value.map(option) : [];
      return all.length > 0 && all.every((l) => l !== null) ? said(all.join(', ')) : unsaid;
    }
    case 'reference':
    case 'multiReference': {
      const found = referred.flatMap((id) => (labels[id] ? [labels[id]] : []));
      if (found.length < referred.length && labelStatus === 'pending') return waiting;
      if (found.length === 0) return unsaid;
      if (found.length === referred.length) return said(found.join(', '));
      return {
        status: 'ready',
        text: [...found, t('chat.parts.notAvailable')].join(', '),
        exact: false,
      };
    }
    case 'user': {
      const name = person === null ? undefined : names[person];
      return name ? said(name) : unsaid;
    }
    case 'legalEntity': {
      if (!money.context && money.status === 'loading') return waiting;
      const name = money.context?.entities.find((e) => e.id === value)?.name;
      return name ? said(name) : unsaid;
    }
    case 'orgUnit':
      // Blocks have no names of units yet.
      return unsaid;
    case 'attachment': {
      const count = Array.isArray(value) ? value.length : 0;
      if (count === 0) return unsaid;
      return {
        status: 'ready',
        text: filesText(t(filesKey(count)), count, lang),
        exact: false,
      };
    }
    default: {
      // A new field type does not compile until it has its words.
      const unhandled: never = type;
      void unhandled;
      return unsaid;
    }
  }
}
