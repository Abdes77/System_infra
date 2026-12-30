// The queries of `/setting-presets`: the declarations of the module settings
// (`settingPresets.modules`), every value of one preset (`settingPresets.list`, all its pages) and
// the preset the address names. The plan tab reads the named presets from here too.
import type { SettingDeclarationInfo } from '@erp/api-contract-admin';
import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

/** A preset of staff's own naming (the rule of `settingPresets.set`). */
export const NAMED_PRESET = /^[a-z][a-z0-9_-]{0,39}$/;
/** The preset of a plan: `plan:<plan key>`. */
export const PLAN_PREFIX = 'plan:';
const PLAN_PRESET = /^plan:[!-~]{1,64}$/;
export const isPresetName = (name: string): boolean =>
  PLAN_PRESET.test(name) || NAMED_PRESET.test(name);

export type Declaration = SettingDeclarationInfo;
/** One stored value, as `settingPresets.list` answers it. */
export type SettingPresetRow = Awaited<
  ReturnType<typeof api.staff.settingPresets.list>
>['rows'][number];
export type PresetData = { rows: SettingPresetRow[]; presets: string[] };

export function validatePresetsSearch(raw: Record<string, unknown>): { preset?: string } {
  const { preset } = raw;
  // A name such as `true` or `null` typed into the address is read as that value: it is a name.
  if (preset === null || typeof preset === 'boolean') return { preset: String(preset) };
  return typeof preset === 'string' && preset !== '' ? { preset } : {};
}

export const modulesQuery = () =>
  queryOptions({
    queryKey: ['presets', 'modules'],
    queryFn: () => api.staff.settingPresets.modules(),
  });

const ROWS = ['presets', 'rows'] as const;

export const presetQuery = (preset: string) =>
  queryOptions({
    queryKey: [...ROWS, preset],
    queryFn: async (): Promise<PresetData> => {
      const rows: SettingPresetRow[] = [];
      let cursor: string | null = null;
      for (;;) {
        const page: Awaited<ReturnType<typeof api.staff.settingPresets.list>> =
          await api.staff.settingPresets.list(cursor === null ? { preset } : { preset, cursor });
        rows.push(...page.rows);
        cursor = page.nextCursor;
        if (cursor === null) return { rows, presets: page.presets };
      }
    },
  });

/** The named presets that hold at least one value; `planKey` only says which preset is asked. */
export const namedPresetsQuery = (planKey: string) =>
  queryOptions({
    queryKey: ['presets', 'named'],
    queryFn: async (): Promise<string[]> => {
      const { presets } = await api.staff.settingPresets.list({
        preset: `${PLAN_PREFIX}${planKey}`,
        limit: 1,
      });
      return presets.filter((name) => !name.startsWith(PLAN_PREFIX));
    },
    staleTime: 0,
  });

/** Equal as JSON: the database gives the members of an object back in an order of its own. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) =>
      sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
    )
  );
}

/** A value as it may come back: the server trims texts and writes some of them in lowercase. */
const tidied = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value), (_, part) =>
    typeof part === 'string' ? part.trim().toLowerCase() : part,
  );

/**
 * What a save that got no answer did, from the row read before it and after it. `saved`: the row
 * was written since, by this person and with what was sent; somebody else's equal value does not
 * count. `not_saved`: nothing was written since. `unchecked`: somebody wrote something else.
 */
export function outcomeOf(
  sent: unknown,
  before: SettingPresetRow | undefined,
  after: SettingPresetRow | undefined,
  staffId: string | undefined,
): 'saved' | 'not_saved' | 'unchecked' {
  if (!after || after.updatedAt === before?.updatedAt) return 'not_saved';
  const mine = staffId !== undefined && after.updatedBy === staffId;
  return mine && sameValue(tidied(after.value), tidied(sent)) ? 'saved' : 'unchecked';
}

/** The rows of a preset as they are now; a read that was already under way is dropped. */
export async function readAgain(client: QueryClient, preset: string): Promise<PresetData> {
  await client.cancelQueries({ queryKey: presetQuery(preset).queryKey, exact: true });
  return client.fetchQuery({ ...presetQuery(preset), staleTime: 0 });
}

/**
 * Puts a change that is made into the cached rows and reads them again. A read that was asked
 * before the change is dropped first, so it cannot bring the old value back.
 */
export async function storeChange(
  client: QueryClient,
  preset: string,
  at: { module: string; key: string },
  row: SettingPresetRow | null,
): Promise<void> {
  const { queryKey } = presetQuery(preset);
  await client.cancelQueries({ queryKey: ROWS });
  client.setQueryData(queryKey, (old) => {
    if (!old) return old;
    const others = old.rows.filter((r) => r.module !== at.module || r.key !== at.key);
    return {
      rows: row ? [...others, row] : others,
      presets: row && !old.presets.includes(preset) ? [...old.presets, preset].sort() : old.presets,
    };
  });
  // Every preset: each answer holds the list of the names.
  void client.invalidateQueries({ queryKey: ROWS });
  void client.invalidateQueries({ queryKey: ['presets', 'named'] });
}
