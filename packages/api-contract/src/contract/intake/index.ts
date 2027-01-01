// `intake`: moving a customer's data in (docs/design/part-40-core.md section 4.3; autobuild/SPEC.md
// Q40.103 to Q40.107). Feature `intake.core`, any member, no grant: a project is seen by the person
// who made it and by nobody else (C17), so every id that is not of a project of the caller is
// `NOT_FOUND`, whoever asks. A procedure that changes something answers `FORBIDDEN` from a preview.
import { collect } from './collect.ts';
import { files } from './files.ts';
import { load } from './load.ts';
import { plan } from './plan.ts';
import { preview } from './preview.ts';
import { projects, runs } from './projects.ts';
import { report } from './report.ts';
import { setup } from './setup.ts';
import { tables } from './tables.ts';

export const intake = {
  projects,
  runs,
  files,
  collect,
  tables,
  plan,
  setup,
  preview,
  load,
  report,
};
