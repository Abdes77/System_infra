// The profiles a template brings, by the id of the template: those of the exports of known systems,
// for projects of files, and one for each platform that can be connected (docs/design/part-40-core.md
// 5.2; autobuild/SPEC.md Q40.342). The server knows no template: the entry of each process that runs
// the job hands them over when it loads (`apps/client/server/index.ts`, `apps/worker/src/main.ts`).
// Without them the rules plan everything.
import { loadConfigInput } from '@erp/config/server';
import { normalizeHeader, type Profile, profileSchema } from '@erp/intake';
import { isNotProvisioned } from '../context.ts';
import type { IntakeProject } from './store.ts';

/** The parsed JSON files of one template. */
export interface TemplateProfiles {
  /** Those of the exports of known systems. */
  files: readonly unknown[];
  /** Those of connected platforms, by the key of the source. */
  connected: Readonly<Record<string, unknown>>;
}

interface Known {
  files: readonly Profile[];
  connected: ReadonlyMap<string, Profile>;
}
let registered: ReadonlyMap<string, Known> = new Map();

const idIn = (data: unknown): string | null => {
  const id = typeof data === 'object' && data !== null && 'id' in data ? data.id : null;
  return typeof id === 'string' ? id : null;
};

/**
 * Template id -> its profiles, in place of all that were there. One that `profileSchema` refuses is
 * left out with one log line of ids; the server starts all the same.
 */
export function setTemplateProfiles(byTemplate: Readonly<Record<string, TemplateProfiles>>): void {
  const known = new Map<string, Known>();
  for (const [templateId, { files, connected }] of Object.entries(byTemplate)) {
    const read = (data: unknown, source: string | null): Profile[] => {
      const parsed = profileSchema.safeParse(data);
      if (parsed.success) return [parsed.data];
      console.error('intake.template_profile_invalid', { templateId, source, id: idIn(data) });
      return [];
    };
    known.set(templateId, {
      files: files.flatMap((data) => read(data, null)),
      connected: new Map(
        Object.entries(connected).flatMap(([source, data]) =>
          read(data, source).map((profile): [string, Profile] => [source, profile]),
        ),
      ),
    });
  }
  registered = known;
}

/** The profiles of the templates the workspace has pinned, in the order of its pins. */
async function pinnedIn(tenantId: string): Promise<Known[]> {
  if (registered.size === 0) return [];
  try {
    const { pins } = await loadConfigInput(tenantId);
    return pins.flatMap(({ templateId }) => registered.get(templateId) ?? []);
  } catch (error) {
    if (isNotProvisioned(error)) return [];
    throw error;
  }
}

/**
 * Of the templates the workspace has pinned: for files the exports' profiles, for a connected project
 * that of its source or none. Of two with one id, or for one source, that of the first pin.
 */
export async function profilesFor(
  tenantId: string,
  { sourceKind, sourceConfig }: Pick<IntakeProject, 'sourceKind' | 'sourceConfig'>,
): Promise<readonly Profile[]> {
  const pinned = await pinnedIn(tenantId);
  if (sourceKind === 'files') {
    const byId = new Map<string, Profile>();
    for (const profile of pinned.flatMap(({ files }) => files)) {
      if (!byId.has(profile.id)) byId.set(profile.id, profile);
    }
    return [...byId.values()];
  }
  const source = sourceConfig?.source;
  if (source === undefined) return [];
  return pinned.flatMap(({ connected }) => connected.get(source) ?? []).slice(0, 1);
}

/**
 * The objects a profile takes when nobody chooses: those a table with an `object` names in its
 * `fileNames`, in the order of the profile.
 */
export function objectsTaken(profile: Profile, objects: readonly string[]): string[] {
  const taken = new Set<string>();
  for (const table of profile.tables) {
    if (!('object' in table)) continue;
    const names = new Set(table.recognise.fileNames);
    for (const object of objects) if (names.has(normalizeHeader(object))) taken.add(object);
  }
  return [...taken];
}
