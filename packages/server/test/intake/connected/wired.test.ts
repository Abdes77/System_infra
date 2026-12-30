// The processes that run `intake.propose` know the profiles of the template: loading the entry of
// each hands them over (TIMPVWS05), and the module that names them names every file there is.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type * as Jobs from '@erp/jobs';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PROFILES } from '../../../../../templates/crm/intake/connected.ts';
import type * as TemplateProfiles from '../../../src/intake/template-profiles.ts';
import { crmWorkspace } from '../../procedures/support.ts';

const started = vi.hoisted(() => {
  // This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
  vi.resetModules();
  return { workers: 0 };
});
vi.mock('@erp/jobs', async (importOriginal) => ({
  ...(await importOriginal<typeof Jobs>()),
  // The worker's file starts one when it is loaded.
  startWorker: async () => ({ started: ++started.workers }),
  stopOnSignal: () => undefined,
}));

const closeAll = async () => {
  await (await import('@erp/db/testing')).closeConnections();
  (await import('@erp/jobs/testing')).resetJobs();
  vi.resetModules();
};
beforeEach(closeAll);
afterEach(closeAll);
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const crm = new URL('../../../../../templates/crm/', import.meta.url);
/** The files of a folder by their names without the ending. */
const filesOf = (folder: string): Record<string, { id: string }> => {
  const url = new URL(`intake/${folder}/`, crm);
  if (!existsSync(url)) return {};
  return Object.fromEntries(
    readdirSync(url)
      .filter((name) => name.endsWith('.json'))
      .map((name) => [
        name.slice(0, -'.json'.length),
        JSON.parse(readFileSync(new URL(name, url), 'utf8')),
      ]),
  );
};
const byId = (all: readonly unknown[]) =>
  (all as { id: string }[]).toSorted((a, b) => (a.id < b.id ? -1 : 1));

it('wired: connected.ts names every file of profiles/ and connected/, under the id of the template', () => {
  const { id } = JSON.parse(readFileSync(new URL('template.json', crm), 'utf8'));
  expect(Object.keys(PROFILES)).toEqual([id]);
  const { files = [], connected = {} } = PROFILES[id] ?? {};
  expect(files.length).toBeGreaterThan(0);
  expect(byId(files)).toEqual(byId(Object.values(filesOf('profiles'))));
  // Each under the key of its source, which is the name of its file.
  expect(connected).toEqual(filesOf('connected'));
});

it.each([
  ['client', () => import('../../../../../apps/client/server/index.ts'), 0],
  ['worker', () => import('../../../../../apps/worker/src/main.ts'), 1],
] as const)(
  'wired: loading the %s makes them known',
  async (_, load, workers) => {
    const { tenantId } = await crmWorkspace();
    const known = async (from: typeof TemplateProfiles) => {
      const files = await from.profilesFor(tenantId, { sourceKind: 'files', sourceConfig: null });
      const connected = [];
      for (const source of Object.keys(PROFILES).flatMap((id) => [
        ...Object.keys(PROFILES[id]?.connected ?? {}),
        'no_such_source',
      ])) {
        const sourceConfig = { source, params: {}, objects: [], account: null };
        connected.push(
          ...(await from.profilesFor(tenantId, { sourceKind: 'connector', sourceConfig })),
        );
      }
      return { files: files.map(({ id }) => id), connected: connected.map(({ id }) => id) };
    };
    const profiles = () => import('../../../src/intake/template-profiles.ts');
    expect(await known(await profiles())).toEqual({ files: [], connected: [] });
    started.workers = 0;
    await load();
    expect(started.workers).toBe(workers);
    const own = Object.values(PROFILES).map(({ files, connected }) => ({
      files: (files as { id: string }[]).map(({ id }) => id),
      connected: (Object.values(connected) as { id: string }[]).map(({ id }) => id),
    }));
    expect([await known(await profiles())]).toEqual(own);
  },
  120_000,
);
