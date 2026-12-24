// The one line an inner print block stands for on the builder's canvas (QU10.5): the block's name,
// and after it what it prints. A field or a type that is not among `recordTypes` (the person may
// not see it) leaves the name alone: nothing names it, counts it or hints at it, and no label that
// the template gave it either.
import type { ResolvedRecordType } from '@erp/config';
import { getI18n, type LocalizedText, text } from '@erp/i18n';
import {
  type BarcodeSettings,
  type ColumnsSettings,
  type FieldSettings,
  type FieldsSettings,
  type ImageSettings,
  type LinesSettings,
  type PageNumberSettings,
  type SpacerSettings,
  type TextSettings,
  type TotalsSettings,
  textSegments,
  type ValueSettings,
} from '@erp/print/blocks/settings';

/** The longest text quoted in a line. */
const QUOTED_MAX = 80;

const quoted = (value: string): string => {
  const line = value.replace(/\s+/g, ' ').trim();
  const chars = [...line];
  return chars.length > QUOTED_MAX ? `${chars.slice(0, QUOTED_MAX).join('')}…` : line;
};

/** The name of the block type, as the list of blocks has it. */
function blockName(type: string, lang: string): string {
  return getI18n().getFixedT(lang, 'builder')(`pages.block.${type}`, { defaultValue: type });
}

/** `detail` of one block, or nothing when it may not or need not be said. */
function detailOf(
  type: string,
  settings: unknown,
  recordTypes: readonly ResolvedRecordType[],
  lang: string,
): string {
  const t = getI18n().getFixedT(lang, 'print');
  const field = (id: string): string | null => {
    for (const recordType of recordTypes) {
      const found = recordType.fields.find((f) => f.id === id);
      if (found) return text(found.name, lang);
    }
    return null;
  };
  /** A field, or one reached through references: every step is seen, or nothing is said. */
  const path = (of: { fieldId: string; via?: string[] | undefined }): string | null => {
    const names = [...(of.via ?? []), of.fieldId].map(field);
    return names.includes(null) ? null : names.join(' / ');
  };
  const own = (label: LocalizedText | undefined) => quoted(text(label, lang));
  /** A text with its formulas cut out: a formula names fields. */
  const written = (value: LocalizedText) =>
    quoted(
      textSegments(text(value, lang))
        .map((s) => ('text' in s ? s.text : '…'))
        .join(''),
    );

  switch (type) {
    case 'print.text':
      return written((settings as TextSettings).text);
    case 'print.field':
      return path(settings as FieldSettings) ?? '';
    case 'print.value':
      return own((settings as ValueSettings).label);
    case 'print.fields':
      return (settings as FieldsSettings).fields
        .map(path)
        .filter((name) => name !== null)
        .join(', ');
    case 'print.lines': {
      const { typeId } = settings as LinesSettings;
      const lines = recordTypes.find((r) => r.id === typeId);
      return lines ? text(lines.name, lang) : '';
    }
    case 'print.totals':
      return (settings as TotalsSettings).rows
        .map((row) => {
          if (row.fieldId === undefined) return own(row.label);
          const name = field(row.fieldId);
          return name === null ? '' : own(row.label) || name;
        })
        .filter((name) => name !== '')
        .join(', ');
    case 'print.image': {
      const { source } = settings as ImageSettings;
      return source.kind === 'logo' ? t('part.logo') : (field(source.fieldId) ?? '');
    }
    case 'print.barcode': {
      const { format, source } = settings as BarcodeSettings;
      const kind = t(`part.${format}`);
      if ('text' in source) return `${kind}, ${quoted(source.text)}`;
      if (!('fieldId' in source)) return kind;
      const name = field(source.fieldId);
      return name === null ? '' : `${kind}, ${name}`;
    }
    case 'print.columns':
      return (settings as ColumnsSettings).widths.join(' : ');
    case 'print.spacer':
      return t('part.mm', { mm: (settings as SpacerSettings).mm });
    case 'print.pageNumber':
      return own((settings as PageNumberSettings).text);
    default:
      return '';
  }
}

/** The line of one inner print block: "Field: Amount", or its name alone. */
export function summary(
  type: string,
  settings: unknown,
  recordTypes: readonly ResolvedRecordType[],
  lang: string,
): string {
  const name = blockName(type, lang);
  const detail = detailOf(type, settings, recordTypes, lang);
  if (detail === '') return name;
  return getI18n().getFixedT(lang, 'print')('part.line', {
    name,
    detail,
    interpolation: { escapeValue: false },
  });
}
