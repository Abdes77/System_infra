// The standard block types every app registers. Each block step adds its line here.
import { listBlock } from './blocks/list/definition.ts';
import type { BlockRegistry } from './registry.ts';

/** Registers the standard block types. */
export function registerStandardBlocks(registry: BlockRegistry): void {
  registry.register(listBlock);
}
