// Who may open "Bring in data" (Q40.721): every member of a workspace with the import, no right asked.
// The page and its `loadData` both ask here. Its entry in Settings, with the same feature, is
// registered in `packages/server/src/procedures/intake/index.ts`.
import type { PageMe } from '../../../page-chunk';

export const mayBringIn = (me: Pick<PageMe, 'features'>): boolean =>
  me.features.includes('intake.core');
