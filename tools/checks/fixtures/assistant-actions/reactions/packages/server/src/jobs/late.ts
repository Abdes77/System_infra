// Registers only when somebody calls it.
import { registerRecordReaction } from '../assistant/reactions.ts';

export function register() {
  registerRecordReaction('late', async () => true);
}
