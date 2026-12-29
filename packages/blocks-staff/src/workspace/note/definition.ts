// `staffws.note`: a note for the team, in Markdown, with a tone. It reads no data.
import { defineBlock } from '@erp/blocks';
import { type NoteSettings, noteSettings } from './settings.ts';

export const noteBlock = defineBlock<NoteSettings>({
  type: 'staffws.note',
  version: 1,
  feature: 'staff',
  settings: noteSettings,
  migrate: (settings) => noteSettings.parse(settings),
  print: ({ settings }, ctx) => ({
    kind: 'stack',
    children: [
      { kind: 'text', text: ctx.t(`staffws:note.tone.${settings.tone}`), style: 'heading' },
      { kind: 'text', text: settings.markdown },
    ],
  }),
  component: () => import('./Component.tsx'),
});
