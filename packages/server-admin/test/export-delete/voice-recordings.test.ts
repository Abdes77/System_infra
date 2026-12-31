// The staff archive of a workspace that keeps voice recordings (TAS3S05, Q46.77) holds neither the
// sound of one nor a line about it, in any table, and everything else as before: a member speaks
// through the app and removes one of two recordings, so every row the product writes about them is
// there to be left out.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { objectStore } from '@erp/server/adapters';
import { seedTenant, signInAs, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { setSpeechForTests } from '../../../server/src/adapters/speech.ts';
import { asMigrator } from '../../../server/test/settings-module/fixtures.ts';
import {
  auditOf,
  recordingsOf,
  setKeeping,
} from '../../../server/test/voice/recordings-support.ts';
import { base64, wav } from '../../../server/test/voice/support.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { exportFile, tableLines, untar } from './archive.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** The archive of an export of the workspace, run to its end. */
const exported = async (): Promise<Map<string, Buffer>> => {
  const operation = await createOperation(ws.tenantId, 'export', { notBefore: new Date() });
  return untar(await exportFile(operation.id));
};

const MARKER = `tas3-export-${newId()}`;
let ws: Awaited<ReturnType<typeof seedTenant>>;
const speaker = `speaker-${newId()}@example.test`;
/** A file of another kind, to be there as before. */
const attachment = { id: newId(), bytes: Buffer.from('an ordinary file') };
/**
 * Rows of the dated log tables (T11A), where a database writes its log once it is switched: in
 * each, one about a recording and one about something else. This run writes the other two tables.
 */
const dated = {
  audit: { recording: newId(), other: newId() },
  event: { recording: newId(), other: newId() },
};
/** Writes one row of each dated log table: an audit row about `kind`, an event of `topic`. */
const logged = (ids: { audit: string; event: string }, kind: string, topic: string) =>
  Promise.all([
    asMigrator(
      ws.tenantId,
      `insert into tenant.audit_log_v2 (tenant_id, id, action, object_kind, object_id)
       values ($1::uuid, $2::uuid, $3, $4, $1::uuid::text)`,
      [ws.tenantId, ids.audit, topic, kind],
    ),
    asMigrator(
      ws.tenantId,
      `insert into tenant.outbox_v2 (tenant_id, id, topic, payload, processed_at)
       values ($1::uuid, $2::uuid, $3, '{}'::jsonb, now())`,
      [ws.tenantId, ids.event, topic],
    ),
  ]);

beforeAll(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-voice-export-')));
  vi.stubEnv('OPS_S3_BUCKET', '');
  vi.stubEnv('OPS_DIR', mkdtempSync(join(tmpdir(), 'erp-voice-ops-')));
  setSpeechForTests({
    transcribe: async () => ({ text: 'Hello there.', locale: 'en-US', seconds: 1 }),
    speak: () => Promise.reject(new Error('not asked here')),
  });
  const subdomain = `xv${newId().replaceAll('-', '').slice(-12)}`;
  ws = await seedTenant({ subdomain, plan: 'standard', users: [speaker] });
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('assistant.voice') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, '{"assistant.voice": true}'::jsonb)`,
      [ws.tenantId],
    );
  });
  await objectStore()?.write({
    tenantId: ws.tenantId,
    fileId: attachment.id,
    contentType: 'text/plain',
    bytes: attachment.bytes,
  });
  await asMigrator(
    ws.tenantId,
    `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
     values ($1::uuid, $2::uuid, 'attachment', 'a.txt', 'text/plain', 16, 'clean')`,
    [ws.tenantId, attachment.id],
  );
}, 180_000);
afterAll(() => {
  setSpeechForTests(null);
  vi.unstubAllEnvs();
});

/** How many rows of each table and how many files the archive holds, as it says itself. */
const countsOf = (entries: Map<string, Buffer>) =>
  JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}') as {
    counts: Record<string, number>;
    entries: Record<string, number>;
  };

it('holds neither the bytes of a recording nor a line about it, and everything else', async () => {
  const client = testApp().as(await signInAs(speaker, ws.host), ws.host);
  await setKeeping(ws.tenantId, true);
  await logged({ audit: dated.audit.other, event: dated.event.other }, 'note', 'note.kept');
  const before = await exported();

  const sound = wav(1);
  sound.set(new TextEncoder().encode(MARKER), 2000);
  for (let i = 0; i < 2; i++) {
    const res = await client.call('voice.transcribe', { audio: base64(sound), contentType: '' });
    expect(res.data).toMatchObject({ kept: true });
  }
  const [removed, kept] = await recordingsOf(ws.tenantId);
  expect((await client.call('voice.recordingRemove', { id: removed?.id })).status).toBe(200);
  // Live: the sound, the rows, the audit and the events are there to be exported.
  const bytes = await objectStore()?.read({ tenantId: ws.tenantId, fileId: kept?.fileId ?? '' });
  expect(Buffer.from(bytes ?? []).includes(MARKER)).toBe(true);
  expect(await auditOf(ws.tenantId)).toHaveLength(5);
  const [events] = await asMigrator<{ n: number }>(
    ws.tenantId,
    `select count(*)::int as n
       from (select topic, tenant_id from tenant.outbox
             union all select topic, tenant_id from tenant.outbox_v2) o
      where tenant_id = $1::uuid and topic like 'voice.recording%'`,
    [ws.tenantId],
  );
  expect(events?.n).toBe(5);
  // The same in the dated tables, as a switched database has them.
  await logged(
    { audit: dated.audit.recording, event: dated.event.recording },
    'voice_recording',
    'voice.recording.kept',
  );

  const after = await exported();
  expect([...after.keys()].filter((name) => name.includes('voice_recordings'))).toEqual([]);
  const text = [...after].map(([name, e]) => `${name}\n${e.toString('latin1')}`).join('\n');
  for (const r of [removed, kept]) {
    expect(text).not.toContain(r?.id);
    expect(text).not.toContain(r?.fileId);
  }
  for (const about of [MARKER, 'voice_recording', 'voice.recording']) {
    expect(text).not.toContain(about);
  }
  // The dated tables are in the archive, without their rows about a recording.
  for (const [table, ids] of [
    ['audit_log_v2', dated.audit],
    ['outbox_v2', dated.event],
  ] as const) {
    const held = tableLines(after, table).map((r) => r.id);
    expect(held, table).toContain(ids.other);
    expect(held, table).not.toContain(ids.recording);
    expect(text, table).not.toContain(ids.recording);
  }

  // The same entries as without a recording, and in each table of the workspace the same rows.
  expect([...after.keys()]).toEqual([...before.keys()]);
  const ofTenant = (entries: Map<string, Buffer>) =>
    Object.entries(countsOf(entries).counts).filter(([table]) => table.startsWith('tenant.'));
  expect(ofTenant(after)).toEqual(ofTenant(before));
  expect(tableLines(after, 'file_objects').map((r) => r.id)).toEqual([attachment.id]);
  expect(after.get(`file_objects/${attachment.id}`)?.equals(attachment.bytes)).toBe(true);
  expect(countsOf(after).entries.file_objects).toBe(1);
  expect(tableLines(after, 'audit_log').length).toBeGreaterThan(0);
  expect(tableLines(after, 'outbox').length).toBeGreaterThan(0);
}, 60_000);
