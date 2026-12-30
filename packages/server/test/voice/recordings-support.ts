// Kept recordings for the tests (TAS3S05): switching keeping on and off, recordings as the storing
// or a restore left them, what is stored of one, and one run of the sweep.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { heldConn } from '../../../db/test/held-conn.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import {
  VOICE_RECORDINGS_SWEEP_JOB,
  voiceRecordingsSweepRun,
} from '../../src/jobs/voice-recordings-sweep.ts';
import { ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS } from '../../src/voice/settings.ts';
import { asMigrator } from '../settings-module/rows.ts';
import { wav } from './support.ts';

/** The workspace's own switch, as `settings.module.set` stores it. */
export const setKeeping = (tenantId: string, on: boolean) =>
  asMigrator(
    tenantId,
    `insert into tenant.module_settings (tenant_id, module, key, value)
     values ($1::uuid, $2, $3, $4::jsonb)
     on conflict (tenant_id, module, key) do update
       set value = excluded.value, version = tenant.module_settings.version + 1`,
    [tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS, JSON.stringify(on)],
  );

export interface Recording {
  id: string;
  fileId: string;
}

export interface Seed {
  /** Hours since it was made; it ends 30 days after that. */
  ageHours?: number;
  status?: 'uploading' | 'clean';
  /** What is there; all three by default. */
  row?: boolean;
  fileRow?: boolean;
  sound?: boolean;
  /** Another kind of file. */
  kind?: string;
}

/** Kept open between the seeds: opening a connection costs more than the rows do. */
const migrator = heldConn('migrator', 'tenant');

/** A recording of `userId`, written behind the product's back. */
export async function seedRecording(
  tenantId: string,
  userId: string,
  s: Seed = {},
): Promise<Recording> {
  const [id, fileId] = [newId(), newId()];
  const bytes = wav(1);
  const age = Math.round((s.ageHours ?? 0) * 3600);
  if (s.sound ?? true) {
    await objectStore()?.write({ tenantId, fileId, contentType: 'audio/wav', bytes });
  }
  await migrator.run(async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    if (s.fileRow ?? true) {
      await c.query(
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, status, uploaded_by, created_at)
         values ($1::uuid, $2::uuid, $3, $4, 'audio/wav', $5::bigint, $6, $7::uuid,
                 now() - make_interval(secs => $8::int))`,
        [
          tenantId,
          fileId,
          s.kind ?? 'voice_recording',
          `${fileId}.wav`,
          bytes.byteLength,
          s.status ?? 'clean',
          userId,
          age,
        ],
      );
    }
    if (s.row ?? true) {
      await c.query(
        `insert into tenant.voice_recordings
           (tenant_id, id, user_id, file_id, seconds, language, created_at, expires_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 1, 'en',
                 now() - make_interval(secs => $5::int),
                 now() - make_interval(secs => $5::int) + interval '30 days')`,
        [tenantId, id, userId, fileId, age],
      );
    }
    await c.query('commit');
  });
  return { id, fileId };
}

/** What is stored of a recording: its row, the state of its file row, its sound. */
export async function whatIsLeft(tenantId: string, r: Recording) {
  const [rows] = await asMigrator<{ row: boolean; file: string | null }>(
    tenantId,
    `select exists (select 1 from tenant.voice_recordings
                     where tenant_id = $1::uuid and id = $2::uuid) as row,
            (select case when deleted_at is null then status else 'deleted' end
               from tenant.file_objects where tenant_id = $1::uuid and id = $3::uuid) as file`,
    [tenantId, r.id, r.fileId],
  );
  const sound = await objectStore()?.read({ tenantId, fileId: r.fileId });
  return { row: rows?.row, file: rows?.file, sound: sound !== null };
}
export const WHOLE = { row: true, file: 'clean', sound: true };
export const GONE = { row: false, file: 'deleted', sound: false };

/** Every recording row of a workspace, with its file row (null without one), oldest first. */
export const recordingsOf = (tenantId: string) =>
  asMigrator<Recording & Record<string, unknown>>(
    tenantId,
    `select r.id::text as id, r.file_id::text as "fileId", r.user_id::text as "userId",
            r.seconds, r.language, r.expires_at - r.created_at = interval '30 days' as "30 days",
            f.kind, f.status, f.name, f.content_type as "contentType", f.size::int as size,
            f.uploaded_by::text as "uploadedBy", f.sha256, f.deleted_at as "deletedAt"
       from tenant.voice_recordings r
       left join tenant.file_objects f on f.tenant_id = r.tenant_id and f.id = r.file_id
      where r.tenant_id = $1::uuid order by r.created_at, r.id`,
    [tenantId],
  );

/** The audit rows about recordings, in either audit table, oldest first. */
export const auditOf = (tenantId: string) =>
  asMigrator<{ action: string; objectId: string; userId: string | null; detail: unknown }>(
    tenantId,
    `select action, object_id as "objectId", actor_user_id::text as "userId", detail
       from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
      where tenant_id = $1::uuid and object_kind = 'voice_recording' order by at, id`,
    [tenantId],
  );

/** One run of the sweep; its commits go through `commitChange`, as the runner's do. */
export function sweep(
  tenantId: string,
  options: { now?: Date; workMs?: number; signal?: AbortSignal } = {},
) {
  const db = getTenantDb(tenantId);
  const { signal, ...rest } = options;
  const ctx: JobContext = {
    job: VOICE_RECORDINGS_SWEEP_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    remainingMs: () => 20_000,
    signal: signal ?? new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${VOICE_RECORDINGS_SWEEP_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
  return voiceRecordingsSweepRun(ctx, rest);
}
/** An hour and a minute from now: what is `uploading` now is swept. */
export const inAnHour = () => new Date(Date.now() + 61 * 60_000);
