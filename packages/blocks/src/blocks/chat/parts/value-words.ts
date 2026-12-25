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
import { useLabels, useMoney, usePeopleNames } from '../../../hooks.ts';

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

export function useValueWords(
  field: WidgetField,
  value: StoredValue | null | undefined,
): ValueWords {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { type } = field;
  const target = field.targetTypeId;
  const referred =
    target === undefined
      ? NONE
      : type === 'reference' && string(value) && value !== ''
        ? [value]
        : type === 'multiReference'
          ? listOf(value)
          : NONE;
  const { status: labelStatus, labels } = useLabels(target ?? '', referred);
  const person = type === 'user' && string(value) && value !== '' ? value : null;
  const names = usePeopleNames(person === null ? NONE : [person]);
  const money = useMoney();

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
