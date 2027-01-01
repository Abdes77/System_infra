// The form block: creates a record or edits one, fields grouped in sections. It sends only the
// changed fields with `expectedVersion`; a stale save shows a conflict message and overwrites
// nothing.
import { defineBlock } from '../../contract.ts';
import { recordNeeds } from './model.ts';
import { type FormSettings, formSettings } from './settings.ts';

export const formBlock = defineBlock<FormSettings>({
  type: 'form',
  version: 1,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: formSettings,
  migrate: (settings) => formSettings.parse(settings),
  data: (settings, scope) =>
    settings.mode === 'edit'
      ? recordNeeds(settings.typeId, settings.recordId, scope)
      : (settings.copyFrom ?? []).flatMap((s) => recordNeeds(s.typeId, s.recordId, scope)),
  events: ['saved', 'cancelled'],
  component: () => import('./Component.tsx'),
});
