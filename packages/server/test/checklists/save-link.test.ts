// Saving a checklist through a link (step TPREP1S05; docs/design/part-50.md 5.1 and 6.2;
// autobuild/SPEC.md Q50.105): each point of the design with links in the place of people, a link
// beside people, what is answered, and what the function brings into the portal.
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LINK_FILE_HOLDER } from '../../src/checklists/index.ts';
import { registerFileHolder } from '../../src/files/take.ts';
import { useLocalStore } from '../files/support.ts';
import {
  at,
  damageOf,
  type Giver,
  issuesOf,
  linkOf,
  personOf,
  pointsFor,
  rowsOf,
  type SaveOffice,
  saveByLink,
  saveOffice,
  says,
  trailOf,
  trailText,
  upload,
} from './save-support.ts';
import { putInState } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let office: SaveOffice;
let links: Giver[];
let mixed: Giver[];
/** The files each link has, as TPREP4 will keep them. */
const ofLink = new Map<string, string[]>();
let unregister = () => {};
beforeAll(async () => {
  office = await saveOffice();
  links = [linkOf(office), linkOf(office), linkOf(office)];
  mixed = [linkOf(office), personOf(office, 'owner'), personOf(office, 'viewer')];
  unregister = registerFileHolder(LINK_FILE_HOLDER, {
    giveUp: async (_tx, { id, fileIds }) =>
      fileIds.filter((fileId) => ofLink.get(id)?.includes(fileId)),
  });
}, 60_000);
afterAll(() => unregister());
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('each point of the design, for links', () => {
  pointsFor(
    () => office,
    () => links,
  );
});
describe('each point of the design, for a link beside two people', () => {
  pointsFor(
    () => office,
    () => mixed,
  );
});

describe('a save through a link', () => {
  it('1: answers `locked` and takes nothing; a complete one is refused', async () => {
    const linkId = newId();
    const id = await office.begin();
    await putInState(office.tenantId, id, 'complete');
    const answers = [says('A')];
    expect(await issuesOf(saveByLink(office, linkId, id, { answers }))).toEqual([
      { path: 'id', code: 'complete' },
    ]);
    await putInState(office.tenantId, id, 'locked');
    const before = await rowsOf(office.tenantId, id);
    for (const save of [{ answers }, { answers: [says('A', { itemKey: 'no_such' })] }]) {
      expect(await saveByLink(office, linkId, id, save)).toEqual({
        ...{ complete: true, reason: 'locked' },
      });
    }
    expect(await rowsOf(office.tenantId, id)).toEqual(before);
    expect(await trailOf(office.tenantId, id)).toEqual({ audit: [], events: [] });
  });

  it('6: adds the photos of the link, each once', async () => {
    useLocalStore();
    const linkId = newId();
    const id = await office.begin();
    const fileId = await upload(office.tenantId, null);
    ofLink.set(linkId, [fileId]);
    const photos = [{ id: newId(), itemKey: 'damage', fileId, takenAt: at(1) }];
    for (let n = 0; n < 2; n += 1) await saveByLink(office, linkId, id, { photos });
    expect((await rowsOf(office.tenantId, id)).version).toBe(2);
    expect((await trailOf(office.tenantId, id)).audit).toMatchObject([{ detail: { photos: 1 } }]);
    // A file of another link is none.
    const others = [{ id: newId(), itemKey: 'keys', fileId, takenAt: null }];
    expect(await issuesOf(saveByLink(office, newId(), id, { photos: others }))).toHaveLength(1);
    expect((await rowsOf(office.tenantId, id)).version).toBe(2);
  });

  it('is the work of the link: completed by nobody, with its id in the audit row and no answer', async () => {
    const linkId = newId();
    const id = await office.begin();
    const answers = [says('hedgehog'), says(null, { itemKey: 'keys' })];
    expect(await saveByLink(office, linkId, id, { answers, complete: true })).toEqual({
      ...{ complete: true, reason: null },
    });
    const { state, by, answers: now } = await rowsOf(office.tenantId, id);
    expect({ state, by }).toEqual({ state: 'complete', by: null });
    expect(now[0]).toMatchObject({ by: null, linkId });
    const { audit, events } = await trailOf(office.tenantId, id);
    expect(audit).toMatchObject([{ detail: { checklistId: id, linkId, completed: true } }]);
    expect(events.map(({ topic }) => topic).sort()).toEqual([
      ...['checklist.completed', 'checklist.saved'],
    ]);
    expect(await trailText(office.tenantId)).not.toContain('hedgehog');
  });

  it('writes nothing at all when it changes nothing', async () => {
    const linkId = newId();
    const id = await office.begin();
    await saveByLink(office, linkId, id, { answers: [says('A')] });
    const before = [await rowsOf(office.tenantId, id), await trailOf(office.tenantId, id)];
    await saveByLink(office, linkId, id, { answers: [says('A')] });
    expect([await rowsOf(office.tenantId, id), await trailOf(office.tenantId, id)]).toEqual(before);
    expect(await damageOf(office.tenantId, id)).toMatchObject({ stored: ['A', linkId] });
  });

  it('has the limits of one save, as a person has', async () => {
    const id = await office.begin();
    const answers = Array.from({ length: 101 }, () => says('A'));
    for (const save of [{ answers }, { answers: [says('x'.repeat(256 * 1024))] }]) {
      expect(await issuesOf(saveByLink(office, newId(), id, save))).toEqual([
        { path: 'answers', code: 'too_large' },
      ]);
    }
    expect((await rowsOf(office.tenantId, id)).version).toBe(1);
  });

  it('knows only a checklist that is there', async () => {
    for (const id of [newId(), 'x']) {
      await expect(saveByLink(office, newId(), id, {})).rejects.toThrow(NotFoundError);
    }
    await expect(saveByLink(office, 'x', await office.begin(), {})).rejects.toThrow(TypeError);
  });

  it('bundles without better-auth, auth/, billing/ or procedures/', async () => {
    const entry = '../../src/checklists/save-link.ts';
    const result = await build({
      entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
      bundle: true,
      write: false,
      metafile: true,
      outdir: 'out',
      platform: 'node',
      format: 'esm',
      packages: 'bundle',
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs).map((f) => f.replaceAll('\\', '/'));
    expect(inputs.some((f) => f.endsWith('/checklists/save.ts'))).toBe(true);
    const offending = inputs.filter(
      (f) => /better-auth/.test(f) || /packages\/server\/src\/(auth|billing|procedures)\//.test(f),
    );
    expect(offending).toEqual([]);
  }, 60_000);
});
