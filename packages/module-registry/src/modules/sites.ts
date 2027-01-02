// What a person decides about what was sent through a website (track TWS8, step S04n). The list and the
// single entry have no view yet: a view that leaves out what the reader may not see of a lead needs
// TBLK2.
import { f } from '@erp/settings-registry';
import { defineOperation } from '../operation.ts';
import { defineModuleParts } from '../parts.ts';

const args = {
  entryId: { field: f.text({ minLength: 36, maxLength: 36 }), labelKey: 'sites:args.entry' },
} as const;

/** Makes a lead of a doubtful entry, or tries a waiting one again. */
export const sitesAcceptEntry = defineOperation({
  module: 'sites',
  name: 'acceptEntry',
  procedure: 'sites.entries.accept',
  labelKey: 'sites:acceptEntry.label',
  helpKey: 'sites:acceptEntry.help',
  args,
  row: { idArg: 'entryId' },
  refresh: [],
  doneKey: 'sites:acceptEntry.done',
  errors: { NOT_FOUND: 'sites:errors.gone' },
});

/** Deletes an entry that did not become a lead. */
export const sitesDiscardEntry = defineOperation({
  module: 'sites',
  name: 'discardEntry',
  procedure: 'sites.entries.discard',
  labelKey: 'sites:discardEntry.label',
  args,
  row: { idArg: 'entryId' },
  confirm: {
    titleKey: 'sites:discardEntry.confirm.title',
    textKey: 'sites:discardEntry.confirm.text',
    tone: 'danger',
  },
  refresh: [],
  doneKey: 'sites:discardEntry.done',
  errors: {
    NOT_FOUND: 'sites:errors.gone',
    site_entry_in_work: 'sites:errors.in_work',
    site_entry_done: 'sites:errors.done',
    site_entry_held: 'sites:errors.held',
  },
});

export const sites = defineModuleParts('sites', {
  views: [],
  operations: [sitesAcceptEntry, sitesDiscardEntry],
});
