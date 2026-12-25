// Imported by `assistant/index.ts` for its types only, which loads nothing.
import { registerRecordReaction } from '../assistant/reactions.ts';

export type Typed = string;
registerRecordReaction('typed', async () => true);
