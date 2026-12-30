// The rows of `checklists` (packages/api-contract/src/contract/checklists.ts). A template is the
// company's own text and names no record; what it asks decides what people fill in from then on, so
// each change is asked.
import { defineRules } from './registry.ts';
import type { CardOf, CardRow } from './types.ts';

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

defineRules('checklists', {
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
