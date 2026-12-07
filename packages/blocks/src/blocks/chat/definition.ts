// The chat block: questions about the records the user may read, answered by the server (R60).
import { defineBlock } from '../../contract.ts';
import { type ChatSettings, chatSettings } from './settings.ts';

export const chatBlock = defineBlock<ChatSettings>({
  type: 'chat',
  version: 1,
  feature: 'ai.chat',
  settings: chatSettings,
  migrate: (settings) => chatSettings.parse(settings),
  data: () => [],
  component: () => import('./Component.tsx'),
});
