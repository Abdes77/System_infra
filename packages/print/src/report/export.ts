// `report.export` (design part 10, 4.3, feature `reports.export`): the buttons of a report page.
// It prints nothing and gives no sheet; the export job reads its formats and its paper from the
// settings (`exportPaper`), whatever the walk's notice says for this type.

import { DEFAULT_PAPER, type PaperSpec } from '../model.ts';
import { definePrint } from '../walk.ts';
import type { ReportDef } from './common.ts';
import { type ExportSettings, exportSettingsDef } from './settings/export.ts';

type ExportDef = ReportDef<ExportSettings>;

/** The paper of an export: the block's size and orientation, else A4 portrait. */
export function exportPaper(settings: ExportSettings): Pick<PaperSpec, 'size' | 'orientation'> {
  return {
    size: settings.paper ?? DEFAULT_PAPER.size,
    orientation: settings.orientation ?? DEFAULT_PAPER.orientation,
  };
}

export const reportExport = definePrint<ExportSettings, ExportDef>({
  ...exportSettingsDef,
  feature: 'reports.export',
  print: () => null,
  sheet: () => null,
});
