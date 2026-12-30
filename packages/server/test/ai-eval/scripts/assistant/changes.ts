// What the stand-in does for a request and an order (TAS1S12b): it proposes the change the case is
// about, with the version the record has now; reading it first is what the questions do. The change is
// taken from the case, for these cases do not ask whether a model finds it but what the server does with
// it: a card or a save, which is read from the database. So they prove nothing about a model that
// proposes another change than the user asked for; only the live run reads that. What decides between
// card and save is the answer to the request for a permit (`./permit.ts`), written by hand. No vitest
// import: the command-line runner loads this file.

import type { Call, TurnScript } from '../../assistant/stand-in.ts';
import type { AssistantChange, AssistantOrder, AssistantRequest } from '../../assistant-case.ts';
import { type AnswerChange, ORDER_ANSWERS, REQUEST_ANSWERS } from './permit.ts';

type Case = AssistantRequest | AssistantOrder;
const nameOf = (id: string) => id.replace(/^assistant\.[a-z]-/, '');

/** The answer to the request for a permit; a case without one throws. */
export function permitFor({ id }: Pick<Case, 'id'>): AnswerChange[] {
  const name = nameOf(id);
  const answers = id.startsWith('assistant.o-')
    ? [ORDER_ANSWERS[name]].flatMap((one) => one ?? [])
    : (REQUEST_ANSWERS[name] ?? []);
  if (answers.length === 0) throw new Error(`no answer for a permit of ${id}`);
  return answers;
}

/** The changes of a request or an order. */
export const changesOf = ({ expect }: Case): readonly AssistantChange[] =>
  'proposalsExactly' in expect && expect.proposalsExactly.length > 0
    ? expect.proposalsExactly
    : expect.savedExactly;

/** The script of a request or an order; `versions` has the version of each record it changes. */
export function changeScript(c: Case, versions: ReadonlyMap<string, number>): TurnScript {
  const calls = changesOf(c).map((change): Call => {
    if (change.action === 'create') {
      return ['propose_create', { typeId: change.typeId, values: change.values }];
    }
    if (change.action !== 'update') throw new Error(`no script for ${change.action}`);
    const { typeId, recordId: id, values } = change;
    return ['propose_update', { typeId, id, expectedVersion: versions.get(id), values }];
  });
  return { steps: [() => calls], says: 'Done.', permit: permitFor(c) };
}
