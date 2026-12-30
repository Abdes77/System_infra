// The words of `/catalogue`: numbers, countries, and the value of a change before and after it. What
// this page does not know (a kind of a later track, a value of another form) is shown as it came,
// as text. No React and no API here.
import type { FinderCatalogueRelease, FinderChangeEntry } from '@erp/api-contract-admin';
import type { useTranslation } from '@erp/i18n';

export type Translate = ReturnType<typeof useTranslation<'admin'>>['t'];

/** The bounds of every reason of this page, as the server counts them: characters, not halves. */
export const REASON = { min: 3, max: 500 } as const;
export const lengthOf = (text: string): number => [...text].length;

/** The reason that every question of this page asks for. */
export const reasonRule = (t: Translate) => ({
  label: t('catalogue.reason.label'),
  ...REASON,
  refuse: (why: string) =>
    why !== '' && lengthOf(why) < REASON.min
      ? t('care.tooShort', { count: REASON.min })
      : undefined,
});

/** A figure; one that nobody counted is never drawn as 0. */
export const figureWords = (value: number | null, language: string, t: Translate): string =>
  value === null ? t('catalogue.notCounted') : new Intl.NumberFormat(language).format(value);

export const sizeWords = (bytes: number | null, language: string, t: Translate): string =>
  bytes === null
    ? t('catalogue.notCounted')
    : new Intl.NumberFormat(language, {
        style: 'unit',
        unit: 'megabyte',
        maximumSignificantDigits: 3,
      }).format(bytes / 1_000_000);

/** "Germany (DE)"; a code that names no country stays the code. */
export function countryWords(code: string, language: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return code;
  const name = new Intl.DisplayNames(language, { type: 'region', fallback: 'none' }).of(code);
  return name ? `${name} (${code})` : code;
}

/** Why a release cannot be put into use, as a key of `catalogue.releases.why`; null when it can. */
export function whyNot({ state, filesRemoved }: FinderCatalogueRelease) {
  if (state === 'active') return 'active';
  if (filesRemoved) return 'filesRemoved';
  return state === 'importing' ? 'importing' : null;
}

/** Which business a row of the list names. */
export interface PlaceIds {
  placeId: string | null;
  source: string | null;
  recordId: string | null;
}

export const placeWords = ({ placeId, source, recordId }: PlaceIds, t: Translate): string =>
  [
    ...(placeId === null ? [] : [t('catalogue.value.place', { id: placeId })]),
    ...(source === null || recordId === null
      ? []
      : [t('catalogue.value.record', { source, id: recordId })]),
  ].join('; ');

const releaseOf = (value: unknown): string | null => {
  const release = (value as { release?: unknown } | null)?.release;
  return typeof release === 'string' ? release : null;
};

const isId = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

function placeOf(value: unknown): PlaceIds | null {
  const { placeId, source, recordId } = (value ?? {}) as Record<string, unknown>;
  if (!isId(placeId) || !isId(source) || !isId(recordId)) return null;
  if ((source === null) !== (recordId === null)) return null;
  return placeId === null && source === null ? null : { placeId, source, recordId };
}

const KNOWN = ['catalogue', 'removal'];

export const kindWords = (kind: string, t: Translate): string =>
  KNOWN.includes(kind) ? t(`catalogue.changes.kind.${kind}`) : kind;

const asItCame = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** The value of a change before or after it. */
export function valueWords(kind: string, value: unknown, t: Translate): string {
  if (value === null || value === undefined) {
    return t(KNOWN.includes(kind) ? `catalogue.value.none.${kind}` : 'catalogue.value.none.other');
  }
  if (kind === 'catalogue') return releaseOf(value) ?? asItCame(value);
  if (kind === 'removal') {
    const place = placeOf(value);
    return place ? placeWords(place, t) : asItCame(value);
  }
  return asItCame(value);
}

/** What will be true once `change` is undone, as sentences. */
export function afterUndo(
  { kind, before, after }: Pick<FinderChangeEntry, 'kind' | 'before' | 'after'>,
  t: Translate,
): string[] {
  if (kind === 'catalogue') {
    const back = releaseOf(before);
    if (back !== null) return [t('catalogue.undo.after.release', { release: back })];
    if (before === null) return [t('catalogue.undo.after.noRelease')];
  }
  if (kind === 'removal') {
    if (before === null) return [t('catalogue.undo.after.offList')];
    const place = placeOf(before);
    if (place) {
      return [
        t(`catalogue.undo.after.${after === null ? 'onList' : 'names'}`, {
          place: placeWords(place, t),
        }),
        t(`catalogue.undo.after.${place.placeId === null ? 'stillThere' : 'withPlace'}`),
      ];
    }
  }
  return [t('catalogue.undo.after.value', { value: valueWords(kind, before, t) })];
}
