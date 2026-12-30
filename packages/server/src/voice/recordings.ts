// Kept voice recordings (TAS3S05, Q46.77): the sound of a successful transcription, for a workspace
// that switched `voice.keep_recordings` on, for 30 days. A new access rule: only the person who
// spoke lists and removes one, no colleague, administrator or staff; nothing plays one. Every read
// and removal for a person therefore names that person (`user_id`).
//
// The sound is an object of the file store under `file_id`, with a `tenant.file_objects` row of kind
// `voice_recording`. Rows come before the sound and go after it, so whatever moment a process dies
// at, no sound is stored without a row that leads the sweep (`../jobs/voice-recordings-sweep.ts`) to
// it. `uploading` says "perhaps not whole": it is listed for nobody and swept after an hour.
//
// The text heard is never stored, and no log line holds more than a code. The workspace's
// administrators see in the audit log that somebody was recorded (who, when, kept or removed), and
// nothing about the sound: not its length, its size or its language (TAS3S08).
import { commitChange, type OutboxEvent, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { ObjectStoreError, objectStore } from '../adapters/object-store.ts';
import { SOUND_EXTENSIONS } from '../adapters/sound-extensions.ts';
import type { SoundType } from '../adapters/speech.ts';
import { isMember } from '../auth/index.ts';
import { assertTenantWritable } from '../hosting/writable.ts';
import { quotaRefusal, STORAGE_BYTES } from '../limits/quota.ts';
import type { TenantContext } from '../middleware/context.ts';
import { isUuid, type OutputPosition } from '../print/outputs.ts';
import { moduleSettingsFor } from '../settings-module/index.ts';
import { ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS } from './settings.ts';

/** The kind of its `tenant.file_objects` row, and of the object its audit rows name. */
export const VOICE_RECORDING_KIND = 'voice_recording';
/** All of the storing together: the function ends at 30 s and listening may take 20. */
export const KEEP_LIMIT_MS = 4_000;

/** Whether this workspace keeps recordings now. */
export async function keepsRecordings(ctx: TenantContext): Promise<boolean> {
  return (await moduleSettingsFor(ctx).value(ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS)) === true;
}

// ---------- keeping ----------

export interface SpokenSound {
  audio: Uint8Array;
  contentType: SoundType;
  /** The seconds counted. */
  seconds: number;
  /** The base language heard. */
  lang: string;
}

type NotKeptCode = 'no_member' | 'no_store' | 'quota' | 'late' | 'given_up' | 'gone';

/** Why a sound was not kept: the code and nothing else. */
class NotKept extends Error {
  readonly code: NotKeptCode;

  constructor(code: NotKeptCode) {
    super(`voice: not kept (${code})`);
    this.name = 'NotKept';
    this.code = code;
  }
}

/** The end of the time for storing: `check` throws once it is over, `signal` stops the write. */
interface Limit {
  check(): void;
  signal: AbortSignal;
}

/**
 * Stores the sound when the workspace keeps recordings; true once it is whole and listed. It never
 * throws and ends within `limitMs`: a text heard is answered whatever becomes of its sound. A call
 * its caller gave up (`signal`) keeps nothing: nobody would be told `kept`.
 */
export async function keepRecording(
  ctx: TenantContext,
  sound: SpokenSound,
  { limitMs = KEEP_LIMIT_MS, signal }: { limitMs?: number; signal?: AbortSignal | undefined } = {},
): Promise<boolean> {
  const over = new AbortController();
  // The clock is asked too: in a process that stood still, work can go on before the timer rings.
  const endsAt = Date.now() + limitMs;
  const limit: Limit = {
    signal: over.signal,
    check: () => {
      if (signal?.aborted) throw new NotKept('given_up');
      if (over.signal.aborted || Date.now() >= endsAt) throw new NotKept('late');
    },
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      over.abort();
      reject(new NotKept('late'));
    }, limitMs);
  });
  const work = store(ctx, sound, limit);
  // How it ends after the limit is nobody's any more.
  work.catch(() => {});
  try {
    return await Promise.race([work, late]);
  } catch (error) {
    console.error(JSON.stringify({ msg: 'voice.keep_failed', code: codeOf(error) }));
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const codeOf = (error: unknown): string =>
  error instanceof NotKept || error instanceof ObjectStoreError ? error.code : 'failed';

/** The rows, then the sound, then `clean`; `limit` is asked before each step and each commit. */
async function store(ctx: TenantContext, sound: SpokenSound, limit: Limit): Promise<boolean> {
  if (!(await keepsRecordings(ctx))) return false;
  // Listening takes up to 20 s: whoever was removed from the workspace meanwhile could neither see
  // nor remove the recording.
  if (!(await isMember(ctx.tenant.id, ctx.user.id, ctx.auth))) throw new NotKept('no_member');
  const objects = objectStore();
  if (!objects) throw new NotKept('no_store');
  const { audio, contentType } = sound;
  const quota = { tenantId: ctx.tenant.id, limits: ctx.limits, usage: ctx.usage };
  if (await quotaRefusal(quota, STORAGE_BYTES.key, audio.byteLength)) throw new NotKept('quota');

  const id = newId();
  const fileId = newId();
  await commitChange(ctx.db, {
    ...changeOf(ctx, id, 'voice.recording.kept', limit),
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6::bigint, 'uploading', $7::uuid)`,
        [
          tx.tenantId,
          fileId,
          VOICE_RECORDING_KIND,
          `${fileId}.${SOUND_EXTENSIONS[contentType]}`,
          contentType,
          audio.byteLength,
          ctx.user.id,
        ],
      );
      await tx.query(
        `insert into tenant.voice_recordings (tenant_id, id, user_id, file_id, seconds, language)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::int, $6)`,
        [tx.tenantId, id, ctx.user.id, fileId, sound.seconds, sound.lang],
      );
    },
    audit: () => ({ id }),
  });

  limit.check();
  await objects.write({
    tenantId: ctx.tenant.id,
    fileId,
    contentType,
    bytes: audio,
    signal: limit.signal,
  });
  limit.check();

  // No scan: what it is was read from its bytes (`sound.ts`).
  await commitChange(ctx.db, {
    ...changeOf(ctx, id, 'voice.recording.stored', limit),
    apply: async (tx) => {
      const rows = await tx.query(
        `update tenant.file_objects set status = 'clean'
          where tenant_id = $1::uuid and id = $2::uuid and kind = $3 and status = 'uploading'
            and deleted_at is null
          returning 1`,
        [tx.tenantId, fileId, VOICE_RECORDING_KIND],
      );
      if (rows.length === 0) throw new NotKept('gone');
    },
    audit: () => ({ id }),
  });
  return true;
}

/**
 * What the changes of one recording share. Its events say what happened and name neither the
 * recording nor the person. `events` is the last step before a commit, so the limit is asked there.
 */
const changeOf = (ctx: TenantContext, id: string, action: string, limit?: Limit) => ({
  actor: ctx.actor,
  action,
  object: { kind: VOICE_RECORDING_KIND, id },
  authorize: async () => {},
  validate: async () => {},
  events: (): OutboxEvent[] => {
    limit?.check();
    return [{ topic: action, payload: {} }];
  },
});

// ---------- the person's own ----------

export interface OwnRecording {
  id: string;
  seconds: number;
  lang: string;
  createdAt: string;
  expiresAt: string;
}

/** A recording its speaker sees: whole, and not removed. */
const WHOLE = `exists (
  select 1 from tenant.file_objects f
   where f.tenant_id = r.tenant_id and f.id = r.file_id and f.kind = '${VOICE_RECORDING_KIND}'
     and f.status = 'clean' and f.deleted_at is null)`;

/** One page of the caller's own recordings that are not past their day, newest first. */
export async function listRecordings(
  ctx: TenantContext,
  page: { limit: number; after: OutputPosition | null },
): Promise<{ recordings: OwnRecording[]; next: OutputPosition | null }> {
  const rows = await ctx.db.read((tx) =>
    tx.query<{
      id: string;
      seconds: number;
      language: string;
      created_at: Date;
      expires_at: Date;
      at_us: string;
    }>(
      `select r.id::text as id, r.seconds, r.language, r.created_at, r.expires_at,
              to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_us
         from tenant.voice_recordings r
        where r.tenant_id = $1::uuid and r.user_id = $2::uuid and r.expires_at > now() and ${WHOLE}
          and ($3::timestamptz is null or r.created_at < $3::timestamptz
               or (r.created_at = $3::timestamptz and r.id > $4::uuid))
        order by r.created_at desc, r.id
        limit $5::int`,
      [tx.tenantId, ctx.user.id, page.after?.at ?? null, page.after?.id ?? null, page.limit + 1],
    ),
  );
  const shown = rows.slice(0, page.limit);
  const last = shown.at(-1);
  return {
    recordings: shown.map((r) => ({
      id: r.id,
      seconds: r.seconds,
      lang: r.language,
      createdAt: r.created_at.toISOString(),
      expiresAt: r.expires_at.toISOString(),
    })),
    next: rows.length > page.limit && last ? { at: last.at_us, id: last.id } : null,
  };
}

/**
 * Removes one recording of the caller: the sound, then its rows. `NotFoundError` for any other id,
 * a colleague's too, and for one whose sound is still being written: removed now, it would leave
 * that sound without a row. A workspace that is moving is refused before the sound goes, or its row
 * would stay for a sound that is gone.
 */
export async function removeRecording(ctx: TenantContext, id: string): Promise<void> {
  if (!isUuid(id)) throw new NotFoundError('unknown recording');
  const [own] = await ctx.db.read((tx) =>
    tx.query<{ id: string; file_id: string }>(
      `select r.id::text as id, r.file_id::text as file_id from tenant.voice_recordings r
        where r.tenant_id = $1::uuid and r.id = $2::uuid and r.user_id = $3::uuid and ${WHOLE}`,
      [tx.tenantId, id, ctx.user.id],
    ),
  );
  if (!own) throw new NotFoundError('unknown recording');
  const objects = objectStore();
  if (!objects) throw new Error('voice: no object store is configured');
  await assertTenantWritable(ctx.db, ctx.actor);
  await objects.remove({ tenantId: ctx.tenant.id, fileId: own.file_id });
  await commitChange(ctx.db, {
    ...changeOf(ctx, own.id, 'voice.recording.removed'),
    apply: async (tx) => {
      const gone = await dropRecordingRows(tx, [own.id], [own.file_id]);
      // Another call, or the sweep, was first.
      if (gone.recordings === 0) throw new NotFoundError('unknown recording');
    },
    audit: () => ({ id: own.id }),
  });
}

/**
 * Takes the rows of recordings away once their sound is gone: the recordings go, their file rows
 * get `deleted_at`. Who may do so was decided before. Answers how many of each were still there.
 */
export async function dropRecordingRows(
  tx: TenantWriteTx,
  ids: string[],
  fileIds: string[],
): Promise<{ recordings: number; files: number }> {
  const recordings = await tx.query(
    `delete from tenant.voice_recordings
      where tenant_id = $1::uuid and id = any($2::uuid[]) returning 1`,
    [tx.tenantId, ids],
  );
  const files = await tx.query(
    `update tenant.file_objects set deleted_at = now()
      where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = $3 and deleted_at is null
      returning 1`,
    [tx.tenantId, fileIds, VOICE_RECORDING_KIND],
  );
  return { recordings: recordings.length, files: files.length };
}
