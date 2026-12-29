// @erp/blocks-staff/workspace: the block types of the staff's own workspace. Nothing here imports
// the console's part of this package, so an app can take these blocks without it.
import type { BlockRegistry } from '@erp/blocks';
import { noteBlock } from './note/definition.ts';

export { STAFF_WORKSPACE_MARKER } from './marker.ts';

/** Registers the staff workspace block types. */
export function registerWorkspaceBlocks(registry: BlockRegistry): void {
  registry.register(noteBlock);
}
