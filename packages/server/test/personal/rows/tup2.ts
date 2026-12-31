// The rows of track TUP2: own fields and own values (packages/api-contract/src/contract/personal/
// fields.ts). Before each case the owner has one own field in use on the deals, one taken away, and
// a value on a deal that the colleague can read too; what the owner wrote stands in no other row.
// The things are written through the store, past the procedures: a case also seeds while the part is
// switched off.
import { newId } from '@erp/db/id';
import { createPersonalValues } from '@erp/records';
import { removeField } from '../../../src/personal/fields.ts';
import { DEAL, NAME, STAGE } from '../../procedures/support.ts';
import {
  addField,
  type Desk,
  dropOwn,
  fieldRows,
  LIMITS,
  member,
  valueRows,
} from '../own-support.ts';
import type { PersonalWorld, WireAnswer } from '../support.ts';
import type { PersonalIds, PersonalRow, PersonalRows } from './types.ts';

const deskOf = ({ a, owner }: PersonalWorld): Desk =>
  member({ tenantId: a.tenantId, db: a.db }, owner.userId);

/** The deal of a workspace the values are on, made once: every member with the role reads it. */
const deals = new Map<string, Promise<string>>();
function dealOf(w: PersonalWorld): Promise<string> {
  const known = deals.get(w.a.tenantId);
  if (known) return known;
  const values = { [NAME]: 'A deal everybody reads', [STAGE]: 'lead' };
  const made = w.call(w.owner, 'records.create', { typeId: DEAL, values }).then(({ data }) => {
    const { id } = data as { id?: string };
    if (id === undefined) throw new Error(`no deal: ${JSON.stringify(data)}`);
    return id;
  });
  deals.set(w.a.tenantId, made);
  return made;
}

async function seed(w: PersonalWorld): Promise<PersonalIds> {
  const desk = deskOf(w);
  const recordId = await dealOf(w);
  await dropOwn(desk);
  const mark = `owner ${newId()}`;
  const field = await addField(desk, { typeId: DEAL, label: `${mark} label`, type: 'text' });
  const removed = await addField(desk, { typeId: DEAL, label: `${mark} gone`, type: 'text' });
  await removeField(desk.t.db, desk.actor, desk.who, removed);
  const values = createPersonalValues({
    db: desk.t.db,
    store: { getMany: async () => [{ id: recordId }] as never },
    who: desk.who,
    actor: desk.actor,
    limits: LIMITS,
  });
  await values.set(DEAL, recordId, { [field.id]: `${mark} value` });
  return {
    ...{ recordId, fieldId: field.id, removedId: removed.id, mark },
    ...{ sent: `sent ${newId()}`, commandId: newId() },
  };
}

const state = async (w: PersonalWorld) => {
  const desk = deskOf(w);
  return [await fieldRows(desk), await valueRows(desk)];
};

/** The field of an answer `{ field }`; null for every other answer. */
const fieldIn = ({ status, data }: WireAnswer) =>
  status === 200 ? (data as { field: { id: string; typeId: string; label: string } }).field : null;
const isDone = ({ status, data }: WireAnswer): boolean =>
  status === 200 && (data as { ok?: unknown }).ok === true;

const row = (
  kind: PersonalRow['kind'],
  of: Pick<PersonalRow, 'input' | 'wrongId' | 'control' | 'differs'>,
): PersonalRow => ({ part: 'fields', kind, seed, state, ...of });

const newField = (typeId: string, { sent, commandId }: PersonalIds) => ({
  ...{ typeId, label: sent, type: 'text', commandId },
});
/** A field of whoever asked: a new one, with what they sent and nothing the owner has. */
const theirOwn = (answer: WireAnswer, ids: PersonalIds): boolean => {
  const field = fieldIn(answer);
  const said = JSON.stringify(answer.data);
  return (
    field !== null &&
    field.label === ids.sent &&
    ![ids.fieldId, ids.removedId, ids.mark].some((theirs) => said.includes(theirs as string))
  );
};

export const rows: PersonalRows = {
  // It names no field: who asks gets their own list, and the colleague has none yet.
  'personal.fields.list': row('read', {
    input: () => ({ typeId: DEAL }),
    wrongId: () => ({ typeId: DEAL }),
    control: ({ status, data }, { fieldId, mark }) =>
      status === 200 &&
      (data as { fields: { id: string; label: string }[] }).fields.some(
        ({ id, label }) => id === fieldId && label === `${mark} label`,
      ),
  }),
  'personal.values.get': row('read', {
    input: ({ recordId }) => ({ typeId: DEAL, recordIds: [recordId] }),
    wrongId: () => ({ typeId: DEAL, recordIds: [newId()] }),
    control: ({ status, data }, { recordId, fieldId, mark }) =>
      status === 200 &&
      (data as { values: Record<string, Record<string, unknown>> }).values[recordId as string]?.[
        fieldId as string
      ] === `${mark} value`,
  }),
  'personal.values.set': row('change', {
    input: ({ recordId, fieldId, sent }) => ({
      ...{ typeId: DEAL, recordId, values: { [fieldId as string]: sent } },
    }),
    wrongId: ({ recordId, sent }) => ({ typeId: DEAL, recordId, values: { [newId()]: sent } }),
    control: isDone,
  }),
  'personal.fields.create': row('change', {
    input: (ids) => newField(DEAL, ids),
    // With a command of its own: the same one again would answer the field the first call made.
    wrongId: (ids) => newField(newId(), { ...ids, commandId: newId() }),
    control: (answer, { sent }) => {
      const field = fieldIn(answer);
      return field?.typeId === DEAL && field.label === sent;
    },
    differs: {
      colleague: {
        why: 'the colleague reads deals too and names no thing of the owner, so they add a field of their own',
        holds: theirOwn,
      },
      otherTenant: {
        why: 'the workspace of the stranger has the same template, so deals are a type of theirs too: they add a field of their own there',
        holds: theirOwn,
      },
    },
  }),
  'personal.fields.update': row('change', {
    input: ({ fieldId, sent }) => ({ id: fieldId, label: sent }),
    wrongId: ({ sent }) => ({ id: newId(), label: sent }),
    control: (answer, { fieldId, sent }) => {
      const field = fieldIn(answer);
      return field?.id === fieldId && field?.label === sent;
    },
  }),
  'personal.fields.remove': row('change', {
    input: ({ fieldId }) => ({ id: fieldId }),
    wrongId: () => ({ id: newId() }),
    control: isDone,
  }),
  'personal.fields.restore': row('change', {
    input: ({ removedId }) => ({ id: removedId }),
    wrongId: () => ({ id: newId() }),
    control: (answer, { removedId }) => fieldIn(answer)?.id === removedId,
  }),
};
