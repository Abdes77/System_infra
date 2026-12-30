// Of which kind a project is: files are uploaded to one, or a connection is read into it, never both
// (autobuild/SPEC.md Q40.335).
import { IntakeConflictError, type IntakeProject } from '../store.ts';

/** `not_a_files_project` for a project that reads a connection. */
export function refuseUnlessFiles(project: Pick<IntakeProject, 'sourceKind'>): void {
  if (project.sourceKind !== 'files') throw new IntakeConflictError('not_a_files_project');
}
