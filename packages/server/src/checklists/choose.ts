// Deciding between two answers (docs/design/part-50.md 6.1 and 6.2, point 5; autobuild/SPEC.md
// Q50.106). Two people who disagreed stand side by side at a point (`save.ts`), and the checklist is
// not complete before somebody who may change it takes one of the two. The other one goes to the
// history as `not_chosen`: nothing is lost here either.
//
// The choice is a change like a save: it raises the number of the checklist, and the answer takes
// it. So an answer that was typed while both were shown does not write over the decision unseen.
//
// `expectedVersion` is the version of the answer as it was shown. A second answer that came or
// changed since raised it, so nobody decides between two they did not see.
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { accessTo, type ChecklistCaller, holdChecklist } from './access.ts';
import { keepInHistory } from './history.ts';
import { answersOf, CHECKLIST_SAVED, raise, writeAnswers } from './save.ts';
import { CHECKLIST_KIND } from './start.ts';
import { ChecklistConflictError } from './templates.ts';

const CHOOSE = 'checklist.choose';

/** `stored`: the answer that stands; `rival`: the one beside it. */
export type AnswerTaken = 'stored' | 'rival';
export interface ChooseInput {
  commandId: string;
  id: string;
  itemKey: string;
  take: AnswerTaken;
  /** The version of the answer as it was shown. */
  expectedVersion: number;
}
/** `version`: the checklist's; `answerVersion`: of the answer that stands now, 0 without one. */
export type Chosen = { version: number; itemKey: string; answerVersion: number };

/** Ends a change that has nothing to write: the transaction rolls back and the state is answered. */
class ChosenBefore extends Error {
  constructor(readonly answer: Chosen) {
    super('the choice was carried out before');
    this.name = 'ChosenBefore';
  }
}

const refuse = (path: string, code: string): ValidationError =>
  new ValidationError([{ path, code }]);

/** The choice itself; the row of the checklist is held. */
async function takeOne(tx: TenantWriteTx, i: ChooseInput, id: string): Promise<Chosen> {
  const { itemKey } = i;
  const answer = (await answersOf(tx, id)).get(itemKey);
  if (answer === undefined) throw refuse('itemKey', 'no_second_answer');
  if (Number(answer.version) !== i.expectedVersion) {
    throw new ChecklistConflictError(Number(answer.version));
  }
  const { rival, ...present } = answer;
  if (rival === null) throw refuse('itemKey', 'no_second_answer');
  const [taken, other] = i.take === 'stored' ? [present, rival] : [rival, present];
  const version = await raise(tx, id, null);
  await writeAnswers(tx, id, [{ itemKey, ...taken, version, rival: null }]);
  await keepInHistory(tx, id, [{ itemKey, ...other, why: 'not_chosen' }]);
  return { version, itemKey, answerVersion: version };
}

/**
 * `checklists.choose`: until the checklist is complete, by who may change it, not by who may only
 * fill it in. A repeated command writes nothing and answers the state as it is now, to whoever may
 * read the checklist.
 */
export async function chooseAnswer(c: ChecklistCaller, i: ChooseInput): Promise<Chosen> {
  const { id } = (await accessTo(c, i.id)).checklist;
  const { actor, access } = c;
  const { commandId, itemKey } = i;
  const object = { kind: CHECKLIST_KIND, id };
  let carriedOut = false;
  const change: Change<Chosen> = {
    ...{ actor, action: CHOOSE, object },
    // The right is asked in `apply`, with the rows it hangs on held.
    authorize: async () => {},
    validate: async (tx) => {
      carriedOut = (await claimCommand(tx, { commandId, actor, action: CHOOSE, object })).replay;
    },
    apply: async (tx) => {
      const right = carriedOut ? 'read' : 'change';
      const held = await holdChecklist(tx, { actor, access }, id, right);
      if (carriedOut) {
        const now = (await answersOf(tx, id)).get(itemKey);
        const answerVersion = Number(now?.version ?? 0);
        throw new ChosenBefore({ version: Number(held.version), itemKey, answerVersion });
      }
      if (held.locked) throw refuse('id', 'locked');
      if (held.state === 'complete') throw refuse('id', 'complete');
      const chosen = await takeOne(tx, i, id);
      const { version } = chosen;
      await completeCommand(tx, commandId, { typeId: held.through.typeId, id, version });
      return chosen;
    },
    audit: ({ version }) => ({ checklistId: id, itemKey, take: i.take, version }),
    events: () => [{ topic: CHECKLIST_SAVED, payload: { id } }],
  };
  try {
    return await commitChange(c.db, change);
  } catch (error) {
    if (error instanceof ChosenBefore) return error.answer;
    throw error;
  }
}
