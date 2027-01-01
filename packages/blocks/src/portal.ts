// The block types a customer portal may draw (spec QU23.3): this is the one list of them.
// `test/portal-registry.test.ts` holds it equal to the standard blocks whose `audiences` hold
// `portal`, and the portal's build (apps/portal/vite.config.ts) reads the types from the imports
// below and refuses the code of every other block. So each definition is imported by its own path.
import { boardBlock } from './blocks/board/definition.ts';
import { buttonBlock } from './blocks/button/definition.ts';
import { chartBlock } from './blocks/chart/definition.ts';
import { detailBlock } from './blocks/detail/definition.ts';
import { figureBlock } from './blocks/figure/definition.ts';
import { formBlock } from './blocks/form/definition.ts';
import { listBlock } from './blocks/list/definition.ts';
import { tabsBlock } from './blocks/tabs/definition.ts';
import { textBlock } from './blocks/text/definition.ts';
import type { BlockRegistry } from './registry.ts';

/** Registers the block types a customer portal may draw. */
export function registerPortalBlocks(registry: BlockRegistry): void {
  registry.register(boardBlock);
  registry.register(buttonBlock);
  registry.register(chartBlock);
  registry.register(detailBlock);
  registry.register(figureBlock);
  registry.register(formBlock);
  registry.register(listBlock);
  registry.register(tabsBlock);
  registry.register(textBlock);
}
