// The rows of `personal` (packages/api-contract/src/contract/personal). All of it is the user's own
// and seen by nobody else. No row has `covers`, so none is saved without a question.
import { shownValue } from './records.ts';
import { defineRules } from './registry.ts';
import type { CardOf, CardRow, CardTools } from './types.ts';

type Members = Record<string, unknown>;

const isMembers = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value: unknown, tools: CardTools): string =>
  typeof value === 'string' ? value : tools.hide();

const row = (key: string, value: CardRow['value'], old?: CardRow['old']): CardRow => ({
  labelKey: `assistant:card.${key}`,
  value,
  ...(old === undefined ? {} : { old }),
});

/** The choices sent, each with what it is called; the card ends for anything else. */
const choicesOf = (options: unknown, tools: CardTools): { id: unknown; label: string }[] =>
  Array.isArray(options)
    ? options.map((option) =>
        isMembers(option) ? { id: option.id, label: textOf(option.label, tools) } : tools.hide(),
      )
    : tools.hide();

/** A new own field: "Type" is the record type, so what kind of field it is has a word of its own. */
const newFieldCard: CardOf = async (_ctx, input, tools) => {
  const { typeId, label, type, options } = input as Members;
  const rows = [
    row('type', tools.text(tools.type(typeId).name)),
    row('label', textOf(label, tools)),
    row('fieldType', textOf(type, tools)),
  ];
  if (options !== undefined) {
    rows.push(
      row(
        'options',
        choicesOf(options, tools).map((choice) => choice.label),
      ),
    );
  }
  return { rows, used: ['typeId', 'label', 'type', 'options'] };
};

/**
 * A change of an own field: what it is called now, then what is changed beside what it is now. The
 * list of choices is the whole one, so the old list beside it shows which are taken away; a choice
 * that gets another name has a row of its own, since what was written under it changes with it.
 */
const fieldCard: CardOf = async (_ctx, input, tools) => {
  const { id, label, options } = input as Members;
  const field = await tools.ownField(id);
  const now = tools.text(field.name);
  const rows = [row('ownField', now)];
  if (label !== undefined) rows.push(row('label', textOf(label, tools), now));
  if (options !== undefined) {
    const choices = choicesOf(options, tools);
    rows.push(
      row(
        'options',
        choices.map((choice) => choice.label),
        field.options.map((option) => tools.text(option.label)),
      ),
    );
    for (const choice of choices) {
      if (choice.id === undefined) continue;
      const held = field.options.find((option) => option.id === choice.id) ?? tools.hide();
      const before = tools.text(held.label);
      if (choice.label !== before) rows.push(row('option', choice.label, before));
    }
  }
  return { rows, used: ['id', 'label', 'options'] };
};

/**
 * What is written in own fields of a record: the record, and each field by its name with the new
 * value. The value that is there now is not shown and not read: the assistant reads no own value.
 */
const valuesCard: CardOf = async (_ctx, input, tools) => {
  const { typeId, recordId, values } = input as Members;
  const type = tools.type(typeId);
  const rows = [
    row('type', tools.text(type.name)),
    row('record', await tools.name('record', recordId, { typeId: type.id })),
  ];
  if (!isMembers(values)) return 'hidden';
  for (const [id, value] of Object.entries(values)) {
    const field = await tools.ownField(id);
    if (field.typeId !== type.id) return 'hidden';
    rows.push({
      label: field.name,
      type: field.type,
      value: await shownValue(field, value, tools, {}),
    });
  }
  return { rows, used: ['typeId', 'recordId', 'values'] };
};

defineRules('personal', {
  // The labels are the user's own words, which can name a record.
  'fields.list': {
    class: 'read',
    about:
      'Lists the fields the user added for themselves, by record type. Nobody else sees them. Their values are not read.',
    words: ['own fields', 'my fields', 'private', 'personal'],
    grounds: 'overflow',
  },
  // Seen in the list of own fields and on each record of the type; changed back with `fields.remove`.
  'fields.create': {
    class: 'write',
    about:
      'Adds a field to a record type for the user alone, such as a private note. Nobody else sees it.',
    words: ['own field', 'my field', 'private', 'note', 'personal', 'add'],
    repeat: 'command',
    ids: { typeId: 'type' },
    card: newFieldCard,
  },
  // Seen in the list of own fields; a name, a place and a new choice are changed back with a second
  // change. A choice that was left out comes back as a new one: what was written under it stays
  // unshown, so the card names the choices before and after. `once`: a second call would make the
  // new choices again, with other ids.
  'fields.update': {
    class: 'write',
    about:
      "Changes the name, choices or place of one of the user's own fields. Choices left out are taken away.",
    words: ['own field', 'my field', 'rename', 'choices', 'options', 'order', 'personal'],
    repeat: 'once',
    ids: { id: 'ownField' },
    card: fieldCard,
  },
  'fields.remove': {
    class: 'always',
    about:
      "Removes one of the user's own fields with what they wrote in it. It can be put back for 30 days.",
    words: ['own field', 'my field', 'delete', 'personal'],
    repeat: 'safe',
    ids: { id: 'ownField' },
  },
  // Seen in the list of own fields; changed back with `fields.remove`, which loses nothing.
  'fields.restore': {
    class: 'write',
    about: "Puts back one of the user's own fields that was removed less than 30 days ago.",
    words: ['own field', 'my field', 'undo', 'undelete', 'bring back', 'personal'],
    repeat: 'safe',
    ids: { id: 'ownField' },
  },
  'values.get': {
    class: 'never',
    why: 'What a person writes in their own fields is for them alone; the assistant does not read it.',
  },
  // Seen on the record, by the user alone; changed back by writing again. What stood there is not
  // kept, and the card cannot show it, as the assistant does not read own values.
  'values.set': {
    class: 'write',
    about:
      "Writes in the user's own fields on one record, over what is there; null empties a field. Nobody else sees it.",
    words: ['own field', 'my note', 'private', 'fill in', 'personal'],
    repeat: 'safe',
    ids: { typeId: 'type', recordId: 'record' },
    card: valuesCard,
  },
});
