// `intake.undo.*`: taking back what a load wrote (docs/design/part-40-core.md sections 4.3 and 5.6;
// autobuild/SPEC.md Q40.161 and Q40.164). The work itself is a job; how far it is, and how many
// records it removed, restored and kept, answers `intake.runs.get`.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { member } from './projects.ts';

const ofRun = z.object({ projectId: z.string(), runId: z.string() });

/**
 * Why a record stayed as it was: it is gone or the person may not read it, they may not change it,
 * or not every field of it, somebody else wrote it since, something points at it, or an old value
 * cannot come back.
 */
export const intakeKeptReasonSchema = z.enum([
  'gone',
  'forbidden',
  'rights_changed',
  'changed',
  'in_use',
  'cannot_restore',
]);

export const undo = {
  /**
   * Starts the run that takes back the load `runId`, with the rights its person has while it runs;
   * the project's preview goes. Possible until 30 days after the load ended, in a closed project
   * too, and again after an undo that failed or was cancelled. `CONFLICT`, the first that holds:
   * `project_removing`, `run_active` while any run of the project is queued, running or paused,
   * `nothing_to_undo` for a run that is no load, `already_undone`, `too_old`, `nothing_to_undo` for
   * a load that wrote nothing, `newer_run` while a later load of the project is not undone.
   */
  start: procedure({ ...member, effect: 'change' })
    .input(ofRun)
    .output(z.object({ runId: z.string() })),
  /**
   * The records of a load its undo left as they were, 100 a page, each once; `runId` is the load or
   * its undo. Only records the person may read now are named. `hidden` is the number of the others of
   * the page, so a page may name none and still have a `nextCursor`. `VALIDATION` `invalid_cursor`.
   */
  kept: procedure({ ...member, effect: 'read' })
    .input(ofRun.extend({ cursor: z.string().optional() }))
    .output(
      z.object({
        kept: z.array(
          z.object({ typeId: z.string(), recordId: z.string(), reason: intakeKeptReasonSchema }),
        ),
        hidden: z.number().int(),
        nextCursor: z.string().nullable(),
      }),
    ),
};
