// Attack case 4 of design part 46 (TAS3S05, Q46.79): a kept recording is its speaker's alone. Another
// tenant's member with its id, a colleague, an administrator and the owner of the same workspace, a
// member of both workspaces, a support session in the speaker's own name and a preview: `NOT_FOUND`
// or `FORBIDDEN`, nothing removed, nothing listed.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember } from '../../src/auth/index.ts';
import { signInAs } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { type Refusal, type Sender, sendVoice, supportSender, usageNotes } from './calls.ts';
import {
  auditOf,
  type Recording,
  seedRecording,
  setKeeping,
  WHOLE,
  whatIsLeft,
} from './recordings-support.ts';
import { seam } from './store-seam.ts';

vi.mock('../../src/adapters/object-store.ts', async (original) =>
  (await import('./store-seam.ts')).storeModule(await original()),
);

interface List {
  recordings: { id: string }[];
}

let a: Workspace;
let b: Workspace;
/** A recording of A's member `sales`, the only one of A. */
let theirs: Recording;
let audit: number;
const { app } = usageNotes();

const list = <T = List>(w: Workspace, m: Sender, input?: object, headers: object = {}) =>
  sendVoice<T>('recordingList', w, m, input, { app: app(), headers });
const remove = (w: Workspace, m: Sender, id: string, headers: object = {}) =>
  sendVoice<Refusal>('recordingRemove', w, m, { id }, { app: app(), headers });

beforeAll(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-voice-isolation-')));
  [a, b] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  for (const w of [a, b]) {
    await overrideFeatures(w.tenantId, { 'assistant.voice': true });
    await setKeeping(w.tenantId, true);
  }
  // The viewer owns workspace A.
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update auth.member set role = 'owner' where organization_id = $1::uuid and user_id = $2::uuid`,
      [a.tenantId, a.members.viewer.userId],
    ),
  );
  theirs = await seedRecording(a.tenantId, a.members.sales.userId);
}, 180_000);
beforeEach(async () => {
  seam.reset();
  audit = (await auditOf(a.tenantId)).length;
});
afterAll(() => {
  vi.unstubAllEnvs();
});

/** The recording is as it was, the store was not asked and nothing was written. */
async function unchanged() {
  expect(seam.removed).toEqual([]);
  expect(await whatIsLeft(a.tenantId, theirs)).toEqual(WHOLE);
  expect(await auditOf(a.tenantId)).toHaveLength(audit);
}

describe('another person', () => {
  it("B's members with A's id: NOT_FOUND, and none of A's in their lists", async () => {
    for (const m of [b.members.sales, b.members.admin]) {
      for (const id of [theirs.id, theirs.fileId]) {
        const res = await remove(b, m, id);
        expect([res.status, res.data.code]).toEqual([404, 'NOT_FOUND']);
      }
      expect((await list(b, m)).data.recordings).toEqual([]);
    }
    await unchanged();
  });

  it('a colleague, an administrator and the owner of A: NOT_FOUND, and not in the list', async () => {
    for (const m of [a.members.limited, a.members.admin, a.members.viewer]) {
      const res = await remove(a, m, theirs.id);
      expect([res.status, res.data.code], m.role).toEqual([404, 'NOT_FOUND']);
      expect(JSON.stringify(res.data)).not.toContain(theirs.id);
      expect((await list(a, m)).data.recordings, m.role).toEqual([]);
    }
    await unchanged();
  });

  it('a session of A on the host of B, and nobody signed in: refused', async () => {
    for (const m of [a.members.sales, null]) {
      expect((await remove(b, m, theirs.id)).status).toBe(401);
      expect((await list(b, m)).status).toBe(401);
    }
    await unchanged();
  });
});

describe('the speaker', () => {
  it('sees their own here and nothing of here in another workspace of theirs', async () => {
    const { sales } = a.members;
    await addOrganizationMember(b.tenantId, sales.userId);
    const inB = { session: await signInAs(sales.email, b.host) };
    const own = await seedRecording(b.tenantId, sales.userId);
    const colleagues = await seedRecording(a.tenantId, a.members.admin.userId);
    expect((await list(a, sales)).data.recordings.map((r) => r.id)).toEqual([theirs.id]);
    expect((await list(b, inB)).data.recordings.map((r) => r.id)).toEqual([own.id]);
    expect((await list(a, a.members.admin)).data.recordings.map((r) => r.id)).toEqual([
      colleagues.id,
    ]);
    expect((await remove(b, inB, theirs.id)).status).toBe(404);
    await unchanged();
  });

  it("a cursor of another person's list gives only one's own", async () => {
    const { sales, admin } = a.members;
    await seedRecording(a.tenantId, admin.userId);
    const page = await list<{ nextCursor: string | null }>(a, admin, { limit: 1 });
    expect(page.data.nextCursor).not.toBeNull();
    const seen = await list(a, sales, { cursor: page.data.nextCursor });
    expect(seen.data.recordings.every((r) => r.id === theirs.id)).toBe(true);
  });
});

describe('staff and previews', () => {
  it("a support session in the speaker's own name: FORBIDDEN", async () => {
    const support = await supportSender(a.members.sales, a.tenantId);
    for (const res of [await list<Refusal>(a, support), await remove(a, support, theirs.id)]) {
      expect([res.status, res.data.code]).toEqual([403, 'FORBIDDEN']);
    }
    await unchanged();
  });

  it('a preview: FORBIDDEN, for the speaker and for who may build', async () => {
    for (const m of [a.members.sales, a.members.admin]) {
      for (const preview of ['1', 'live']) {
        const headers = { 'x-config-preview': preview };
        for (const res of [
          await list<Refusal>(a, m, undefined, headers),
          await remove(a, m, theirs.id, headers),
        ]) {
          expect([res.status, res.data.code], preview).toEqual([403, 'FORBIDDEN']);
        }
      }
    }
    await unchanged();
  });

  it('without the feature neither procedure is there', async () => {
    await overrideFeatures(a.tenantId, { 'assistant.voice': false });
    try {
      expect((await list(a, a.members.sales)).status).toBe(404);
      expect((await remove(a, a.members.sales, theirs.id)).status).toBe(404);
    } finally {
      await overrideFeatures(a.tenantId, { 'assistant.voice': true });
    }
    await unchanged();
  });
});
