// The lists the lifecycle tick (`tick.ts`) uses by default (docs/design/part-11.md 2.9, 4.6).
// Explicit, never filled by an import's side effect: each later step owns the one line it adds.
//   LIFECYCLE_RUNNERS   kind → its runner (T11FS05 `delete`, T11FS07 `export`)
//   LIFECYCLE_PER_TICK  parts run on every tick after the operation slice (the events a deletion owes, T12H;
//                       T11FS09's archive slice, last, since it takes nearly all the time it finds)
//   LIFECYCLE_HOURLY    name → part, each run once per UTC hour on its own cursor
//                       (T11FS06, T11FS07, T11FS08, T11FS09; `closingEnds` of keeper repairs 18)
import { archiveRuns, archiveSlice, retainedExpiry } from './archive.ts';
import { autoDeletions } from './auto.ts';
import { exportBranches } from './branch.ts';
import { closingEnds } from './closing.ts';
import { deleteRunner } from './delete.ts';
import { exportExpiry, exportRunner } from './export.ts';
import type {
  LifecyclePart,
  LifecyclePartRun,
  LifecycleRunner,
  OperationKind,
} from './operations.ts';
import { waitingEvents } from './waiting-events.ts';

export const LIFECYCLE_RUNNERS: Readonly<Partial<Record<OperationKind, LifecycleRunner>>> = {
  delete: deleteRunner,
  export: exportRunner,
};

export const LIFECYCLE_PER_TICK: readonly LifecyclePart[] = [waitingEvents, archiveSlice];

export const LIFECYCLE_HOURLY: Readonly<Record<string, LifecyclePartRun>> = {
  autoDeletions,
  closingEnds,
  exportExpiry,
  exportBranches,
  archiveRuns,
  retainedExpiry,
};
