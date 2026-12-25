// What the board reads before it is drawn. Apart from `model.ts`: the prefetch asks this, and so it
// is in the first load of the client (K6), which the rest of the board is not.
import type { ResolvedView } from '@erp/config';
import type { DataNeed, Scope } from '../../contract.ts';
import { viewedSettings } from '../figure/query.ts';
import { bindScope } from '../list/query.ts';
import { boardWithView } from '../view.ts';
import type { BoardSettings } from './settings.ts';

/**
 * What the board reads before the user acts (`BlockDefinition.data`). A board that names a view
 * reads nothing without it. The prefetch leaves unknown fields out of the sort, as the board does.
 */
export function boardNeeds(
  own: BoardSettings,
  scope: Scope,
  _recordTypes?: unknown,
  views?: readonly ResolvedView[],
): DataNeed[] {
  const settings = viewedSettings(own, views, boardWithView);
  if (!settings) return [];
  const sort = 'sort' in settings ? settings.sort : undefined;
  const filter = bindScope(settings.filter, scope);
  const needs: DataNeed[] = [
    {
      source: 'records',
      kind: 'list',
      typeId: settings.typeId,
      ...(filter ? { filter } : {}),
      ...(sort ? { sort } : {}),
      limit: settings.pageSize,
    },
  ];
  // A converted total is not read before the money context has answered.
  if (settings.sumFieldId && !settings.convertMoney) {
    needs.push({
      source: 'records',
      kind: 'totals',
      typeId: settings.typeId,
      ...(filter ? { filter } : {}),
      groupBy: { field: settings.columnFieldId },
      measures: [{ fn: 'sum', field: settings.sumFieldId }],
    });
  }
  return needs;
}
