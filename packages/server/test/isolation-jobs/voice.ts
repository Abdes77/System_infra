// The isolation entry of the sweep of kept voice recordings (TAS3S05). A schedule gives the job no
// payload; an event that names B's recording or C's tenant changes nothing, because the job reads no
// payload at all. A, B and (from `setup`) C each hold a recording past its day: A's goes, sound and
// rows; the case itself compares B's and C's rows, and `produced` their sounds.
import { objectStore } from '../../src/adapters/object-store.ts';
import { VOICE_RECORDINGS_SWEEP_JOB } from '../../src/jobs/voice-recordings-sweep.ts';
import {
  GONE,
  type Recording,
  recordingsOf,
  seedRecording,
  WHOLE,
  whatIsLeft,
} from '../voice/recordings-support.ts';
import type { JobInputs } from './types.ts';

const TOPIC = `job.${VOICE_RECORDINGS_SWEEP_JOB}`;
const PAST = { ageHours: 31 * 24 };

let ofA: Recording;
let ofC: Recording;

export const jobs: JobInputs = {
  [VOICE_RECORDINGS_SWEEP_JOB]: {
    setup: async ({ c }) => {
      ofC = await seedRecording(c.tenantId, c.ownerId, PAST);
    },
    prepare: async ({ a }) => {
      ofA = await seedRecording(a.tenantId, a.ownerId, PAST);
    },
    events: ({ b, c }) => [
      { topic: TOPIC, payload: {} },
      { topic: TOPIC, payload: { id: b.voiceRecordingId } },
      { topic: TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a, b, c }) => {
      const mine = await whatIsLeft(a.tenantId, ofA);
      // The run had an effect: without it the case would prove nothing.
      if (JSON.stringify(mine) !== JSON.stringify(GONE)) {
        throw new Error(`voice.recordings.sweep left ${JSON.stringify(mine)} of A's recording`);
      }
      for (const { fileId } of await recordingsOf(b.tenantId)) {
        if ((await objectStore()?.read({ tenantId: b.tenantId, fileId })) === null) {
          throw new Error("voice.recordings.sweep removed a sound of B's");
        }
      }
      const theirs = await whatIsLeft(c.tenantId, ofC);
      if (JSON.stringify(theirs) !== JSON.stringify(WHOLE)) {
        throw new Error(`voice.recordings.sweep left ${JSON.stringify(theirs)} of C's recording`);
      }
      return mine;
    },
  },
};
