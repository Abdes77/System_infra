// The rows of the fake contract; `unimported.ts` beside this file is not imported on purpose.
const read = { class: 'read', about: 'Reads.', grounds: 'none' };
const write = { class: 'write', about: 'Writes.', repeat: 'once' };
const always = { class: 'always', about: 'Asks.', repeat: 'once' };
const covers = () => null;

const rules = new Map<string, object>([
  ['good.list', read],
  ['good.save', always],
  ['good.publish', always],
  ['records.create', { ...write, covers }],
  ['records.update', { ...write, covers }],
  ['gone.procedure', read],
  ['effects.change', read],
  ['effects.none', read],
  ['print.render', write],
  ['print.outputAttach', write],
  ['reports.export', write],
  ['names.removeOne', read],
  ['names.deleteOne', read],
  ['names.sendOne', read],
  ['names.publishOne', read],
  ['names.rollbackOne', read],
  ['names.inviteOne', read],
  ['names.payOne', read],
  ['names.postOne', read],
  ['names.deep.remove', read],
  ['why.absent', { class: 'never' }],
  ['why.blank', { class: 'never', why: ' ' }],
  ['scopes.app', always],
  ['scopes.public', read],
  ['scopes.lazy', read],
  ['tenth.write', write],
  ['covers.other', { ...always, covers }],
]);

export const allRules = () => rules;
