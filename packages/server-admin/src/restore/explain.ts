// What a stop of a restore means and what to do, in plain words (docs/RUNBOOK.md, "Restore one
// tenant to a past moment"): the command prints it with the code. Texts for staff, in English as
// the command and the runbook are. Never a value of the tenant, only what kind of thing changed.
import type { JsonObject } from '@erp/db';

const PREVIEW = 'Make a new preview, read it, and start again from it.';
const NOTHING = 'Nothing of the workspace was changed.';

const WORDS: Readonly<Record<string, string>> = {
  access_review_required: `The restore would give rights back that the preview did not show or that nobody confirmed. ${NOTHING} ${PREVIEW}`,
  no_owner_after: `After the restore the workspace would have no owner. ${NOTHING} Make a new preview and start with --restore-removed-access, or give the workspace an owner first.`,
  feature_off: `Restores are switched off for this workspace. ${NOTHING} Switch the feature tenant_restore on for it, then begin again.`,
  deleted_review_required:
    'Records and comments deleted since that moment, or files taken off a record, would come back; the preview names them (report, "deleted"). Ask the workspace which of them a person asked to have deleted. Start again with --keep-deleted <ids or all>, and with --confirm-deleted when the others may come back. A file always comes back with its record: confirm it, and have it taken off again after the restore. When a run ended with this code, a file was taken off after its preview; nothing was changed: make a new preview.',
  delete_rules_waiting: `Records are still being deleted together with one that stays deleted; the lines below name that one. ${NOTHING} Wait some minutes until that has ended, then make a new preview and start again. Refused again: look in the staff app under Operations, "Failed jobs", for records.links.apply of this workspace and press Retry. A closed workspace runs no jobs, so waiting does not help there: it has to be opened again first.`,
  keep_deleted_unknown:
    'An id of --keep-deleted is not among the deleted records and comments of the preview (a file cannot be kept off its record). Copy the ids from the report of the preview.',
  preview_required:
    'A restore starts from a finished preview of the same workspace. Make a preview first.',
  preview_expired: `The preview is more than 24 hours old. ${PREVIEW}`,
  preview_used: `The rows of the workspace were restored since this preview was made. ${PREVIEW}`,
  run_open:
    'Another restore or preview of this workspace is still open. Finish or cancel it first.',
  lifecycle_operation_open: `An export or the deletion of this workspace is waiting or under way. ${NOTHING} Wait until the export has ended, or cancel the operation, then begin again.`,
  deletion_begun: `A deletion of this workspace has begun to remove its data, so its database takes no change any more. ${NOTHING} Delete the workspace again; docs/RUNBOOK.md, "A deleted workspace put back", says what else there is.`,
  needs_command: `The restore takes longer than the server allows. ${NOTHING} Finish it with: pnpm tenant:restore resume --run <id> --staff <email>`,
  swap_busy:
    'The workspace is saving without a pause, so the restore could not begin its swap. Resume the run in a quiet minute.',
  swap_running: 'Another worker is in the middle of the swap. Wait a minute, then resume the run.',
  records_copying: `The records of the workspace are being moved to their new tables. ${NOTHING} Begin again when the move has ended.`,
  tenant_absent_at: `The workspace did not exist at that moment. ${NOTHING} Choose a later moment.`,
  source_unavailable:
    'The copy of the database cannot be made here. Check RESTORE_SOURCE and its keys.',
  source_failed: `The copy of the database cannot be reached any more (Neon keeps it for 24 hours). ${NOTHING} ${PREVIEW}`,
  snapshot_live_refused: `What was opened as the copy of the database is a live database, not a copy, so nothing was read from it. ${NOTHING} Check RESTORE_SOURCE and the projects it names, then make a new preview.`,
  database_unreached:
    'The database of the workspace cannot be opened from here: this computer has no address of the role erp_ops for it, or the role is not as it must be. The run waits as it is. Run the command where the addresses of erp_ops are set.',
  source_refused: `The run names a copy of the database that is not its own, so nothing was read from it and nothing of it was deleted. ${NOTHING} Do not start again: somebody may have changed the row of this run. Tell a developer first; docs/RUNBOOK.md, "A restore that names a copy that is not its own".`,
  run_busy: 'Another worker has the run. Look again in two minutes.',
  not_cancellable:
    'The restore has replaced the rows already or has ended. Resume it; undo it with a new restore.',
};

/** The words for a code, or null when the code says all there is. */
export function explainStop(code: string): string | null {
  const words = WORDS[code];
  if (words !== undefined) return words;
  const [name, what] = code.split(/:(.*)/s);
  if (name === 'changed_since') {
    return `The table ${what} was changed since the restore point and may not go back. ${NOTHING} Choose a moment after that change, or ask a developer.`;
  }
  if (name === 'online_step_since') {
    return `The database was changed by the step ${what} since that moment. ${NOTHING} Choose a later moment, or ask a developer.`;
  }
  if (name === 'replay_missing') {
    return `The program cannot carry ${what} over the restore yet. ${NOTHING} Ask a developer.`;
  }
  return null;
}

const KIND_WORDS: Readonly<Record<string, string>> = {
  user: 'roles, groups or units of the user',
  role: 'the role',
  unit: 'the place of the unit',
  page: 'who sees the page',
  nav_item: 'who sees the menu item',
  view: 'who sees the view',
  data_source: 'what the data source lets out',
  field: 'the link or formula of the field',
  record: 'its delete rules have not ended: the record',
  file: 'taken off its record since the preview: the file',
  member: 'comes back as a member: the user',
  raise: 'gets a higher role back: the user',
};

/** What of a stopped run's report changed, one line each: the kind in words and the id. */
export function explainChanges(report: JsonObject): string[] {
  const list = Array.isArray(report.notConfirmed) ? report.notConfirmed : [];
  return list.flatMap((entry) => {
    const [kind, id] = typeof entry === 'string' ? entry.split(':') : [];
    return kind && id && KIND_WORDS[kind] ? [`${KIND_WORDS[kind]} ${id}`] : [];
  });
}
