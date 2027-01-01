// The rows of `checklists` (packages/api-contract/src/contract/checklists.ts). A template is the
// company's own text and names no record; what it asks decides what people fill in from then on, so
// each change is asked. A checklist belongs to the records it hangs on: an answer about one names
// those of them that the user may read.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, idsOf, rowsGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';
import type { CardOf, CardRow } from './types.ts';

type Checklists = TenantContract['checklists'];

/** A new template has no name to read yet; without types or classes it is offered everywhere. */
const saveCard: CardOf = async (_ctx, input, tools) => {
  const given = input as Record<string, unknown>;
  const rows: CardRow[] = [];
  const used: string[] = [];
  if (given.expectedVersion === null) {
    rows.push({ labelKey: 'assistant:card.checklistTemplate', value: tools.own('newOne') });
    used.push('id');
  }
  for (const member of ['typeIds', 'classKeys']) {
    const list = given[member];
    if (!Array.isArray(list) || list.length > 0) continue;
    rows.push({ labelKey: `assistant:card.${member}`, value: tools.own('everything') });
    used.push(member);
  }
  return { rows, used };
};

const ANSWER_STATES = ['ok', 'remark', 'fail', 'not_applicable'];

/** Each answer by the name of its point, its state in words and a chosen option by its name. */
const answersCard: CardOf = async (_ctx, input, tools) => {
  const { answers } = input as Record<string, unknown>;
  if (!Array.isArray(answers) || answers.length === 0) return { rows: [], used: [] };
  const textOf = (value: unknown) => (typeof value === 'string' ? value : null);
  const rows: CardRow[] = [];
  for (const [n, each] of answers.entries()) {
    if (typeof each !== 'object' || each === null) return 'hidden';
    const { itemKey, base, state, value, note, answeredAt } = each as Record<string, unknown>;
    if (state !== null && !ANSWER_STATES.includes(String(state))) return 'hidden';
    if (answers.length > 1) rows.push({ labelKey: 'assistant:card.item', value: n + 1 });
    const point = await tools.name('checklistPoint', itemKey);
    const given = textOf(value);
    const option = given && (await tools.name('checklistOption', given, { itemKey }, given));
    rows.push(
      { labelKey: 'assistant:card.itemKey', value: point },
      // Two points may have one label: the key says which one it is.
      { labelKey: 'assistant:card.key', value: textOf(itemKey) },
      {
        labelKey: 'assistant:card.state',
        value: state === null ? null : tools.own(`checklistStates.${String(state)}`),
      },
      { labelKey: 'assistant:card.value', value: option },
      { labelKey: 'assistant:card.note', value: textOf(note) },
      { labelKey: 'assistant:card.version', value: typeof base === 'number' ? base : null },
      { labelKey: 'assistant:card.answeredAt', type: 'dateTime', value: textOf(answeredAt) },
    );
  }
  return { rows, used: ['answers'] };
};

defineRules('checklists', {
  // The checklists belong to the record of the input, an empty list included.
  on: {
    class: 'read',
    about:
      'Lists the checklists of one record: title, draft or complete, how many points are answered.',
    words: ['checklist', 'inspection', 'record', 'status'],
    grounds: groundsOf<Checklists['on']>((_output, input) =>
      idsOf(input.subject.typeId, [input.subject.id]),
    ),
  },
  get: {
    class: 'read',
    about: 'Shows one checklist of a record with its answers, notes and photos.',
    words: ['checklist', 'inspection', 'answers', 'result'],
    grounds: groundsOf<Checklists['get']>((output) => rowsGrounds(output.checklist.subjects)),
  },
  start: {
    class: 'always',
    about: 'Starts a checklist on a record from a template. Read the templates first.',
    words: ['checklist', 'inspection', 'begin', 'new'],
    repeat: 'command',
    ids: {
      'template.templateId': 'checklistTemplate',
      'template.versionId': 'checklistTemplate',
      'template.originKey': 'checklistTemplate',
      'subject.typeId': 'type',
      'subject.id': 'record',
    },
  },
  save: {
    class: 'always',
    about:
      'Saves answers to the points of a checklist, and completes it. Read the checklist first.',
    words: ['checklist', 'inspection', 'answer', 'fill in', 'complete', 'finish'],
    repeat: 'command',
    ids: {
      id: 'checklist',
      'answers[].itemKey': 'checklistPoint',
      'photos[].itemKey': 'checklistPoint',
      'photos[].fileId': 'file',
    },
    card: answersCard,
  },
  photoLinks: {
    class: 'never',
    why: 'It gives addresses to the bytes of photos, which work by themselves.',
  },
  setPhotoAside: {
    class: 'always',
    about:
      'Sets a photo of a checklist aside with a reason: it stays, is marked and counts no more.',
    words: ['checklist', 'inspection', 'picture', 'wrong', 'remove'],
    repeat: 'command',
    ids: { id: 'checklist', photoId: 'checklistPhoto' },
  },
  choose: {
    class: 'always',
    about:
      'Decides which of two different answers to a point of a checklist stands. Read the checklist first.',
    words: ['checklist', 'inspection', 'conflict', 'disagree', 'answer', 'pick'],
    repeat: 'command',
    ids: { id: 'checklist', itemKey: 'checklistPoint', take: 'checklistAnswer' },
  },
  reopen: {
    class: 'always',
    about: 'Opens a complete checklist again with a reason, so that its answers can be changed.',
    words: ['checklist', 'inspection', 'correct', 'undo', 'complete'],
    repeat: 'command',
    ids: { id: 'checklist' },
  },
  removeDraft: {
    class: 'always',
    about: 'Removes a draft of a checklist for good, when only the user filled it in.',
    words: ['checklist', 'inspection', 'delete', 'discard', 'mistake'],
    repeat: 'command',
    ids: { id: 'checklist' },
  },
  erase: {
    class: 'never',
    why: 'It erases a checklist for good, a locked one too: a person decides that by hand.',
  },
  'templates.list': {
    class: 'read',
    about: 'Lists the checklist templates: name, where each is offered, version, draft, archived.',
    words: ['checklist', 'inspection', 'form', 'template'],
    grounds: 'none',
  },
  'templates.get': {
    class: 'read',
    about: 'Shows one checklist template with its sections, its points and its draft.',
    words: ['checklist', 'inspection', 'points', 'questions'],
    grounds: 'none',
  },
  'templates.save': {
    class: 'always',
    about:
      'Writes the draft of a checklist template, or a new template. Read the template first; publish it to use it.',
    words: ['checklist', 'inspection', 'new', 'edit', 'points'],
    repeat: 'command',
    ids: { id: 'checklistTemplate', typeIds: 'type' },
    card: saveCard,
  },
  'templates.publish': {
    class: 'always',
    about:
      'Publishes the draft of a checklist template: new checklists use it, those under way keep theirs.',
    words: ['checklist', 'inspection', 'release', 'activate'],
    repeat: 'command',
    ids: { id: 'checklistTemplate' },
  },
  'templates.archive': {
    class: 'always',
    about: 'Archives a checklist template so nobody can start it, or brings an archived one back.',
    words: ['checklist', 'delete', 'hide', 'restore'],
    repeat: 'command',
    ids: { id: 'checklistTemplate' },
  },
  'templates.takeOrigin': {
    class: 'always',
    about: "Takes the industry's present version of a checklist as the draft of the template.",
    words: ['checklist', 'update', 'original', 'industry'],
    repeat: 'command',
    ids: { originKey: 'checklistTemplate' },
  },
});
