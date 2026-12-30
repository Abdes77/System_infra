// `intake.collect.*`: reading the source of a project into its tables (docs/design/part-40-core.md
// sections 4.3 and 5.1; autobuild/SPEC.md Q40.105). The reading itself is a job; how far it is
// answers `intake.runs.get`.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { member } from './projects.ts';

export const collect = {
  /**
   * Starts a run that reads the source, or lets a paused one go on: that answers the id of the
   * same run. `CONFLICT`: `run_active` while any other run of the project is queued, running or
   * paused, `nothing_to_collect` when a project of files has none that is uploaded and not read
   * yet, `project_closed`, `project_removing`. `FORBIDDEN` for a project of a connection without the
   * grant `config.edit.workflows`.
   */
  start: procedure({ ...member, effect: 'change' })
    .input(z.object({ projectId: z.string() }))
    .output(z.object({ runId: z.string() })),
};
