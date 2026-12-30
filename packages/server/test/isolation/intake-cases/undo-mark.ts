// The mark of an undo's own write (docs/design/part-40-core.md C5; TIMPS2S01, written before the
// rule): the ledger commits the undo's command id before the undo writes, and the command log
// forgets the id after 14 days. From then on whoever learned the id, the owner of the project first
// of all, can write the very same record with it again. Only the undo's own write is quiet: the
// first one with that id, made by the owner of the project.
//
// Asked of `isQuiet` itself, the one question every job that makes noise asks (`mark.ts` of this
// folder shows that a workflow asks it), because it also answers for the write of a deletion. The
// writes go through the API. Each test asks for the undo's own write too: were nothing quiet, a loud
// write would prove nothing.
import { newId } from '@erp/db/id';
import { expect, it } from 'vitest';
import { isQuiet } from '../../../src/intake/mark.ts';
import type { TestSession } from '../../../src/testing.ts';
import { type At, call, type IntakeWorld, okOf, resetIntake, sqlOf, TEST_MS } from './support.ts';
import { loadedPeople } from './undo.ts';

interface Undoing {
  recordId: string;
  /** The id the undo writes this record with. */
  undoId: string;
}

/** A record of a finished load whose undo has given its write an id and not written yet. */
async function undoing(s: IntakeWorld): Promise<Undoing> {
  const { ids } = s.w.a;
  const { rows } = await loadedPeople(s, ids, 1);
  const [row] = rows;
  if (!row) throw new Error('the load wrote nothing');
  const undoId = newId();
  const given = await sqlOf(
    ids.tenantId,
    `update tenant.intake_writes set undo_command_id = $2::uuid
      where command_id = $1::uuid and state = 'written' returning 1 as given`,
    [row.commandId, undoId],
  );
  expect(given, 'the ledger holds the id of the undo').toHaveLength(1);
  return { recordId: row.recordId, undoId };
}

/** Changes the record from version `from` with the undo's id. */
async function update(s: IntakeWorld, who: TestSession, at: Undoing, from: number): Promise<void> {
  const answer = await call(s, who, 'records.update', {
    typeId: s.w.a.ids.sharedTypeId,
    id: at.recordId,
    expectedVersion: from,
    values: { [s.w.a.ids.nameFieldId]: `Written ${newId().slice(-8)}` },
    commandId: at.undoId,
  });
  expect(okOf(answer, 'update')).toMatchObject({ id: at.recordId, version: from + 1 });
}
/** The command log forgets the id, as it does after 14 days. */
async function forget(s: IntakeWorld, { undoId }: Undoing): Promise<void> {
  const gone = await sqlOf(
    s.w.a.ids.tenantId,
    'delete from tenant.command_log where command_id = $1::uuid returning 1 as gone',
    [undoId],
  );
  expect(gone, 'the id was in the command log').toHaveLength(1);
}

const quiet = (s: IntakeWorld, { recordId: id }: Undoing, version: number): Promise<boolean> =>
  isQuiet(s.w.a.db, { typeId: s.w.a.ids.sharedTypeId, id, version }, 'workflows');

/** A record the undo wrote as the owner, and whose id the command log has forgotten since. */
async function undoWrote(s: IntakeWorld): Promise<Undoing> {
  const at = await undoing(s);
  await update(s, s.owner, at, 1);
  expect(await quiet(s, at, 2), "the undo's own write").toBe(true);
  await forget(s, at);
  return at;
}

export function cases(at: At): void {
  const start = async (): Promise<IntakeWorld> => {
    const s = at();
    await resetIntake(s);
    return s;
  };

  it(
    "TIMPS2 mark: the owner writes the record again with the undo's id, once the command log forgot it",
    async () => {
      const s = await start();
      const undone = await undoWrote(s);
      await update(s, s.owner, undone, 2);
      expect(await quiet(s, undone, 2), "the undo's own write, asked again").toBe(true);
      expect(await quiet(s, undone, 3), "the owner's second write is still quiet").toBe(false);
    },
    TEST_MS,
  );

  it(
    "TIMPS2 mark: a colleague writes the record with the undo's id after the undo",
    async () => {
      const s = await start();
      const undone = await undoWrote(s);
      await update(s, s.admin, undone, 2);
      expect(await quiet(s, undone, 2), "the undo's own write, asked again").toBe(true);
      expect(await quiet(s, undone, 3), "the colleague's write is still quiet").toBe(false);
    },
    TEST_MS,
  );

  it(
    "TIMPS2 mark: a colleague writes the record with the undo's id before the undo does",
    async () => {
      const s = await start();
      await undoWrote(s);
      const early = await undoing(s);
      await update(s, s.admin, early, 1);
      expect(await quiet(s, early, 2), "the colleague's first write is still quiet").toBe(false);
    },
    TEST_MS,
  );

  it(
    "TIMPS2 mark: the owner deletes the record with the undo's id, once the command log forgot it",
    async () => {
      const s = await start();
      const undone = await undoWrote(s);
      const { recordId: id, undoId: commandId } = undone;
      const { sharedTypeId: typeId } = s.w.a.ids;
      okOf(
        await call(s, s.owner, 'records.remove', { typeId, id, expectedVersion: 2, commandId }),
        'remove',
      );
      expect(await quiet(s, undone, 2), "the undo's own write, asked again").toBe(true);
      expect(await quiet(s, undone, 3), "the owner's deletion is still quiet").toBe(false);
    },
    TEST_MS,
  );
}
