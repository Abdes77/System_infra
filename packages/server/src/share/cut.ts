// The `cut` of the job `screens.share.send`: the stored screen as its sender may see it at the
// moment of sending (docs/design/part-46.md, step TAS5S12r). It cuts by the right to read; what the
// sender may read and not export is left out by `makeScreenCopy`.
import type { ScreenDoc } from '@erp/api-contract/screen';
import { trimScreen } from '../assistant/screens.ts';
import { screenTypeIds } from './screen-types.ts';
import type { CutForSender } from './send.ts';

/**
 * Without `dropText`: a copy may hold the sender's words, they chose to send them. What they may no
 * longer see goes, also a single record, which `permissionsVersion` does not notice. A stored value
 * that is no screen leaves nothing.
 */
export const cutForSender: CutForSender = async (access, features, stored) => {
  // `trimScreen` judges the shape itself.
  const { screen, removed } = await trimScreen(
    { ...access, features },
    stored as unknown as ScreenDoc,
  );
  return { screen, removed, typeIds: screen ? screenTypeIds(screen) : [] };
};
