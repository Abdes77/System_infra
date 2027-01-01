// The standard block types every app registers. Each block step adds its line here. The client loads
// this file on its own (`@erp/blocks/standard`, `loadBlocks`), so that the definitions and the schemas
// of their settings are not in its first load (K6).
import { boardBlock } from './blocks/board/definition.ts';
import { buttonBlock } from './blocks/button/definition.ts';
import { calendarBlock } from './blocks/calendar/definition.ts';
import { chartBlock } from './blocks/chart/definition.ts';
import { chatBlock } from './blocks/chat/definition.ts';
import { datasourceTableBlock } from './blocks/datasource.table/definition.ts';
import { detailBlock } from './blocks/detail/definition.ts';
import { emailDocumentBlock } from './blocks/email.document/definition.ts';
import { figureBlock } from './blocks/figure/definition.ts';
import { formBlock } from './blocks/form/definition.ts';
import { inboxConversationBlock } from './blocks/inboxConversation/definition.ts';
import { inboxLeadsBlock } from './blocks/inboxLeads/definition.ts';
import { listBlock } from './blocks/list/definition.ts';
import { meetingsBlock } from './blocks/meetings/definition.ts';
import { modulePanelsBlock } from './blocks/module_panels/definition.ts';
import { printButtonBlock } from './blocks/print.button/definition.ts';
import { printDocumentBlock } from './blocks/print.document/definition.ts';
import { reportChartBlock } from './blocks/report.chart/definition.ts';
import { reportCompareBlock } from './blocks/report.compare/definition.ts';
import { reportExportBlock } from './blocks/report.export/definition.ts';
import { reportListBlock } from './blocks/report.list/definition.ts';
import { reportParamsBlock } from './blocks/report.params/definition.ts';
import { reportPivotBlock } from './blocks/report.pivot/definition.ts';
import { reportTableBlock } from './blocks/report.table/definition.ts';
import { settingsBlock } from './blocks/settings/definition.ts';
import { tabsBlock } from './blocks/tabs/definition.ts';
import { textBlock } from './blocks/text/definition.ts';
import { timelineBlock } from './blocks/timeline/definition.ts';
import type { BlockRegistry } from './registry.ts';

/** Registers the standard block types. */
export function registerStandardBlocks(registry: BlockRegistry): void {
  registry.register(listBlock);
  registry.register(formBlock);
  registry.register(detailBlock);
  registry.register(boardBlock);
  registry.register(figureBlock);
  registry.register(chartBlock);
  registry.register(textBlock);
  registry.register(tabsBlock);
  registry.register(buttonBlock);
  registry.register(chatBlock);
  registry.register(calendarBlock);
  registry.register(datasourceTableBlock);
  registry.register(timelineBlock);
  registry.register(inboxLeadsBlock);
  registry.register(inboxConversationBlock);
  registry.register(meetingsBlock);
  registry.register(printButtonBlock);
  registry.register(printDocumentBlock);
  registry.register(emailDocumentBlock);
  registry.register(modulePanelsBlock);
  registry.register(reportTableBlock);
  registry.register(reportParamsBlock);
  registry.register(reportExportBlock);
  registry.register(reportCompareBlock);
  registry.register(reportPivotBlock);
  registry.register(reportChartBlock);
  registry.register(reportListBlock);
  registry.register(settingsBlock);
}
