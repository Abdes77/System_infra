// The country packs of the companies (autobuild/SPEC.md QU06.3): the reads of `money.packs.*`, in
// the app's query client, and the text of ours for a refused apply. All of it is used only with the
// feature `money.packs`.
import { api } from '../../../api';
import { conflictReason, issuesOf } from '../parts/problem';
import type { EntityValues } from './entity-form';
import type { LegalEntity } from './queries';

export const PACK_FEATURE = 'money.packs';

export const PACK_STATUS_KEY = ['money', 'packs', 'status'] as const;

/** One company's state. The country is in the key, so a changed country reads again. */
export const packStatusQuery = (entity: Pick<LegalEntity, 'id' | 'country'>) => ({
  queryKey: [...PACK_STATUS_KEY, entity.id, entity.country] as const,
  queryFn: () => api.money.packs.status({ legalEntityId: entity.id }),
});

export const packListQuery = () => ({
  queryKey: ['money', 'packs', 'list'] as const,
  queryFn: () => api.money.packs.list(),
});

export const packDefaultsQuery = (country: string) => ({
  queryKey: ['money', 'packs', 'defaults', country] as const,
  queryFn: () => api.money.packs.defaults({ country }),
});

export type PackStatus = Awaited<ReturnType<typeof api.money.packs.status>>;
export type PackDefaults = Awaited<ReturnType<typeof api.money.packs.defaults>>;

/** What a new company of the country starts with; nothing without a pack. */
export function prefillOf(defaults: PackDefaults): Partial<EntityValues> {
  if (defaults.packId === null) return {};
  return {
    ...(defaults.currency === null ? {} : { baseCurrency: defaults.currency }),
    ...(defaults.timeZone === null ? {} : { timeZone: defaults.timeZone }),
    fiscalYearStartMonth: String(defaults.fiscalYearStartMonth),
  };
}

/** The day an instant falls on, in the browser's zone, in the reader's language. */
export function dayOf(instant: string, lang: string): string {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return instant;
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(at);
}

const APPLY_CODES = [
  'entity_country_missing',
  'no_country_pack',
  'invalid_country',
  'locked',
  'not_in_pack',
];

/** The catalog key (under `money:`) of a refused apply. */
export function applyErrorKey(error: unknown): string {
  if (conflictReason(error) === 'version') return 'pack.errors.version';
  const code = issuesOf(error)[0]?.code;
  return code !== undefined && APPLY_CODES.includes(code)
    ? `pack.errors.${code}`
    : 'pack.errors.general';
}
