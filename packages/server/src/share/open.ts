// Opening a shared screen (docs/design/part-46.md D15, docs/contracts/permissions.md §5.7):
// everything between the stored row and the answer. The stored screen holds references, so the
// person who opens it gets what their own configuration, policy and record store leave of it, now.
import type { ScreenDoc } from '@erp/api-contract/screen';
import type { Json } from '@erp/db';
import { type ScreenContext, trimScreen } from '../assistant/screens.ts';

/**
 * The stored `screen` as the person of `ctx` may see it now, and the number of parts missing for
 * them; `screen: null` when nothing is left, also of one that has no longer the shape of a screen.
 * For anybody but its owner (`mine`) every title, caption and text goes too, and each part whose
 * filter holds a value other than a date, a time, a yes or no, an option of a field they see or a
 * record they can read.
 * An error of the record store is thrown on: an empty screen would say that nothing was shared.
 */
export function openShared(
  ctx: ScreenContext,
  screen: Json,
  mine: boolean,
): Promise<{ screen: ScreenDoc | null; removed: number }> {
  // `trimScreen` judges the shape itself.
  return trimScreen(ctx, screen as unknown as ScreenDoc, { dropText: !mine });
}
