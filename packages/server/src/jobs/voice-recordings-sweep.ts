// The job `voice.recordings.sweep` (TAS3S05, Q46.77): a schedule runs it daily per tenant, with
// feature `core`, so a workspace that lost `assistant.voice` still loses its recordings. One run
// takes at most 200:
//
// - recordings past `expires_at`;
// - recordings without a live file row, at once: a tenant restore keeps `voice_recordings` and puts
//   `file_objects` back to the snapshot, so one made after the snapshot lost its file row;
// - files still `uploading` after an hour, with their recording: the storing stopped half-way
//   (it has four seconds, `../voice/recordings.ts`);
// - files older than an hour without a recording: removed after the snapshot, brought back by the
//   restore. Their sound is gone already, but the row would count in `storage.bytes` for ever.
//
// The last two start at `file_objects` and read a range of `file_objects_sweep_idx`: the two
// statuses such a file can have, and the last 90 days (a recording lives 30; a restore reaches back
// at most 60).
//
// The sound first, then the rows in one change: a sound that cannot be removed keeps its rows for
// the next run. Every statement names the run's tenant.
import type { TenantReadTx } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { type ObjectRef, objectStore } from '../adapters/object-store.ts';
import { dropRecordingRows, VOICE_RECORDING_KIND } from '../voice/recordings.ts';
import { removeObjects } from './file-jobs.ts';

export const VOICE_RECORDINGS_SWEEP_JOB = 'voice.recordings.sweep';
/** The most recordings and files one run takes. */
export const RECORDINGS_SWEEP_SLICE = 200;
/** The time one run spends on removing sounds, so that what is done is recorded before its end. */
export const RECORDINGS_SWEEP_WORK_MS = 15_000;

type Left = {
  /** The recording; null for a file without one. */
  id: string | null;
  file_id: string;
};

/** Recordings past their day or without a live file row. */
const ENDED = `select r.id::text as id, r.file_id::text as file_id
   from tenant.voice_recordings r
  where r.tenant_id = $1::uuid
    and (r.expires_at <= $2::timestamptz
         or not exists (select 1 from tenant.file_objects f
                         where f.tenant_id = r.tenant_id and f.id = r.file_id
                           and f.deleted_at is null))
  order by r.expires_at, r.id
  limit $3::int`;

/** Files whose storing stopped half-way, and files without a recording; none that `ENDED` names. */
export const STRANDED_FILES = `select r.id::text as id, f.id::text as file_id
   from tenant.file_objects f
   left join tenant.voice_recordings r on r.tenant_id = f.tenant_id and r.file_id = f.id
  where f.tenant_id = $1::uuid and f.status in ('uploading', 'clean')
    and f.created_at > $2::timestamptz - interval '90 days'
    and f.created_at < $2::timestamptz - interval '1 hour'
    and f.kind = '${VOICE_RECORDING_KIND}' and f.deleted_at is null
    and (r.id is null or (f.status = 'uploading' and r.expires_at > $2::timestamptz))
  order by f.created_at, f.id
  limit $3::int`;

async function sliceOf(tx: TenantReadTx, now: Date): Promise<Left[]> {
  const at = now.toISOString();
  const ended = await tx.query<Left>(ENDED, [tx.tenantId, at, RECORDINGS_SWEEP_SLICE]);
  const room = RECORDINGS_SWEEP_SLICE - ended.length;
  if (room === 0) return ended;
  return [...ended, ...(await tx.query<Left>(STRANDED_FILES, [tx.tenantId, at, room]))];
}

/** Removes the sounds; answers the entries whose sound is gone. Ends when `until` does. */
async function removeSounds(tenantId: string, left: Left[], until: AbortSignal): Promise<Left[]> {
  const store = objectStore();
  if (!store) return [];
  const over = new Promise<never>((_resolve, reject) => {
    const stop = () => reject(new Error('voice: the time of this run is over'));
    if (until.aborted) stop();
    else until.addEventListener('abort', stop, { once: true });
  });
  over.catch(() => {});
  // The store has no limit of its own: one removal that hangs must not hold back the others' rows.
  const remove = (ref: ObjectRef) =>
    until.aborted ? over : Promise.race([store.remove(ref), over]);
  const { failed } = await removeObjects(
    { remove },
    tenantId,
    left.map((l) => l.file_id),
  );
  const stays = new Set(failed);
  return left.filter((l) => !stays.has(l.file_id));
}

/** One run at `now`: one slice, and `again` when it was full. */
export async function voiceRecordingsSweepRun(
  ctx: JobContext,
  options: { now?: Date; workMs?: number } = {},
): Promise<JobResult> {
  const left = await ctx.db.read((tx) => sliceOf(tx, options.now ?? new Date()));
  if (left.length === 0) return;
  const work = AbortSignal.timeout(options.workMs ?? RECORDINGS_SWEEP_WORK_MS);
  const gone = await removeSounds(ctx.tenantId, left, AbortSignal.any([ctx.signal, work]));
  ctx.signal.throwIfAborted();
  if (gone.length < left.length) {
    const count = left.length - gone.length;
    console.error(JSON.stringify({ msg: 'voice.sweep_left', count }));
  }
  // Nothing could be removed: another run at once would not do better.
  if (gone.length === 0) return;
  await ctx.commit({
    actor: ctx.actor,
    action: VOICE_RECORDINGS_SWEEP_JOB,
    object: { kind: VOICE_RECORDING_KIND, id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      dropRecordingRows(
        tx,
        gone.flatMap((l) => l.id ?? []),
        gone.map((l) => l.file_id),
      ),
    audit: (counts) => ({ ...counts }),
    events: (counts) => [{ topic: 'voice.recordings.swept', payload: { ...counts } }],
  });
  return left.length === RECORDINGS_SWEEP_SLICE ? { again: { afterSeconds: 1 } } : undefined;
}

/** Defines the job and its daily schedule, unless this process knows it already. */
export function registerVoiceRecordingsSweepJob(): void {
  if (jobByName(VOICE_RECORDINGS_SWEEP_JOB)) return;
  const job = defineJob({
    name: VOICE_RECORDINGS_SWEEP_JOB,
    queue: 'bulk',
    feature: 'core',
    // Retention by date goes on for an account that does not pay (jobs/accounts.ts).
    account: 'records',
    handler: (ctx) => voiceRecordingsSweepRun(ctx),
  });
  defineSchedule({ name: VOICE_RECORDINGS_SWEEP_JOB, job, everySeconds: 86_400 });
}
